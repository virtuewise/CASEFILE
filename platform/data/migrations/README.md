# PostgreSQL private persistence migration

This migration defines the first durable relational boundary for the private Obsidian
Record workbench. It is a **deployment foundation**, not a connected or provisioned
database.

## Scope

- Individual and team workspace records, plus role-bearing memberships.
- Tenant-scoped research records with optimistic revision columns.
- Private Evidence Vault manifests, with immutable artifact identity and custody-event
  append rules.
- Workspace-scoped append-only audit events.
- PostgreSQL row-level security (RLS) policies for all five tables.
- Server-set actor context and active-membership checks.
- Database guards preventing silent workspace ownership transfer, owner-membership
  demotion, and membership identity changes. The membership trigger uses a narrowly scoped
  `SECURITY DEFINER` function with a fixed `search_path` so it can verify workspace
  ownership despite row-level security.

PostgreSQL 15 or later is required. Apply this migration to a dedicated private database
only. Never point the public Astro archive or static-site build at this database.

## Deployment prerequisites

1. Provision a private PostgreSQL database with encrypted connections, encrypted storage,
   backups and tested restore procedures.
2. Create a dedicated non-owner application role. It must not be a superuser, table owner,
   or have BYPASSRLS.
3. Apply the migration using a separate schema-owner/migration identity.
4. Grant the application role only the required privileges. Example role setup (adapt login
   and secret management to the hosting provider):

```sql
CREATE ROLE casefile_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE casefile_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT casefile_app TO casefile_runtime;

GRANT USAGE ON SCHEMA public TO casefile_app;
GRANT EXECUTE ON FUNCTION casefile_has_workspace_access(uuid, text[]) TO casefile_app;
GRANT EXECUTE ON FUNCTION casefile_is_workspace_owner(uuid) TO casefile_app;

GRANT SELECT, INSERT, UPDATE ON casefile_workspaces TO casefile_app;
GRANT SELECT, INSERT, UPDATE ON casefile_workspace_memberships TO casefile_app;
GRANT SELECT, INSERT, UPDATE ON casefile_research_records TO casefile_app;
GRANT SELECT, INSERT, UPDATE ON casefile_evidence_vault_records TO casefile_app;
GRANT SELECT, INSERT ON casefile_audit_events TO casefile_app;
```

The runtime role has no table deletion or audit mutation privileges. Do not grant
ownership, BYPASSRLS, or direct database access to browser clients.

## Request transaction boundary

The server must verify the identity-provider session, load the current active workspace
membership, authorize the requested action, then begin a database transaction. Set the
verified actor as a transaction-local value before any tenant query:

```sql
BEGIN;
SET LOCAL casefile.actor_id = 'verified-user-uuid';
-- Parameterized, workspace-scoped statements only.
COMMIT;
```

The API must never copy an actor ID, role, or workspace membership from an untrusted
browser payload. Clear context automatically at transaction end by using SET LOCAL; never
use session-wide SET on pooled connections.

RLS checks active membership against the target row's workspace. Helper functions use
SECURITY DEFINER with a fixed search_path and must be owned by the migration/schema owner.
They expose only boolean authorization checks. The membership table is intentionally not
FORCE ROW LEVEL SECURITY, allowing the narrowly scoped helper to inspect membership without
recursive RLS evaluation. The application role must not own the table.

**RLS is defense in depth, not a substitute for parameterized SQL or safe server code.** A
SQL injection running with the application role could alter transaction-local settings.
Prevent injection, keep credentials server-only, and test tenant isolation with the actual
production role.

## Workspace creation

Create a workspace and its first active owner membership in one server-side transaction.
The workspace insert policy requires owner_id to equal the verified transaction actor. The
membership insert policy permits the matching actor to create exactly their own active
owner membership only when the workspace row confirms them as its owner. Subsequent
membership changes require an active owner or administrator.

## Evidence and audit invariants

- Evidence storage bytes remain in a private object store; this schema stores only a
  manifest and opaque storage key.
- SHA-256, byte length and storage key are pinned to manifest columns.
- An evidence metadata update must preserve all manifest fields and append exactly one
  custody event while incrementing the record version exactly once.
