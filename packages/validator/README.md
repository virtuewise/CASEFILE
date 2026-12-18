# @virtuewise/validator

A dependency-free Node.js validator for structured CASEFILE investigation dossiers.

## Requirements

- Node.js 26.15.1 or newer

## Install

Configure npm to use GitHub Packages for the `@virtuewise` scope:

```sh
npm config set @virtuewise:registry https://npm.pkg.github.com
```

GitHub Packages requires authentication with a personal access token (classic) that has `read:packages`. Keep the token private; do not commit it to the repository. For local use, add it to your user-level `.npmrc`:

```ini
//npm.pkg.github.com/:_authToken=YOUR_TOKEN
```

Then install:

```sh
npm install @virtuewise/validator --registry=https://npm.pkg.github.com
```

## JavaScript API

```js
import { readFile } from "node:fs/promises";
import { validateInvestigation, validatePublicationCandidate } from "@virtuewise/validator";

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
npx --registry=https://npm.pkg.github.com @virtuewise/validator ./investigation.json
npx --registry=https://npm.pkg.github.com @virtuewise/validator ./investigation.json --strict-publication
npx --registry=https://npm.pkg.github.com @virtuewise/validator ./investigation.json --json
```

The strict publication mode requires status `Approved` or `Published`, explicitly non-fictional content, completed reviewer metadata, a valid publication date, and zero validation warnings or errors.

## Schema

The JSON Schema Draft 2020-12 document is available as the `@virtuewise/validator/schema` export. The schema describes dossier structure. Cross-register references, duplicate identifiers, publication readiness, and editorial requirements are checked by the JavaScript validator.

## Validation scope and limits

Checks include required fields, allowed statuses, stable identifiers, and duplicate IDs across registers. It also checks source URLs and provenance, evidence-to-source references, claim-to-evidence references, event source references, relationship endpoints, corrections, and review/publication metadata.

Each finding includes a stable diagnostic code, severity, affected record ID where available, and actionable remediation guidance. Calendar dates are validated, not merely matched against a date-shaped string.

A successful result is not fact-checking, legal advice, a safety review, or editorial approval. Human reviewers remain responsible for source authenticity, corroboration, fairness, privacy, defamation, copyright, and public-interest decisions.

## Versioning and publishing

This package follows semantic versioning. Releases use tags named `validator-vX.Y.Z`.

The GitHub Actions release workflow publishes to the GitHub npm registry at
`https://npm.pkg.github.com` using the repository-scoped `GITHUB_TOKEN`. No
npmjs.com account or npm publishing token is required.

The package is scoped to `@virtuewise`, matching the GitHub account that owns
the repository. The first publication may create the package with private
visibility. Change its GitHub package settings to public if public installation
is intended. Consumers authenticate with a personal access token (classic)
that has `read:packages`.

## License and scope

The validator software in this package is licensed under the Apache License,
Version 2.0 (SPDX: `Apache-2.0`). The package includes its license text,
package notice, and package-specific rights guide. See the repository's
[LICENSES.md](https://github.com/virtuewise/CASEFILE/blob/main/LICENSES.md)
for the complete repository scope and exclusions.

This license applies to the validator software; it does not license CASEFILE
investigative dossiers, evidence, source material, reports, brand assets, or
third-party content. Those materials retain their separate rights and terms.
The CASEFILE name and marks are not granted for branding or endorsement.

Repository: [virtuewise/CASEFILE](https://github.com/virtuewise/CASEFILE)
