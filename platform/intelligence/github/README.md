# CASEFILE GitHub public intelligence connector

This connector adds a narrow, review-only integration with GitHub's supported public REST API. It is designed to enrich CASEFILE's existing intelligence workflow with platform-published security advisories and release metadata from an operator-selected repository allowlist.

## Included data

- GitHub Security Advisory Database entries from the public `GET /advisories` endpoint.
- Public, non-draft, non-prerelease release metadata from explicitly configured `owner/repository` targets.
- GHSA/CVE identifiers, advisory severity, affected package ecosystem/name, publication time, release tag, source URLs and retrieval provenance.

Advisory records are labelled `documented` to describe the existence of a published GitHub advisory record, not to imply criminal conduct. Release records are `unverified` project metadata. Neither source produces a person-level risk score, actor attribution or allegation.

## Deliberate scope limits

The collector does not search GitHub users, organizations, code, commits, issues, pull requests, or arbitrary repositories. It does not infer intent from a project's name, programming language, security tooling, exploit proof-of-concept, or release activity. It does not collect contributor identities or raw release bodies.

Private repository and organization data are out of scope for this public collector. A future private integration must use a GitHub App installed by the repository/organization owner, with explicit, minimum read-only permissions and short-lived installation tokens. No token or credential is required by this module.

The collector does not bypass rate limits, retry around access restrictions, follow redirects, execute code, test vulnerabilities, download assets, or publish findings. A failed or rate-limited source is reported as failed and left for a later scheduled run.

## Usage

```js
import { collectGitHubPublicIntelligence } from "./collector.mjs";

const snapshot = await collectGitHubPublicIntelligence({
  repositories: ["owner/project"], // operator-maintained allowlist only
});
```

The returned snapshot has a versioned envelope, generated timestamp, source status, bounded items, error summaries and collection counters. Items retain stable identifiers and source provenance and can be adapted into the existing intelligence snapshot/review pipeline. Validate at the ingestion boundary before persistence.

## Scheduled collection

`.github/workflows/github-intelligence.yml` runs twice hourly and can be started manually. It calls `collect.mjs` and uploads a short-lived, seven-day GitHub Actions artifact for analyst review. It does not write collected intelligence into the public archive or a durable private case database.

To add release metadata for specific public repositories, configure the repository Actions variable `CASEFILE_GITHUB_REPOSITORIES` as a comma-separated list of exact `owner/repository` identifiers. Leave it unset to collect only GitHub's public security advisories. This variable is an explicit collection allowlist, not a search query.

## Limits and operational requirements

- Advisory page size: 1–100 records per request.
- Release page size: 0–20 records per allowlisted repository.
- Each response is limited to 2 MB and each request has a bounded timeout.
- Requests use GitHub's documented API version header and a descriptive user agent.
- No automatic retry is performed; respect GitHub's rate-limit response and schedule subsequent collection with backoff at the workflow layer.
- Public API availability and rate limits vary. Configure a GitHub App only when a later, explicitly authorized use case requires it.

## Run tests

```sh
node --test platform/intelligence/github/*.test.mjs
```

## Research integrity

GitHub Developer Program membership is for developers building GitHub integrations; it does not grant platform-wide access to private repositories, developer accounts, or investigative surveillance capabilities. Access remains limited to public API data and permissions explicitly granted through an installation. Public security research and dual-use tools are not evidence of unlawful conduct. Every collected item is a source lead, not a conclusion, and must pass human review before it can support a dossier.
