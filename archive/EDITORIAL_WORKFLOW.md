# CASEFILE Editorial Publishing Workflow

This workflow governs the transition from research material to a public archive entry. A passing script is a quality-control aid, not a legal, factual, or editorial approval.

## 1. Author a structured dossier

1. Copy `templates/investigation.template.json` to `src/data/investigations/<case>.json`.
2. Assign stable identifiers to every source, evidence item, claim, and event.
3. Record source provenance and limitations. Never invent a source URL or use an inaccessible reference as if reviewed.
4. Link each evidence item to a source; link each claim to the evidence that supports or limits it.
5. Preserve date precision and explain approximate or disputed dates.
6. Record scope, exclusions, limitations, version history, and corrections.

## 2. Run the automated checks

From `archive/`:

```sh
npm run validate -- src/data/investigations/<case>.json
npm test
```

The validator checks required fields, stable identifiers, duplicate IDs, cross-references, source URLs, date shape, claim support, event source references, relationship endpoints, corrections, and approval metadata.

Warnings require human review. The validator cannot determine whether a source is truthful, a claim is fair, an allegation is defamatory, or a publication is in the public interest.

## 3. Editorial review

Move the record to `In review`. Reviewers should examine:

- Source authenticity, provenance, original context, and independent corroboration.
- Every consequential claim and its supporting and limiting evidence.
- Distinction between documented facts, reported statements, inference, allegation, and unknowns.
- Privacy, safety, defamation, copyright, and data minimisation risks.
- Visual accuracy, accessibility, captions, labels, and date precision.
- Whether limitations and open questions are prominent and understandable.

The reviewer records an approval object in the dossier only after completing review:

```json
{
  "status": "approved",
  "reviewer": "Reviewer identifier",
  "reviewedAt": "YYYY-MM-DD",
  "notes": "Review scope and material conditions"
}
```

Do not publish a case simply because automated checks pass. Keep reviewer identity details appropriate to the project's privacy policy.

## 4. Release gate

Set status to `Approved` or `Published`, provide a publication date, and complete the review object. Then run:

```sh
npm run validate:release -- src/data/investigations/<case>.json
```

The strict gate fails on any warning or error. Resolve warnings or explicitly document why a warning is not applicable before release.

## 5. Compare and record changes

Before changing a published dossier:

```sh
npm run compare -- previous.json current.json
```

Review the report. For material changes, increment the version, update the date, and add a correction/history entry that records what changed, why, and whether conclusions were affected. Never silently overwrite a published finding.

## 6. Export publication materials

```sh
npm run export -- src/data/investigations/<case>.json ./exports
```

This creates a Markdown dossier, CSV registers for sources, evidence, claims, and events, and a slide-by-slide presentation outline. The website itself is statically generated from the same structured JSON data. Use the report's print layout and your browser's Print → Save as PDF function for a PDF copy; review pagination, diagrams, and source links before distribution.

## Status meanings

- **Draft:** authoring; not approved for public release.
- **Researching:** evidence collection and analysis underway.
- **In review:** editorial, legal, safety, and factual checks underway.
- **Approved:** review complete; publication may proceed.
- **Published:** publicly released.
- **Demonstration:** fictional or training content, clearly labelled.
- **Archived:** retained for reference; not actively maintained.

## Independence and separation of duties

Where practical, the person who approves publication should not be the sole author of the consequential findings. Record any conflicts and conditions. For sensitive investigations, obtain appropriate specialist legal and safety review outside this automated system.
