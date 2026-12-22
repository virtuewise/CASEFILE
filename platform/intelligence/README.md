# Continuous public cyber intelligence intake

CASEFILE's public-source collector periodically gathers new items from a reviewed set of government advisories, national cyber-security agencies, and established security reporting outlets. The scheduled GitHub Actions workflow runs every 30 minutes and can also be started manually.

## What it collects

The initial source set includes CISA cybersecurity advisories, UK NCSC reports, Australian Cyber Security Centre alerts, BleepingComputer, Krebs on Security, The Record, and Sophos News. Source definitions, publisher, jurisdiction, authority class, feed URL, and topic tags are maintained in sources.mjs.

The collector supports RSS/Atom and JSON catalogues. Feed entries are deduplicated by normalized URL, including removal of common tracking parameters. They retain publisher, source URL, collection timestamp, valid publication timestamps, and provenance.

Invalid dates and malformed catalogue entries do not discard otherwise valid records. Article metadata enrichment is limited to configured source hosts, applies robots.txt rules, and does not follow links from article pages.

Source definitions and options are validated before network access. Fetches have explicit timeouts and streamed byte limits; redirects and IP-literal destinations are rejected. The parser bounds records per source and metadata fetches per run.

## Safety and research integrity

- Only HTTPS endpoints on the curated host allowlist are fetched.
- Redirects are rejected rather than followed.
- No arbitrary URL input, search-engine scraping, dark-web access, account login, credential collection, port scanning, exploit testing, malware execution, or form submission is performed.
- Response size, request duration, and article-enrichment count are bounded.
- Article enrichment is limited to one page (depth 1) per feed item and only runs when the source is configured for it.
- Robots.txt disallow rules are respected; if the robots policy cannot be read, article enrichment fails closed.
- Items are leads, not findings. News language and keyword tags are not proof of criminal conduct.
- A source's authority class describes the publisher, not the truth of every statement it publishes.
- The collector does not create investigation, claim, evidence, entity, or publication records and does not automatically publish content.
- Collection snapshots are uploaded as short-lived GitHub Actions artifacts for analyst review, retained for seven days. They are not a permanent database or a confidential case store.

## Output contract

The JSON snapshot contains schemaVersion and generatedAt, a run summary, per-source status and health telemetry (HTTP status, request duration, and response size), an items array, bounded correlation analysis metadata, and review suggestions. Each item retains a stable source-scoped ID, title, URL, publisher, jurisdiction, publication time, summary, topic tags, assessment, and provenance.

Before an artifact is written, snapshot.mjs validates source and item identifiers, cross-record references, URL safety, timestamps, assessment vocabulary, per-source counts, health telemetry, failure records, correlation review boundaries, and summary counters.

The validator rejects embedded article bodies and inconsistent provenance. This is a structural integrity check, not a verification of the underlying reporting.

Cross-source correlation is deliberately conservative and deterministic. It proposes review candidates only when records from different sources share multiple meaningful title terms, a topic tag, and compatible publication dates.

Similarity scores are retrieval aids, not probabilities. Every candidate remains unverified, explicitly requires human review, and never establishes actor identity or attribution. At most 500 of the newest collected records are considered per run; omitted records remain in the collection snapshot.

Public reporting leads are labelled unverified. A catalogue entry may be labelled documented to describe the catalogue's published record, not a claim of criminal guilt. Optional crawl metadata records whether article enrichment succeeded or was skipped.

No scraped article body is stored. The collector stores only metadata and feed summaries.

## Analyst review boundary

review.mjs builds a deterministic, in-memory queue from a validated collection snapshot. Analysts can accept an item as a lead, dismiss it with a rationale, or mark it as a duplicate of another item in the same queue. Each terminal decision records the analyst identifier, decision, rationale, and timestamp.

Accepted lead proposals preserve the original source item ID and provenance. A proposal is always labelled unverified, including when its underlying catalogue record is documented. Accepting a lead does not create a case record, prove a crime, establish attribution, or publish anything.

The module is a pure transition boundary, not durable storage or authorization. A production integration must call it only after server-side authentication and workspace authorization, then persist decisions through a tenant-scoped repository and append-only audit service. Client-provided analyst IDs must never be trusted.

## Source health history

source-health.mjs converts validated collection snapshots into timestamped per-source health observations. It supports ordered run appends, a bounded rolling window of 500 observations per source, and summaries including successful/failed run counts, observed success rate, consecutive failures, last successful observation, and average successful response duration.

