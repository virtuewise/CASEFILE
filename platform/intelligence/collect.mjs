import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { collectIntelligence } from "./collector.mjs";
import { validateIntelligenceSnapshot } from "./snapshot.mjs";
import { createIntelligenceReviewQueue } from "./review.mjs";
import { INTELLIGENCE_SOURCES } from "./sources.mjs";

const outputArg = process.argv.find((arg) => arg.startsWith("--out="));
const reviewOutputArg = process.argv.find((arg) => arg.startsWith("--review-out="));
const output = outputArg ? resolve(outputArg.slice("--out=".length)) : null;
const reviewOutput = reviewOutputArg ? resolve(reviewOutputArg.slice("--review-out=".length)) : null;
const result = validateIntelligenceSnapshot(
  await collectIntelligence({ sources: INTELLIGENCE_SOURCES }),
);
const reviewQueue = createIntelligenceReviewQueue(result);
const json = `${JSON.stringify(result, null, 2)}\n`;
const reviewJson = `${JSON.stringify(reviewQueue, null, 2)}\n`;

if (output) {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, json, { mode: 0o600 });
} else {
  process.stdout.write(json);
}

if (reviewOutput) {
  await mkdir(dirname(reviewOutput), { recursive: true });
  await writeFile(reviewOutput, reviewJson, { mode: 0o600 });
}

process.stderr.write(
  `CASEFILE intelligence intake: ${result.summary.itemsCollected} items from ${result.summary.sourcesSucceeded}/${result.summary.sourcesAttempted} sources; ${result.summary.errors} source errors; ${reviewQueue.entries.length} items queued for analyst review.\n`,
);
for (const error of result.errors) {
  process.stderr.write("CASEFILE source diagnostic: " + error.sourceId + " = " + error.errorCode
    + (error.causeCode ? " (" + error.causeCode + ")" : "")
    + "; attempts=" + (error.attempts ?? 1) + "\n");
}
if (result.summary.sourcesSucceeded === 0) process.exitCode = 1;
