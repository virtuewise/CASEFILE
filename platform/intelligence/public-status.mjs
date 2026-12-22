import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { INTELLIGENCE_SOURCES } from "./sources.mjs";

const sourceIds = new Set(INTELLIGENCE_SOURCES.map((source) => source.id));

function nonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function createPublicCollectionStatus(snapshot, reviewQueue, { runId, publishedCount = 0 } = {}) {
  if (!snapshot || !reviewQueue || !snapshot.summary || !Array.isArray(snapshot.sources) || !Array.isArray(reviewQueue.entries)) {
    throw new TypeError("Collection snapshot and review queue are required");
  }
  if (!Number.isFinite(Date.parse(snapshot.generatedAt))) throw new TypeError("Collection timestamp is invalid");
  if (!nonNegativeInteger(Number(runId)) || !nonNegativeInteger(publishedCount)) throw new TypeError("Run id and published count must be non-negative integers");

  const sources = snapshot.sources.map((source) => {
    if (!sourceIds.has(source.sourceId)) throw new TypeError("Unknown source id in collection snapshot");
    if (!["ok", "error"].includes(source.status) || !nonNegativeInteger(source.count)) throw new TypeError("Invalid source health record");
    return {
      sourceId: source.sourceId,
      status: source.status,
      count: source.count,
      httpStatus: nonNegativeInteger(source.httpStatus) ? source.httpStatus : null,
      durationMs: nonNegativeInteger(source.durationMs) ? source.durationMs : null,
    };
  });

  const summary = snapshot.summary;
  for (const field of ["sourcesAttempted", "sourcesSucceeded", "itemsCollected", "errors"]) {
    if (!nonNegativeInteger(summary[field])) throw new TypeError("Invalid collection summary: " + field);
  }
  if (sources.length !== summary.sourcesAttempted) throw new TypeError("Source list does not match attempted source count");
  if (sources.filter((source) => source.status === "ok").length !== summary.sourcesSucceeded) throw new TypeError("Successful source count does not match source health list");
  if (sources.filter((source) => source.status === "error").length !== summary.errors) throw new TypeError("Source error count does not match source health list");
  const itemsPendingReview = reviewQueue.entries.filter((entry) => entry.status === "pending").length;
  if (itemsPendingReview > summary.itemsCollected) throw new TypeError("Review queue exceeds collected item count");

  return {
    schemaVersion: 1,
    generatedAt: snapshot.generatedAt,
    runId: Number(runId),
    summary: {
      sourcesAttempted: summary.sourcesAttempted,
      sourcesSucceeded: summary.sourcesSucceeded,
      itemsCollected: summary.itemsCollected,
      itemsPendingReview,
      itemsPublished: publishedCount,
      errors: summary.errors,
    },
    sources,
  };
}

async function main() {
  const arg = (name) => process.argv.find((value) => value.startsWith("--" + name + "="))?.slice(name.length + 3);
  const snapshotPath = arg("snapshot");
  const reviewPath = arg("review-queue");
  const outputPath = arg("out");
  const runId = arg("run-id");
  if (!snapshotPath || !reviewPath || !outputPath || !runId) {
    throw new Error("Usage: node public-status.mjs --snapshot=FILE --review-queue=FILE --out=FILE --run-id=ID");
  }

  const snapshot = JSON.parse(await readFile(resolve(snapshotPath), "utf8"));
  const reviewQueue = JSON.parse(await readFile(resolve(reviewPath), "utf8"));
  const intelligenceDirectory = resolve("archive/src/data/intelligence");
  const publishedFiles = (await readdir(intelligenceDirectory)).filter((name) => name.endsWith(".json"));
  const status = createPublicCollectionStatus(snapshot, reviewQueue, { runId, publishedCount: publishedFiles.length });
  const output = resolve(outputPath);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(status, null, 2) + "\n", { mode: 0o600 });
  process.stdout.write("Sanitized collection status generated; individual leads and review entries were excluded.\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
