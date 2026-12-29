# CASEFILE private identity runtime

This is the server-only identity entry point for the Obsidian Record workbench. It must be
deployed to a private Node.js runtime with a private PostgreSQL database. It must never be
bundled into Astro or GitHub Pages.

## Identity and access boundary

Auth0 verifies the external identity. CASEFILE maps the verified provider subject to an
internal UUID, then independently loads active membership for the requested workspace.
Email is profile metadata only; it is never a membership key and matching email addresses
never merge identities. Explicit account linking requires a fresh authentication to the
secondary provider, logout of that session, then fresh authentication to the original
primary account before confirmation. CASEFILE links only the internal identity mapping; it
does not merge Auth0 user profiles. The secondary account must have exactly one identity
and no workspace membership or ownership. Existing workspace data is never merged. All
secondary sessions are revoked and an append-only identity-link event is recorded.

A successful login provisions or resolves exactly one internal CASEFILE user from the Auth0
provider subject (`provider + subject`) under a transaction lock. Email is stored only as
profile metadata and is never used to find or merge users. A new identity receives no
workspace membership. The account entry screen offers sign-in and registration; the user
can explicitly create a private workspace, which atomically creates that user's owner
membership, or accept an invitation from an authorized existing workspace. This runtime
never silently creates memberships or grants access to existing investigations.

## Runtime dependencies

Dependencies are pinned to exact published stable releases:

- `@auth0/auth0-express` 1.0.1 — official Auth0 Express web SDK.
- `express` 5.3.0 — active Express major release.
- `express-rate-limit` 8.7.6 — route rate limiting.
- `pg` 8.23.1 — PostgreSQL driver.

Install and run from this directory:

```sh
npm install
npm test
npm start
```

## Required environment

Set these values in the private runtime secret manager. Never commit them or paste them
into source control.

- `APP_BASE_URL`: HTTPS origin of the private workbench, no path.
- `AUTH0_DOMAIN`: Auth0 tenant hostname, without scheme or path.
- `AUTH0_CLIENT_ID`: Regular Web Application client ID.
- `AUTH0_CLIENT_SECRET`: Regular Web Application client secret.
- `AUTH0_SESSION_SECRET`: at least 64 characters of cryptographically random secret
  material used by the Auth0 SDK.
- `CASEFILE_SESSION_ENCRYPTION_KEY`: base64 encoding of exactly 32 random bytes, used for
  AES-256-GCM encryption of database session payloads.
- `DATABASE_URL`: private PostgreSQL connection string.
- `AUTH0_ENABLED_CONNECTIONS`: comma-separated, explicitly enabled Auth0 connection
  identifiers, for example:
  `github,google-oauth2,facebook,Username-Password-Authentication`.
- `PGSSL=require`: mandatory outside localhost; TLS certificate validation remains enabled.
- `PORT`: optional listening port, defaults to 3000.
- Optional collection handoff: `CASEFILE_COLLECTION_INGESTION_SECRET` (at least 64 characters)
  and `CASEFILE_COLLECTION_ACTOR_ID` (an existing internal automation-user UUID). Set both
  together; the route remains unavailable unless both are configured.

The Auth0 session encryption secret and CASEFILE database encryption key must be
independently generated and rotated. Do not reuse the same key material. Rotating the
CASEFILE database key currently invalidates all persisted sessions; revoke the session
table as part of the rotation window.

Generate a 32-byte database encryption key with:

```sh
openssl rand -base64 32
```

Generate the Auth0 session secret with:

```sh
openssl rand -hex 64
```

## Authorized collection ingestion

The collector's raw snapshot is not published as public data and is not automatically
assigned to an arbitrary user's workspace. A trusted private worker can ingest a validated
snapshot into an explicitly selected investigation:

```sh
CASEFILE_COLLECTION_ACTOR_ID="<internal-user-uuid>" \
DATABASE_URL="<private-postgres-url>" PGSSL=require \
node platform/auth/ingest-collection.mjs \
  --snapshot="/secure/path/collection.json" \
  --workspace-id="<authorized-workspace-uuid>" \
  --investigation-id="<investigation-id>"
```

The actor must already have an active membership in the target workspace with a role
permitted to ingest intelligence (owner, administrator or reviewer). The worker validates
the snapshot, resolves membership from PostgreSQL under transaction-local actor context,
and uses the same trusted intelligence repository as the authenticated API. It cannot
create a workspace or membership. The target workspace and investigation are explicit
runtime inputs, not hardcoded dossier identifiers.

