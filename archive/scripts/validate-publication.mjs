#!/usr/bin/env node
import { readdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function releaseEligibilityIssues(dossier, name = "dossier") {
  const issues = [];
  if (!["Approved", "Published"].includes(dossier.status)) return issues;
  if (dossier.fictional !== false) issues.push(name + ": release candidates must explicitly set fictional=false");
  if (dossier.review?.status !== "approved") issues.push(name + ": review.status must be approved");
  if (!dossier.review?.reviewer || !dossier.review?.reviewedAt) issues.push(name + ": reviewer and reviewedAt are required");
  return issues;
}

async function main() {
const directory = resolve(process.argv[2] ?? "src/data/investigations");
const validator = resolve("scripts/validate-investigation.mjs");
const files = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort();
const errors = [];
let eligible = 0;

for (const name of files) {
  const path = join(directory, name);
  let dossier;
  try {
    dossier = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    errors.push(name + ": invalid JSON (" + error.message + ")");
    continue;
  }
  if (!["Approved", "Published"].includes(dossier.status)) {
    console.log("SKIP " + name + ": status '" + dossier.status + "' is not release-approved");
    continue;
  }
  eligible++;
  errors.push(...releaseEligibilityIssues(dossier, name));

  const result = spawnSync(process.execPath, [validator, path, "--strict-publication"], { encoding: "utf8" });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) errors.push(name + ": strict dossier validation failed");
}
if (errors.length) {
  for (const error of errors) console.error("PUBLICATION ERROR: " + error);
  console.error("Publication gate failed with " + errors.length + " issue(s).");
  process.exit(1);
}
console.log("Publication gate passed. " + eligible + " approved release candidate(s) checked; non-approved and training records remain excluded.");

}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
