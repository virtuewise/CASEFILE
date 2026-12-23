import { isIP } from "node:net";
import { suggestCorrelations } from "./correlation.mjs";

const MAX_FEED_BYTES = 2_000_000;
const MAX_SOURCE_FEED_BYTES = 8_000_000;
const MAX_ARTICLE_BYTES = 1_000_000;
const MAX_ROBOTS_BYTES = 100_000;
const MAX_ARTICLES_PER_RUN = 30;
const MAX_ITEMS_PER_SOURCE = 5_000;
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_NETWORK_CONCURRENCY = 4;
const MAX_FEED_ATTEMPTS = 2;
const RETRY_DELAY_MS = 250;
const USER_AGENT = "CASEFILE-ResearchBot/1.0 (+https://github.com/virtuewise/CASEFILE; public research feed collector)";
const TRACKING_PARAMETERS = /^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i;

/** Run independent network tasks with a hard concurrency bound and stable result order. */
async function mapWithConcurrency(values, concurrency, mapper) {
  const output = new Array(values.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, values.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= values.length) return;
      output[index] = await mapper(values[index], index);
    }
  }));
  return output;
}
export function classifySourceError(error) {
  const message = error instanceof Error ? error.message : String(error);
  const causeCode = typeof error?.cause?.code === "string" ? error.cause.code : "";
  if (/response exceeds configured size limit/i.test(message)) return "response-too-large";
  if (/redirects are not followed/i.test(message)) return "redirect-blocked";
  if (/HTTP [0-9]{3}/i.test(message)) return "http-error";
  if (/timeout/i.test(message) || /TIMEOUT/i.test(causeCode)) return "timeout";
  if (/fetch failed/i.test(message) || /^(ECONN|ENOTFOUND|EAI_AGAIN|UND_ERR)/.test(causeCode)) return "network-error";
  return "source-error";
}

function isRetryableTransportError(error) {
  const causeCode = typeof error?.cause?.code === "string" ? error.cause.code : "";
  if (/^(ERR_TLS_|CERT|ERR_CERT)/i.test(causeCode)) return false;
  if (classifySourceError(error) === "timeout") return true;
  return /^(ERR_HTTP2_STREAM_ERROR|ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT|EAI_AGAIN|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT)$/.test(causeCode);
}

const SIGNAL_TERMS = [
  ["ransomware", /ransomware|extortion/i],
  ["data-breach", /data breach|data leak|exposed records/i],
  ["phishing", /phishing|credential theft|business email compromise/i],
  ["malware", /malware|trojan|botnet|wiper/i],
  ["cyber-fraud", /cyber.?fraud|online fraud|investment scam|payment scam/i],
  ["law-enforcement", /arrested|indicted|charged|sentenced|law enforcement|police operation/i],
  ["threat-actor", /threat actor|hacking group|cybercriminal group/i],
];

function decodeEntities(value = "") {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
  const expression = /<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[\da-f]+|#\d+|[a-z]+);/gi;
  let output = "";
  let cursor = 0;
  for (const match of value.matchAll(expression)) {
    const [token, cdata, entity] = match;
    output += value.slice(cursor, match.index);
    if (cdata !== undefined) {
      output += cdata;
    } else if (Object.hasOwn(named, entity)) {
      output += named[entity];
    } else {
      const codePoint = entity.startsWith("#x")
        ? Number.parseInt(entity.slice(2), 16)
        : Number(entity.slice(1));
      output += Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        && !(codePoint >= 0xd800 && codePoint <= 0xdfff)
        ? String.fromCodePoint(codePoint)
        : token;
    }
    cursor = match.index + token.length;
  }
  return output + value.slice(cursor);
}

function cleanText(value = "") {
  return decodeEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ").trim().slice(0, 1200);
}

function parseTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function safeArticleUrl(raw, allowedHosts) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const url = new URL(raw);
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password
      || (url.port && url.port !== "443") || !allowedHosts.has(hostname)) return null;
    if (hostname === "localhost" || hostname.endsWith(".localhost")) return null;
    const ipVersion = isIP(hostname.replace(/^\[|\]$/g, ""));
    if (ipVersion) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeDedupeUrl(raw) {
  const url = new URL(raw);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMETERS.test(key)) url.searchParams.delete(key);
  }
  url.hostname = url.hostname.toLowerCase();
  return url.toString();
}

