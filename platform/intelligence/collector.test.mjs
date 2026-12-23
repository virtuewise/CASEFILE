import assert from "node:assert/strict";
import test from "node:test";
import { classifySourceError, collectIntelligence } from "./collector.mjs";

const source = {
  id: "test-feed", name: "Test Feed", kind: "rss", url: "https://feed.example.test/rss",
  publisher: "Test Publisher", authority: "journalism", jurisdiction: "International",
  tags: ["cybercrime"], crawlArticles: false,
};
const response = (body, headers = {}) => new Response(body, {
  status: 200, headers: { "content-type": "application/rss+xml", ...headers },
});
const feed = `<?xml version="1.0"?><rss><channel>
<item><title>Police operation leads to ransomware arrests</title><link>https://feed.example.test/story/1</link><pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[Authorities describe an alleged ransomware investigation.]]></description><guid>story-1</guid></item>
<item><title>Unsafe external link</title><link>https://unlisted.example/story</link></item>
</channel></rss>`;

test("collects public feed items with provenance and cautious labels", async () => {
  const result = await collectIntelligence({
    sources: [source],
    fetchImpl: async () => response(feed),
    now: () => new Date("2026-12-22T12:00:00.000Z"),
    enrich: false,
  });
  assert.equal(result.summary.itemsCollected, 1);
  assert.equal(result.sources[0].httpStatus, 200);
  assert.ok(result.sources[0].responseBytes > 0);
  assert.ok(result.sources[0].durationMs >= 0);
  assert.equal(result.items[0].assessment, "unverified");
  assert.ok(result.items[0].tags.includes("law-enforcement"));
  assert.equal(result.items[0].provenance.publisher, "Test Publisher");
  assert.equal(result.items[0].url, "https://feed.example.test/story/1");
});

test("returns cross-source review candidates without asserting attribution", async () => {
  const secondSource = {
    ...source, id: "second-feed", name: "Second Feed",
    url: "https://second.example.test/rss", tags: ["ransomware"],
  };
  const firstFeed = '<rss><channel><item><title>Ransomware gang targets regional hospital network</title><link>https://feed.example.test/one</link><pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>';
  const secondFeed = '<rss><channel><item><title>Regional hospital network targeted by ransomware gang</title><link>https://second.example.test/two</link><pubDate>Tue, 22 Dec 2026 11:00:00 GMT</pubDate></item></channel></rss>';
  const result = await collectIntelligence({
    sources: [source, secondSource],
    fetchImpl: async (url) => response(new URL(url).hostname === "second.example.test" ? secondFeed : firstFeed),
    enrich: false,
  });
  assert.equal(result.correlationSuggestions.length, 1);
  assert.equal(result.summary.correlationCandidates, 1);
  assert.equal(result.correlationSuggestions[0].attributionEstablished, false);
  assert.equal(result.correlationSuggestions[0].assessment, "unverified");
});

test("decodes XML entities once without recursively unescaping nested content", async () => {
  const entityFeed = `<rss><channel><item><title>Fish &amp; Chips &amp;lt;literal&amp;gt;</title><link>https://feed.example.test/entity</link><description>Copyright &#169; &apos;quoted&apos;</description></item></channel></rss>`;
  const result = await collectIntelligence({
    sources: [source],
    fetchImpl: async () => response(entityFeed),
    enrich: false,
  });
  assert.equal(result.items[0].title, "Fish & Chips &lt;literal&gt;");
  assert.equal(result.items[0].summary, "Copyright © 'quoted'");
});

test("parses Atom alternate links and preserves deterministic collection timestamps", async () => {
  const atomSource = { ...source, kind: "atom" };
  const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Public security report</title><link rel="self" href="https://feed.example.test/self"/><link rel="alternate" type="text/html" href="https://feed.example.test/atom-story"/><updated>not-a-date</updated><id>tag:example,2026:one</id><summary>Publicly reported incident.</summary></entry></feed>';
  const result = await collectIntelligence({
    sources: [atomSource],
    fetchImpl: async () => response(atom, { "content-type": "application/atom+xml" }),
    now: () => new Date("2026-12-22T12:00:00.000Z"),
    enrich: false,
  });
  assert.equal(result.items[0].url, "https://feed.example.test/atom-story");
  assert.equal(result.items[0].publishedAt, null);
  assert.equal(result.items[0].collectedAt, "2026-12-22T12:00:00.000Z");
});

