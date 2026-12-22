import { createHash } from "node:crypto";

const API_ROOT = "https://api.github.com";
const USER_AGENT = "CASEFILE-Public-Intelligence/1.0 (+https://github.com/virtuewise/CASEFILE)";
const MAX_RESPONSE_BYTES = 2_000_000;
const DEFAULT_TIMEOUT_MS = 12_000;
const GHSA_PATTERN = /^GHSA-[23456789cfghjmpqrvwx]{4}-[23456789cfghjmpqrvwx]{4}-[23456789cfghjmpqrvwx]{4}$/i;
const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

function isoDate(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function cleanText(value, limit = 1200) {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}

function stableId(namespace, value) {
  return `${namespace}:${createHash("sha256").update(String(value)).digest("hex").slice(0, 24)}`;
}

function validateOptions({ repositories, maxAdvisories, maxReleasesPerRepository, timeoutMs, now }) {
  if (!Array.isArray(repositories)) throw new TypeError("repositories must be an explicit allowlist array");
  if (repositories.length > 20) throw new RangeError("repositories allowlist cannot exceed 20 targets");
  if (new Set(repositories).size !== repositories.length
    || repositories.some((repo) => typeof repo !== "string" || !REPOSITORY_PATTERN.test(repo)
      || repo.split("/").some((part) => part === "." || part === ".."))) {
    throw new TypeError("repositories must be an explicit allowlist of unique owner/repository identifiers");
  }
  if (!Number.isInteger(maxAdvisories) || maxAdvisories < 1 || maxAdvisories > 100) {
    throw new RangeError("maxAdvisories must be between 1 and 100");
  }
  if (!Number.isInteger(maxReleasesPerRepository) || maxReleasesPerRepository < 0
    || maxReleasesPerRepository > 20) {
    throw new RangeError("maxReleasesPerRepository must be between 0 and 20");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120_000) {
    throw new RangeError("timeoutMs must be between 100 and 120000");
  }
  if (typeof now !== "function" || !(now() instanceof Date) || !Number.isFinite(now().getTime())) {
    throw new TypeError("now must return a valid Date");
  }
}

async function readLimited(response) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("GitHub response exceeded the configured size limit");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("GitHub response exceeded the configured size limit");
      }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function requestJson(url, { fetchImpl, timeoutMs }) {
  const response = await fetchImpl(url, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": USER_AGENT,
    },
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new Error("GitHub redirects are not followed");
  }
  if (!response.ok) {
    await response.body?.cancel();
    const rateLimit = response.headers.get("x-ratelimit-remaining");
    throw new Error(rateLimit === "0"
      ? "GitHub API rate limit exhausted"
      : `GitHub API returned HTTP ${response.status}`);
  }
  const body = await readLimited(response);
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("GitHub API returned malformed JSON");
  }
}

function normalizeAdvisory(advisory, collectedAt) {
  if (!advisory || typeof advisory.ghsa_id !== "string"
    || !GHSA_PATTERN.test(advisory.ghsa_id)
    || typeof advisory.html_url !== "string"
    || !advisory.html_url.startsWith("https://github.com/advisories/")
    || advisory.withdrawn_at) return null;
  const ghsa = advisory.ghsa_id.toUpperCase();
  const packages = Array.isArray(advisory.vulnerabilities)
    ? advisory.vulnerabilities.slice(0, 100).flatMap((entry) => {
      const name = cleanText(entry?.package?.name, 180);
      const ecosystem = cleanText(entry?.package?.ecosystem, 80);
      return name && ecosystem ? [{ name, ecosystem }] : [];
    })
    : [];
  return {
    id: `github-advisory:${ghsa}`,
    sourceId: "github-security-advisories",
    sourceName: "GitHub Security Advisory Database",
    publisher: "GitHub",
    authority: "platform-security-advisory",
    jurisdiction: "International",
    title: cleanText(advisory.summary, 300) || ghsa,
    url: advisory.html_url,
    publishedAt: isoDate(advisory.published_at),
    summary: cleanText(advisory.description),
    tags: [...new Set(["github-security-advisory", "vulnerability",
      ...(advisory.severity ? [`severity-${String(advisory.severity).toLowerCase()}`] : []),
      ...packages.map((entry) => `ecosystem-${entry.ecosystem.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`)])],
    assessment: "documented",
    collectedAt,
    provenance: {
      method: "github-public-security-advisory-api",
      apiUrl: `${API_ROOT}/advisories?ghsa_id=${encodeURIComponent(ghsa)}`,
      advisoryId: ghsa,
      severity: typeof advisory.severity === "string" ? advisory.severity : null,
      cveId: typeof advisory.cve_id === "string" ? advisory.cve_id : null,
      affectedPackages: packages,
    },
  };
}

