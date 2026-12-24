# Roadmap and known limitations

This page separates implemented foundations from the work required to operate CASEFILE as a complete production platform.

## Implemented foundations

- Shared research data contracts and validation package foundations.
- Curated public cyber-intelligence collection workflows and diagnostics.
- Dossier integrity reporting and private draft compilation.
- Workspace authorization and PostgreSQL row-level security migration foundations.
- PostgreSQL repository adapter with transaction-local actor context and optimistic concurrency.
- PostgreSQL 17 tenant-isolation integration tests, including administrator, reviewer and owner regression cases.
- Evidence-vault metadata contract and provider-neutral service core.
- AI policy evaluation and runtime adapter foundations.
- Public archive design and publication controls.

## Important gaps before production

1. **Identity** — production authentication, session verification and trusted membership resolution.
2. **Durable audit** — a production audit service with atomic integration into consequential operations.
3. **Evidence storage** — deployed private object storage, scanner provider, key management, backups and retention enforcement.
4. **Application API** — secured API routes connecting the workbench to the repository and evidence services.
5. **Operational deployment** — environment configuration, observability, incident response, recovery and service-level objectives.
6. **Performance assurance** — large-scale benchmarks, memory/storage stress tests and CI budgets.
7. **Editorial workflow** — durable review inbox, approvals, correction workflow and public release governance.

## Collection limitations

External feeds can fail, redirect, rate-limit or change format. A configured collector is not proof of successful current retrieval. Verify fresh workflow runs and artifacts before reporting source health.

## AI limitations

The AI gateway cannot enforce policies on traffic that bypasses it. Model adapters and runtime inventory do not certify model behavior or licensing.

## Security limitations

A schema, UI state or client-side check is not an authorization boundary. Production security depends on trusted identity, server-side enforcement, correct database roles, protected storage, durable audit and operational controls.

## Prioritization rule

Prioritize correctness, traceability, privacy, tenant isolation and recoverability before adding breadth. Faster collection must not reduce evidence reliability; faster correlation must not weaken investigative relationships.