- Research record create/update operations insert their audit event in the same PostgreSQL
  transaction; an audit insert failure rolls back the research mutation. Evidence
  manifest/custody adapters must follow the same atomicity rule.
- Audit events cannot be updated, deleted or truncated by ordinary database operations; the
  trigger rejects mutations.
- Database superusers and schema owners remain privileged operators. Use separate
  credentials, controlled break-glass procedures and external backup/audit controls.

## Not yet implemented

This migration does not provision PostgreSQL, connect an identity provider, configure
private object storage, supply malware scanning, or expose HTTP routes. The
application-facing PostgreSQL research adapter is implemented separately in
`platform/data/postgres-adapter.mjs`. It accepts a node-postgres-compatible pool and
requires the host application to inject and securely configure that driver. No real uploads
or analyst records should be entered until those components are connected and tested. It
also does not claim to provide tamper-proof logs against database superusers.

Before production use, complete live PostgreSQL integration tests for two-tenant isolation,
role matrices, concurrent optimistic updates, rollback behavior, audit atomicity and
failure rollback, connection-pool context reset, and evidence custody append races. Adapter
contract tests alone do not prove database behavior. Validate backups/restores and storage
encryption operationally.


## Identity, account-linking and workspace-invitation migrations

Apply migrations in strict order:

- `004_identity_sessions.sql`: internal CASEFILE users, provider-subject mappings and
  encrypted application sessions.
- `005_explicit_identity_linking.sql`: time-limited dual-proof identity-link attempts and
  append-only identity-link events.
- `006_workspace_invitations.sql`: role-limited workspace invitations, temporary invitation
  sessions, token exchange, verified-email acceptance and bounded expiry cleanup.

Migration 006 creates `casefile_workspace_invitations` with RLS restricted to active
workspace owners and administrators. It stores only a SHA-256 hash of the invitation token.
`casefile_workspace_invitation_sessions` stores only a hash of the ten-minute HttpOnly
browser capability. The raw invitation URL token and cookie token are never stored.

The four invitation SECURITY DEFINER functions must be owned by the schema/migration owner
and use their fixed `search_path`:

- `casefile_exchange_workspace_invitation(text, text, uuid, timestamptz, timestamptz)`:
  validates a pending invitation token and creates a short-lived hashed browser session.
- `casefile_preview_workspace_invitation(text)`: exposes only the pending invitation
  details to a holder of that short-lived session.
- `casefile_accept_workspace_invitation(text, uuid, text, uuid, uuid, text)`: verifies the
  trusted actor context and invited verified email, locks the invitation/session, inserts
  the requested non-owner membership, consumes the session, accepts the invitation, and
  writes the workspace audit event atomically.
- `casefile_prune_workspace_invitations(timestamptz, integer)`: expires pending invitations
  and removes expired/old consumed invitation sessions in bounded batches.

The private runtime role requires:

- SELECT, INSERT and UPDATE on `casefile_workspace_invitations` (subject to
  owner/administrator RLS).
- EXECUTE on the four functions above.

Do not grant the runtime role table ownership or BYPASSRLS. Do not expose either invitation
table through PostgREST or browser credentials. The acceptance function is the only route
that creates an invited user's membership; a successful login or a matching email address
alone never grants access.

PostgreSQL integration tests must run after migrations 001 through 006 and the
tenant-isolation role/grant setup. They verify token exchange, preview, exact
verified-email binding, single acceptance, session consumption, audit creation and replay
rejection.

## AI investigation findings migration

- `007_ai_investigation_findings.sql`: stores evidence-manifest-validated AI findings
  in a workspace-scoped table. Findings are immutable and remain
  `human-review-required`; analyst decisions belong in the separate review workflow.
- Row-level security checks the transaction-local verified actor and active workspace
  membership. Insert permission is limited to owner, administrator, investigator and
  editor roles. Workspace members may read findings.
- The server adapter inserts the finding and its append-only workspace audit event in
  one transaction. If audit insertion fails, the finding insert rolls back.
- Grant the private runtime role `SELECT, INSERT` on
  `casefile_ai_investigation_findings`. Do not grant UPDATE, DELETE, ownership or
  BYPASSRLS. Existing audit-event grants remain `SELECT, INSERT` only.


## AI investigation persistence and analyst review

