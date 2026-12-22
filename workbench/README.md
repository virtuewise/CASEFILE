# CASEFILE — Obsidian Record

This directory is the standalone interface shell for the professional research workbench.

## Run locally

No framework, package installation, account, paid service or local database is required.

Serve this directory with any static file server, or open `index.html` directly in a browser. Some browsers restrict ES module loading from `file://`; use a local static server in that case.

Run the structural UI tests:

```sh
npm test
```

The interface uses local system font stacks and does not request remote font files. The page also sets a no-referrer policy.

## Current scope

The first interface increment includes:
- Obsidian Record visual system and responsive navigation;
- workspace overview and illustrative dossier register;
- searchable investigation rows;
- source, chronology, entity, task, editorial, team and audit destinations;
- a clearly marked, non-persistent new-investigation preview;
- keyboard focus visibility and reduced-motion support.

All records are fictional interface fixtures. The new-investigation dialog does not create or persist data.

## Intelligence inbox interface specimen

The workbench includes a read-only Intelligence inbox interface specimen with illustrative public-report cards, topic and status filters, and a source-watch layout.

Its records are fictional, and its source-health labels are examples only. It is not connected to the scheduled collector or a live API.

The production integration must fetch a validated inbox projection through a server-authenticated, workspace-authorized route. The browser must never supply trusted analyst or membership identifiers. Analyst review actions remain unavailable in this preview.

## Security status — not production-ready

**There is no authentication, authorization, server API, database, object storage, audit service or team collaboration in this preview.** Do not enter confidential, personal, sensitive or real investigative material. The UI is not a secure workspace and must not be deployed as an operational application.

The next implementation stages will add:
1. a server-verified identity/session integration;
2. private individual and invitation-only team workspaces;
3. workspace-scoped role authorization and database row-level security;
4. server-side append-only audit records and version history;
5. source, claim, evidence, chronology, entity and task persistence;
6. editorial review and explicit publication handoff to the canonical validator.

The public Astro archive must remain isolated from all private workbench records. Only an explicitly approved, successfully validated publication handoff may enter the public build and Pagefind index.

## Design direction

- Obsidian Record: graphite surfaces, hairline borders, restrained amber/cyan accents.
- Editorial serif display typography, compact sans-serif UI, monospaced identifiers and timestamps.
- Evidence statuses remain descriptive and distinct; no aggregate score is used to imply truth or quality.
