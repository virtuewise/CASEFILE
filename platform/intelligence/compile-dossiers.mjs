#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { compileAcceptedIntelligenceDossiers } from "./dossier.mjs";

function argument(name) {
  const prefix = `--${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

const input = argument("in");
const output = argument("out");
if (!input || !output) {
  process.stderr.write("Usage: node platform/intelligence/compile-dossiers.mjs --in=<review-queue.json> --out=<private-draft-directory>\n");
  process.exit(2);
}

const outputDirectory = resolve(output);
const archiveDirectory = resolve("archive");
const relativeToArchive = relative(archiveDirectory, outputDirectory);
if (relativeToArchive === "" || (!relativeToArchive.startsWith(`..${sep}`) && relativeToArchive !== ".." && !isAbsolute(relativeToArchive))) {
  throw new Error("Refusing to write unpublished intelligence drafts inside the public archive directory");
}

const queue = JSON.parse(await readFile(resolve(input), "utf8"));
const dossiers = compileAcceptedIntelligenceDossiers(queue);
await mkdir(outputDirectory, { recursive: true, mode: 0o700 });
for (const dossier of dossiers) {
  await writeFile(resolve(outputDirectory, `${dossier.id}.json`), `${JSON.stringify(dossier, null, 2)}\n`, { flag: "wx", mode: 0o600 });
}
process.stdout.write(`Compiled ${dossiers.length} unpublished dossier draft(s) into private staging. No public archive files were changed.\n`);
