# CASEFILE Public Archive

A separate, static-first publishing application for CASEFILE. The research repository remains the source of truth; this application presents approved publication data.

## Stack

- Astro 7.5.2, pinned exactly.
- Node.js 22.23.4 minimum, matching the current Astro installation guidance.
- Static output; no server, database, analytics, or runtime API required.
- Native browser JavaScript and SVG for filtering and evidence relationships.
- No UI framework or additional runtime dependencies.

## Run locally

```sh
nvm use
npm install
npm run dev
```

Build and preview:

```sh
npm run build
npm run preview
```

The generated site is written to `dist/`. Deploy that directory to any static host that supports directory-based routes.

## Editorial engine

- Browser-only dossier editor at `/editor/`; content is not uploaded or saved to a server.
- JSON Schema reference at `schemas/investigation.schema.json`.
- Dependency-free command-line validator with cross-reference checks and a strict publication gate.
- Node test suite for critical validation rules.
- Version comparison report for changed dossiers.
- Repeatable Markdown, CSV, and presentation-outline export scripts, plus print-ready report styling for browser PDF output.
- Editorial workflow and approval checklist in `EDITORIAL_WORKFLOW.md`.

## Current scope

- Responsive archive landing page.
- Search by title, identifier, summary, and topic.
- Filters by topic and publication status.
- Individual investigation pages.
- Source, evidence, and claim registers.
- Chronology and an accessible evidence-to-claim relationship diagram.
- Downloadable Markdown and CSV dossier materials.
- Version and corrections history.
- Fictional DEMO-001 training dossier only.

## Content model

The initial content lives in `src/data/investigations/demo-001.json`. Keep the data model explicit and preserve stable identifiers. Add future cases as separate JSON files and register them in `src/data/investigations.ts`.

Only publish material that has passed CASEFILE's research, editorial, legal, privacy, and safety review. The archive is a presentation layer, not a substitute for the source registers or review process.

## Dependency policy

Keep dependencies minimal. Update Astro only after checking its current stable release, Node compatibility, security advisories, and migration notes. Commit the generated package lockfile after installing dependencies in a Node-enabled environment; do not hand-author one.

## Deployment

This project intentionally does not assume a hosting provider, custom domain, analytics vendor, or backend. Configure those only after the deployment target and privacy requirements have been selected.
