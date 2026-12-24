# Private Evidence Vault service boundary

`vault.mjs` is the first application-service core for private evidence capture,
access and integrity verification. It deliberately has no storage or database
vendor dependency and does not make CASEFILE production-ready by itself.

## Implemented service safeguards

- Requires a trusted server request context and explicit evidence permissions.
- Scopes every repository lookup and object key to workspace, investigation and
  evidence identifiers.
- Enforces a configurable upload limit (25 MiB default, hard maximum 100 MiB).
- Sniffs PDF, PNG, JPEG, GIF and UTF-8 text/CSV/JSON content rather than
  trusting the browser's filename or MIME declaration.
- Requires an injected scanner to return `status: "clean"`; scanner errors,
  unknown formats and non-clean results fail closed before object storage.
- Computes SHA-256 on the server from the exact bytes sent to private storage.
- Generates opaque object names; never uses user filenames as storage paths.
- Writes a captured/hashed custody chain with deterministic SHA-256 event
  hashes and verifies the chain before returning any artifact.
- Verifies stored byte length and digest before returning bytes.
- Appends access and integrity-verification custody events before completing
  the corresponding successful operation.
- Requires metadata and audit writes to be atomic through repository adapter
  operations. Failed metadata commits trigger private object cleanup; failed
  cleanup is surfaced as `ORPHANED_PRIVATE_OBJECT` for operator reconciliation.
- Records integrity mismatches as append-only audit events and withholds bytes.
- Exposes no delete, public-link, arbitrary URL-fetch, or public publication
  operation.

## Required production adapters

The service constructor requires:

1. **Private object storage** with conditional immutable writes, tenant-scoped
   read/delete, encryption at rest, private access policies and object version
   metadata.
2. **A malware/content scanner** that actually scans the bytes and returns
   `{ status: "clean" }` only after a completed clean scan. The service does not
   ship or simulate an antivirus engine.
3. **A transactional repository** that scopes all operations by workspace and
   investigation, enforces database row-level security, commits the metadata
   record and audit event in one transaction, and atomically compares record
   versions when appending custody events.
4. **Verified server sessions and membership lookup** through the existing
   request-context boundary. Browser-supplied actor, workspace and role values
   are never accepted as trusted context.

The repository adapter must reject duplicate evidence identifiers and stale
record versions. Its audit ledger must be append-only. The object storage
adapter must ensure object keys cannot be read across tenants even if an
application bug supplies an identifier from another workspace.

## Explicit non-goals and limitations

- This is not a running API, database, object store, scanner or authenticated
  deployment. No production provider has been connected.
- Tests use in-memory adapters only; they prove service behavior against the
  adapter contract, not the correctness of a cloud provider's IAM, encryption,
  transactions, backups or row-level security.
- A SHA-256 match proves byte consistency with the stored manifest, not source
  authenticity, chain-of-custody before capture, or factual truth.
- MIME sniffing is a conservative file-type gate, not malware detection.
- No OCR, document parsing, archive extraction, external URL ingestion or
  automatic publication is performed.
- Backup/restore drills, retention execution, legal-hold enforcement, malware
  scanner qualification, operational orphan reconciliation and production
  penetration tests remain required before live evidence is accepted.

## Tests

Run:

```sh
node --test platform/evidence/*.test.mjs
```

The suite covers authorization, tenant isolation, size/type validation,
scanner fail-closed behavior, cleanup failures, byte tampering, custody-chain
tampering, access auditing and provenance validation.
