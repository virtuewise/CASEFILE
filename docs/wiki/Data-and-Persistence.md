# Data and persistence

## Current foundation

CASEFILE includes:

- Shared JSON Schema contracts in `packages/contracts`.
- A validator package in `packages/validator`.
- PostgreSQL migration foundations under `platform/data/migrations`.
- A PostgreSQL repository adapter in `platform/data/postgres-adapter.mjs`.
- A tenant-isolation integration suite executed against PostgreSQL 17 in CI.

## Repository adapter behavior

The adapter is provider-neutral at its boundary and accepts a node-postgres-compatible pool. It does not bundle or provision a PostgreSQL driver or database.

Operations require validated workspace and actor UUIDs. Each operation runs in a transaction, establishes transaction-local actor context, commits or rolls back, and releases the client. Queries are parameterized and scoped to workspace and investigation. Updates use optimistic revision checks. Listing uses keyset pagination.

Database errors are mapped to safe domain errors. A failed rollback causes the connection to be discarded rather than returned to the pool as healthy.

## Migration and runtime requirements

- Apply migrations using a controlled deployment process.
- Run the application with a restricted database role.
- Do not run application traffic as a table owner, superuser or BYPASSRLS role.
- Validate migration behavior against the supported PostgreSQL version.
- Back up and test restoration before production data migrations.
- Monitor connection pool health, transaction duration, deadlocks and query latency.

## Not yet implied

The existence of the adapter and migrations does not mean a live production database has been provisioned or connected. Production credentials, driver packaging, identity provider, deployment configuration, backup policy and operational monitoring must be implemented and verified separately.

## Data integrity expectations

No dropped records, silent validation downgrades or untraceable destructive updates. Use explicit schema versions, revision checks, transactional boundaries, audit records and regression tests.
