const DECISIONS = new Set(["accept-as-lead", "dismiss", "mark-duplicate"]);
const TERMINAL_STATUSES = new Set(["accepted", "dismissed", "duplicate"]);

function requireText(value, field, max = 2_000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(`Invalid intelligence review field: ${field}`);
  }
  return value.trim();
}

function requireIsoDate(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString() !== value) {
    throw new TypeError(`Invalid intelligence review timestamp: ${field}`);
  }
}

function validateItem(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new TypeError("Intelligence review item must be an object");
  }
  requireText(item.id, "item.id", 8_192);
  requireText(item.sourceId, "item.sourceId", 128);
  requireText(item.title, "item.title", 1_200);
  requireText(item.url, "item.url", 4_096);
  let url;
  try {
    url = new URL(item.url);
  } catch {
    throw new TypeError("Intelligence review item URL is invalid");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new TypeError("Intelligence review item URL must be credential-free HTTPS");
  }
  if (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== "string")) {
    throw new TypeError("Intelligence review item tags must be strings");
  }
  if (!item.provenance || typeof item.provenance !== "object"
    || !["public-feed", "public-json-catalogue"].includes(item.provenance.method)) {
    throw new TypeError("Intelligence review item provenance is missing or unsupported");
  }
  const feedUrl = requireText(item.provenance.feedUrl, "item.provenance.feedUrl", 4_096);
  let parsedFeedUrl;
  try {
    parsedFeedUrl = new URL(feedUrl);
  } catch {
    throw new TypeError("Intelligence review feed URL is invalid");
  }
  if (parsedFeedUrl.protocol !== "https:" || parsedFeedUrl.username || parsedFeedUrl.password) {
    throw new TypeError("Intelligence review feed URL must be credential-free HTTPS");
  }
  requireText(item.provenance.publisher, "item.provenance.publisher", 500);
  if (!["unverified", "documented"].includes(item.assessment)) {
    throw new TypeError("Intelligence review item assessment is unsupported");
  }
  requireIsoDate(item.collectedAt, "item.collectedAt");
  if (item.publishedAt !== null) requireIsoDate(item.publishedAt, "item.publishedAt");
}

/**
 * Build a deterministic analyst queue from a validated collector snapshot.
 * Queue entries retain source records verbatim for traceability.
 */
export function createIntelligenceReviewQueue(snapshot) {
  if (!snapshot || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.items)
    || !Array.isArray(snapshot.sources)) {
    throw new TypeError("A version 1 intelligence snapshot is required");
  }
  requireIsoDate(snapshot.generatedAt, "snapshot.generatedAt");
  const sourceIds = new Set(snapshot.sources.map((source) => source.sourceId));
  const itemIds = new Set();
  const entries = snapshot.items.map((item) => {
    validateItem(item);
    if (!sourceIds.has(item.sourceId) || itemIds.has(item.id)) {
      throw new TypeError("Review item has an unknown source or duplicate identifier");
    }
    itemIds.add(item.id);
    return {
      itemId: item.id,
      status: "pending",
      item: structuredClone(item),
      decisions: [],
    };
  });
  return {
    schemaVersion: 1,
    generatedAt: snapshot.generatedAt,
    entries,
  };
}

/**
 * Append one terminal analyst decision. This is a pure transition; persistence
 * and append-only audit storage belong to the authenticated server adapter.
 */
export function decideIntelligenceReview(queue, {
  itemId, analystId, decision, rationale, decidedAt, duplicateOf,
}) {
  if (!queue || queue.schemaVersion !== 1 || !Array.isArray(queue.entries)) {
    throw new TypeError("A version 1 intelligence review queue is required");
  }
  requireText(itemId, "itemId", 8_192);
  requireText(analystId, "analystId", 256);
  requireText(rationale, "rationale", 4_000);
  requireIsoDate(decidedAt, "decidedAt");
  if (!DECISIONS.has(decision)) throw new TypeError("Unsupported analyst review decision");
  const index = queue.entries.findIndex((entry) => entry.itemId === itemId);
  if (index < 0) throw new RangeError("Intelligence item is not present in this review queue");
  const entry = queue.entries[index];
  if (entry.status !== "pending" || entry.decisions.length > 0) {
    throw new Error("A terminal review decision already exists for this item");
  }
  if (decision === "mark-duplicate") {
    requireText(duplicateOf, "duplicateOf", 8_192);
    if (duplicateOf === itemId || !queue.entries.some((candidate) => candidate.itemId === duplicateOf)) {
      throw new TypeError("Duplicate target must be a different item in this queue");
    }
  } else if (duplicateOf !== undefined) {
    throw new TypeError("duplicateOf is only valid for a duplicate decision");
  }
  const status = {
    "accept-as-lead": "accepted",
    dismiss: "dismissed",
    "mark-duplicate": "duplicate",
  }[decision];
  const decisionRecord = {
    id: `review:${itemId}:${decidedAt}:${analystId}`,
    itemId,
    analystId,
    decision,
    status,
    rationale: rationale.trim(),
    decidedAt,
    ...(decision === "mark-duplicate" ? { duplicateOf } : {}),
  };
  const updatedEntry = {
    ...entry,
    status,
    decisions: [...entry.decisions, decisionRecord],
    ...(decision === "accept-as-lead" ? {
      leadProposal: {
        kind: "intelligence-lead",
        title: entry.item.title,
        summary: entry.item.summary ?? "",
        sourceUrl: entry.item.url,
        sourceAssessment: entry.item.assessment,
        assessment: "unverified",
        tags: [...entry.item.tags],
        provenance: structuredClone(entry.item.provenance),
        sourceId: entry.item.sourceId,
        sourceItemId: entry.item.id,
        reviewedBy: analystId,
        reviewedAt: decidedAt,
      },
    } : {}),
  };
  const entries = queue.entries.map((candidate, candidateIndex) =>
    candidateIndex === index ? updatedEntry : candidate);
  return { ...queue, entries };
}

