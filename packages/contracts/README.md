# CASEFILE shared platform contracts

This package defines the data boundary shared by the public archive, the
professional workbench, and future API services.

## Design rules

- The existing investigation validator remains authoritative for dossier structure and publication eligibility.
- Workspace, membership, audit, and publication workflow records are platform metadata, not evidence and not claims about real people.
- A schema validates shape; it does not grant access, establish identity, prove a source, or approve publication.
- Authorization must be enforced by the server and database on every request. Client-side route guards are only a user-experience layer.
- Private and team research must never enter the public archive, Pagefind index, public build artifacts, or public export pipeline.
- Evidence labels retain their precise meanings. A client must never upgrade a claim's status based on a UI state, score, or missing counter-evidence.
- Audit events are append-only. Corrections are represented by new events, not by rewriting history.
- Never store passwords, access tokens, raw invitation secrets, service-role keys, or other credentials in these records.

## Schemas

- `workspace.schema.json`: private individual or shared team workspace metadata.
- `membership.schema.json`: explicit workspace roles and membership lifecycle.
- `audit-event.schema.json`: append-only record of security- and research-relevant actions.
- `evidence-vault-record.schema.json`: private artifact metadata, SHA-256 digest declaration, acquisition provenance and custody-event chain.
- `dossier-publication.schema.json`: human review and validator evidence required for a publication handoff.

The publication schema references the canonical investigation schema in
`packages/validator`; it does not fork or redefine dossier evidence fields.

## Access model

A user may own a private workspace and separately belong to invitation-only
team workspaces. Membership roles are scoped to one workspace. The intended
roles are owner, administrator, investigator, editor, reviewer, and reader.
The service must reject privilege escalation, cross-workspace object
references, and publication actions by users without the appropriate role.

An invitation is not membership until it is accepted by the intended
authenticated identity. Store only a digest of a high-entropy invitation token
if token-based invitations are implemented; never store or log the raw token.

## Publication boundary

Only a dossier that passes the existing validator and an explicit human
editorial approval can be handed to the public archive. Publication is a
separate, auditable transition. A successful validation run is not editorial,
legal, privacy, or factual approval.

The archive build must consume an allow-listed publication feed or
repository-backed approved records only. It must not query or crawl the
workbench database for private records.

## Verification

Run:

```sh
npm test
```

The tests check schema structure and cross-contract invariants. They do not
replace JSON Schema validation in the service implementation or authorization
tests against a live database.

## Evidence vault boundary

`evidence-vault-record.schema.json` defines a metadata manifest for an
evidence object stored separately in private object storage. The record carries
a workspace scope, stable investigation/evidence references, a content digest,
acquisition method and provenance, classification, and append-only
custody-event entries. Storage keys are opaque relative identifiers, never
public URLs or filesystem paths. Artifact bytes must not be placed in the
public archive or repository.

The schema validates structure only. A trusted service must independently
compute and verify SHA-256 against the stored bytes, validate every custody-
event hash link, enforce workspace authorization on every operation, write
audit events transactionally, and apply retention/legal-hold policy. A digest
proves byte consistency against a recorded value; it does not prove that a
source is authentic or that its contents are true. Corrections and new
captures create new record versions; custody history must not be rewritten.
