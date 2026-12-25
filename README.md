# CASEFILE
## Independent Open-Source Investigations

**Investigate carefully. Verify transparently. Show the evidence.**

CASEFILE is an independent, open-source research initiative documenting matters of public interest through lawful open-source research, source verification, evidence analysis, and clear visual explanation.

We go beyond storytelling. Each investigation is structured so readers can understand **what is known, how it is known, what remains uncertain, and where the underlying sources can be examined**.

> **Our standard:** Evidence first. Conclusions second.

---

## What we do

- **Documented crime and unresolved cases** — examine credible records, public statements, court documents, and independently verifiable material.
- **Digital investigations** — research publicly accessible websites, online scams, exposed claims, and digital activity without unauthorized access.
- **Public-interest investigations** — analyze public records, institutional conduct, financial claims, and documented networks.
- **Evidence reconstruction** — build sourced timelines, relationship maps, geospatial context, and claim-by-claim analyses.
- **Visual intelligence** — produce evidence boards, explainers, infographics, documentary videos, and briefing presentations.
- **Open archive** — preserve research notes, source references, methodology, corrections, and publication history.

## How an investigation is presented

Every published case should include, where applicable:

1. **Case overview** — scope, context, and the questions being examined.
2. **Executive summary** — concise findings and their evidentiary limits.
3. **Evidence register** — numbered items with provenance and relevance.
4. **Source register** — original URLs, publisher, publication/retrieval dates, and archive references where available.
5. **Timeline** — events with source references and confidence notes.
6. **Entity and relationship map** — only relationships supported by cited material.
7. **Visual exhibits** — annotated images, diagrams, maps, charts, and presentation assets.
8. **Findings** — what the evidence supports, separated from interpretation.
9. **Limitations and open questions** — gaps, contradictions, and unresolved points.
10. **Change log** — corrections and material updates.

Start with [the investigation template](templates/INVESTIGATION_TEMPLATE.md).
See the [fictional end-to-end demonstration dossier](examples/README.md),
[visual identity system](brand/README.md), [production system](production/README.md),
and [public archive and editorial publishing workflow](archive/README.md) for
the design language, evidence-board and chronology masters, publishing controls,
and production templates. The pinned Node.js and Git versions are documented
in [TOOLCHAIN.md](TOOLCHAIN.md).

## Evidence language

We use precise labels and explain them in context:

| Label          | Meaning                                                                             |
| -------------- | ----------------------------------------------------------------------------------- |
| **Verified**   | Independently corroborated by reliable evidence.                                    |
| **Documented** | Directly supported by an identified primary source.                                 |
| **Reported**   | Attributed to a named publisher or source; not necessarily independently confirmed. |
| **Unverified** | Not independently established at publication time.                                  |
| **Disputed**   | Credible sources or evidence materially conflict.                                   |
| **Unknown**    | Available evidence does not establish the answer.                                   |

These labels describe the status of a claim or item, not a person's guilt or innocence.

## Research principles

- **Lawful and ethical:** use public or properly authorized material. No unauthorized access, credential theft, intrusion, harassment, or circumvention.
- **Source-led:** link claims to the closest available original source; distinguish primary evidence from commentary.
- **Corroborated:** seek independent confirmation for consequential claims.
- **Careful with people:** allegations are not findings of guilt. Avoid unnecessary personal data, doxxing, and speculation about private individuals.
- **Transparent:** disclose uncertainty, conflicts, methods, and material limitations.
- **Reproducible:** preserve enough methodological detail for another researcher to assess the work, without exposing sensitive data or creating security risks.
- **Correctable:** document corrections openly and promptly.

Read [ETHICS.md](ETHICS.md), [METHODOLOGY.md](METHODOLOGY.md), and the [Legal & Ethical Governance Framework](governance/LEGAL_GOVERNANCE.md) before contributing. The governance framework adds source-collection controls, privacy and retention safeguards, evidence-handling requirements, incident escalation, and publication review gates.

## Repository map

```text
CASEFILE/
├── investigations/       # Published and active case folders
├── templates/            # Reusable investigation templates
├── brand/                # Identity guide, design tokens, and vector marks
├── production/           # Production workflow and reusable exhibit masters
├── archive/              # Separate Astro public publishing application
├── governance/           # Legal, privacy, collection, and editorial controls
├── visual-standards/     # Exhibit and publication guidance
├── published-reports/    # Final public-facing reports
├── CONTRIBUTING.md       # How to propose and contribute research
├── ETHICS.md             # Safety, privacy, and publication principles
├── METHODOLOGY.md        # Investigation workflow and evidence handling
└── README.md
```

## Case identifiers

Published investigations use stable identifiers such as `CF-2026-001`. Identifiers are assigned sequentially and should not encode a suspect's name or sensitive personal information.

## Status of a case

Suggested workflow statuses:

- **Scoping** — research question and public-interest rationale are being defined.
- **Researching** — sources are being collected and assessed.
- **Under review** — claims, evidence, legal and safety considerations are being checked.
- **Published** — a public report is available.
- **Updated** — a published report has received a material revision.
- **Archived** — work is no longer active; the record remains available.

## Get involved

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening an issue or pull request. Please do not submit private personal information, unlawfully obtained material, or unverified accusations.

## Disclaimer

CASEFILE is a research and documentation project, not a law-enforcement agency, court, or substitute for professional legal advice. Publication does not establish criminal liability. All findings are limited to the evidence and scope described in each report.

## Licensing

CASEFILE's designated software components are licensed under the
[Apache License 2.0](LICENSE). This includes the validator and archive
application software, within the scope defined in [LICENSES.md](LICENSES.md).

**The software license does not cover investigative content.** Original
dossiers, reports, research notes, evidence, exhibits, photographs, recordings,
editorial writing, templates, brand assets, and third-party materials remain
all rights reserved unless a separate file or written license expressly says
otherwise. Public availability or inclusion in the archive does not grant
permission to reproduce or redistribute that material.

The CASEFILE name, logo, and wordmark are not licensed for use as another
project's branding or to imply endorsement. See [NOTICE](NOTICE) and
[LICENSES.md](LICENSES.md) for the detailed scope, exclusions, and contribution
terms.


## Project handbook

The [CASEFILE Project Handbook](docs/wiki/README.md) documents the platform architecture, investigative workflow, evidence provenance, security boundaries, collection practices, AI governance, engineering standards and roadmap.
