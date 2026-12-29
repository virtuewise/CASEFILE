# CASEFILE

## Global news. Investigative journalism. Evidence-led reporting.

**The world. Under investigation.**

CASEFILE is an independent, open-source global digital newsroom and publishing platform for timely reporting, public-interest investigations, and independent editorial work. It is designed to bring breaking developments, crime watch, politics, public figures, business, culture, and international affairs into one coherent news experience.

Our editorial identity is built around a simple principle:

> **The world is the story. Evidence is the standard. Journalism is the mission.**

CASEFILE combines the reach and pace of a modern news publication with the discipline of an investigative records room. Readers should be able to distinguish what is confirmed, what is reported, what is alleged, and what remains unknown.

This repository contains the publishing application, editorial and investigative tooling, evidence workflows, governance documentation, and supporting services. It is a platform in development; the presence of a feature, workflow, connector, or design specification does not by itself mean a fully staffed global newsroom or production service is operational.

## Editorial coverage

- **Crime Watch** — crime, public safety, court developments, organised crime reporting, cybercrime, fraud, scams, and digital abuse. Coverage must not imply guilt before a competent finding.
- **Politics & Power** — governments, elections, public policy, institutions, diplomacy, and accountability.
- **Breaking News** — significant developing events, clearly timestamped and updated as facts are confirmed.
- **World & Geopolitics** — international affairs, conflicts, diplomacy, regional developments, and cross-border issues.
- **Celebrities & Culture** — entertainment, public figures, media, arts, and cultural events, with respect for privacy and proportionality.
- **Business & Economy** — companies, markets, technology, labour, consumer issues, and economic policy.
- **Investigations** — long-form reporting, document-led inquiries, data journalism, explainers, and accountability projects.
- **Science, Technology & Digital Life** — research, platforms, AI, cybersecurity, online communities, and technology's effects.
- **Opinion & Analysis** — clearly labelled commentary and interpretation, separate from straight reporting.
- **Newsletters & Briefings** — curated daily, weekly, topic-specific, and investigative editions.

Coverage is global by ambition, not by an unsupported claim of correspondent presence. Every story must identify its geographic context and sourcing limitations.

## What CASEFILE is building

| Product area                | Purpose                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| Public newsroom and archive | Discover, read, search, and browse published stories and investigations.                      |
| Breaking-news desk          | Publish timestamped updates with visible correction and update history.                       |
| Investigative archive       | Preserve approved dossiers, source registers, evidence, timelines, and findings.              |
| Editorial workspace         | Support authenticated research, drafting, review, and publication workflows.                  |
| Caseboard                   | Organise notes, sources, entities, timelines, and relationships for a story or investigation. |
| AI-assisted research        | Help organise and analyse material while keeping consequential decisions under human control. |
| Newsletters                 | Package reporting into recurring and topic-specific reader editions.                          |
| Visual journalism           | Produce explainers, charts, maps, evidence boards, and presentation assets.                   |

Implementation status varies. Consult the [product and editorial strategy](docs/EDITORIAL_PLATFORM_STRATEGY.md), [Project Handbook](docs/wiki/README.md), and application documentation for the boundary between implemented, experimental, and planned capabilities.

## Accessibility

The newsroom includes accessibility requirements for CASEFILE's public publication and private editorial workspace. Interfaces are designed and tested against WCAG 2.2 Level AA targets, with keyboard access, visible focus, readable contrast, responsive reflow, and assistive-technology review.

## Editorial standards

CASEFILE is not a rumour feed. Speed must never replace verification, and reach must never replace fairness.

1. **Evidence before spectacle.** Do not publish a consequential claim merely because it is viral or widely repeated.
2. **Attribute precisely.** Identify the closest available source and distinguish primary records from commentary and aggregation.
3. **Separate fact from allegation.** An accusation, arrest, charge, investigation, lawsuit, or political claim is not proof of guilt or wrongdoing.
4. **Corroborate consequential claims.** Seek independent confirmation and disclose when sources rely on the same underlying material.
5. **Show uncertainty.** Use clear labels such as Verified, Documented, Reported, Alleged, Disputed, Unverified, Inference, and Unknown.
6. **Give people a fair opportunity to respond.** Seek comment on serious allegations and accurately describe attempts and responses.
7. **Protect privacy and safety.** Avoid doxxing, unnecessary personal data, reckless identification, and foreseeable harm.
8. **Correct visibly.** Preserve material correction notes and update timestamps.
9. **Label journalism types.** News, analysis, opinion, sponsored material, satire, and AI-assisted content must not be confused.
10. **Keep humans accountable.** AI may assist research and production, but it must not autonomously decide guilt, invent sources, or approve high-impact publication.