This command is a server-side worker entry point, not an HTTP route. Run it only inside a
trusted private environment with restricted database credentials. Use a dedicated
automation account rather than a personal analyst identity for unattended collection.

### Automatic GitHub Actions handoff

The scheduled collection workflow can hand its validated snapshot to the private runtime
without exposing PostgreSQL credentials to GitHub-hosted runners. Configure:

- Runtime secret: `CASEFILE_COLLECTION_INGESTION_SECRET`, generated independently with
  `openssl rand -hex 64`.
- Runtime secret/config: `CASEFILE_COLLECTION_ACTOR_ID`, an existing dedicated internal
  automation user with active owner, administrator or reviewer membership in the target
  workspace.
- GitHub Actions repository secret: `CASEFILE_COLLECTION_INGESTION_SECRET`, identical to
  the runtime secret.
- GitHub Actions repository variables: `CASEFILE_PRIVATE_RUNTIME_URL` (HTTPS origin),
  `CASEFILE_COLLECTION_WORKSPACE_ID` and `CASEFILE_COLLECTION_INVESTIGATION_ID`.

The workflow sends the snapshot to `POST /internal/collections/ingest`. The runtime
checks the bearer secret in constant time and independently reloads the worker's active
workspace membership before ingestion. Requests are rate-limited, size-bounded and
schema-validated. The database connection string never leaves the private runtime.

Until the GitHub variables and secret are configured, the workflow deliberately skips
private ingestion and retains its existing time-limited review artifact. If configured
handoff fails, the collection workflow reports failure; it does not mark the snapshot as
successfully ingested. The current workflow configuration selects one workspace and
investigation explicitly; these identifiers are configuration, not hardcoded dossier IDs.

## Auth0 application configuration

Create a Regular Web Application. Register exact callback and logout URLs:

- Allowed Callback URL: `https://YOUR_PRIVATE_HOST/auth/callback`
- Allowed Logout URL: `https://YOUR_PRIVATE_HOST/account?notice=signed-out`

Enable only the intended social and database connections. For username login, enable
username on the Auth0 database connection. Its hosted registration requires an email
address for verification and recovery.

The UI never handles passwords directly. Email/password and username/password credentials
are entered only on Auth0 hosted authentication pages. For database connection identities,
CASEFILE refuses to establish its internal session until the Auth0 email claim is verified.
Password recovery is also completed there. Verification and recovery email templates,
delivery provider and anti-abuse settings must be configured and tested in the Auth0 tenant
before production.

ChatGPT remains unavailable in this runtime. CASEFILE has prepared an
application/eligibility brief in `OPENAI_CHATGPT_SIGNIN_APPLICATION.md`. The hosted website
identity flow currently requires OpenAI approval and a provisioned OAuth client; it must
not be routed through an Auth0 social connection. The separate open-source ChatGPT-plan
flow is not interchangeable with hosted website identity-only sign-in.

## Stateful session security

The Auth0 SDK is configured with a stateful PostgreSQL session adapter, its built-in
authorization callback and back-channel logout routes, and an atomic session-update method
that prevents a rolling write from resurrecting a concurrently logged-out session. The
browser cookie contains an encrypted session reference; session contents and OAuth tokens
are AES-256-GCM encrypted before PostgreSQL storage. The database stores an HMAC of the
session identifier, not the raw identifier.

Sessions have a three-day absolute lifetime and a twelve-hour inactivity window. Logout
delegates to the Auth0 SDK, which clears the application session and performs its supported
refresh-token revocation behavior. Back-channel logout removes sessions by verified
provider `sid` and/or subject.

The identity, session, account-link and invitation tables are server-only. Grant the
private runtime role only these privileges:

- `casefile_users`: SELECT, INSERT and UPDATE (UPDATE is used only to disable a secondary
  account after explicit linking).