Persisted histories are validated for observation integrity, chronological ordering, and the per-source retention bound before use. These measurements describe collector availability and transport performance only. They do not rate publisher credibility, validate reporting, or establish the accuracy of an intelligence item.
A failed collection is represented without inventing an HTTP status or response size.

The history functions are deterministic and vendor-neutral. They do not persist data themselves. A production service must store the returned history in a private, tenant-scoped repository with atomic revision checks and append-only audit events. The current scheduled workflow still emits short-lived collection artifacts; it does not yet maintain cross-run durable health history.

## Private intelligence persistence boundary

repository.mjs adds a provider-neutral server repository boundary for loading an investigation-scoped intelligence inbox and recording analyst review decisions. It requires a trusted request context created by the server request-context resolver; browser-provided actor IDs, roles, and workspace IDs are not accepted as authority.

Every adapter call receives both workspace and investigation identifiers. The adapter must enforce both in database predicates and row-level security. Review writes use an expected revision and require the adapter to atomically compare-and-swap the review queue and append the supplied audit event in one transaction. A stale revision fails closed rather than overwriting another analyst's work.

The adapter contract deliberately does not implement a database, session provider, encryption, or audit store. Production adapters must additionally enforce private storage policies, encryption at rest, retention rules, operational monitoring, and transactional audit guarantees. The in-memory tests demonstrate the boundary contract only; they are not evidence of production persistence.

## Obsidian Record intelligence inbox projection

`inbox.mjs` composes a validated collection snapshot, analyst review queue, correlation suggestions, and optional source-health history into a read-only workbench view model.

It exposes queue counts, source status, item provenance, review decisions, lead proposals, and the correlation candidates associated with each item.

Query helpers filter the projection by text, review status, source, or topic without mutating records.

The inbox projection is not an authorization layer and does not persist data. A private server route must authenticate the analyst, authorize workspace membership, and scope repository reads to that workspace before composing the view.

Client-side filters are convenience features, never access controls. The model preserves unverified assessments and does not turn correlation candidates into attribution claims.

Requires the Node.js version pinned in the repository's .nvmrc.

    node --test platform/intelligence/*.test.mjs
    node platform/intelligence/collect.mjs --out=./casefile-intelligence-review.json

The collector has no third-party runtime dependencies. Treat output as untrusted external content: escape it in user interfaces, validate URLs again before opening them, and never render source HTML.

## Intelligence-to-dossier handoff

`dossier.mjs` compiles analyst-accepted public-source leads into deterministic, unpublished archive dossier drafts. Each draft carries the original source URL, feed provenance, publisher, collection/publication dates, an evidence record, a narrowly worded source-publication claim, a chronology entry, and explicit source-to-evidence-to-claim relationships.

The handoff is deliberately review-gated:

1. Public collection creates unverified source items.
2. An analyst may accept an item as a lead with a recorded rationale.
3. The compiler creates a `Researching` dossier with `published: null`, `review.status: in-review`, and no publication authorization.
4. Investigators add corroborating and contradictory sources, evidence, claims, entities, chronology, and relationship records.
5. A separate human editorial review and the archive's strict publication validator must approve a dossier before it can enter the public site.

A lead acceptance is not a finding that the reported activity occurred. The compiler never upgrades an allegation to verified, never identifies a suspect from a keyword match, and never sets a dossier to `Approved` or `Published`. Pending, dismissed, and duplicate items are not compiled. Drafts must remain in private storage; do not commit unreviewed intelligence dossiers to this public repository.

### Generating private dossier drafts

The scheduled collector now writes both the validated source snapshot and a pending analyst-review queue into the short-lived workflow artifact. The queue is a starting point for review; it is not a durable inbox.

After an authorized analyst has made and persisted an `accept-as-lead` decision in a trusted review system, the queue can be compiled into private staging:

    node platform/intelligence/compile-dossiers.mjs \
      --in=/secure/input/review-queue.json \
      --out=/secure/private/casefile-dossier-drafts

The command refuses to write drafts under `archive/`, creates restrictive
directory/file permissions where supported, and never edits public archive
content. Pending, dismissed, and duplicate items produce no dossier.

The current workflow does not provide a secure persistent analyst review
service or carry decisions between scheduled runs. That requires a production
private storage adapter and authenticated workbench integration.
