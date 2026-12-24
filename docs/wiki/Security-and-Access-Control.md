# Security and access control

CASEFILE handles potentially sensitive investigative material. Security controls must be enforced server-side and tested against hostile as well as expected behavior.

## Tenant isolation

The PostgreSQL persistence foundation uses workspace-scoped records and row-level security (RLS). Runtime access is intended to use a non-owner, non-superuser, non-BYPASSRLS database role.

The repository adapter establishes transaction-local actor context after beginning a transaction. It uses parameterized SQL, workspace and investigation predicates, optimistic revision checks and bounded keyset pagination.

The migration includes guards against unauthorized workspace-owner creation, owner membership mutation and broad ownership transfer. The PostgreSQL 17 integration suite exercises cross-tenant isolation and role-specific permissions.

## Authorization principles

- Authenticate the actor before constructing trusted request context.
- Resolve active workspace membership on the server.
- Apply role and resource permissions on every request.
- Never trust a client-supplied actor ID or workspace ID as proof of authority.
- Use least privilege and deny by default.
- Keep ownership transfer in a dedicated, audited workflow.
- Treat authorization failures as security events without leaking sensitive record details.

## Evidence security

Evidence capture requires explicit permission, content-type validation, bounded size, malware scanning and integrity checks. Storage must be private; opaque object keys are not authorization controls.

## Secrets and credentials

- Do not commit secrets, tokens, private keys or production connection strings.
- Use managed secret storage in deployment environments.
- Scope credentials narrowly and rotate them after suspected exposure.
- Prefer OIDC and short-lived credentials for CI publishing where supported.
- Redact credentials and sensitive payloads from logs and diagnostics.

## Audit requirements

Consequential research, access, evidence and publication operations should produce durable audit events. If a required audit write fails, the operation must fail safely rather than silently proceed without its audit record.

## Threat-model checklist

Review cross-tenant access, privilege escalation, stale sessions, IDOR, unsafe exports, malicious uploads, parser abuse, SSRF, unbounded collection, secret leakage, dependency compromise, workflow permissions and audit tampering.

Security controls must not be weakened merely to make a build pass.
