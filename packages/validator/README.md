# @casefile/validator

A dependency-free Node.js validator for structured CASEFILE investigation dossiers.

## Requirements

- Node.js 26.15.1 or newer

## Install

Once the first npm release is published:

```sh
npm install @casefile/validator
```

## JavaScript API

```js
import { readFile } from "node:fs/promises";
import { validateInvestigation, validatePublicationCandidate } from "@casefile/validator";

const dossier = JSON.parse(await readFile("./investigation.json", "utf8"));
const result = validateInvestigation(dossier);

if (!result.valid) {
  console.error(result.errors);
  process.exitCode = 1;
}
```

For the stricter release gate:

```js
const release = validatePublicationCandidate(dossier);
if (!release.eligible) console.error(release.errors);
```

Both APIs return `errors` and `warnings` for convenient display, plus a machine-readable `diagnostics` array. Each diagnostic has this shape:

```json
{
  "code": "CLAIM_EVIDENCE_REFERENCE_UNKNOWN",
  "severity": "error",
  "recordId": "CASE-001-CLM-001",
  "message": "Claim CASE-001-CLM-001: unknown supporting evidence CASE-001-EV-999",
  "remediation": "Add the evidence record or replace this reference with an existing evidence ID."
}
```

Diagnostic codes are stable identifiers intended for software integrations. Severity is currently `error` or `warning`; `recordId` is the affected dossier/register record ID, or `null` when the issue is dossier-wide. Remediation text suggests a corrective action but does not replace editorial judgment. The publication helper deliberately skips non-approved records; it does not grant editorial approval.

## CLI

After publication:

```sh
npx @casefile/validator ./investigation.json
npx @casefile/validator ./investigation.json --strict-publication
npx @casefile/validator ./investigation.json --json
```

The strict publication mode requires status `Approved` or `Published`, explicitly non-fictional content, completed reviewer metadata, a valid publication date, and zero validation warnings or errors.

## Schema

The JSON Schema Draft 2020-12 document is available as the `@casefile/validator/schema` export. The schema describes dossier structure. Cross-register references, duplicate identifiers, publication readiness, and editorial requirements are checked by the JavaScript validator.

## Validation scope and limits

Checks include required fields, allowed statuses, stable identifiers, duplicate IDs across source/evidence/claim/event registers, source URLs and provenance, evidence-to-source references, claim-to-evidence references, event source references, relationship endpoints, corrections, and review/publication metadata. Each finding includes a stable diagnostic code, severity, affected record ID where available, and actionable remediation guidance. Calendar dates are checked rather than merely matching a date-shaped string.

A successful result is not fact-checking, legal advice, a safety review, or editorial approval. Human reviewers remain responsible for source authenticity, corroboration, fairness, privacy, defamation, copyright, and public-interest decisions.

## Versioning and publishing

This package follows semantic versioning. Releases are created from tags named `validator-vX.Y.Z`. The npm publishing workflow uses npm trusted publishing and will remain gated until the repository variable `NPM_PUBLISH_ENABLED` is explicitly set to `true` after npm account, package ownership, license, and trusted-publisher setup are complete.

**Publishing is intentionally deferred.** The package can continue to be developed and tested in this repository without an npm account. Do not create a `validator-v0.1.0` tag until the release prerequisites are confirmed.

Repository: https://github.com/virtuewise/CASEFILE