Apply migrations 007 and 008 after migration 006. Migration 007 stores immutable,
evidence-grounded AI findings. Migration 008 stores append-only analyst decisions
(`accept`, `amend`, or `dismiss`) in a separate ledger. An amendment never
rewrites the model-generated finding; it records an analyst-authored amended
projection and rationale. The review table uses forced RLS and a composite
foreign key that binds each review to the exact finding, workspace and
investigation. Ordinary runtime roles must receive only SELECT and INSERT on
both AI tables; no UPDATE, DELETE, TRUNCATE, ownership or BYPASSRLS privileges.

The authenticated application enables AI investigation only when all of the
following server-side environment values are configured together:
`CASEFILE_AI_RUNTIME`, `CASEFILE_AI_RUNTIME_URL`, `CASEFILE_AI_MODEL`,
`CASEFILE_AI_RUNTIME_TOKEN`, `CASEFILE_AI_EVALUATOR_URL`,
`CASEFILE_AI_EVALUATOR_TOKEN`, and `CASEFILE_AI_EVALUATOR_ID`.
The generation runtime and evaluator are separate services. The evaluator
endpoint must be an operator-managed HTTPS service; its identity is pinned by
the server configuration, not accepted from evaluator response data. Missing,
partial, malformed or unavailable evaluator configuration fails closed. Model
availability alone is not safety approval.

The workbench exposes workspace-scoped AI findings and append-only analyst
accept/amend/dismiss decisions. These decisions do not publish findings or
promote an unverified claim to established fact. Production deployment still
requires the operator to provision and validate the trusted evaluator service,
model endpoint, credentials, database grants, network egress policy and actual
PostgreSQL role-isolation tests.


## Editorial publication migration

Apply `009_editorial_publication.sql` after migrations 001–008. It creates
workspace-scoped private story drafts, reviewer assignments, append-only
verification/legal/editorial decisions, correction history and a publication
outbox. Draft content and private notes remain in the private editorial tables.

The authenticated private runtime exposes workspace-scoped routes for draft
creation, draft updates, submission for review, reviewer assignment, review
decisions, approval and publication. Journalists can request publication;
reviewers can submit decisions only for assigned review kinds; editors can
approve and release. The author cannot approve their own story. Approval
requires the latest decision for each of verification, legal and editorial
review to be approved.

A publish transition writes only the separate, allowlisted
`publication_payload` into `casefile_editorial_publication_outbox`. The
private draft body, private notes, source registers and review rationales are
not copied to the outbox. Story state transitions, reviewer assignments,
review decisions and corrections append workspace audit events. Review and
correction history is immutable. Published story content is not edited in
place; it requires a correction/revision workflow.

Grant the private runtime role the minimum required permissions after applying
the migration:

- `casefile_editorial_stories`: SELECT, INSERT, UPDATE.
- `casefile_editorial_review_assignments`: SELECT, INSERT.
- `casefile_editorial_reviews`: SELECT, INSERT.
- `casefile_editorial_publication_outbox`: SELECT, INSERT, UPDATE for the
  private publisher worker.
- `casefile_editorial_corrections`: SELECT, INSERT.
- `casefile_audit_events`: retain SELECT, INSERT only.

Do not expose these tables through anonymous access, public PostgREST, or the
static archive. The outbox schema is consumed by
`platform/auth/editorial-publication-worker.mjs`. The worker claims records with
`FOR UPDATE SKIP LOCKED`, writes the allowlisted story snapshot to
`archive/src/data/editorial/generated/`, and records success or retryable
failure.

The worker requires a separately deployed runner and an editor-scoped
`CASEFILE_PUBLICATION_WORKER_ACTOR_ID`, a fine-grained
`CASEFILE_PUBLICATION_GITHUB_TOKEN` with contents-write access limited to this
repository, `CASEFILE_PUBLICATION_REPOSITORY`, and
`CASEFILE_PUBLICATION_BRANCH`. The generated story registry in the public
archive loads those snapshots at build time.

The runner script is available as `npm run publish:worker`, but the separate
worker process is not deployed or scheduled yet. Production secrets, rollback
operations, and live end-to-end deployment must be configured and verified
before enabling real publication. Do not describe publication as operational
until the worker is deployed and tested against the live Pages target.