test("rejects invalid options and duplicate source identifiers before network access", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return response(feed); };
  await assert.rejects(collectIntelligence({ sources: [source, source], fetchImpl }), /unique ID/);
  await assert.rejects(collectIntelligence({ sources: [source], fetchImpl, maxArticles: 31 }), /maxArticles/);
  await assert.rejects(collectIntelligence({ sources: [source], fetchImpl, timeoutMs: 99 }), /timeoutMs/);
  assert.equal(calls, 0);
});

test("rejects redirects rather than following an untrusted destination", async () => {
  const result = await collectIntelligence({
    sources: [source],
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/" } }),
    enrich: false,
  });
  assert.equal(result.summary.sourcesSucceeded, 0);
  assert.match(result.errors[0].message, /Redirects are not followed/);
});

test("rejects arbitrary and non-HTTPS source URLs before making a request", async () => {
  let calls = 0;
  await assert.rejects(collectIntelligence({
    sources: [{ ...source, url: "http://127.0.0.1/private" }],
    fetchImpl: async () => { calls += 1; return response(feed); },
    enrich: false,
  }), /HTTPS URL/);
  assert.equal(calls, 0);
});

test("enriches only robots-permitted article pages from configured source hosts", async () => {
  const calls = [];
  const result = await collectIntelligence({
    sources: [{ ...source, crawlArticles: true }],
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.endsWith("/rss")) return response(feed);
      if (url.endsWith("/robots.txt")) return response("User-agent: *\nAllow: /story/");
      return new Response('<html><head><title>Ransomware case report</title><meta name="description" content="Public report summary"></head></html>', {
        status: 200, headers: { "content-type": "text/html" },
      });
    },
    now: () => new Date("2026-12-22T12:00:00.000Z"),
    enrich: true,
  });
  assert.equal(result.items[0].crawl.status, "metadata-enriched");
  assert.equal(result.items[0].title, "Ransomware case report");
  assert.deepEqual(calls, [
    source.url,
    new URL("/robots.txt", source.url).href,
    new URL("/story/1", source.url).href,
  ]);
});

test("applies the most specific robots agent group and path rule", async () => {
  const calls = [];
  const result = await collectIntelligence({
    sources: [{ ...source, crawlArticles: true }],
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.endsWith("/rss")) return response(feed);
      if (url.endsWith("/robots.txt")) {
        return response("User-agent: *\\nDisallow: /\\n\\nUser-agent: CASEFILE-ResearchBot\\nAllow: /story/\\nDisallow: /story/private*");
      }
      return new Response("<html><title>Allowed report</title></html>", {
        status: 200, headers: { "content-type": "text/html" },
      });
    },
    enrich: true,
  });
  assert.equal(result.items[0].crawl.status, "metadata-enriched");
  assert.ok(calls.includes(new URL("/story/1", source.url).href));
});

test("deduplicates feed URLs after removing common tracking parameters", async () => {
  const duplicateFeed = '<rss><channel><item><title>First report</title><link>https://feed.example.test/story/duplicate?utm_source=one</link></item><item><title>Duplicate report</title><link>https://feed.example.test/story/duplicate</link></item></channel></rss>';
  const result = await collectIntelligence({
    sources: [source],
    fetchImpl: async () => response(duplicateFeed),
    enrich: false,
  });
  assert.equal(result.summary.itemsCollected, 1);
  assert.equal(result.items[0].title, "First report");
});

test("does not fetch article pages disallowed by robots.txt", async () => {
  const calls = [];
  const result = await collectIntelligence({
    sources: [{ ...source, crawlArticles: true }],
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.endsWith("/rss")) return response(feed);
      return response("User-agent: *\nDisallow: /story/");
    },
    enrich: true,
  });
  assert.equal(result.items[0].crawl.status, "skipped-robots-policy");
  assert.deepEqual(calls, [
    source.url,
    new URL("/robots.txt", source.url).href,
  ]);
});

