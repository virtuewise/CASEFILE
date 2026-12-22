# CASEFILE Editorial Publishing Workflow

A passing script is a quality-control aid, not legal, factual, or editorial approval.

## 1. Author a structured dossier

1. Copy `templates/investigation.template.json` to `src/data/investigations/<case>.json`.
2. Assign stable identifiers to every source, evidence item, claim, and event.
3. Record source provenance and limitations. Never invent a source URL or present an inaccessible reference as reviewed.
4. Link each evidence item to a source; link each claim to supporting and limiting evidence.
5. Preserve date precision and explain approximate or disputed dates.
6. Record scope, exclusions, limitations, version history, and corrections.

## 2. Run automated checks

From `archive/`:

```sh
npm run validate -- src/data/investigations/<case>.json
npm test
```

The validator checks required fields, stable identifiers, duplicate IDs, cross-references, source URLs, date shape, claim support, event source references, relationship endpoints, corrections, and approval metadata.

Warnings require human review. Automation cannot determine whether a source is truthful, a claim is fair, an allegation is defamatory, or publication is in the public interest.

## 3. Browser-based dossier editor

Open the archive's **Dossier editor** to author or inspect a JSON dossier locally. The editor uses the same `@casefile/validator` source module as the command-line package and refreshes diagnostics as the JSON changes.

The diagnostics panel groups errors and warnings, displays stable diagnostic codes and suggested remediation. It links findings to the affected source, evidence, claim, event, or other register record in the record reference map.

The editor is browser-only: it does not upload dossier contents to a CASEFILE server. It can autosave a working draft in the browser's local storage on that device. Use the clear control on shared devices and export JSON regularly for an independent backup.

Browser storage is not encrypted case management. Do not store confidential, private, privileged, or unlawfully obtained material there. A green validation result is not editorial, legal, privacy, safety, or publication approval.

The Research workspace provides structured forms for source, evidence, claim, event, and relationship records. Evidence records reference source IDs; claims can reference supporting evidence IDs; chronology entries can reference source IDs; relationship records connect existing source, evidence, and claim IDs.

Records with stable IDs can be edited without changing their identifiers.

The workspace checks new IDs across registers and warns before removing records that other records reference.

Chronology entries are sorted by their recorded date for display; the original date precision and stored order are not rewritten.

The chronology view adds date-range, text and precision filters, a visual timeline, and an accessible event list with links to each recorded source.

Year-only, month-only and approximate dates retain their recorded precision; entries without parseable dates remain visible unless a date filter is applied.

These filters organize the dossier's recorded dates and do not resolve conflicting chronology or infer causation.

Autosave retains the current working JSON in browser storage and keeps up to 15 recent valid JSON revisions for recovery. Revision history is local to the browser and is not encrypted case management. Invalid JSON remains in the working draft but is not added to revision history. Clear browser draft and history when using a shared device; export JSON backups independently.

The Review panel updates status and review metadata but does not grant publication authorization.

## 4. Editorial review

Move the record to `In review`. Review source authenticity and provenance, independent corroboration, consequential claims and limiting evidence, distinctions between facts and allegations, privacy, safety, defamation, copyright, accessibility, visual accuracy, and unresolved questions.

The reviewer records approval only after completing human review:

```json
{
  "status": "approved",
  "reviewer": "Reviewer identifier",
  "reviewedAt": "YYYY-MM-DD",
  "notes": "Review scope and material conditions"
}
```

Keep reviewer identity details appropriate to the project's privacy policy.

## 5. Release gate

For a real investigation, set `fictional: false`, status `Approved` or `Published`, provide a publication date, and complete the review object. Run:

```sh
npm run validate:publication
```

This checks every JSON dossier in the investigations directory. Non-approved drafts are skipped. Any dossier marked `Approved` or `Published` must explicitly be non-fictional, have a recorded reviewer and review date, and pass the strict validator with zero warnings and errors.

The generated public archive applies a second independent filter: only `Published` dossiers with `fictional: false`, `review.status: approved`, and a publication date are rendered. The fictional `DEMO-001` remains excluded.

## 6. Pull request review

Submit dossier changes through a GitHub pull request. Complete the repository pull request template, including evidence, editorial, legal, privacy, safety, and correction checks. Automated CI is a gate, not a substitute for reviewer judgement. Repository administrators should configure branch protection to require successful checks and human review before merging.