Read [ETHICS.md](ETHICS.md), [METHODOLOGY.md](METHODOLOGY.md), and [Legal & Ethical Governance Framework](governance/LEGAL_GOVERNANCE.md) before contributing.

## Claim status language

| Label          | Meaning                                                                             |
| -------------- | ----------------------------------------------------------------------------------- |
| **Verified**   | Independently corroborated by reliable evidence within the stated scope.            |
| **Documented** | Directly supported by an identified record or primary source.                       |
| **Reported**   | Attributed to a named publisher or source; not necessarily independently confirmed. |
| **Alleged**    | Asserted by a source or party but not established as fact.                          |
| **Disputed**   | Credible evidence or sources materially conflict.                                   |
| **Unverified** | Not independently substantiated at publication time.                                |
| **Inference**  | An analytical conclusion with reasoning and limits disclosed.                       |
| **Unknown**    | Available evidence does not resolve the question.                                   |

These labels describe claims and evidence, not a person's guilt or innocence.

## Editorial workflow

1. **Tip or assignment** — record the subject, public-interest rationale, urgency, and initial source.
2. **Research and reporting** — gather lawful material, contact relevant parties, and preserve provenance.
3. **Drafting** — separate confirmed facts, allegations, analysis, and unanswered questions.
4. **Verification** — check names, dates, figures, quotations, media, links, context, and source independence.
5. **Editorial and risk review** — assess fairness, privacy, legal exposure, safety, conflicts, and public interest.
6. **Approval** — an authorised human editor records the decision and conditions.
7. **Publication** — publish with category, region, byline, timestamps, source context, and update policy.
8. **Monitoring and correction** — revise responsibly, record material changes, and preserve history.

Breaking-news updates should state what is known, what is not yet known, and when the next meaningful update is expected. Do not fill gaps with speculation.

## Visual identity

The visual system is built around **deep crimson, crisp white, warm off-white, and dark charcoal**.

| Token        | Hex       | Role                                                               |
| ------------ | --------- | ------------------------------------------------------------------ |
| Crimson      | `#A30D2D` | Brand accent, active navigation, restrained breaking-news emphasis |
| Crimson dark | `#78091F` | Hover and pressed states                                           |
| White        | `#FFFFFF` | Cards, reading surfaces, reverse text                              |
| Paper        | `#F5F3EF` | Main editorial canvas                                              |
| Charcoal     | `#191919` | Primary text, masthead, dark navigation                            |
| Slate        | `#55565C` | Secondary text and metadata                                        |
| Rule         | `#DEDAD4` | Dividers and subtle boundaries                                     |

Crimson is an identity colour, not a shortcut for declaring every story urgent. Reserve breaking-news treatments for genuinely significant developments. Status must also be communicated with text, not colour alone.

See [brand/README.md](brand/README.md) for the design system.

## Repository map

```text
CASEFILE/
├── archive/              # Public Astro publishing application
├── brand/                # Brand identity, tokens, and vector assets
├── docs/                 # Product strategy and project handbook
├── governance/           # Legal, privacy, collection, and editorial controls
├── investigations/       # Investigation records and working material
├── platform/             # Services, APIs, intelligence, and security
├── production/           # Editorial production workflow and exhibit masters
├── published-reports/    # Final public-facing reports
├── templates/            # Reusable investigation templates
├── visual-standards/     # Exhibit and publication guidance
└── workbench/            # Editorial and investigation workspace
```

## Current public destinations

- [CASEFILE publication](https://virtuewise.github.io/CASEFILE/)
- [Crime Watch](https://virtuewise.github.io/CASEFILE/crime-watch/)
- [Workspace gateway](https://virtuewise.github.io/CASEFILE/workspace/)

The workspace gateway depends on the separately deployed private application being configured. A public gateway or sign-in link is not proof that all private workspace services are live.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening an issue or pull request. Do not submit private personal information, unlawfully obtained material, or unverified accusations as fact.

## Disclaimer

CASEFILE is an independent publishing and research project, not a law-enforcement agency, court, or substitute for professional legal advice. Publication does not establish criminal liability. All reporting is limited by the evidence, sources, editorial review, and scope disclosed with each story.

## Licensing

Designated software components are licensed under the Apache License 2.0 within the scope defined in [LICENSES.md](LICENSES.md). Editorial content, dossiers, reports, evidence, photographs, recordings, exhibits, brand assets, and third-party materials are not automatically covered by the software licence and remain subject to their own rights and terms.
