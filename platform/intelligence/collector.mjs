import { SOURCE_HOSTS } from "./sources.mjs";

const MAX_FEED_BYTES = 2_000_000;
const MAX_ARTICLE_BYTES = 1_000_000;
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_ARTICLES_PER_RUN = 30;
const USER_AGENT = "CASEFILE-ResearchBot/1.0 (+https://github.com/virtuewise/CASEFILE; public research feed collector)";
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
  return value.replace(
    /<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[\da-f]+|#\d+|[a-z]+);/gi,
    (match, cdata, entity) => {
      if (cdata !== undefined) return cdata;
      if (Object.hasOwn(named, entity)) return named[entity];
      const codePoint = entity.startsWith("#x")
        ? Number.parseInt(entity.slice(2), 16)
        : Number(entity.slice(1));
      if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff
        || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return match;
      return String.fromCodePoint(codePoint);
    },
  );
}

function cleanText(value = "") {
  return decodeEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ").trim().slice(0, 1200);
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

function safeArticleUrl(raw, allowedHosts) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password
      || (url.port && url.port !== "443") || !allowedHosts.has(url.hostname.toLowerCase())) return null;
    if (url.hostname.endsWith(".localhost") || url.hostname === "localhost"
      || /^127\.|^10\.|^192\.168\.|^169\.254\./.test(url.hostname)
      || /^172\.(1[6-9]|2\d|3[01])\./.test(url.hostname)) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

async function readLimited(response, maxBytes) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("Response exceeds configured size limit");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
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
  return new TextDecoder().decode(Buffer.concat(chunks));
}

async function safeFetch(rawUrl, { allowedHosts, fetchImpl, timeoutMs, maxBytes }) {
  const url = safeArticleUrl(rawUrl, allowedHosts);
  if (!url) throw new Error("URL is outside the configured HTTPS source allowlist");
  const response = await fetchImpl(url, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "user-agent": USER_AGENT, accept: "application/rss+xml, application/atom+xml, application/xml, application/json, text/html;q=0.9, */*;q=0.1" },
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error("Redirects are not followed by the public-source collector");
  }
  if (!response.ok) throw new Error(`Source returned HTTP ${response.status}`);
  const body = await readLimited(response, maxBytes);
  return { body, response, url };
}

function parseFeed(xml, source, allowedHosts) {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi)];
  return blocks.map(([, , block]) => {
    const title = cleanText(tagValue(block, ["title"]));
    const rawLink = decodeEntities(tagValue(block, ["link"]));
    const atomHref = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i)?.[1] ?? "";
    const link = safeArticleUrl(rawLink || atomHref, allowedHosts);
    const publishedAt = cleanText(tagValue(block, ["pubDate", "published", "updated", "date"]));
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
      publishedAt: Number.isNaN(Date.parse(publishedAt)) ? null : new Date(publishedAt).toISOString(),
      summary: description,
      tags: [...new Set([...source.tags, ...SIGNAL_TERMS.filter(([, pattern]) => pattern.test(`${title} ${description}`)).map(([tag]) => tag)])],
      assessment: "unverified",
      collectedAt: new Date().toISOString(),
      provenance: { method: "public-feed", feedUrl: source.url, publisher: source.publisher },
    };
  }).filter(Boolean);
}

