# CASEFILE Public Archive

A separate, static-first publishing application for CASEFILE. Research files remain the source of truth; the public archive includes only dossiers that have passed the explicit publication gate.

## Pinned toolchain

- Node.js **26.15.1**, pinned in the repository-root and archive `.nvmrc` files.
- Git **2.56.1**, recorded in `.git-version` and installed from source in GitHub Actions.
- Astro 7.5.2, pinned exactly.
- npm dependencies are locked in `package-lock.json`.

## Run locally

From `archive/`:

```sh
nvm use
npm ci
npm run dev
```

Build and preview:

```sh
npm run build
npm run preview
```

The generated site is written to `dist/`.

## Editorial engine

- Browser-only dossier editor at `/editor/`; content is not uploaded or saved to a server.
- JSON Schema reference at `schemas/investigation.schema.json`.
- Dependency-free validator with stable identifier, duplicate ID, source, evidence, claim, chronology, and relationship checks.
- Deterministic investigative integrity report (JSON or Markdown) covering source provenance, evidence-to-claim traceability, chronology completeness, publisher concentration signals, and human-review metadata; it never assigns a truth score or replaces editorial approval.
- Strict release validation that fails on warnings and errors.
- Publication candidate gate: only explicitly non-fictional, human-approved `Approved` or `Published` dossiers can pass release validation.
- Public archive filtering: only `Published`, `fictional: false`, `review.status: approved` records enter the generated website.
- Pull request editorial checklist and GitHub Actions validation.
- Version comparison and correction/history records.
- Repeatable Markdown, CSV, and presentation-outline exports, plus print-ready report styling for browser PDF output.

## Investigative integrity report

Run a non-scoring completeness and traceability review from `archive/`:

```sh
npm run integrity-report -- src/data/investigations/demo-001.json
node scripts/integrity-report.mjs src/data/investigations/demo-001.json --format=markdown
node scripts/integrity-report.mjs src/data/investigations/demo-001.json --format=json --out=/tmp/casefile-integrity.json
```

The report highlights missing provenance, unresolved evidence sources, unsupported claims,
unused evidence, chronology gaps, publisher-domain concentration, missing limitations,
and incomplete approval records.

It does not determine whether a claim is true, whether sources are independent or
authentic, or whether a dossier should be published. The existing validator and
human editorial/legal review remain authoritative.

## Publication workflow

1. Create a dossier from `templates/investigation.template.json`.
2. Work in `Draft`, `Researching`, or `In review`; these statuses never appear on the public site.
3. Submit changes through a pull request and complete the editorial checklist.
4. Record a reviewer, review date, and approval notes in the dossier only after human review.
5. Set `fictional: false` and status `Approved` to pass the release gate.
6. Set status `Published` and a publication date to include it in the public archive.
7. On a push to `main`, GitHub Actions validates candidates, runs tests, builds the static site, uploads the Pages artifact, and deploys it to GitHub Pages.

The GitHub Pages deployment workflow is `.github/workflows/astro.yml`. In repository settings, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The workflow uses the official Pages build and deployment actions; deployment is considered complete only after both the build and deploy jobs succeed.

## Current content

`DEMO-001` is a fictional training dossier. It remains in the repository for demonstrations and tests but is deliberately excluded from the public archive.

## Dependency policy

Keep dependencies minimal. Update Astro only after checking its current stable release, Node compatibility, security advisories, and migration notes. Commit the generated package lockfile after installing dependencies with the pinned Node.js/npm toolchain; do not hand-author it.

## Editorial and legal standard

A passing script is not editorial, legal, or factual approval. Every consequential claim requires human scrutiny. Preserve provenance, limitations, uncertainty, correction history, privacy, and safety safeguards.


## Licensing

The archive application software is licensed under the Apache License 2.0.
The license applies to the software components identified in the repository
[LICENSES.md](../LICENSES.md).

It does not license the investigative dossiers, evidence, reports, source
material, photographs, exhibits, editorial writing, or other content rendered
by the archive. Those materials remain subject to their own rights and terms.
The archive's publication of material does not grant permission to reuse it.