export function validateIntelligenceReviewQueue(queue) {
  if (!queue || queue.schemaVersion !== 1 || !Array.isArray(queue.entries)) {
    throw new TypeError("Invalid intelligence review queue");
  }
  requireIsoDate(queue.generatedAt, "queue.generatedAt");
  const ids = new Set();
  const decisionIds = new Set();
  for (const entry of queue.entries) {
    requireText(entry.itemId, "entry.itemId", 8_192);
    validateItem(entry.item);
    if (entry.item.id !== entry.itemId || ids.has(entry.itemId)
      || !["pending", ...TERMINAL_STATUSES].includes(entry.status)
      || !Array.isArray(entry.decisions)) {
      throw new TypeError("Invalid or duplicate intelligence review entry");
    }
    ids.add(entry.itemId);
    if (entry.status === "pending" && entry.decisions.length !== 0) {
      throw new TypeError("Pending review entries cannot contain terminal decisions");
    }
    if (entry.status !== "pending" && entry.decisions.length !== 1) {
      throw new TypeError("Terminal review entries require exactly one decision");
    }
    if (entry.status === "pending" && Object.hasOwn(entry, "leadProposal")) {
      throw new TypeError("Pending review entries cannot contain a lead proposal");
    }
    if (entry.status === "pending") continue;
    const record = entry.decisions[0];
    const expected = {
      "accept-as-lead": "accepted",
      dismiss: "dismissed",
      "mark-duplicate": "duplicate",
    };
    if (!record || !DECISIONS.has(record.decision)
      || expected[record.decision] !== entry.status || record.status !== entry.status
      || record.itemId !== entry.itemId || decisionIds.has(record.id)) {
      throw new TypeError("Review decision record is invalid or inconsistent");
    }
    requireText(record.id, "decision.id", 8_500);
    requireText(record.analystId, "decision.analystId", 256);
    requireText(record.rationale, "decision.rationale", 4_000);
    requireIsoDate(record.decidedAt, "decision.decidedAt");
    decisionIds.add(record.id);
    if (record.decision === "mark-duplicate") {
      if (typeof record.duplicateOf !== "string" || record.duplicateOf === entry.itemId
        || !queue.entries.some((candidate) => candidate.itemId === record.duplicateOf)) {
        throw new TypeError("Duplicate decision target is invalid");
      }
    } else if (Object.hasOwn(record, "duplicateOf")) {
      throw new TypeError("Only duplicate decisions may include duplicateOf");
    }
    if (entry.status === "accepted") {
      const proposal = entry.leadProposal;
      if (!proposal || proposal.kind !== "intelligence-lead"
        || proposal.assessment !== "unverified"
        || proposal.sourceItemId !== entry.itemId
        || proposal.sourceId !== entry.item.sourceId
        || proposal.title !== entry.item.title || proposal.sourceUrl !== entry.item.url
        || proposal.sourceAssessment !== entry.item.assessment
        || proposal.reviewedBy !== record.analystId || proposal.reviewedAt !== record.decidedAt
        || JSON.stringify(proposal.tags) !== JSON.stringify(entry.item.tags)
        || JSON.stringify(proposal.provenance) !== JSON.stringify(entry.item.provenance)) {
        throw new TypeError("Accepted lead proposal must preserve provenance and remain unverified");
      }
    } else if (Object.hasOwn(entry, "leadProposal")) {
      throw new TypeError("Only accepted review entries may contain a lead proposal");
    }
  }
  return queue;
}