- `casefile_user_identities`: SELECT, INSERT and UPDATE.
- `casefile_auth_sessions`: SELECT, INSERT, UPDATE and DELETE.
- `casefile_identity_link_attempts`: SELECT, INSERT and UPDATE.
- `casefile_identity_link_events`: INSERT only.
- `casefile_workspace_invitations`: SELECT, INSERT and UPDATE.
- `casefile_workspace_memberships`: SELECT and INSERT for explicit owner membership.
- `casefile_workspaces`: SELECT and INSERT for explicit individual-workspace creation.
- `casefile_research_records`: SELECT, INSERT and UPDATE (subject to RLS).
- `casefile_intelligence_reviews`: SELECT, INSERT and UPDATE (subject to RLS).
- `casefile_ai_investigation_findings`: SELECT and INSERT only (immutable trigger enforced).
- `casefile_ai_investigation_reviews`: SELECT and INSERT only (append-only trigger enforced).
- `casefile_audit_events`: SELECT and INSERT only (append-only trigger enforced).
- EXECUTE on `casefile_has_workspace_access(uuid, text[])`,
  `casefile_is_workspace_owner(uuid)` and `casefile_identity_link_has_workspace_data(uuid,
  uuid)`, `casefile_exchange_workspace_invitation(text, text, uuid, timestamptz,
  timestamptz)`, `casefile_preview_workspace_invitation(text)`,
  `casefile_accept_workspace_invitation(text, uuid, text, uuid, uuid, text)`, and
  `casefile_prune_workspace_invitations(timestamptz, integer)`. The identity-link helper
  verifies the trusted primary actor context before inspecting secondary workspace
  membership/ownership. Invitation exchange, preview, acceptance and cleanup helpers run
  with definer privileges. They expose only a token-bound invitation preview and an atomic
  verified-email membership acceptance; cleanup is bounded.

Do not expose these tables through PostgREST or any browser-facing database credential.
Migrations 004, 005 and 006 revoke PUBLIC access; deployment must explicitly grant the
dedicated runtime role. Keep the role non-owner and without BYPASSRLS.

## Routes

- `GET /`: serves the private workbench only after the Auth0 session and exact active workspace membership are verified. A missing workspace selection is resolved only when the account has exactly one active membership; multiple memberships require an explicit choice.
- `GET /account?mode=login`: sign-in entry screen.
- `GET /account?mode=signup`: registration entry screen.
- `GET /auth/start/:method`: allowlisted Auth0 connection redirect.
- `GET /auth/callback`: Auth0 authorization-code callback handled by the SDK.
- `POST /auth/logout`: same-origin logout.
- `POST /api/account/links`: begin a second-provider proof ceremony.
- `GET /auth/link/secondary-complete`: record the secondary proof and end that session.
- `POST /api/account/links/:attemptId/confirm`: confirm after fresh primary authentication.
- `POST /api/workspaces/:workspaceId/invitations`: create a role-limited invitation.
- `POST /api/workspaces/:workspaceId/invitations/:invitationId/revoke`: revoke a pending
  invitation.
- `GET /invitations/accept?token=...`: exchange the bearer link for a short-lived HttpOnly
  invitation cookie, then redirect to a clean URL.
- `POST /api/workspace-invitations/accept`: accept after sign-in with the exact invited
  verified email.
- `GET /api/session`: minimal profile claims only; no tokens.
- `GET /api/workspaces`: active memberships for the verified internal user only.
- `POST /api/workspaces`: explicit creation of a private individual workspace, owner
  membership and audit event in one transaction.
- `GET /api/workspaces/:workspaceId`: returns minimal workspace metadata only after the
  server-side membership and `workspace.read` policy succeeds.
- `POST /auth/backchannel-logout`: Auth0 SDK route for verified provider logout events.
- `GET /health`: rate-limited process liveness probe.
- `GET /ready`: rate-limited PostgreSQL readiness probe.
- `POST /internal/collections/ingest`: optional bearer-authenticated GitHub Actions
  handoff; available only when its secret and internal automation actor are configured.

The account UI does not collect or transmit passwords. Login and signup connections are
selected from the server-generated allowlist. Arbitrary connection names and external
redirect URLs are rejected.

## Deployment blockers

This PR adds the runtime code and schema, not an active production deployment. Before
enabling it:

1. Apply migrations 004, 005 and 006 to the private PostgreSQL database.
2. Grant the private runtime role the minimum required database privileges.
3. Create the Auth0 Regular Web Application and configure exact callbacks.
4. Store all secrets in the deployment secret manager.
5. Configure and verify email delivery, email verification, password reset, brute-force
   protection, breached-password detection and MFA policy.
6. Run end-to-end login, registration, logout, session expiry, back-channel logout,
   dual-proof identity linking and multi-instance persistence tests against the real
   tenant.
7. Deploy the private runtime behind HTTPS and keep the public archive isolated.

## Explicit workspace invitations