test("normalizes the CISA KEV JSON catalogue as documented vulnerability records", async () => {
  const kevSource = {
    ...source, id: "cisa-kev-test", name: "CISA KEV", kind: "json",
    url: "https://feed.example.test/kev.json", authority: "government",
  };
  const payload = {
    vulnerabilities: [{
      cveID: "CVE-2026-12345",
      vulnerabilityName: "Example vulnerability",
      vendorProject: "Example Vendor",
      product: "Example Product",
      dateAdded: "2026-12-20",
      shortDescription: "A vulnerability used in observed exploitation.",
      requiredAction: "Apply the vendor update.",
    }, {
      cveID: "invalid-id",
      vulnerabilityName: "Ignore malformed record",
      dateAdded: "not-a-date",
    }],
  };
  const result = await collectIntelligence({
    sources: [kevSource],
    fetchImpl: async () => new Response(JSON.stringify(payload), {
      status: 200, headers: { "content-type": "application/json" },
    }),
    now: () => new Date("2026-12-22T12:00:00.000Z"),
    enrich: false,
  });
  assert.equal(result.summary.itemsCollected, 1);
  assert.equal(result.items[0].assessment, "documented");
  assert.equal(result.items[0].title, "CVE-2026-12345: Example vulnerability");
  assert.equal(result.items[0].provenance.method, "public-json-catalogue");
  assert.equal(result.items[0].publishedAt, "2026-12-20T00:00:00.000Z");
  assert.equal(result.items[0].collectedAt, "2026-12-22T12:00:00.000Z");
});

test("uses explicit per-source feed limits without removing the global hard cap", async () => {
  const largeFeed = "<rss><channel></channel></rss>" + " ".repeat(2_100_000);
  const largerSource = { ...source, maxFeedBytes: 3_000_000 };
  const result = await collectIntelligence({
    sources: [largerSource],
    fetchImpl: async () => response(largeFeed),
    enrich: false,
  });
  assert.equal(result.summary.sourcesSucceeded, 1);
  assert.equal(result.sources[0].count, 0);

  await assert.rejects(collectIntelligence({
    sources: [{ ...source, maxFeedBytes: 8_000_001 }],
    fetchImpl: async () => response(feed),
    enrich: false,
  }), /maxFeedBytes/);
});

test("supports bounded per-source network timeouts", async () => {
  let calls = 0;
  let signal;
  const result = await collectIntelligence({
    sources: [{ ...source, timeoutMs: 30_000 }],
    fetchImpl: async (_url, options) => {
      calls += 1;
      signal = options.signal;
      return response(feed);
    },
    enrich: false,
  });
  assert.equal(calls, 1);
  assert.ok(signal instanceof AbortSignal);
  assert.equal(result.summary.sourcesSucceeded, 1);

  await assert.rejects(collectIntelligence({
    sources: [{ ...source, timeoutMs: 120_001 }],
    fetchImpl: async () => { calls += 1; return response(feed); },
    enrich: false,
  }), /timeoutMs/);
  assert.equal(calls, 1);
});

test("classifies source failures without exposing raw error text", () => {
  assert.equal(classifySourceError(new Error("Response exceeds configured size limit")), "response-too-large");
  assert.equal(classifySourceError(new Error("Redirects are not followed")), "redirect-blocked");
  assert.equal(classifySourceError(new Error("Source returned HTTP 403")), "http-error");
  assert.equal(classifySourceError(Object.assign(new Error("fetch failed"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } })), "timeout");
  assert.equal(classifySourceError(Object.assign(new Error("fetch failed"), { cause: { code: "ECONNRESET" } })), "network-error");
});

test("records sanitized source error codes and transport causes", async () => {
  const result = await collectIntelligence({
    sources: [source],
    fetchImpl: async () => {
      throw Object.assign(new Error("fetch failed"), { cause: { code: "ECONNRESET" } });
    },
    enrich: false,
  });
  assert.equal(result.sources[0].errorCode, "network-error");
  assert.equal(result.errors[0].errorCode, "network-error");
  assert.equal(result.errors[0].causeCode, "ECONNRESET");
});

