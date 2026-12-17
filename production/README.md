# CASEFILE Production System

A repeatable workflow for turning a research file into an auditable, publication-ready dossier and visual package.

## Production stages

1. **Intake** — assign case ID, scope, public-interest rationale, risk review, and lead editor.
2. **Research** — maintain source, claim, and event registers; preserve provenance and access dates.
3. **Analysis** — test competing explanations, identify gaps, and distinguish direct evidence from inference.
4. **Exhibit design** — create boards, timelines, relationship diagrams, charts, maps, and document callouts.
5. **Editorial review** — verify every factual statement against its cited source; seek response where appropriate; conduct privacy and legal-risk review.
6. **Release** — publish a versioned dossier with a source index, methodology note, corrections route, and accessible exports.
7. **Maintenance** — monitor material updates, publish corrections, and preserve prior versions with change logs.

## Required case package

Every publishable case should include:
- Case brief and scope statement.
- Claim register and evidence register.
- Source register with provenance and access dates.
- Chronology with confidence and date precision.
- Relationship map where relationships are relevant and sufficiently evidenced.
- Findings, limitations, counter-evidence, and unresolved questions.
- Editorial / ethics review record.
- Accessible dossier PDF and web-friendly Markdown.
- Editable exhibit masters and a manifest of exports.

## Reusable assets

- `templates/evidence-board.svg`
- `templates/timeline.svg`
- `templates/presentation-outline.md`
- `templates/video-graphics.md`

Copy templates into a case-specific working folder. Replace every bracketed placeholder before publication. Keep source files and rendered exports together.

## File naming

`CF-YYYY-NNN_exhibit-short-title_vNN.ext`

Example: `CF-2026-001_exhibit-chronology_v01.svg`

Never overwrite a published export silently. Increment the version and record the reason in the case change log.

## Dependency policy

The core repository is deliberately dependency-free: Markdown, CSS, SVG, and CSV/JSON data are portable, reviewable, and easy to archive. Do not add a framework or build tool until a concrete interactive publishing requirement exists. When software dependencies are introduced, pin supported stable versions, commit the lockfile, use automated security/dependency updates, and document the supported runtime. “Latest” should mean latest stable release verified at implementation time—not prerelease, canary, or an unbounded version range.

## Quality gate

A visual is not ready until it has:
- A unique exhibit ID and descriptive title.
- Source citations adjacent to the relevant data or claim.
- Clear distinction between fact, allegation, inference, and unknown.
- Units, date range, legend, and methodology where relevant.
- Readable contrast and non-color status cues.
- Alt text or an equivalent text description.
- A source/editable master and a versioned export.
- A privacy and harm review.
