import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { collectIntelligence } from "./collector.mjs";
import { validateIntelligenceSnapshot } from "./snapshot.mjs";
import { INTELLIGENCE_SOURCES } from "./sources.mjs";

const outputArg = process.argv.find((arg) => arg.startsWith("--out="));
const output = outputArg ? resolve(outputArg.slice("--out=".length)) : null;
const result = validateIntelligenceSnapshot(
  await collectIntelligence({ sources: INTELLIGENCE_SOURCES }),
);
const json = `${JSON.stringify(result, null, 2)}\n`;

if (output) {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, json, { mode: 0o600 });
} else {
  process.stdout.write(json);
}

process.stderr.write(
  `CASEFILE intelligence intake: ${result.summary.itemsCollected} items from ${result.summary.sourcesSucceeded}/${result.summary.sourcesAttempted} sources; ${result.summary.errors} source errors.\n`,
);
if (result.summary.sourcesSucceeded === 0) process.exitCode = 1;
