import { validateIntelligenceSnapshot } from "./snapshot.mjs";

const MAX_OBSERVATIONS_PER_SOURCE = 500;

function requireIsoDate(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString() !== value) {
    throw new TypeError(`Invalid source health timestamp: ${field}`);
  }
}

function validateObservation(observation, sourceIds) {
  if (!observation || typeof observation !== "object" || Array.isArray(observation)
    || !sourceIds.has(observation.sourceId)
    || !["ok", "error"].includes(observation.status)) {
    throw new TypeError("Source health observation is invalid");
  }
  requireIsoDate(observation.observedAt, "observedAt");
  if (!Number.isFinite(observation.durationMs) || observation.durationMs < 0) {
    throw new TypeError("Source health duration must be non-negative");
  }
  if (observation.status === "ok") {
    if (!Number.isInteger(observation.httpStatus) || observation.httpStatus < 200
      || observation.httpStatus >= 300 || !Number.isInteger(observation.responseBytes)
      || observation.responseBytes < 0) {
      throw new TypeError("Successful source health observation is incomplete");
    }
  } else if (observation.httpStatus !== null || observation.responseBytes !== null) {
    throw new TypeError("Failed source health observations must not invent HTTP telemetry");
  }
}

export function validateSourceHealthHistory(history) {
  if (!history || history.schemaVersion !== 1 || !Array.isArray(history.observations)) {
    throw new TypeError("Source health history is invalid");
  }
  requireIsoDate(history.generatedAt, "generatedAt");
  const sourceIds = new Set();
  const counts = new Map();
  let latestTimestamp = "";
  for (const observation of history.observations) {
    if (observation && typeof observation.sourceId === "string" && observation.sourceId.trim()) {
      sourceIds.add(observation.sourceId);
      counts.set(observation.sourceId, (counts.get(observation.sourceId) ?? 0) + 1);
    }
  }
  const previousBySource = new Map();
  for (const observation of history.observations) {
    validateObservation(observation, sourceIds);
    const previous = previousBySource.get(observation.sourceId);
    if (previous && observation.observedAt < previous) {
      throw new TypeError("Source health observations must be chronologically ordered per source");
    }
    previousBySource.set(observation.sourceId, observation.observedAt);
    if (observation.observedAt > latestTimestamp) latestTimestamp = observation.observedAt;
  }
  for (const count of counts.values()) {
    if (count > MAX_OBSERVATIONS_PER_SOURCE) {
      throw new TypeError("Source health history exceeds the per-source retention limit of 500 observations");
    }
  }
  if (latestTimestamp && latestTimestamp > history.generatedAt) {
    throw new TypeError("Source health history generatedAt precedes its observations");
  }
  return history;
}

export function createSourceHealthHistory(snapshot) {
  validateIntelligenceSnapshot(snapshot);
  const sourceIds = new Set(snapshot.sources.map((source) => source.sourceId));
  const observations = snapshot.sources.map((source) => ({
    sourceId: source.sourceId,
    observedAt: snapshot.generatedAt,
    status: source.status,
    durationMs: source.durationMs ?? 0,
    httpStatus: source.httpStatus ?? null,
    responseBytes: source.responseBytes ?? null,
  }));
  for (const observation of observations) validateObservation(observation, sourceIds);
  return {
    schemaVersion: 1,
    generatedAt: snapshot.generatedAt,
    observations,
  };
}

/**
 * Merge one validated collection run into a previous history document.
 * Callers must persist the returned document with an atomic, tenant-scoped
 * compare-and-swap; this pure helper does not provide durable storage.
 */
export function appendSourceHealthRun(previous, snapshot) {
  const next = createSourceHealthHistory(snapshot);
  if (previous === null || previous === undefined) return next;
  validateSourceHealthHistory(previous);
  const knownIds = new Set([
    ...previous.observations.map((observation) => observation.sourceId),
    ...next.observations.map((observation) => observation.sourceId),
  ]);
  for (const observation of previous.observations) validateObservation(observation, knownIds);
  const lastTimestamp = previous.observations.reduce(
    (latest, observation) => observation.observedAt > latest ? observation.observedAt : latest,
    "",
  );
  if (next.generatedAt <= lastTimestamp || next.generatedAt <= previous.generatedAt) {
    throw new Error("Source health runs must be appended in strictly increasing time order");
  }
  const observations = [...previous.observations, ...next.observations];
  const grouped = new Map();
  for (const observation of observations) {
    const list = grouped.get(observation.sourceId) ?? [];
    list.push(observation);
    grouped.set(observation.sourceId, list.slice(-MAX_OBSERVATIONS_PER_SOURCE));
  }
  return {
    schemaVersion: 1,
    generatedAt: next.generatedAt,
    observations: [...grouped.values()].flat()
      .sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.sourceId.localeCompare(b.sourceId)),
  };
}

export function summarizeSourceHealth(history) {
  validateSourceHealthHistory(history);
  const grouped = new Map();
  for (const observation of history.observations) {
    const list = grouped.get(observation.sourceId) ?? [];
    list.push(observation);
    grouped.set(observation.sourceId, list);
  }
  return [...grouped.entries()].map(([sourceId, entries]) => {
    const ordered = [...entries].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    const successes = ordered.filter((entry) => entry.status === "ok");
    const failures = ordered.filter((entry) => entry.status === "error");
    let consecutiveFailures = 0;
    for (let index = ordered.length - 1; index >= 0 && ordered[index].status === "error"; index -= 1) {
      consecutiveFailures += 1;
    }
    const latest = ordered.at(-1);
    const averageDurationMs = successes.length
      ? Math.round(successes.reduce((sum, entry) => sum + entry.durationMs, 0) / successes.length)
      : null;
    return {
      sourceId,
      observations: ordered.length,
      successfulRuns: successes.length,
      failedRuns: failures.length,
      successRate: ordered.length ? Number((successes.length / ordered.length).toFixed(4)) : 0,
      consecutiveFailures,
      lastObservedAt: latest?.observedAt ?? null,
      lastSuccessfulAt: successes.at(-1)?.observedAt ?? null,
      latestStatus: latest?.status ?? "unknown",
      averageSuccessfulDurationMs: averageDurationMs,
    };
  }).sort((a, b) => a.sourceId.localeCompare(b.sourceId));
}
