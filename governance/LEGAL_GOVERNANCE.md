# CASEFILE Legal & Ethical Governance Framework

**Status:** Project governance standard  
**Applies to:** CASEFILE contributors, maintainers, research workflows, crawlers, archive systems, and public-facing publications  
**Review trigger:** At least annually, and whenever relevant law, project capabilities, or risk materially changes

This framework supplements [ETHICS.md](../ETHICS.md), [METHODOLOGY.md](../METHODOLOGY.md), and [CONTRIBUTING.md](../CONTRIBUTING.md). If requirements conflict, follow the more protective rule and escalate the conflict to maintainers before proceeding.

> CASEFILE investigates, documents, preserves, analyses, and reports. It does not authorize or conduct unauthorized access, interception, disruption, retaliation, or vigilantism.

This is an operational project policy, not legal advice or a determination that a particular activity is lawful. Applicable requirements depend on facts, jurisdiction, data, and processing purpose. Obtain qualified legal advice for uncertain or high-risk activity.

## 1. Governance and accountability

- Every investigation must have a named accountable editor or maintainer, a written public-interest rationale, defined scope, and documented approval before collection begins.
- Record the purpose, sources, collection method, access permissions, data categories, expected risks, retention plan, and publication plan.
- Assign least-privilege access. Review access when roles change and revoke it when no longer needed.
- Keep an audit trail of material collection, access, transformations, exports, editorial decisions, corrections, and deletion actions.
- Do not represent CASEFILE as a law-enforcement agency, regulator, court, or official investigative authority.

## 2. South African legal-awareness baseline

For work connected to South Africa, assess the relevance of, at minimum:

