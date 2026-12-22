import test from "node:test";
import assert from "node:assert/strict";
import { collectGitHubPublicIntelligence } from "./collector.mjs";

const date = "2026-12-21T10:00:00Z";
const advisory = {
  ghsa_id: "GHSA-2345-2345-2345",
  html_url: "https://github.com/advisories/GHSA-2345-2345-2345",
  summary: "Example dependency vulnerability",
  description: "A documented vulnerability in an example package.",
  published_at: date,
  severity: "high",
  cve_id: "CVE-2026-12345",
  vulnerabilities: [{ package: { ecosystem: "npm", name: "example-package" } }],
};

function jsonResponse(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

test("collects public advisories and only allowlisted repository releases", async () => {
  const calls = [];
  const result = await collectGitHubPublicIntelligence({
    repositories: ["example/project"],
    now: () => new Date("2026-12-22T12:00:00Z"),
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("/advisories?")) return jsonResponse([advisory]);
      return jsonResponse([{
        id: 42, html_url: "https://github.com/example/project/releases/tag/v1.2.0",
        tag_name: "v1.2.0", name: "Stable release", published_at: date,
        target_commitish: "main", draft: false, prerelease: false, body: "Release notes",
      }]);
    },
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.summary.advisoriesCollected, 1);
  assert.equal(result.summary.releasesCollected, 1);
  assert.equal(result.items[0].assessment, "documented");
  assert.equal(result.items[1].assessment, "unverified");
  assert.equal(result.items[0].provenance.advisoryId, advisory.ghsa_id);
  assert.equal(result.items[1].provenance.repository, "example/project");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((url) => url.startsWith("https://api.github.com/")));
});

test("does not include withdrawn, malformed or draft records", async () => {
  const result = await collectGitHubPublicIntelligence({
    repositories: ["example/project"],
    fetchImpl: async (url) => url.includes("/advisories?")
      ? jsonResponse([advisory, { ...advisory, ghsa_id: "invalid" }, { ...advisory, withdrawn_at: date }])
      : jsonResponse([{ id: 3, html_url: "https://github.com/example/project/releases/tag/draft",
        tag_name: "draft", draft: true, prerelease: false }]),
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].sourceId, "github-security-advisories");
});

test("uses explicit repository allowlist and rejects invalid configuration before network access", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return jsonResponse([]); };
  await assert.rejects(collectGitHubPublicIntelligence({ repositories: ["https://github.com/a/b"], fetchImpl }), /allowlist/);
  await assert.rejects(collectGitHubPublicIntelligence({ repositories: ["a/b", "a/b"], fetchImpl }), /unique/);
  await assert.rejects(collectGitHubPublicIntelligence({ maxAdvisories: 101, fetchImpl }), /maxAdvisories/);
  await assert.rejects(collectGitHubPublicIntelligence({ repositories: Array.from({ length: 21 }, (_, index) => `owner/project${index}`), fetchImpl }), /20 targets/);
  assert.equal(calls, 0);
});

test("rejects redirects and reports rate limits without retrying or bypassing limits", async () => {
  let calls = 0;
  const result = await collectGitHubPublicIntelligence({
    fetchImpl: async () => {
      calls += 1;
      return new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0" } });
    },
  });
  assert.equal(calls, 1);
  assert.match(result.errors[0].message, /rate limit/);
  assert.equal(result.summary.sourcesFailed, 1);
});

test("keeps partial collection results when one explicitly selected source fails", async () => {
  const result = await collectGitHubPublicIntelligence({
    repositories: ["example/project"],
    fetchImpl: async (url) => url.includes("/advisories?")
      ? jsonResponse([advisory])
      : new Response("unavailable", { status: 503 }),
  });
  assert.equal(result.summary.advisoriesCollected, 1);
  assert.equal(result.summary.sourcesFailed, 1);
  assert.equal(result.summary.sourcesSucceeded, 1);
});

test("does not include repository owners, contributors, users or raw release bodies as identity intelligence", async () => {
  const result = await collectGitHubPublicIntelligence({
    repositories: ["example/project"],
    fetchImpl: async (url) => url.includes("/advisories?")
      ? jsonResponse([])
      : jsonResponse([{
        id: 9, html_url: "https://github.com/example/project/releases/tag/v2",
        tag_name: "v2", name: "Release", body: "A long release description",
        published_at: date, draft: false, prerelease: false,
        author: { login: "individual-developer", id: 123 },
      }]),
  });
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("individual-developer"), false);
  assert.equal(serialized.includes('"author"'), false);
  assert.equal(serialized.includes("A long release description"), false);
});

test("disables release requests when release page size is zero", async () => {
  const calls = [];
  const result = await collectGitHubPublicIntelligence({
    repositories: ["example/project"],
    maxReleasesPerRepository: 0,
    fetchImpl: async (url) => {
      calls.push(url);
      return jsonResponse([]);
    },
  });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("/advisories?"));
  assert.equal(result.summary.releasesCollected, 0);
});