async function readLimited(response, maxBytes) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new Error("Response exceeds configured size limit");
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
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Response exceeds configured size limit");
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
}

async function safeFetch(rawUrl, { allowedHosts, fetchImpl, timeoutMs, maxBytes }) {
  const url = safeArticleUrl(rawUrl, allowedHosts);
  if (!url) throw new Error("URL is outside the configured HTTPS source allowlist");
  const startedAt = performance.now();
  const response = await fetchImpl(url, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/rss+xml, application/atom+xml, application/xml, application/json, text/html;q=0.9, */*;q=0.1",
    },
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new Error("Redirects are not followed by the public-source collector");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Source returned HTTP ${response.status}`);
  }
  const body = await readLimited(response, maxBytes);
  return {
    body,
    response,
    url,
    durationMs: Math.round(performance.now() - startedAt),
    responseBytes: Buffer.byteLength(body),
  };
}

/**
 * Retry only transient transport failures. HTTP errors, redirects, invalid
 * payloads and size-limit violations remain single-attempt failures.
 */
async function safeFetchWithRetry(rawUrl, options) {
  for (let attempt = 1; attempt <= MAX_FEED_ATTEMPTS; attempt += 1) {
    try {
      return { ...await safeFetch(rawUrl, options), attempts: attempt };
    } catch (error) {
      error.casefileAttempts = attempt;
      const causeCode = typeof error?.cause?.code === "string" ? error.cause.code : "";
      const retryableTransportCodes = new Set([
        "ECONNRESET",
        "EAI_AGAIN",
        "UND_ERR_SOCKET",
        "UND_ERR_CONNECT_TIMEOUT",
        "ERR_HTTP2_STREAM_ERROR",
        "ETIMEDOUT",
      ]);
      const retryable = classifySourceError(error) === "timeout" || retryableTransportCodes.has(causeCode);
      if (!retryable || attempt === MAX_FEED_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
    }
  }
  throw new Error("Feed request exhausted its retry budget");
}

function tagValue(xml, names) {
  for (const name of names) {
    const match = xml.match(new RegExp(
      `<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${name}\\s*>`, "i",
    ));
    if (match) return match[1].trim();
  }
  return "";
}

function atomLink(block) {
  const links = [...block.matchAll(/<link\b([^>]*)\/?\s*>/gi)];
  for (const [, attributes] of links) {
    const values = Object.fromEntries(
      [...attributes.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
        .map(([, key, doubleQuoted, singleQuoted]) => [key.toLowerCase(), doubleQuoted ?? singleQuoted ?? ""]),
    );
    if ((!values.rel || values.rel === "alternate")
      && (!values.type || /html/i.test(values.type)) && values.href) return values.href;
  }
  return "";
}

function parseFeed(xml, source, allowedHosts, collectedAt) {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi)];
  return blocks.slice(0, MAX_ITEMS_PER_SOURCE).map(([, , block]) => {
    const title = cleanText(tagValue(block, ["title"]));
    const rawLink = decodeEntities(tagValue(block, ["link"]));
    const link = safeArticleUrl(rawLink || atomLink(block), allowedHosts);
    const publishedAt = parseTimestamp(cleanText(tagValue(block, ["pubDate", "published", "updated", "date"])));
    const description = cleanText(tagValue(block, ["description", "summary", "content"]));
    const guid = cleanText(tagValue(block, ["guid", "id"]));
    if (!title || !link) return null;
    return {
      id: `${source.id}:${guid || link}`,
      sourceId: source.id,
      sourceName: source.name,
      publisher: source.publisher,
      authority: source.authority,
      jurisdiction: source.jurisdiction,
      title,
      url: link,
      publishedAt,
      summary: description,
      tags: [...new Set([
        ...source.tags,
        ...SIGNAL_TERMS.filter(([, pattern]) => pattern.test(`${title} ${description}`)).map(([tag]) => tag),
      ])],
      assessment: "unverified",
      collectedAt,
      provenance: { method: "public-feed", feedUrl: source.url, publisher: source.publisher },
    };
  }).filter(Boolean);
}

function parseKev(json, source, collectedAt) {
  if (!json || !Array.isArray(json.vulnerabilities)) {
    throw new TypeError("CISA KEV payload does not contain a vulnerabilities array");
  }
  return json.vulnerabilities.slice(0, MAX_ITEMS_PER_SOURCE).flatMap((entry) => {
    if (!entry || typeof entry.cveID !== "string" || !/^CVE-\d{4}-\d{4,}$/i.test(entry.cveID)
      || typeof entry.vulnerabilityName !== "string" || !entry.vulnerabilityName.trim()) return [];
    return [{
      id: `${source.id}:${entry.cveID.toUpperCase()}`,
      sourceId: source.id,
      sourceName: source.name,
      publisher: source.publisher,
      authority: source.authority,
      jurisdiction: source.jurisdiction,
      title: `${entry.cveID.toUpperCase()}: ${cleanText(entry.vulnerabilityName)}`,
      url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(entry.cveID.toUpperCase())}`,
      publishedAt: parseTimestamp(entry.dateAdded),
      summary: cleanText(`${entry.shortDescription ?? ""} Vendor: ${entry.vendorProject ?? "Unknown"}. Product: ${entry.product ?? "Unknown"}. Required action: ${entry.requiredAction ?? "Review advisory"}.`),
      tags: ["known-exploited-vulnerability", "government", "vulnerability"],
      assessment: "documented",
      collectedAt,
      provenance: { method: "public-json-catalogue", feedUrl: source.url, publisher: source.publisher },
    }];
  });
}

function robotsPatternMatches(pattern, path) {
  const anchored = pattern.endsWith("$");
  const expression = pattern.replace(/\$$/, "").split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${expression}${anchored ? "$" : ""}`).test(path);
}

function robotsAllows(robots, path) {
  const groups = [];
  let group = null;
  for (const rawLine of robots.split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0].trim();
    if (!line) {
      if (group?.agents.length) groups.push(group);
      group = null;
      continue;
    }
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === "user-agent") {
      if (!group || group.rules.length) {
        if (group?.agents.length) groups.push(group);
        group = { agents: [], rules: [] };
      }
      group.agents.push(value.toLowerCase());
    } else if ((key === "allow" || key === "disallow") && group?.agents.length && value) {
      group.rules.push({ key, value });
    }
  }
  if (group?.agents.length) groups.push(group);
  const exactGroups = groups.filter((candidate) =>
    candidate.agents.includes("casefile-researchbot"));
  const matching = exactGroups.length
    ? exactGroups
    : groups.filter((candidate) => candidate.agents.includes("*"));
  const rules = matching.flatMap((candidate) => candidate.rules)
    .filter((rule) => robotsPatternMatches(rule.value, path))
    .sort((a, b) => {
      const specificityA = a.value.replace(/[\*$]/g, "").length;
      const specificityB = b.value.replace(/[\*$]/g, "").length;
      return specificityB - specificityA || (a.key === "allow" ? -1 : 1);
    });
  return rules[0]?.key !== "disallow";
}

function readHtmlAttributes(tag) {
  const attributes = {};
  for (const [, name, doubleQuoted, singleQuoted, unquoted] of tag.matchAll(
    /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g,
  )) {
    attributes[name.toLowerCase()] = doubleQuoted ?? singleQuoted ?? unquoted ?? "";
  }
  return attributes;
}

function metadataValue(html, wanted) {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = readHtmlAttributes(match[0]);
    const key = (attributes.name || attributes.property || "").toLowerCase();
    if (key === wanted.toLowerCase() && attributes.content) return cleanText(attributes.content);
  }
  return "";
}

async function enrichArticle(item, { allowedHosts, fetchImpl, timeoutMs, robotsCache, now }) {
  const url = new URL(item.url);
  if (!robotsCache.has(url.origin)) {
    const request = (async () => {
      try {
        const result = await safeFetch(`${url.origin}/robots.txt`, {
          allowedHosts, fetchImpl, timeoutMs, maxBytes: MAX_ROBOTS_BYTES,
        });
        return { body: result.body };
      } catch (error) {
        return { error: error.message };
      }
    })();
    // Cache the in-flight request so concurrent articles on one origin share
    // a single robots.txt lookup rather than racing duplicate requests.
    robotsCache.set(url.origin, request);
  }
  const robots = await robotsCache.get(url.origin);
  if (robots.error || !robotsAllows(robots.body ?? "", url.pathname)) {
    return { ...item, crawl: { status: "skipped-robots-policy" } };
  }
  try {
    const result = await safeFetch(item.url, {
      allowedHosts, fetchImpl, timeoutMs, maxBytes: MAX_ARTICLE_BYTES,
    });
    const type = (result.response.headers.get("content-type") ?? "").toLowerCase();
    if (!type.includes("text/html") && !type.includes("application/xhtml+xml")) {
      return { ...item, crawl: { status: "skipped-non-html" } };
    }
    const html = result.body;
    const title = cleanText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
    const canonical = [...html.matchAll(/<link\b[^>]*>/gi)]
      .map(([tag]) => readHtmlAttributes(tag))
      .find((attributes) => /(?:^|\s)canonical(?:\s|$)/i.test(attributes.rel ?? ""))?.href ?? "";
    return {
      ...item,
      title: metadataValue(html, "og:title") || title || item.title,
      summary: metadataValue(html, "description") || metadataValue(html, "og:description") || item.summary,
      canonicalUrl: canonical
        ? safeArticleUrl(new URL(canonical, item.url).toString(), allowedHosts) ?? item.url
        : item.url,
      crawl: { status: "metadata-enriched", fetchedAt: now().toISOString(), depth: 1 },
    };
  } catch (error) {
    return { ...item, crawl: { status: "failed", reason: error.message } };
  }
}

function validateCollectorOptions({ sources, maxArticles, timeoutMs, now }) {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new TypeError("At least one curated source is required");
  }
  if (!Number.isInteger(maxArticles) || maxArticles < 0 || maxArticles > MAX_ARTICLES_PER_RUN) {
    throw new RangeError(`maxArticles must be an integer between 0 and ${MAX_ARTICLES_PER_RUN}`);
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120_000) {
    throw new RangeError("timeoutMs must be an integer between 100 and 120000");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function");
  const ids = new Set();
  for (const source of sources) {
    if (!source || typeof source.id !== "string" || !source.id.trim()
      || ids.has(source.id) || !["rss", "atom", "json"].includes(source.kind)
      || typeof source.url !== "string" || !safeArticleUrl(source.url, new Set([new URL(source.url).hostname.toLowerCase()]))) {
      throw new TypeError("Every source must have a unique ID, supported kind, and HTTPS URL");
    }
    ids.add(source.id);
    for (const field of ["name", "publisher", "authority", "jurisdiction"]) {
      if (typeof source[field] !== "string" || !source[field].trim()) {
        throw new TypeError(`Source ${source.id} is missing required field ${field}`);
      }
    }
    if (!Array.isArray(source.tags)) throw new TypeError(`Source ${source.id} tags must be an array`);
    if (source.maxFeedBytes !== undefined && (!Number.isInteger(source.maxFeedBytes)
      || source.maxFeedBytes < MAX_FEED_BYTES || source.maxFeedBytes > MAX_SOURCE_FEED_BYTES)) {
      throw new RangeError(`Source ${source.id} maxFeedBytes must be between ${MAX_FEED_BYTES} and ${MAX_SOURCE_FEED_BYTES}`);
    }
    if (source.timeoutMs !== undefined && (!Number.isInteger(source.timeoutMs)
      || source.timeoutMs < 100 || source.timeoutMs > 120_000)) {
      throw new RangeError(`Source ${source.id} timeoutMs must be between 100 and 120000`);
    }
  }
  const timestamp = now();
  if (!(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime())) {
    throw new TypeError("now must return a valid Date");
  }
}

export async function collectIntelligence({
  sources,
  fetchImpl = fetch,
  now = () => new Date(),
  enrich = true,
  maxArticles = MAX_ARTICLES_PER_RUN,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  validateCollectorOptions({ sources, maxArticles, timeoutMs, now });
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function");
  const allowedHosts = new Set(sources.map((source) => new URL(source.url).hostname.toLowerCase()));
  const collectedAt = now().toISOString();
  const outcomes = await mapWithConcurrency(
    sources,
    MAX_NETWORK_CONCURRENCY,
    async (source) => {
      const sourceStartedAt = Date.now();
      try {
        const result = await safeFetchWithRetry(source.url, {
          allowedHosts, fetchImpl, timeoutMs: source.timeoutMs ?? timeoutMs, maxBytes: source.maxFeedBytes ?? MAX_FEED_BYTES,
        });
        const contentType = (result.response.headers.get("content-type") ?? "").toLowerCase();
        let items;
        if (source.kind === "json" || contentType.includes("application/json")) {
          items = parseKev(JSON.parse(result.body), source, collectedAt);
        } else {
          items = parseFeed(result.body, source, allowedHosts, collectedAt);
        }
        return {
          result: {
            sourceId: source.id,
            status: "ok",
            count: items.length,
            httpStatus: result.response.status,
            durationMs: result.durationMs,
            responseBytes: result.responseBytes,
            attempts: result.attempts,
            items,
          },
          error: null,
        };
      } catch (error) {
        const errorCode = classifySourceError(error);
        const causeCode = typeof error?.cause?.code === "string" ? error.cause.code : null;
        const message = error instanceof Error ? error.message : String(error);
        return {
          result: {
            sourceId: source.id,
            status: "error",
            count: 0,
            durationMs: Math.max(0, Date.now() - sourceStartedAt),
            errorCode,
            attempts: error.casefileAttempts ?? 1,
            items: [],
          },
          error: { sourceId: source.id, message, errorCode, causeCode, attempts: error.casefileAttempts ?? 1 },
        };
      }
    },
  );
  // mapWithConcurrency preserves source order, independent of response timing.
  const results = outcomes.map((outcome) => outcome.result);
  const errors = outcomes.flatMap((outcome) => outcome.error ? [outcome.error] : []);

  const seen = new Set();
  let items = results.flatMap((result) => result.items).filter((item) => {
    const key = normalizeDedupeUrl(item.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const robotsCache = new Map();
  if (enrich && maxArticles > 0) {
    const candidates = items.filter((item) => sources.find(
      (source) => source.id === item.sourceId,
    )?.crawlArticles).slice(0, maxArticles);
    const enrichedEntries = await mapWithConcurrency(
      candidates,
      MAX_NETWORK_CONCURRENCY,
      async (item) => [item.id, await enrichArticle(item, {
        allowedHosts, fetchImpl, timeoutMs, robotsCache, now,
      })],
    );
    const enriched = new Map(enrichedEntries);
    items = items.map((item) => enriched.get(item.id) ?? item);
  }
  items.sort((a, b) => (Date.parse(b.publishedAt ?? b.collectedAt) || 0)
    - (Date.parse(a.publishedAt ?? a.collectedAt) || 0));
  const correlationInput = items.slice(0, 500);
  const correlationSuggestions = suggestCorrelations(correlationInput);
  return {
    schemaVersion: 1,
    generatedAt: now().toISOString(),
    collector: {
      name: "CASEFILE public intelligence intake",
      version: "1.1.0",
      scope: "curated-public-sources-only",
    },
    summary: {
      sourcesAttempted: sources.length,
      sourcesSucceeded: results.filter((result) => result.status === "ok").length,
      itemsCollected: items.length,
      correlationCandidates: correlationSuggestions.length,
      errors: errors.length,
    },
    sources: results.map(({ items: _items, ...source }) => source),
    items,
    correlationAnalysis: {
      itemsAnalyzed: correlationInput.length,
      itemsOmitted: Math.max(0, items.length - correlationInput.length),
    },
    correlationSuggestions,
    errors,
  };
}
