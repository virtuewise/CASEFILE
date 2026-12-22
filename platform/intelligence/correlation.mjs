const TOPIC_TAGS = new Set([
  "ransomware", "data-breach", "phishing", "malware", "cyber-fraud",
  "law-enforcement", "threat-actor", "known-exploited-vulnerability", "vulnerability",
]);
const STOP_WORDS = new Set([
  "about", "after", "against", "amid", "among", "analysis", "and", "are", "around",
  "authorities", "case", "cyber", "cybersecurity", "from", "group", "have", "into",
  "investigation", "over", "report", "says", "security", "that", "their", "there",
  "these", "this", "through", "with", "will",
]);
const MAX_INPUT_ITEMS = 500;
const MAX_SUGGESTIONS = 1_000;
const MAX_PUBLICATION_GAP_MS = 30 * 24 * 60 * 60 * 1_000;

function titleTokens(value) {
  return new Set(
    (value.normalize("NFKC").toLocaleLowerCase("en-US").match(/[\p{L}\p{N}]{3,}/gu) ?? [])
      .filter((token) => !STOP_WORDS.has(token)),
  );
}

function itemTopics(item) {
  return new Set((item.tags ?? []).filter((tag) => TOPIC_TAGS.has(tag)));
}

function publicationTime(item) {
  if (!item.publishedAt) return null;
  const value = Date.parse(item.publishedAt);
  return Number.isFinite(value) ? value : null;
}

function comparePair(left, right, tokenSets, topicSets) {
  if (left.sourceId === right.sourceId) return null;
  const leftTokens = tokenSets[left.index];
  const rightTokens = tokenSets[right.index];
  const sharedTokens = [...leftTokens].filter((token) => rightTokens.has(token)).sort();
  if (sharedTokens.length < 3) return null;
  const unionSize = new Set([...leftTokens, ...rightTokens]).size;
  const similarity = unionSize ? sharedTokens.length / unionSize : 0;
  if (similarity < 0.5) return null;
  const sharedTopics = [...topicSets[left.index]].filter((tag) => topicSets[right.index].has(tag)).sort();
  if (sharedTopics.length === 0) return null;
  const leftTime = publicationTime(left);
  const rightTime = publicationTime(right);
  const gapDays = leftTime === null || rightTime === null
    ? null : Math.abs(leftTime - rightTime) / (24 * 60 * 60 * 1_000);
  if (leftTime !== null && rightTime !== null
    && Math.abs(leftTime - rightTime) > MAX_PUBLICATION_GAP_MS) return null;
  const score = Math.min(100, Math.round(similarity * 80 + Math.min(sharedTopics.length, 2) * 10));
  const ordered = [left, right].sort((a, b) => a.id.localeCompare(b.id));
  return {
    id: `correlation:${ordered.map((item) => item.id).join("|")}`,
    relationship: "potentially-related",
    assessment: "unverified",
    similarityScore: score,
    itemIds: ordered.map((item) => item.id),
    sourceIds: [...new Set(ordered.map((item) => item.sourceId))].sort(),
    sharedTopics,
    sharedTitleTerms: sharedTokens,
    publicationGapDays: gapDays === null ? null : Math.round(gapDays * 10) / 10,
    rationale: "Independent public-source records share multiple title terms and a topic tag. Human review is required to determine whether they describe the same event.",
    attributionEstablished: false,
  };
}

/**
 * Produce conservative, deterministic cross-source review candidates.
 * Similarity is a retrieval aid, not a probability, factual finding, or attribution.
 */
export function suggestCorrelations(items, { maxItems = MAX_INPUT_ITEMS, maxSuggestions = MAX_SUGGESTIONS } = {}) {
  if (!Array.isArray(items)) throw new TypeError("items must be an array");
  if (!Number.isInteger(maxItems) || maxItems < 2 || maxItems > MAX_INPUT_ITEMS) {
    throw new RangeError(`maxItems must be between 2 and ${MAX_INPUT_ITEMS}`);
  }
  if (!Number.isInteger(maxSuggestions) || maxSuggestions < 1 || maxSuggestions > MAX_SUGGESTIONS) {
    throw new RangeError(`maxSuggestions must be between 1 and ${MAX_SUGGESTIONS}`);
  }
  if (items.length > maxItems) throw new RangeError("items exceed the configured correlation input limit");
  const ids = new Set();
  const normalized = items.map((item, index) => {
    if (!item || typeof item.id !== "string" || !item.id.trim()
      || ids.has(item.id) || typeof item.sourceId !== "string" || !item.sourceId.trim()
      || typeof item.title !== "string" || !Array.isArray(item.tags)) {
      throw new TypeError("Each item requires a unique ID, source ID, title, and tags array");
    }
    ids.add(item.id);
    return { ...item, index };
  });
  const tokenSets = normalized.map((item) => titleTokens(item.title));
  const topicSets = normalized.map(itemTopics);
  const frequencies = new Map();
  tokenSets.forEach((tokens) => tokens.forEach((token) => {
    frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  }));
  const frequencyLimit = Math.max(3, Math.ceil(normalized.length * 0.4));
  const invertedIndex = new Map();
  tokenSets.forEach((tokens, index) => {
    for (const token of tokens) {
      if ((frequencies.get(token) ?? 0) > frequencyLimit) continue;
      const matches = invertedIndex.get(token) ?? [];
      matches.push(index);
      invertedIndex.set(token, matches);
    }
  });
  const candidatePairs = new Set();
  for (const indices of invertedIndex.values()) {
    for (let left = 0; left < indices.length; left += 1) {
      for (let right = left + 1; right < indices.length; right += 1) {
        candidatePairs.add(`${indices[left]}:${indices[right]}`);
      }
    }
  }
  const suggestions = [];
  for (const pair of candidatePairs) {
    const [leftIndex, rightIndex] = pair.split(":").map(Number);
    const suggestion = comparePair(
      normalized[leftIndex], normalized[rightIndex], tokenSets, topicSets,
    );
    if (suggestion) suggestions.push(suggestion);
  }
  return suggestions
    .sort((a, b) => b.similarityScore - a.similarityScore || a.id.localeCompare(b.id))
    .slice(0, maxSuggestions);
}
