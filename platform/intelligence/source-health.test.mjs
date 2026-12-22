import assert from "node:assert/strict";
import test from "node:test";
import {
  appendSourceHealthRun,
  createSourceHealthHistory,
  summarizeSourceHealth,
  validateSourceHealthHistory,
} from "./source-health.mjs";

function makeSnapshot(generatedAt, statuses = ["ok"]) {
  const sources = statuses.map((status, index) => ({
    sourceId: `source-${index + 1}`,
    status,
    count: 0,
    ...(status === "ok" ? {
      httpStatus: 200,
      durationMs: 40 + index * 10,
      responseBytes: 512 + index,
    } : {}),
  }));
  return {
    schemaVersion: 1,
    generatedAt,
    collector: {
      name: "CASEFILE public intelligence intake",
      version: "1.1.0",
      scope: "curated-public-sources-only",
    },
    summary: {
      sourcesAttempted: sources.length,
      sourcesSucceeded: sources.filter((source) => source.status === "ok").length,
      itemsCollected: 0,
      correlationCandidates: 0,
      errors: sources.filter((source) => source.status === "error").length,
    },
    sources,
    items: [],
    correlationSuggestions: [],
    errors: sources.filter((source) => source.status === "error")
      .map((source) => ({ sourceId: source.sourceId, message: "Feed unavailable" })),
  };
}

test("creates a health history from a validated source snapshot", () => {
  const history = createSourceHealthHistory(makeSnapshot("2026-12-22T10:00:00.000Z", ["ok", "error"]));
  assert.equal(history.observations.length, 2);
  assert.deepEqual(history.observations.map((entry) => entry.status), ["ok", "error"]);
  assert.equal(history.observations[1].httpStatus, null);
});

test("appends runs in order and summarizes reliability without claiming source truth", () => {
  const first = createSourceHealthHistory(makeSnapshot("2026-12-22T10:00:00.000Z", ["ok"]));
  const second = appendSourceHealthRun(
    first,
    makeSnapshot("2026-12-22T10:30:00.000Z", ["error"]),
  );
  const summary = summarizeSourceHealth(second)[0];
  assert.equal(summary.observations, 2);
  assert.equal(summary.successfulRuns, 1);
  assert.equal(summary.failedRuns, 1);
  assert.equal(summary.successRate, 0.5);
  assert.equal(summary.consecutiveFailures, 1);
  assert.equal(summary.lastSuccessfulAt, "2026-12-22T10:00:00.000Z");
  assert.equal(summary.latestStatus, "error");
});

test("requires strictly increasing run timestamps", () => {
  const history = createSourceHealthHistory(makeSnapshot("2026-12-22T10:00:00.000Z"));
  assert.throws(() => appendSourceHealthRun(
    history,
    makeSnapshot("2026-12-22T10:00:00.000Z"),
  ), /strictly increasing/);
});

test("rejects malformed prior history and impossible health telemetry", () => {
  assert.throws(() => appendSourceHealthRun(
    { schemaVersion: 1, generatedAt: "invalid", observations: [] },
    makeSnapshot("2026-12-22T10:30:00.000Z"),
  ), /timestamp/);
  const history = createSourceHealthHistory(makeSnapshot("2026-12-22T10:00:00.000Z"));
  history.observations[0].httpStatus = 503;
  assert.throws(() => appendSourceHealthRun(
    history,
    makeSnapshot("2026-12-22T10:30:00.000Z"),
  ), /Successful source health observation/);
});

test("caps per-source observations to a bounded rolling window", () => {
  let history = null;
  const start = Date.parse("2026-12-01T00:00:00.000Z");
  for (let index = 0; index < 505; index += 1) {
    const timestamp = new Date(start + index * 60_000).toISOString();
    history = appendSourceHealthRun(history, makeSnapshot(timestamp));
  }
  assert.equal(history.observations.length, 500);
  assert.equal(history.observations[0].observedAt, new Date(start + 5 * 60_000).toISOString());
});

test("summarizes all-failure sources without inventing a successful timestamp", () => {
  const history = createSourceHealthHistory(makeSnapshot("2026-12-22T10:00:00.000Z", ["error"]));
  const summary = summarizeSourceHealth(history)[0];
  assert.equal(summary.successRate, 0);
  assert.equal(summary.lastSuccessfulAt, null);
  assert.equal(summary.averageSuccessfulDurationMs, null);
  assert.equal(summary.consecutiveFailures, 1);
});


test("validates persisted source health history ordering and retention bounds", () => {
  const history = createSourceHealthHistory(makeSnapshot("2026-12-22T10:00:00.000Z"));
  assert.equal(validateSourceHealthHistory(history), history);

  const future = structuredClone(history);
  future.observations[0].observedAt = "2026-12-22T11:00:00.000Z";
  assert.throws(() => validateSourceHealthHistory(future), /precedes its observations/);

  const malformed = structuredClone(history);
  malformed.observations[0].durationMs = -1;
  assert.throws(() => validateSourceHealthHistory(malformed), /duration/);

  const tooMany = structuredClone(history);
  tooMany.observations = Array.from({ length: 501 }, (_, index) => ({
    ...history.observations[0],
    observedAt: new Date(Date.parse("2026-12-22T00:00:00.000Z") + index * 60_000).toISOString(),
  }));
  tooMany.generatedAt = tooMany.observations.at(-1).observedAt;
  assert.throws(() => validateSourceHealthHistory(tooMany), /retention limit/);
});