Only active workspace owners and administrators can create or revoke pending invitations.
Owners may invite administrator, investigator, editor, reviewer or reader roles;
administrators cannot grant administrator or owner roles. Invitations expire after seven
days and cannot grant ownership.

The invited person must sign in to CASEFILE with an Auth0 identity whose `email_verified`
claim is true and whose normalized email exactly matches the invitation. A separate
confirmation POST creates the membership atomically; login alone never creates it. The
invitation is single-acceptance, revocable, and recorded in the workspace audit log. The
raw invitation token is never stored: PostgreSQL stores only its SHA-256 hash. The token is
exchanged for a ten-minute HttpOnly, Secure, SameSite=Lax cookie and removed from the
browser address bar before the acceptance page is shown.

No email-delivery provider is configured yet. Workspace managers receive the invitation
link once and must share it with the intended recipient. Reverse proxy/access logs must
redact the `token` query parameter on `/invitations/accept`; the application sets
`Referrer-Policy: no-referrer` and `Cache-Control: no-store` on invitation pages. Expired
invitation records and temporary invitation sessions are pruned in bounded batches.

Migration 006 adds the private invitation/session tables and four narrowly scoped SECURITY
DEFINER helpers. The preview helper exposes only invitation details to a holder of the
short-lived invitation cookie. The acceptance helper checks the trusted actor context and
verified email, locks the invitation and temporary session, inserts the requested non-owner
membership, consumes the session, marks the invitation accepted, and writes an audit event
in one transaction. The runtime role receives EXECUTE only on these helpers and the minimum
table privileges documented above.

Legacy workspace owners and members must be explicitly mapped to verified internal user
identities; do not migrate membership by email matching.


## Workspace investigation API

- `GET /api/workspaces/:workspaceId/investigations` lists persisted investigations with bounded keyset pagination.
- `POST /api/workspaces/:workspaceId/investigations` creates a draft investigation. The server generates the UUID and reference code, derives actor attribution from the trusted context, and writes through the PostgreSQL research adapter and append-only audit path.
- `GET /api/workspaces/:workspaceId/investigations/:investigationId` retrieves a single investigation scoped to the same workspace.
- `GET /api/workspaces/:workspaceId/investigations/:investigationId/intelligence`
  retrieves a persisted, provenance-preserving inbox for an authorized investigation.
  Optional filters are `status`, `text`, `sourceId` and `topic`.
- `POST /api/workspaces/:workspaceId/investigations/:investigationId/intelligence/decisions`
  records an analyst decision (`accept-as-lead`, `dismiss` or `mark-duplicate`) with
  an expected revision and rationale. The server derives analyst identity and decision
  time; revision conflicts return HTTP 409.

Every route independently resolves the authenticated internal user and current membership for the requested workspace. The repository rechecks the trusted request context and role action. The database adapter predicates by workspace and investigation and runs with transaction-local actor context under RLS.

Creation accepts only a title, optional description and optional reference code. Browser-supplied IDs, roles, workspace IDs and attribution fields are rejected. The create endpoint requires same-origin JSON and is rate-limited.

The workbench renders its investigation register from the list API and creates drafts
through the POST API. No dossier fixture IDs or investigation rows are hardcoded in the UI.
The Intelligence inbox reads persisted workspace collection snapshots and review decisions
through the private API. The scheduled collector can now hand snapshots to the private
runtime when the explicit GitHub repository variables and ingestion secret are configured.
Source, evidence, claim, chronology, entity and task flows follow.

## Container packaging and workbench serving

Build the private runtime image from the repository root:

```sh
docker build -f platform/auth/Dockerfile -t casefile-private-workbench .
```

The image contains the Auth0 runtime, security policy modules, migration SQL for controlled deployment and the workbench static shell. It runs as the unprivileged Node user, exposes port 3000, and has an HTTP liveness probe at `/health`. Deploy it behind an HTTPS reverse proxy with a persistent private PostgreSQL database. Do not publish this image as the public archive.

The root workbench route checks the authenticated Auth0 session, resolves the internal CASEFILE user, lists active memberships and authorizes the exact requested workspace before returning HTML. The static browser bundle receives only minimal profile/workspace metadata through same-origin no-store APIs. A URL workspace identifier is a selector, never an authorization credential.

**Production deployment is still an external operation.** This repository change packages the runtime and connects its workbench route, but it does not create an Auth0 tenant, database, secret store or hosting account. No user-facing authentication is live until those external prerequisites are provisioned and verified.
