# @virtuewise/contracts

Shared, vendor-neutral JSON Schema contracts for CASEFILE's public publication and private investigative services.

## Install

```sh
npm install @virtuewise/contracts
```

## Available schemas

Import the versioned JSON Schema documents directly:

```js
import workspaceSchema from "@virtuewise/contracts/schemas/workspace.schema.json" with { type: "json" };
import evidenceVaultSchema from "@virtuewise/contracts/schemas/evidence-vault-record.schema.json" with { type: "json" };
```

Available schemas:

- `workspace.schema.json` — individual and team workspace metadata.
- `membership.schema.json` — workspace-scoped roles and membership lifecycle.
- `audit-event.schema.json` — append-only security and research audit events.
- `dossier-publication.schema.json` — validated, human-approved publication handoff.
- `evidence-vault-record.schema.json` — private artifact metadata, acquisition provenance and custody-event chain.

## Important boundaries

A schema validates data shape. It does not authenticate a user, authorize access, verify artifact bytes, establish source authenticity, prove a claim, or approve publication.

Private research and evidence artifacts must not be copied into public archive builds. Services must enforce workspace authorization, validate custody hashes, and write audit events transactionally. Human editorial approval remains mandatory before publication.

The evidence-vault schema describes metadata only. It does not contain artifact bytes or provide storage, encryption, malware scanning, retention enforcement, or a deployed vault.

## Compatibility

The package currently requires Node.js 26.15.1 or newer. Schemas use JSON Schema Draft 2020-12. The schema identifiers are versioned independently (for example, `urn:casefile:schema:evidence-vault-record:1.0`).

## License

Apache-2.0 for the package software and schema definitions. This does not grant rights to CASEFILE dossiers, evidence, source material, trademarks, or third-party content.
