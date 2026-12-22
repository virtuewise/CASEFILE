import test from "node:test";
import assert from "node:assert/strict";
import { validatePublicIntelligenceBriefing } from "../scripts/validate-intelligence-publication.mjs";

const valid = {
  id: "briefing-001",
  slug: "briefing-001",
  title: "A documented security advisory",
  summary: "A concise source-attributed summary that preserves the original reporting context and does not claim more than the source establishes.",
  status: "Published",
  fictional: false,
  assessment: "documented",
  publisher: "Cybersecurity and Infrastructure Security Agency",
  sourceId: "cisa-advisories",
  sourceName: "CISA Cybersecurity Advisories",
  sourceUrl: "https://www.cisa.gov/cybersecurity-advisories/example",
  sourcePublishedAt: "2026-12-20T10:00:00Z",
  collectedAt: "2026-12-20T10:10:00Z",
  tags: ["advisory", "vulnerability"],
  review: { status: "approved", reviewer: "editor-01", reviewedAt: "2026-12-21T10:00:00Z" },
  publication: { status: "published", approvedBy: "editor-01", publishedAt: "2026-12-21T12:00:00Z" }
};

test("approved source-attributed briefing passes public release policy", () => {
  assert.deepEqual(validatePublicIntelligenceBriefing(valid), []);
});

test("pending and unverified intake cannot enter the public dataset", () => {
  const issues = validatePublicIntelligenceBriefing({
    ...valid,
    assessment: "unverified",
    review: { status: "pending" },
    publication: { status: "pending" }
  });
  assert.ok(issues.some((issue) => issue.includes("assessment")));
  assert.ok(issues.some((issue) => issue.includes("review.status")));
  assert.ok(issues.some((issue) => issue.includes("publication.status")));
});

test("briefings cannot use unregistered source hosts", () => {
  const issues = validatePublicIntelligenceBriefing({
    ...valid,
    sourceUrl: "https://example.invalid/report"
  });
  assert.ok(issues.some((issue) => issue.includes("sourceUrl host")));
});

test("full article text is rejected from public briefing records", () => {
  const issues = validatePublicIntelligenceBriefing({ ...valid, body: "Full scraped article body" });
  assert.ok(issues.some((issue) => issue.includes("full article content")));
});

test("unregistered source identifiers are rejected", () => {
  const issues = validatePublicIntelligenceBriefing({ ...valid, sourceId: "unregistered-feed" });
  assert.ok(issues.some((issue) => issue.includes("sourceId is not in the curated source registry")));
});
