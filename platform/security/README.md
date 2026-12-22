# Workspace authorization policy

This directory contains the first provider-neutral authorization policy for CASEFILE.

## Critical trust requirements

- The actor must come from a server-verified session. Never trust a user ID, role, workspace ID, or membership supplied by browser state.
- Load the membership from the trusted database on each request, scoped by both the authenticated user ID and requested workspace ID.
- Include the workspace ID in every database query for tenant-owned records. Do not fetch a record globally and rely only on a later UI check.
- Apply the policy on the server before every read, write, export, invitation, review, or publication operation.
- Enforce equivalent isolation in database row-level security and private object-storage policies.
- Fail closed when identity, membership, role, action, or resource tenancy is missing or ambiguous.
- Record denied access and sensitive membership, review, export, and publication actions in a trusted append-only audit service. Do not log credentials or raw invitation tokens.

## Policy module

`authorization.mjs` is a dependency-free policy primitive. It is not an authentication provider, session verifier, API middleware, database adapter, or substitute for row-level security. Its inputs are trusted server-side values only.

The six roles and their action matrix follow the shared membership contract. Editorial review decisions are reserved for the reviewer role; investigators, editors, administrators, and owners cannot approve reviews through this policy. Publication release is a separate owner-only permission and must additionally require a successful canonical validation result and an approved review record in the eventual service. Ownership cannot be granted through an ordinary invitation; ownership transfer requires a separate explicit workflow. Role changes and revocations must use the contextual policy functions, which protect owner memberships, prevent administrator peer escalation, and deny self-service role changes or self-revocation.

## Tests

Run from the repository root:

```sh
node --test platform/security/*.test.mjs
```

Tests cover unauthenticated requests, inactive memberships, cross-user and cross-workspace access, unknown roles/actions, role-specific capabilities, role escalation, and append-only audit policy.

## Server request context boundary

`request-context.mjs` composes the policy with two server-owned adapters:
- `verifySession(request)` verifies the identity provider's session and returns only a trusted user ID.
- `loadMembership({ userId, workspaceId })` loads the current membership using both identifiers in the database query.

The resulting context is available only after both steps and the role policy succeed. Browser-supplied user IDs, roles, and membership objects are ignored. Session verification failures return an unauthenticated response; membership-store failures return a service-unavailable response rather than falling through to access.

This is an integration seam, not a complete API server. A production host must still implement secure cookie/session handling, CSRF protections where applicable, rate limits, database row-level security, private object-storage policies, request validation, and trusted append-only audit writes. Do not expose this module or its adapters as a browser bundle.