function normalizeRelease(release, repository, collectedAt) {
  if (!release || !Number.isSafeInteger(release.id) || release.id < 1
    || typeof release.html_url !== "string"
    || !release.html_url.startsWith(`https://github.com/${repository}/releases/tag/`)
    || release.draft || release.prerelease) return null;
  const tag = cleanText(release.tag_name, 120);
  if (!tag) return null;
  return {
    id: stableId(`github-release:${repository}`, release.id),
    sourceId: `github-releases:${repository.toLowerCase()}`,
    sourceName: `Public GitHub releases — ${repository}`,
    publisher: "GitHub repository release metadata",
    authority: "primary-project-metadata",
    jurisdiction: "International",
    title: `${repository} released ${tag}`,
    url: release.html_url,
    publishedAt: isoDate(release.published_at),
    summary: cleanText(release.name || release.body || tag),
    tags: ["github-release", "software-project-metadata"],
    assessment: "unverified",
    collectedAt,
    provenance: {
      method: "github-public-releases-api",
      apiUrl: `${API_ROOT}/repos/${repository}/releases?per_page=20`,
      repository,
      releaseId: release.id,
      tag,
      targetCommitish: cleanText(release.target_commitish, 120),
    },
  };
}

/**
 * Collects only GitHub's public advisory database and releases from an
 * operator-supplied repository allowlist. It never searches users, code,
 * organizations, or arbitrary repositories.
 */
export async function collectGitHubPublicIntelligence({
  repositories = [],
  fetchImpl = fetch,
  now = () => new Date(),
  maxAdvisories = 100,
  maxReleasesPerRepository = 10,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  validateOptions({ repositories, maxAdvisories, maxReleasesPerRepository, timeoutMs, now });
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function");
  const collectedAt = now().toISOString();
  const items = [];
  const errors = [];
  const sources = [];

  const advisoryUrl = `${API_ROOT}/advisories?per_page=${maxAdvisories}&sort=published&direction=desc`;
  try {
    const payload = await requestJson(advisoryUrl, { fetchImpl, timeoutMs });
    if (!Array.isArray(payload)) throw new TypeError("GitHub advisory response must be an array");
    const records = payload.slice(0, maxAdvisories).map((entry) => normalizeAdvisory(entry, collectedAt)).filter(Boolean);
    items.push(...records);
    sources.push({ id: "github-security-advisories", status: "success", recordsCollected: records.length, url: advisoryUrl });
  } catch (error) {
    errors.push({ sourceId: "github-security-advisories", message: error.message });
    sources.push({ id: "github-security-advisories", status: "failed", recordsCollected: 0, url: advisoryUrl });
  }

  for (const repository of maxReleasesPerRepository === 0 ? [] : repositories) {
    const url = `${API_ROOT}/repos/${repository}/releases?per_page=${maxReleasesPerRepository}`;
    try {
      const payload = await requestJson(url, { fetchImpl, timeoutMs });
      if (!Array.isArray(payload)) throw new TypeError("GitHub releases response must be an array");
      const records = payload.slice(0, maxReleasesPerRepository)
        .map((entry) => normalizeRelease(entry, repository, collectedAt)).filter(Boolean);
      items.push(...records);
      sources.push({ id: `github-releases:${repository.toLowerCase()}`, status: "success", recordsCollected: records.length, url });
    } catch (error) {
      errors.push({ sourceId: `github-releases:${repository.toLowerCase()}`, message: error.message });
      sources.push({ id: `github-releases:${repository.toLowerCase()}`, status: "failed", recordsCollected: 0, url });
    }
  }

  const unique = [...new Map(items.map((item) => [item.id, item])).values()];
  return {
    schemaVersion: 1,
    generatedAt: collectedAt,
    items: unique,
    sources,
    errors,
    summary: {
      sourcesAttempted: sources.length,
      sourcesSucceeded: sources.filter((source) => source.status === "success").length,
      sourcesFailed: errors.length,
      itemsCollected: unique.length,
      advisoriesCollected: unique.filter((item) => item.sourceId === "github-security-advisories").length,
      releasesCollected: unique.filter((item) => item.sourceId.startsWith("github-releases:")).length,
    },
  };
}