## 7. Compare and record changes

Before changing a published dossier:

```sh
npm run compare -- previous.json current.json
```

Review the report. For material changes, increment the version, update the date, and add a correction/history entry recording what changed, why, and whether conclusions were affected. Never silently overwrite a published finding.

## 8. Export publication materials

```sh
npm run export -- src/data/investigations/<case>.json ./exports
```

This creates a Markdown dossier, CSV registers for sources, evidence, claims, and events, and a slide-by-slide presentation outline. Use the report print layout and browser Print → Save as PDF for a PDF copy. Review pagination, diagrams, and source links before distribution.

## Status meanings

- **Draft:** authoring; not approved for public release.
- **Researching:** evidence collection and analysis underway.
- **In review:** editorial, legal, safety, and factual checks underway.
- **Approved:** review complete; eligible for release validation, but not yet publicly displayed.
- **Published:** publicly released; only this status is rendered in the public archive.
- **Demonstration:** fictional or training content, clearly labelled and excluded from the public archive.
- **Archived:** retained for reference; not actively maintained.

## Independence and separation of duties

Where practical, the person who approves publication should not be the sole author of consequential findings. Record conflicts and conditions. For sensitive investigations, obtain appropriate specialist legal and safety review outside this automated system.

## Claim support and counter-evidence

Claim records may link evidence in two separate registers: `supportingEvidence` and `contradictingEvidence`. Each value is a list of stable evidence IDs.

CASEFILE checks that every reference resolves to an evidence record. If the same evidence ID appears in both lists, the validator emits a warning. This prompts the investigator to explain or correct the analytical classification.

Older dossiers that do not yet contain `contradictingEvidence` remain valid.

The claim form exposes both registers independently. A blank counter-evidence list means that no counter-evidence has been recorded in the dossier.

It does not mean a claim has been disproved. Nor does it establish that a complete search for contrary material has been conducted.

Investigators must document search scope and limitations. The absence of recorded counter-evidence must never be treated as proof.

## Evidence traceability workspace

The editor includes a claim-to-evidence traceability view. It brings together each claim's supporting evidence, recorded counter-evidence, and the source referenced by each evidence record. Links navigate to the corresponding register entries in the record reference map.

Investigators can search claims and filter the view by evidence coverage: no supporting evidence linked, supporting evidence only, counter-evidence only, or both supporting and counter-evidence. The summary reports how many claims have no supporting evidence linked and how many have counter-evidence recorded.

These are workflow indicators, not findings about truth or completeness. A claim with no linked supporting evidence needs further assessment; it must not be presented as established.

A blank counter-evidence list means only that none has been recorded in the dossier. It does not prove that contrary material does not exist, or that a comprehensive search has been completed.

Investigators remain responsible for documenting search scope, source limitations and unresolved questions.

## Relationship map

The dossier editor includes a relationship map for source, evidence and claim records. It derives links from evidence-to-source references, claim support and counter-evidence references, and explicit relationship records.

Select a node to jump to its record in the reference map. Search narrows the displayed records and their connecting links. An accessible text list provides the same relationships without relying on the diagram.

The map is a visualization of recorded dossier references. It does not infer causation, assess source reliability, resolve contradictory material, or establish that a claim is true. Missing or unrecorded links must not be interpreted as evidence that no relationship exists.

## Investigation work tracker

The Review panel includes a local investigation work tracker stored in the dossier's optional `review.tasks` array. Each work item records a stable task identifier, description, workstream, optional non-sensitive owner identifier, optional due date, notes, open/completed state, and completion date.

Use work items for concrete next actions such as obtaining an original record, checking provenance, seeking counter-evidence, reviewing publication wording, or completing legal, privacy, safety and accessibility checks. Tasks can be marked complete, reopened, or removed. The summary distinguishes completed work from outstanding work.

Task completion is an administrative progress marker only. It does not establish source authenticity, corroboration, claim accuracy, legal clearance, or publication approval.

Keep unresolved work visible. Do not mark a task complete merely to improve a progress figure. Task data remains subject to the editor's browser-local storage limitations. Do not store confidential or sensitive personal information in task records.
