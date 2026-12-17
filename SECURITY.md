# CASEFILE Security Policy

CASEFILE takes the security, privacy, and integrity of its research platform seriously. This policy describes supported versions, responsible disclosure, response expectations, and how security issues are handled.

## Supported scope

Please report vulnerabilities affecting:

- The CASEFILE repository, website, archive, and editorial tooling.
- The validator package and its command-line interface.
- GitHub Actions workflows, release automation, and package publication.
- CASEFILE-maintained container images and their build configuration.
- Authentication, authorization, dependency, or data-handling weaknesses in maintained components.

Third-party services and dependencies should be reported to their respective maintainers when the issue is not caused by CASEFILE configuration or integration.

## How to report a vulnerability

**Do not report an exploitable vulnerability in a public GitHub issue, discussion, pull request, or social post.**

Use GitHub's private vulnerability reporting for this repository:

1. Open the CASEFILE repository on GitHub.
2. Select **Security**.
3. Select **Report a vulnerability** and submit a private security advisory.
4. Include the affected component, impact, reproduction steps, relevant versions or commit IDs, and any safe proof-of-concept material.

If private vulnerability reporting is unavailable, open a minimal public issue asking the maintainers to provide a private reporting channel. Do not include exploit details, credentials, personal data, or sensitive research material in that issue.

Please do not access, modify, download, or disclose data that does not belong to you. Stop testing if you encounter sensitive information. Do not conduct denial-of-service testing, social engineering, or destructive testing.

## What to include

A useful report includes:

- A concise description and realistic impact.
- Affected files, workflows, versions, or image digests.
- Reproduction steps that do not expose real user data.
- Logs or screenshots with tokens, personal data, and private research details removed.
- Any suggested mitigation, if known.

## Response and remediation targets

The maintainers aim to:

- Acknowledge a report within **5 business days**.
- Complete initial triage within **10 business days**.
- Keep the reporter informed when the assessment or remediation timeline changes.
- Coordinate a fix and disclosure timeline based on severity, exploitability, user exposure, and the availability of a safe mitigation.

These are operational targets, not a guarantee. Complex reports may require additional investigation.

## Severity and remediation

Severity is assessed using exploitability, impact, affected users, exposure, and the sensitivity of information at risk. CVSS may inform the assessment but does not replace contextual judgment.

- **Critical:** active exploitation or severe compromise; immediate containment and an expedited fix.
- **High:** meaningful compromise of confidentiality, integrity, or release security; prioritized remediation.
- **Medium:** limited or conditional impact; remediation in a planned maintenance window.
- **Low:** defense-in-depth or low-impact weakness; tracked for routine maintenance.

Confirmed issues are tracked in a private GitHub Security Advisory where possible. Public remediation notes should identify affected versions, fixed versions, mitigations, and any required user action without disclosing exploit details prematurely.

## Coordinated disclosure

Please allow a reasonable period for assessment and remediation before public disclosure. We will coordinate disclosure with the reporter and, where practical, publish a security advisory after a fix or mitigation is available. We will not ask a reporter to suppress a legitimate finding indefinitely.

## Safe harbor

Good-faith security research consistent with this policy is authorized for the limited purpose of identifying and reporting vulnerabilities in CASEFILE-maintained systems. We will not pursue legal action against researchers who:

- Make a good-faith effort to avoid privacy violations, service disruption, and data destruction.
- Use only accounts and data they own or are explicitly authorized to test.
- Avoid persistence, lateral movement, exfiltration, and public disclosure of sensitive information.
- Report findings promptly through the private channel described above.

This safe harbor does not authorize testing third-party systems or activities prohibited by applicable law.

## Research-material handling

CASEFILE is an investigative research platform. Security reports must not contain confidential source identities, privileged material, unlawfully obtained data, private personal information, or unpublished case files unless strictly necessary and lawfully authorized. Redact samples and use synthetic data wherever possible.

## Platform configuration

Repository administrators should enable GitHub private vulnerability reporting and secret scanning/push protection where available under the repository's plan and settings. The automated workflows provide additional checks; they do not replace these repository-level controls, access reviews, branch protection, or human release approval.

Last reviewed: 2026-12-18.