test("collects sources with bounded concurrency while preserving every record and source order", async () => {
  const sources = Array.from({ length: 9 }, (_, index) => ({
    ...source,
    id: `source-${index}`,
    name: `Source ${index}`,
    url: `https://feed-${index}.example.test/rss`,
  }));
  let active = 0;
  let maximumActive = 0;
  const result = await collectIntelligence({
    sources,
    fetchImpl: async (url) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 8));
      active -= 1;
      const host = new URL(url).hostname;
      const index = Number(host.match(/^feed-(\d+)/)?.[1]);
      const body = `<rss><channel><item><title>Distinct public report ${index}</title><link>https://${host}/story/${index}</link></item></channel></rss>`;
      return response(body);
    },
    enrich: false,
  });
  assert.ok(maximumActive > 1, "independent sources should be fetched concurrently");
  assert.ok(maximumActive <= 4, `concurrency exceeded hard limit: ${maximumActive}`);
  assert.equal(result.summary.sourcesSucceeded, sources.length);
  assert.equal(result.summary.itemsCollected, sources.length);
  assert.deepEqual(result.sources.map((entry) => entry.sourceId), sources.map((entry) => entry.id));
  assert.deepEqual(new Set(result.items.map((entry) => entry.sourceId)), new Set(sources.map((entry) => entry.id)));
});


test("retries a transient feed transport failure once and preserves the full response", async () => {
  let calls = 0;
  const result = await collectIntelligence({
    sources: [source],
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error("fetch failed"), { cause: { code: "ERR_HTTP2_STREAM_ERROR" } });
      }
      return response(feed);
    },
    enrich: false,
  });
  assert.equal(calls, 2);
  assert.equal(result.summary.sourcesSucceeded, 1);
  assert.equal(result.sources[0].attempts, 2);
  assert.equal(result.summary.itemsCollected, 1);
  assert.equal(result.items[0].assessment, "unverified");
});

test("does not retry permanent HTTP failures", async () => {
  let calls = 0;
  const result = await collectIntelligence({
    sources: [source],
    fetchImpl: async () => {
      calls += 1;
      return new Response(null, { status: 403 });
    },
    enrich: false,
  });
  assert.equal(calls, 1);
  assert.equal(result.sources[0].attempts, 1);
  assert.equal(result.errors[0].attempts, 1);
  assert.equal(result.sources[0].errorCode, "http-error");
});

test("records exhausted bounded retries without dropping other source records", async () => {
  let failingCalls = 0;
  const secondSource = {
    ...source, id: "second-feed", name: "Second Feed",
    url: "https://second.example.test/rss",
  };
  const result = await collectIntelligence({
    sources: [source, secondSource],
    fetchImpl: async (url) => {
      if (new URL(url).hostname === "feed.example.test") {
        failingCalls += 1;
        throw Object.assign(new Error("fetch failed"), { cause: { code: "ERR_HTTP2_STREAM_ERROR" } });
      }
      return response(feed.replaceAll("feed.example.test", "second.example.test"));
    },
    enrich: false,
  });
  assert.equal(failingCalls, 2);
  assert.equal(result.sources[0].attempts, 2);
  assert.equal(result.errors[0].attempts, 2);
  assert.equal(result.summary.sourcesSucceeded, 1);
  assert.equal(result.summary.itemsCollected, 1);
  assert.equal(result.items[0].sourceId, "second-feed");
});


test("does not retry TLS certificate failures", async () => {
  let calls = 0;
  const result = await collectIntelligence({
    sources: [source],
    fetchImpl: async () => {
      calls += 1;
      throw Object.assign(new Error("fetch failed"), {
        cause: { code: "ERR_TLS_CERT_ALTNAME_INVALID" },
      });
    },
    enrich: false,
  });
  assert.equal(calls, 1);
  assert.equal(result.sources[0].attempts, 1);
  assert.equal(result.errors[0].errorCode, "network-error");
});
