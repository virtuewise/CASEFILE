# CASEFILE hybrid platform architecture

**Status:** Accepted direction; implementation is incremental.

## Product surfaces

CASEFILE has two intentionally separate product surfaces:

1. **Public archive — Archival Paper.** A static Astro publication surface for reviewed dossiers, source registers, claim-to-evidence inspection, chronologies, methodology, and correction histories.
2. **Professional workbench — Obsidian Record.** An authenticated application for private individual research and invitation-only team investigations.

The surfaces share versioned data contracts and the existing validator. They do not share a public data store or a browser trust boundary.

## System boundaries

```text
Investigator / Editor
        |
        v
Authenticated Workbench
        |
        v
Application API + authorization checks
        |
        +---- Identity and session provider
        |
        +---- Private workspace database
        |       - workspaces and memberships
        |       - investigations, sources, claims, events
        |       - tasks, reviews, versions
        |       - append-only audit events
        |
        +---- Private object storage
        |
        v
Validated publication handoff
        |
        +---- CASEFILE validator
        +---- Human editorial approval
        +---- immutable publication decision record
        |
        v
Allow-listed public publication feed
        |
        v
Astro static archive + Pagefind public index
```

The public archive must never read from private workbench tables or enumerate private object storage. The publication handoff is an explicit one-way boundary. Unapproved drafts, team records, attachments, and audit events are never copied into public build artifacts.

## Identity, tenancy, and roles

- Individual workspaces are private to their owner.
- Team workspaces are invitation-only.
- A membership belongs to one workspace and carries one explicit role.
- The initial role vocabulary is owner, administrator, investigator, editor, reviewer, and reader.
- The server and database enforce every permission. Hiding a button or route in the client is not authorization.
- Every query and object lookup is scoped to a workspace the authenticated user may access.
- Invitation acceptance binds the invitation to an authenticated identity; raw invitation tokens are never persisted or logged.
- User-editable profile metadata is not an authorization source.
- Privileged service credentials remain server-side and are never shipped to browser bundles.

### Authorization policy implementation

The initial provider-neutral policy primitive lives in `platform/security/authorization.mjs`. It evaluates the six shared workspace roles against explicit actions and fails closed for unauthenticated actors, inactive memberships, mismatched user/workspace identities, unknown roles, and unknown actions.

The policy is not an identity verifier or a production authorization boundary by itself. Server routes must obtain the actor from a verified session, load membership from the database scoped to that actor and workspace, and include the workspace identifier in every tenant-owned data query. Database row-level security and private object-storage policies must independently enforce the same tenant boundary.

Ordinary invitations cannot grant ownership. Ownership transfer is a separate workflow. Publication release is restricted to the owner role in the initial policy; editorial review and publication request remain separate actions. Audit records have no update or delete permission.

## Evidence and publication integrity

The existing validator remains the canonical dossier validator. Shared platform contracts reference it rather than forking its evidence model.

Validation, factual verification, editorial approval, legal review, and publication are separate concepts. A green validation result cannot approve a dossier or upgrade an evidence label. A Git commit, digest, or storage checksum can support integrity checking but does not independently establish source authenticity or factual truth.

A publication handoff must carry:
- the canonical dossier payload;
- validator version and successful result;
- a digest of the validation report;
- an authenticated human approval decision and timestamp.

The public archive accepts only explicitly released publication records. A later correction or withdrawal is a new, traceable event and public archive update.

## Private Evidence Vault service core

The provider-neutral service core lives in `platform/evidence/vault.mjs`.
It requires a trusted request context, explicit evidence permissions, a
private immutable object-storage adapter, a real scanner adapter, and a
transactional repository/audit adapter. It computes SHA-256 server-side,
validates a bounded set of file signatures, fails closed when scanning is
unavailable or non-clean, verifies bytes before reads, and maintains a
hash-linked custody event sequence.

This service core is not a production deployment. Its tests use in-memory
adapters and do not prove cloud IAM, encryption, database row-level security,
transactional guarantees, backup recovery, or scanner effectiveness. No
provider has been connected. The workbench must not expose uploads until
production adapters and operational controls have been implemented and
independently tested. The public archive remains isolated from this service
and its private object store.

## Audit and version history

Audit records are append-only and capture actor, workspace, action, resource, timestamp, and request correlation ID. Audit payloads must exclude secrets and unnecessary personal data. Corrections to the audit record are represented by a subsequent event; application roles must not update or delete prior events.

Investigation version history records authored changes separately from audit events. A version diff is not itself an approval and does not replace a correction notice.

## Technology direction

- Keep the existing Astro static archive and Pagefind build.
- Build the workbench as a separate authenticated web application in this repository.
- Keep contracts and validation logic vendor-neutral at the product boundary.
- A managed identity/database/storage provider may be integrated behind these boundaries after its project, credentials, data residency, backup, retention, and pricing are confirmed.
- No paid builder or paid deployment service is required for repository development. Hosting and production identity/storage costs depend on the chosen provider and usage; they are not represented as guaranteed free.

## Delivery sequence

1. **Contracts and trust boundaries** — shared schemas, role vocabulary, publication handoff, CI checks. (This milestone.)
2. **Private workbench shell** — separate app, sign-in/onboarding routes, authenticated navigation, no public data exposure.
3. **Identity and tenancy** — private workspaces, invitation lifecycle, membership roles, row/object-level authorization tests.
4. **Core research** — investigations, source register, claims, evidence, chronology, relationships, leads, tasks.
5. **Accountability and editorial** — append-only audit events, version history, review assignments, approvals, publication handoff.
6. **Archive integration** — only approved publication feed records are validated and statically generated.
7. **Advanced intelligence** — geospatial exhibits, cross-case entity resolution, document analysis and reporting/export.

Each stage ships behind tests and a pull request. No private workbench feature is considered production-ready until authorization, isolation, backup/recovery, and failure-mode tests pass.
