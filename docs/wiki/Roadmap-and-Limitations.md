# Roadmap and known limitations

This page separates implemented foundations from the work required to operate CASEFILE as a complete production platform.

## Implemented foundations

- Shared research data contracts and validation package foundations.
- Curated public cyber-intelligence collection workflows, diagnostics and scheduled handoff endpoint (`POST /internal/collections/ingest`).
- Dossier integrity reporting and private draft compilation.
- Workspace authorization and PostgreSQL row-level security migration foundations (migrations 001–008).
- PostgreSQL repository adapter with transaction-local actor context and optimistic concurrency.
- PostgreSQL 17 tenant-isolation integration tests, including administrator, reviewer, owner, invitation and AI review regression cases.
- Private Auth0 identity runtime with PostgreSQL-backed encrypted sessions, explicit dual-proof account linking and role-limited workspace invitations.
- Authenticated workspace APIs for investigations, persisted intelligence inbox review decisions and evidence-grounded AI findings with append-only analyst review ledgers.
- Interactive Obsidian Record workbench shell with live investigation list, intelligence inbox, AI review panel and session-only visual caseboard.
- Public crime-watch archive, breach-check safety guide and private workspace entry page.
- Shared-fixture polyglot engine foundations in Rust, Go and Python.
- Evidence-vault metadata contract and provider-neutral service core.
- AI policy evaluation, safety gateway and runtime adapter foundations.

## Important gaps before production

1. **Core research record APIs and UI** — `source`, `claim`, `evidence`, `chronology_event`, `entity` and `task` are implemented in `platform/data/`, but only `investigation` is currently exposed over HTTP and in the workbench UI.
2. **Durable caseboard and workspace audit feed** — persist caseboard cards/links through the private API and connect the workbench audit trail, team access, tasks and editorial review views to live endpoints.
3. **Evidence storage** — deployed private object storage, scanner provider, key management, backups and retention enforcement.
4. **Operational deployment** — provisioned hosting, Auth0 tenant, PostgreSQL instance, AI runtime/evaluator services, lockfile pinning for `platform/auth/`, observability, incident response, recovery and service-level objectives.
5. **Feed reliability and diagnostics** — resolve `acsc-alerts` collection failures and verify `the-record` (HTTP 200 with 0 items collected).
6. **Performance assurance** — large-scale benchmarks, memory/storage stress tests and CI budgets.
7. **Editorial release workflow** — durable review approvals, correction workflow, publication handoff execution and ChatGPT OIDC approval (pending external provider eligibility).

## Collection limitations

External feeds can fail, redirect, rate-limit or change format. A configured collector is not proof of successful current retrieval. Verify fresh workflow runs and artifacts before reporting source health.

## AI limitations

The AI gateway cannot enforce policies on traffic that bypasses it. Model adapters and runtime inventory do not certify model behavior or licensing.

## Security limitations

A schema, UI state or client-side check is not an authorization boundary. Production security depends on trusted identity, server-side enforcement, correct database roles, protected storage, durable audit and operational controls.

## Prioritization rule

Prioritize correctness, traceability, privacy, tenant isolation and recoverability before adding breadth. Faster collection must not reduce evidence reliability; faster correlation must not weaken investigative relationships.
