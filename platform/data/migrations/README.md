# PostgreSQL private persistence migration

This migration defines the first durable relational boundary for the private Obsidian Record workbench. It is a **deployment foundation**, not a connected or provisioned database.

## Scope

- Individual and team workspace records, plus role-bearing memberships.
- Tenant-scoped research records with optimistic revision columns.
- Private Evidence Vault manifests, with immutable artifact identity and custody-event append rules.
- Workspace-scoped append-only audit events.
- PostgreSQL row-level security (RLS) policies for all five tables.
- Server-set actor context and active-membership checks.
- Database guards preventing silent workspace ownership transfer, owner-membership demotion, and
membership identity changes. The membership trigger uses a narrowly scoped `SECURITY DEFINER`
function with a fixed `search_path` so it can verify workspace ownership despite row-level security.

PostgreSQL 15 or later is required. Apply this migration to a dedicated private database only. Never point the public Astro archive or static-site build at this database.

## Deployment prerequisites

1. Provision a private PostgreSQL database with encrypted connections, encrypted storage, backups and tested restore procedures.
2. Create a dedicated non-owner application role. It must not be a superuser, table owner, or have BYPASSRLS.
3. Apply the migration using a separate schema-owner/migration identity.
4. Grant the application role only the required privileges. Example role setup (adapt login and secret management to the hosting provider):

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

The runtime role has no table deletion or audit mutation privileges. Do not grant ownership, BYPASSRLS, or direct database access to browser clients.

## Request transaction boundary

The server must verify the identity-provider session, load the current active workspace membership, authorize the requested action, then begin a database transaction. Set the verified actor as a transaction-local value before any tenant query:

```sql
BEGIN;
SET LOCAL casefile.actor_id = 'verified-user-uuid';
-- Parameterized, workspace-scoped statements only.
COMMIT;
```

The API must never copy an actor ID, role, or workspace membership from an untrusted browser payload. Clear context automatically at transaction end by using SET LOCAL; never use session-wide SET on pooled connections.

RLS checks active membership against the target row's workspace. Helper
functions use SECURITY DEFINER with a fixed search_path and must be owned
by the migration/schema owner. They expose only boolean authorization checks.
The membership table is intentionally not FORCE ROW LEVEL SECURITY, allowing
the narrowly scoped helper to inspect membership without recursive RLS
evaluation. The application role must not own the table.

**RLS is defense in depth, not a substitute for parameterized SQL or safe server code.** A SQL injection running with the application role could alter transaction-local settings. Prevent injection, keep credentials server-only, and test tenant isolation with the actual production role.

## Workspace creation

Create a workspace and its first active owner membership in one server-side transaction. The workspace insert policy requires owner_id to equal the verified transaction actor. The membership insert policy permits the matching actor to create exactly their own active owner membership only when the workspace row confirms them as its owner. Subsequent membership changes require an active owner or administrator.

## Evidence and audit invariants

- Evidence storage bytes remain in a private object store; this schema stores only a manifest and opaque storage key.
- SHA-256, byte length and storage key are pinned to manifest columns.
- An evidence metadata update must preserve all manifest fields and append exactly one custody event while incrementing the record version exactly once.
- Research record create/update operations insert their audit event in the same PostgreSQL transaction; an audit insert failure rolls back the research mutation. Evidence manifest/custody adapters must follow the same atomicity rule.
- Audit events cannot be updated, deleted or truncated by ordinary database operations; the trigger rejects mutations.
- Database superusers and schema owners remain privileged operators. Use separate credentials, controlled break-glass procedures and external backup/audit controls.

## Not yet implemented

This migration does not provision PostgreSQL, connect an identity provider, configure private object storage, supply malware scanning, or expose HTTP routes. The application-facing PostgreSQL research adapter is implemented separately in
`platform/data/postgres-adapter.mjs`. It accepts a node-postgres-compatible pool and requires the
host application to inject and securely configure that driver. No real uploads or analyst records
should be entered until those components are connected and tested. It also does not claim to provide
tamper-proof logs against database superusers.

Before production use, complete live PostgreSQL integration tests for two-tenant isolation, role matrices, concurrent optimistic updates, rollback behavior, audit atomicity and failure rollback, connection-pool context reset, and evidence custody append races. Adapter contract tests alone do not prove database behavior. Validate backups/restores and storage encryption operationally.
