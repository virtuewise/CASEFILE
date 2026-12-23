import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { suggestCorrelations } from "./correlation.mjs";

const ITEM_COUNT = 500;
const MAX_HEAP_DELTA_BYTES = 256 * 1024 * 1024;
const MAX_RUNTIME_MS = 10_000;

const records = Array.from({ length: ITEM_COUNT }, (_, index) => ({
  id: `benchmark-${String(index).padStart(4, "0")}`,
  sourceId: `source-${index}`,
  title: `Ransomware gang targets regional hospital case ${index}`,
  tags: ["ransomware"],
  publishedAt: "2026-12-20T00:00:00.000Z",
}));

if (typeof global.gc === "function") global.gc();
const heapBefore = process.memoryUsage().heapUsed;
const startedAt = performance.now();
const suggestions = suggestCorrelations(records);
const durationMs = performance.now() - startedAt;
if (typeof global.gc === "function") global.gc();
const heapDeltaBytes = Math.max(0, process.memoryUsage().heapUsed - heapBefore);

assert.equal(suggestions.length, 1_000, "bounded output contract must remain intact");
assert.ok(
  suggestions.every((entry) => entry.itemIds.length === 2 && entry.sourceIds.length === 2),
  "every returned relationship must retain two distinct source records",
);
assert.ok(durationMs <= MAX_RUNTIME_MS, `correlation budget exceeded: ${durationMs.toFixed(1)} ms`);
assert.ok(heapDeltaBytes <= MAX_HEAP_DELTA_BYTES, `heap budget exceeded: ${heapDeltaBytes} bytes`);

process.stdout.write([
  "CASEFILE worst-case correlation benchmark",
  `records: ${ITEM_COUNT}`,
  `possible cross-source pairs: ${(ITEM_COUNT * (ITEM_COUNT - 1)) / 2}`,
  `returned candidates: ${suggestions.length}`,
  `runtime_ms: ${durationMs.toFixed(1)}`,
  `heap_delta_bytes: ${heapDeltaBytes}`,
  "result: within configured CI budgets",
].join("\n") + "\n");
