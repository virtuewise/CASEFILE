import { isDeepStrictEqual } from "node:util";
import {
  createIntelligenceReviewQueue,
  validateIntelligenceReviewQueue,
} from "./review.mjs";
import { summarizeSourceHealth } from "./source-health.mjs";
import { validateIntelligenceSnapshot } from "./snapshot.mjs";

/**
 * Build a read-only Obsidian Record inbox projection from collector and
 * analyst-review data. This is a presentation model, not an authorization
 * boundary; private server routes must authorize every read before calling it.
 */
export function createIntelligenceInbox(snapshot, {
  reviewQueue = null,
  sourceHealthHistory = null,
} = {}) {
  validateIntelligenceSnapshot(snapshot);
  const queue = reviewQueue ?? createIntelligenceReviewQueue(snapshot);
  validateIntelligenceReviewQueue(queue);
  if (queue.entries.length !== snapshot.items.length) {
    throw new Error("Review queue must contain exactly the snapshot items");
  }
  if (queue.generatedAt !== snapshot.generatedAt) {
    throw new Error("Review queue and collection snapshot timestamps do not match");
  }
  const health = sourceHealthHistory === null
    ? [] : summarizeSourceHealth(sourceHealthHistory);
  const healthBySource = new Map(health.map((entry) => [entry.sourceId, entry]));
  const queueById = new Map(queue.entries.map((entry) => [entry.itemId, entry]));

  // Index once rather than scanning every correlation for every item. Keep
  // correlation insertion order and membership order exactly as supplied.
  const correlationIdsByItem = new Map();
  for (const suggestion of snapshot.correlationSuggestions) {
    for (const itemId of suggestion.itemIds) {
      const ids = correlationIdsByItem.get(itemId);
      if (ids) ids.push(suggestion.id);
      else correlationIdsByItem.set(itemId, [suggestion.id]);
    }
  }

  const items = snapshot.items.map((item) => {
    const review = queueById.get(item.id);
    if (!review || !isDeepStrictEqual(review.item, item)) {
      throw new Error("Review queue does not exactly match the collection snapshot");
    }
    return {
      id: item.id,
      sourceId: item.sourceId,
      title: item.title,
      summary: item.summary ?? "",
      url: item.url,
      publishedAt: item.publishedAt,
      collectedAt: item.collectedAt,
      tags: [...item.tags],
      assessment: item.assessment,
      provenance: structuredClone(item.provenance),
      reviewStatus: review.status,
      decision: review.decisions.at(-1) ?? null,
      leadProposal: review.leadProposal ? structuredClone(review.leadProposal) : null,
      correlationIds: correlationIdsByItem.get(item.id) ?? [],
      sourceHealth: healthBySource.get(item.sourceId) ?? null,
    };
  });
  const counts = {
    total: items.length,
    pending: items.filter((item) => item.reviewStatus === "pending").length,
    accepted: items.filter((item) => item.reviewStatus === "accepted").length,
    dismissed: items.filter((item) => item.reviewStatus === "dismissed").length,
    duplicates: items.filter((item) => item.reviewStatus === "duplicate").length,
    correlationCandidates: snapshot.correlationSuggestions.length,
    sources: snapshot.sources.length,
    sourceFailures: snapshot.sources.filter((source) => source.status === "error").length,
  };
  return {
    schemaVersion: 1,
    generatedAt: snapshot.generatedAt,
    counts,
    sources: snapshot.sources.map((source) => ({
      sourceId: source.sourceId,
      status: source.status,
      itemCount: source.count,
      health: healthBySource.get(source.sourceId) ?? null,
    })),
    items,
    correlations: structuredClone(snapshot.correlationSuggestions),
  };
}

/** Filter an inbox projection without mutating or reclassifying its records. */
export function queryIntelligenceInbox(inbox, {
  text = "",
  status = "all",
  sourceId = null,
  topic = null,
} = {}) {
  if (!inbox || inbox.schemaVersion !== 1 || !Array.isArray(inbox.items)) {
    throw new TypeError("A version 1 intelligence inbox projection is required");
  }
  if (!["all", "pending", "accepted", "dismissed", "duplicate"].includes(status)) {
    throw new TypeError("Unsupported intelligence inbox review status");
  }
  if (typeof text !== "string" || typeof sourceId !== "string" && sourceId !== null
    || typeof topic !== "string" && topic !== null) {
    throw new TypeError("Intelligence inbox filters must be strings");
  }
  const needle = text.trim().toLocaleLowerCase("en-US");
  return inbox.items.filter((item) => (
    (status === "all" || item.reviewStatus === status)
    && (sourceId === null || item.sourceId === sourceId)
    && (topic === null || item.tags.includes(topic))
    && (!needle || [item.title, item.summary, item.sourceId, ...item.tags]
      .some((value) => value.toLocaleLowerCase("en-US").includes(needle)))
  ));
}