function parseKev(json, source) {
  const entries = json.vulnerabilities ?? [];
  return entries.map((entry) => ({
    id: `${source.id}:${entry.cveID}`,
    sourceId: source.id,
    sourceName: source.name,
    publisher: source.publisher,
    authority: source.authority,
    jurisdiction: source.jurisdiction,
    title: `${entry.cveID}: ${entry.vulnerabilityName}`,
    url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(entry.cveID)}`,
    publishedAt: entry.dateAdded ? new Date(entry.dateAdded).toISOString() : null,
    summary: cleanText(`${entry.shortDescription ?? ""} Vendor: ${entry.vendorProject ?? "Unknown"}. Product: ${entry.product ?? "Unknown"}. Required action: ${entry.requiredAction ?? "Review advisory"}.`),
    tags: ["known-exploited-vulnerability", "government", "vulnerability"],
    assessment: "documented",
    collectedAt: new Date().toISOString(),
    provenance: { method: "public-json-catalogue", feedUrl: source.url, publisher: source.publisher },
  }));
}

function robotsAllows(robots, path) {
  let active = false;
  const rules = [];
  for (const line of robots.split(/\r?\n/)) {
    const trimmed = line.split("#")[0].trim();
    const match = trimmed.match(/^(user-agent|disallow|allow):\s*(.*)$/i);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (key === "user-agent") active = match[2] === "*" || /casefile/i.test(match[2]);
    else if (active && match[2]) rules.push({ key, value: match[2] });
  }
  const applicable = rules.filter((rule) => path.startsWith(rule.value))
    .sort((a, b) => b.value.length - a.value.length);
  return applicable[0]?.key !== "disallow";
}

async function enrichArticle(item, { allowedHosts, fetchImpl, timeoutMs, robotsCache }) {
  const url = new URL(item.url);
  if (!robotsCache.has(url.origin)) {
    try {
      const result = await safeFetch(`${url.origin}/robots.txt`, {
        allowedHosts, fetchImpl, timeoutMs, maxBytes: 100_000,
      });
      robotsCache.set(url.origin, { status: result.response.status, body: result.body });
    } catch (error) {
      robotsCache.set(url.origin, { error: error.message });
    }
  }
  const robots = robotsCache.get(url.origin);
  if (robots.error || !robotsAllows(robots.body ?? "", url.pathname)) {
    return { ...item, crawl: { status: "skipped-robots-policy" } };
  }
  try {
    const result = await safeFetch(item.url, {
      allowedHosts, fetchImpl, timeoutMs, maxBytes: MAX_ARTICLE_BYTES,
    });
    const type = result.response.headers.get("content-type") ?? "";
    if (!type.includes("text/html") && !type.includes("application/xhtml+xml")) {
      return { ...item, crawl: { status: "skipped-non-html" } };
    }
    const html = result.body;
    const meta = (name) => html.match(new RegExp(
      `<meta\\b[^>]*(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["'][^>]*>`, "i",
    ))?.[1] ?? "";
    const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1];
    return {
      ...item,
      title: cleanText(meta("og:title") || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || item.title),
      summary: cleanText(meta("description") || meta("og:description") || item.summary),
      canonicalUrl: canonical ? safeArticleUrl(new URL(canonical, item.url).toString(), allowedHosts) ?? item.url : item.url,
      crawl: { status: "metadata-enriched", fetchedAt: new Date().toISOString(), depth: 1 },
    };
  } catch (error) {
    return { ...item, crawl: { status: "failed", reason: error.message } };
  }
}

/**
 * Collect only curated public sources. No arbitrary URL input, port scanning,
 * form submission, login, exploit testing, or unbounded link traversal.
 */
export async function collectIntelligence({
  sources,
  fetchImpl = fetch,
  now = () => new Date(),
  enrich = true,
  maxArticles = MAX_ARTICLES_PER_RUN,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!Array.isArray(sources) || sources.length === 0) throw new TypeError("At least one curated source is required");
  const allowedHosts = new Set(sources.map((source) => new URL(source.url).hostname.toLowerCase()));
  const results = [];
  const errors = [];
  for (const source of sources) {
    try {
      const result = await safeFetch(source.url, {
        allowedHosts, fetchImpl, timeoutMs, maxBytes: MAX_FEED_BYTES,
      });
      const contentType = result.response.headers.get("content-type") ?? "";
      let items;
      if (source.kind === "json" || contentType.includes("application/json")) {
        items = parseKev(JSON.parse(result.body), source);
      } else {
        items = parseFeed(result.body, source, allowedHosts);
      }
      results.push({ sourceId: source.id, status: "ok", count: items.length });
      for (const item of items) {
        item.collectedAt = now().toISOString();
      }
      results.push(...[]);
      results[results.length - 1].items = items;
    } catch (error) {
      errors.push({ sourceId: source.id, message: error.message });
      results.push({ sourceId: source.id, status: "error", count: 0 });
    }
  }

  const seen = new Set();
  let items = results.flatMap((result) => result.items ?? []).filter((item) => {
    const key = item.canonicalUrl ?? item.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const robotsCache = new Map();
  if (enrich) {
    const candidates = items.filter((item) => sources.find((source) => source.id === item.sourceId)?.crawlArticles)
      .slice(0, Math.min(maxArticles, MAX_ARTICLES_PER_RUN));
    const enriched = new Map();
    for (const item of candidates) {
      enriched.set(item.id, await enrichArticle(item, { allowedHosts, fetchImpl, timeoutMs, robotsCache }));
    }
    items = items.map((item) => enriched.get(item.id) ?? item);
  }
  items.sort((a, b) => (Date.parse(b.publishedAt ?? b.collectedAt) || 0) - (Date.parse(a.publishedAt ?? a.collectedAt) || 0));
  return {
    schemaVersion: 1,
    generatedAt: now().toISOString(),
    collector: { name: "CASEFILE public intelligence intake", version: "1.0.0", scope: "curated-public-sources-only" },
    summary: { sourcesAttempted: sources.length, sourcesSucceeded: results.filter((r) => r.status === "ok").length, itemsCollected: items.length, errors: errors.length },
    sources: results.map(({ items: _items, ...source }) => source),
    items,
    errors,
  };
}
