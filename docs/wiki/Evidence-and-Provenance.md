# Evidence and provenance

Evidence integrity is central to CASEFILE, but integrity, authenticity and truth are different concepts.

## Evidence metadata

The evidence-vault record contract is versioned and includes identifiers and metadata for:

- Workspace, investigation and evidence record.
- Record version and creation metadata.
- Classification and artifact metadata.
- Opaque private storage key, media type, byte length and SHA-256 digest.
- Acquisition method, capture time and capturing actor.
- Optional source URI, access time and tool metadata.
- Hash-linked custody events.
- Retention metadata and legal-hold state.

The schema is metadata. It does not store the artifact bytes, encrypt files, scan files, enforce retention or create a deployed vault by itself.

## Capture and integrity

The vault service core:

1. Requires trusted request context and explicit permissions.
2. Enforces upload-size limits and recognizes supported file formats by content.
3. Requires an injected malware-scanning dependency and fails closed when a clean result is unavailable.
4. Computes SHA-256 on the server from captured bytes.
5. Uses opaque workspace-scoped storage keys.
6. Records custody events and verifies artifact length and digest on read.
7. Withholds content when integrity verification fails and records the failure through its repository boundary.

The service depends on injected storage, scanner and transactional repository implementations. Production providers must be deployed and reviewed independently.

## What a hash proves — and does not prove

A matching digest supports the conclusion that the bytes being checked match the bytes represented by that digest. It does not prove:

- Who originally created the artifact.
- Whether the source was truthful.
- Whether the capture process was lawful.
- Whether the artifact is complete or contextually representative.
- Whether an allegation described by the artifact is true.

## Chain of custody

Custody events are designed to be linked using hashes. A robust deployment must protect event creation, ordering, actor identity, timestamps, transaction boundaries and audit storage. A hash chain alone cannot prevent a privileged operator from rewriting every event and recomputing the chain unless additional independent controls exist.

## Handling rules

- Restrict evidence by classification and least privilege.
- Keep raw artifacts out of public builds and public issue trackers.
- Preserve original bytes and record transformations as derived artifacts.
- Do not overwrite originals during analysis.
- Record access, export, integrity checks and material changes.
- Apply retention and legal holds according to documented policy and applicable law.
