# Collection and source intake

CASEFILE collection is intended for bounded, responsible intake of public information relevant to cyber-security research.

## Source categories

Configured source families have included official advisories and public reporting, such as CISA advisories and Known Exploited Vulnerabilities, UK NCSC publications, Australian Cyber Security Centre alerts, and selected public security news publishers.

The exact configured source list and endpoint health can change. Inspect collector configuration and the latest workflow artifacts before relying on a source being active.

## Collection principles

- Use public, documented sources and respect their terms and access constraints.
- Apply timeouts, response-size limits, bounded concurrency and bounded retries.
- Validate response types and payload structure.
- Preserve source URL, publisher, retrieval time and collection diagnostics.
- Make partial failure visible; never represent a partial run as complete.
- Deduplicate without discarding meaningful provenance.
- Do not weaken TLS, redirect controls or host allowlists to bypass source failures.
- Do not collect from private systems, evade access controls or perform intrusive probing.

## Retry policy

Retries should be limited to transient network or timeout failures, bounded in count and delay. HTTP error statuses, invalid payloads, unsafe redirects, TLS failures and size-limit violations should not be retried indiscriminately.

## ACSC feed diagnostic note

The Australian Cyber Security Centre feed has experienced transport/redirect issues in the GitHub Actions environment. Diagnostics observed redirect behavior and HTTP/2 transport errors. This is an environment-specific connectivity issue, not proof that the source itself is unavailable globally.

Do not claim the ACSC source is fixed unless a fresh collector run confirms successful retrieval and parsing.

## Intake is not publication

Collected items are leads for review. They do not establish wrongdoing or factual accuracy. Dossier compilation may create an unpublished draft; it must not approve or publish automatically.

## Archive visibility

Public archive pages should display collection health and editorially approved material only. Private research records, unreviewed leads and restricted evidence must remain outside public output and indexing.
