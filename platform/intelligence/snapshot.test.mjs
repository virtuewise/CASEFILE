import assert from "node:assert/strict";
import test from "node:test";
import { validateIntelligenceSnapshot } from "./snapshot.mjs";

function snapshot() {
  return {
    schemaVersion: 1,
    generatedAt: "2026-12-22T12:00:00.000Z",
    collector: { name: "CASEFILE public intelligence intake", version: "1.1.0", scope: "curated-public-sources-only" },
    summary: {
      sourcesAttempted: 1, sourcesSucceeded: 1, itemsCollected: 1,
      correlationCandidates: 0, errors: 0,
    },
    sources: [{
      sourceId: "source-a", status: "ok", count: 1,
      httpStatus: 200, durationMs: 42, responseBytes: 512,
    }],
    items: [{
      id: "source-a:item-1", sourceId: "source-a", title: "Publicly reported ransomware incident",
      url: "https://publisher.example.test/report/1", publishedAt: null,
      collectedAt: "2026-12-22T12:00:00.000Z", tags: ["ransomware"],
      assessment: "unverified",
      provenance: { method: "public-feed", feedUrl: "https://publisher.example.test/rss" },
    }],
    correlationSuggestions: [],
    errors: [],
  };
}

test("accepts a consistent, provenance-bearing public intelligence snapshot", () => {
  const value = snapshot();
  assert.equal(validateIntelligenceSnapshot(value), value);
});

test("rejects unsupported versions, invalid timestamps and collector scopes", () => {
  for (const mutate of [
    (value) => { value.schemaVersion = 2; },
    (value) => { value.generatedAt = "yesterday"; },
    (value) => { value.collector.scope = "unrestricted-crawl"; },
  ]) {
    const value = snapshot();
    mutate(value);
    assert.throws(() => validateIntelligenceSnapshot(value));
  }
});

test("rejects missing source telemetry, duplicate IDs and unknown source references", () => {
  const missingTelemetry = snapshot();
  delete missingTelemetry.sources[0].responseBytes;
  assert.throws(() => validateIntelligenceSnapshot(missingTelemetry), /health telemetry/);

  const duplicate = snapshot();
  duplicate.sources.push({ ...duplicate.sources[0] });
  duplicate.summary.sourcesAttempted = 2;
  assert.throws(() => validateIntelligenceSnapshot(duplicate), /Duplicate source ID/);

  const unknown = snapshot();
  unknown.items[0].sourceId = "not-configured";
  assert.throws(() => validateIntelligenceSnapshot(unknown), /unknown source/);
});

test("rejects unsafe URLs, unsupported assessments and scraped article bodies", () => {
  for (const mutate of [
    (value) => { value.items[0].url = "http://publisher.example.test/report"; },
    (value) => { value.items[0].url = "https://user:pass@publisher.example.test/report"; },
    (value) => { value.items[0].assessment = "verified"; },
    (value) => { value.items[0].body = "full scraped article"; },
  ]) {
    const value = snapshot();
    mutate(value);
    assert.throws(() => validateIntelligenceSnapshot(value));
  }
});

test("requires correlation suggestions to remain unverified and reference known items", () => {
  const value = snapshot();
  value.summary.correlationCandidates = 1;
  value.correlationSuggestions = [{
    assessment: "unverified",
    attributionEstablished: false,
    itemIds: ["source-a:item-1", "unknown-item"],
  }];
  assert.throws(() => validateIntelligenceSnapshot(value), /review-only integrity/);
});

test("allows source raw counts to exceed retained items after cross-source deduplication", () => {
  const value = snapshot();
  value.sources.push({
    sourceId: "source-b", status: "ok", count: 1,
    httpStatus: 200, durationMs: 21, responseBytes: 256,
  });
  value.summary.sourcesAttempted = 2;
  value.summary.sourcesSucceeded = 2;
  assert.equal(validateIntelligenceSnapshot(value), value);
});

test("rejects inconsistent source failure records", () => {
  const value = snapshot();
  value.sources[0].status = "error";
  value.sources[0].count = 0;
  value.items = [];
  value.summary.itemsCollected = 0;
  value.summary.sourcesSucceeded = 0;
  value.summary.errors = 0;
  assert.throws(() => validateIntelligenceSnapshot(value), /error records/);
});

test("rejects summary counters that disagree with collected records", () => {
  const value = snapshot();
  value.summary.itemsCollected = 99;
  assert.throws(() => validateIntelligenceSnapshot(value), /summary does not match/);
});
