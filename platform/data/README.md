# Private research data layer

This directory defines provider-neutral record contracts and the application-facing repository boundary for CASEFILE's professional workbench.

## Record types

- **Investigation** — case identity and lifecycle.
- **Source** — provenance register entry, including source kind, URL and access/publication dates.
- **Claim** — a proposition with an explicit assessment label.
- **Evidence** — a source excerpt or description linked to a claim as supporting, contradicting or contextual.
- **Chronology event** — a dated event with optional source and claim references.
- **Entity** — a canonical entity name, type and aliases for relationship work.
- **Task** — an assigned research or editorial action with status and related record IDs.

All records carry an opaque ID, workspace ID, investigation ID, actor attribution, timestamps and a positive revision. The initial model intentionally avoids a database vendor, generated IDs, implicit public visibility, and arbitrary metadata blobs.

## Trust and isolation

The repository requires a trusted request context produced by the server request-context boundary. It evaluates the shared workspace role policy for each operation. The context must never be assembled from browser-provided role or membership data.

Every adapter operation receives both `workspaceId` and `investigationId`. A production adapter MUST include both in database predicates and MUST be backed by database row-level security or an equivalent tenant isolation control. The wrapper checks returned record scope as defence in depth; it cannot make an incorrectly scoped database query safe by itself.

## Concurrency and integrity

Updates require an `expectedRevision`. The adapter must perform an atomic compare-and-swap update and increment the revision by exactly one. A conflict should be surfaced to the caller (for example, as a `REVISION_CONFLICT`) rather than silently overwriting another investigator's work.

The wrapper prevents updates to record identity, tenant, investigation, creator, timestamps and revision fields. It validates returned records and rejects cross-workspace or cross-investigation responses.

Evidence records must reference an existing claim and source in the same workspace and investigation. Chronology events validate every supplied source and claim reference. These checks run before create and update operations reach the storage adapter.

A failed lookup is reported as an invalid reference without exposing the contents of another workspace. Production adapters must still enforce the same scope in their database queries and constraints. Application checks are not a substitute for transactional database integrity.

Task `relatedRecordIds` remain untyped references in this contract and are not resolved by the repository. A future typed relationship contract should define allowed target types and lifecycle semantics before those links are treated as authoritative.

## PostgreSQL deployment foundation

A first PostgreSQL 15+ migration now lives in
[`migrations/001_private_persistence.sql`](./migrations/001_private_persistence.sql).
It defines workspace and membership tables, tenant-scoped research records,
private evidence manifests, append-only audit events, RLS policies, and
database guards for immutable evidence manifests.

Deployment prerequisites, dedicated runtime-role grants, transaction-local
actor context, and known limitations are documented in
[`migrations/README.md`](./migrations/README.md).

The migration is not automatically applied and does not connect a live database. The first concrete adapter is `postgres-adapter.mjs`. It accepts a node-postgres-compatible pool through dependency injection.
Every operation is scoped by workspace and investigation, installs a transaction-local actor ID, and uses parameterized SQL.
It also implements atomic revision checks, keyset pagination, and same-transaction audit inserts for repository create/update calls. The driver and connection pool remain host-application responsibilities.

## PostgreSQL adapter integration

Import `createPostgresResearchAdapter` from `postgres-adapter.mjs` and pass a server-side `pg.Pool` instance. The adapter deliberately does not import `pg`, so applications that do not use PostgreSQL do not acquire a database dependency. Pass the adapter to `createResearchRepository({ adapter })`.

The pool must connect with a dedicated runtime role that is neither a table owner nor `BYPASSRLS`.
Grant only the table privileges and helper-function execution documented in `migrations/README.md`.
The adapter starts one transaction per operation and calls
`set_config('casefile.actor_id', actorId, true)` after `BEGIN`.
It commits or rolls back before releasing the connection. Do not set actor identity at session scope.
Workspace and actor IDs must be UUIDs, matching the persistence schema.

`postgres-adapter.test.mjs` exercises parameterization, tenant predicates, transaction-local actor setup,
rollback, pagination, optimistic concurrency and error mapping with a deterministic pool double.
It does not replace live PostgreSQL integration tests. Production rollout remains blocked on running
the migration and two-tenant tests against the actual non-owner runtime role, including connection-pool
reuse and RLS denial cases.

## Deliberate limits

These contracts are not a database, encryption layer, source authenticity verifier, evidence truth engine, or publication validator. They do not store attachments. A production storage adapter still needs private object storage, malware scanning, retention and deletion policy, backups, restore tests, and audit integration.

Evidence assessment is an explicit human/research state, not a score computed by software. A record's existence does not make it verified or publishable.