- The [Protection of Personal Information Act 4 of 2013 (POPIA)](https://www.gov.za/documents/protection-personal-information-act), including lawful processing, purpose limitation, minimality, retention, openness, security safeguards, data-subject rights, and cross-border transfer requirements where applicable.
- The [Cybercrimes Act 19 of 2020](https://www.gov.za/documents/cybercrimes-act-19-2020-english-afrikaans-01-jun-2021), particularly in relation to unlawful access, interception, interference, and handling or disclosure of data connected to offences.
- Copyright, database rights, contractual terms, confidentiality, defamation, court orders, and other applicable laws that may affect collection, retention, analysis, and publication.

This list is not exhaustive. Public availability does not, by itself, settle whether collection, further processing, republication, or retention is lawful. A source's terms, sensitivity, context, and the purpose of use must be assessed.

## 3. Collection and crawler controls

All automated collection must be limited to an approved source and purpose.

### Required controls

- Collect only publicly accessible material or material for which CASEFILE has documented authorization.
- Respect authentication boundaries, access controls, robots directives where applicable, contractual restrictions, and explicit no-crawl or removal requests; do not attempt to evade technical restrictions.
- Do not bypass paywalls, login gates, CAPTCHAs, rate limits, IP blocks, or other access restrictions.
- Do not submit forms, create accounts, message users, trigger transactions, or otherwise interact with a target site unless separately authorized and documented.
- Use conservative request rates, bounded concurrency, request timeouts, retry limits, and an identifiable user agent with project contact information where practical.
- Do not crawl private networks, localhost, link-local, cloud metadata endpoints, or arbitrary user-supplied internal URLs. Validate and restrict destinations to mitigate SSRF and redirect-based access to internal services.
- Re-check redirects and resolved addresses at every hop; block non-public IP ranges and unsafe schemes.
- Keep source URL, retrieval time, response metadata, collector version, and relevant crawl-policy decision with each retained record.
- Provide a process to pause a source, stop a crawl, and remove or quarantine material when a credible legal, privacy, or safety concern is raised.

Crawler speed or coverage must never override access restrictions, evidence integrity, or safety. Do not describe robots.txt as a legal permission grant; it is one input to source policy, not a substitute for authorization or legal review.

## 4. Personal information and sensitive data

Apply data minimization from collection through publication.

- Do not intentionally collect credentials, authentication tokens, payment-card data, private communications, identity-document numbers, or private datasets.
- Avoid collecting personal information that is not necessary to the documented public-interest purpose.
- Treat information about victims, minors, witnesses, private individuals, health, finances, precise location, and family relationships as high risk.
- Do not publish private contact details, residential addresses, precise live locations, identity documents, or other information that could facilitate targeting.
- Separate identifying information from working analysis where feasible, and restrict access to any retained sensitive source material.
- Redact sensitive data from logs, screenshots, exports, issue reports, test fixtures, and public examples.
- Do not infer identity from weak signals or publish identity matches without strong corroboration and a documented necessity.
- Establish a retention period for each data category. Delete or securely dispose of material when it is no longer necessary, subject to a documented legal hold or other valid retention requirement.

Where personal information is processed, document the applicable purpose and lawful basis and assess whether a privacy impact assessment or specialist advice is needed. Do not assume that an open-source or public-interest label automatically creates an exemption.

## 5. Evidence handling and chain of custody

For each material evidence item, preserve:

- stable evidence identifier;
- source and original URL, where applicable;
- collection date and time in UTC;
- collector or automated collector identity/version;
- acquisition method and authorization basis;
- original filename, media type, and size where applicable;
- cryptographic hash (preferably SHA-256) for retained files;
- storage location and access restrictions;
- each transfer, access, transformation, redaction, or export;
- known limitations, authenticity concerns, and related claims.

Keep original material unchanged where lawful and safe. Store working copies separately. Record every transformation and retain the original hash. A matching hash supports file-integrity checking after hashing; it does not prove authorship, origin, truth, or legal admissibility.

Never fabricate, backdate, silently replace, or selectively alter evidence. If integrity or provenance is uncertain, mark the item accordingly and do not overstate its evidentiary value.

## 6. Claims, allegations, and publication gates

Before publishing a consequential claim, the responsible editor must verify that:

1. the claim is narrowly and neutrally worded;
2. its closest available source is identified;
3. material supporting and contradicting evidence has been considered;
4. source independence and reliability have been assessed;
5. uncertainty and limitations are visible;
6. allegations are clearly distinguished from official findings and court outcomes;
7. the subject has been offered a fair opportunity to respond where appropriate, safe, and practicable;
8. privacy, defamation, copyright, confidentiality, and foreseeable harm have been reviewed;
9. sensitive details have been removed unless publication is demonstrably necessary and legally reviewed;
10. the report includes a correction route and version history.

No individual should be described as guilty unless accurately reporting an authoritative legal finding and its status. Association, shared infrastructure, an online handle, a payment trail, or a single source does not alone establish identity, intent, or criminal responsibility.

High-risk publications require review by a second editor and qualified legal advice before release.

## 7. Vulnerability and incident handling

- Do not test a suspected vulnerability against a third-party system without explicit authorization and a defined scope.
- Do not exploit, persist, exfiltrate, modify, or disrupt a system to validate a claim.
- Keep sensitive vulnerability details out of public issues and pull requests.
- Notify maintainers privately through an established channel, including only the minimum information needed to assess the report.
- If no private reporting channel is available, do not submit sensitive technical details to the public repository.
- For accidental collection or exposure of credentials or sensitive personal information, stop the affected process, restrict access, preserve necessary audit records, notify maintainers, and follow the incident response and applicable notification obligations.
- Do not copy exposed secrets into logs, test cases, commits, or reports. Rotate or revoke secrets only through an authorized owner.

## 8. Third-party rights and reuse

A public URL, screenshot, archive copy, or citation does not grant permission to republish or relicense the underlying material. Follow [LICENSES.md](../LICENSES.md), preserve attribution and notices, assess applicable terms and rights, and obtain permission when required. Prefer linking to original sources over reproducing substantial protected content.

## 9. Requests, complaints, and corrections

Maintain a documented route for people to raise privacy, accuracy, safety, rights, and correction concerns.

For each request:

- acknowledge and log it without unnecessarily reproducing sensitive information;
- verify the request and identify affected material;
- restrict access or temporarily pause publication when credible risk warrants it;
- assess legal obligations, public interest, accuracy, and potential harm;
- record the decision, responsible reviewer, and reasons;
- correct, redact, annotate, restrict, or remove material where appropriate;
- communicate the outcome when safe and appropriate.

Do not promise deletion where legal preservation duties, valid holds, or other obligations may apply. Escalate contested or high-risk requests for qualified legal review.

## 10. Review checklist

Use this checklist before starting a new investigation or materially expanding collection:

- [ ] Public-interest purpose and scope documented.
- [ ] Accountable editor/maintainer assigned.
- [ ] Sources and access/authorization basis recorded.
- [ ] Crawler restrictions and technical safety controls checked.
- [ ] Personal and sensitive data risks assessed.
- [ ] Retention and access-control plan defined.
- [ ] Evidence provenance and integrity method defined.
- [ ] Publication, response, and correction plan established.
- [ ] Legal review obtained where risk or uncertainty requires it.

Use this checklist before publication:

- [ ] Consequential claims have traceable evidence.
- [ ] Contradictory evidence and uncertainty are addressed.
- [ ] Allegations are not presented as findings of guilt.
- [ ] Privacy, safety, defamation, confidentiality, and rights reviewed.
- [ ] Sensitive information and metadata redacted.
- [ ] Visuals and AI-assisted material accurately labelled.
- [ ] Second-editor review completed for high-risk material.
- [ ] Correction route and change log included.

## 11. Ownership and review

Maintainers are responsible for applying this framework and recording exceptions. Exceptions must be specific, time-limited, justified, and approved before the relevant activity. No exception may authorize unlawful access, harassment, credential theft, or deliberate exposure of vulnerable people.

Review this framework at least annually and after material changes to the law, collection systems, data categories, or project risk profile.
