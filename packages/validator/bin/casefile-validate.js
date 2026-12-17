#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { validateInvestigation, validatePublicationCandidate } from "../src/index.js";

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
const strictPublication = args.includes("--strict-publication");
const jsonOutput = args.includes("--json");

if (!file) {
  console.error("Usage: casefile-validate <file.json> [--strict-publication] [--json]");
  process.exit(2);
}

let dossier;
try {
  dossier = JSON.parse(await readFile(resolve(file), "utf8"));
} catch (error) {
  console.error("ERROR: Cannot read valid JSON: " + error.message);
  process.exit(2);
}

const result = strictPublication
  ? validatePublicationCandidate(dossier, file)
  : validateInvestigation(dossier);

if (jsonOutput) {
  console.log(JSON.stringify(result, null, 2));
} else {
  for (const message of result.errors) console.error("ERROR: " + message);
  for (const message of result.warnings) console.warn("WARNING: " + message);
  console.log("\\n" + (dossier.id ?? "Investigation") + ": " + result.errors.length + " error(s), " + result.warnings.length + " warning(s).");
}
process.exit(result.valid === false || result.eligible === false ? 1 : 0);
