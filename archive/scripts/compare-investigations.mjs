#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const [beforePath, afterPath] = process.argv.slice(2);
if (!beforePath || !afterPath) {
  console.error("Usage: node scripts/compare-investigations.mjs <previous.json> <current.json>");
  process.exit(2);
}
const [before, after] = await Promise.all([
  readFile(resolve(beforePath), "utf8").then(JSON.parse),
  readFile(resolve(afterPath), "utf8").then(JSON.parse)
]);
if (before.id !== after.id) {
  console.error(`Cannot compare different investigations: ${before.id} vs ${after.id}`);
  process.exit(1);
}
const ignored = new Set(["history", "corrections"]);
const changes = [];
for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
  if (ignored.has(key)) continue;
  const oldValue = JSON.stringify(before[key] ?? null);
  const newValue = JSON.stringify(after[key] ?? null);
  if (oldValue !== newValue) changes.push({ field: key, before: before[key] ?? null, after: after[key] ?? null });
}
console.log(`# Change report: ${after.id}\n`);
console.log(`Previous version: ${before.version ?? "unknown"}  `);
console.log(`Current version: ${after.version ?? "unknown"}\n`);
if (!changes.length) console.log("No content changes detected.");
else for (const change of changes) {
  console.log(`## ${change.field}\n`);
  console.log(`- Previous: ${JSON.stringify(change.before)}`);
  console.log(`- Current:  ${JSON.stringify(change.after)}\n`);
}
if (changes.length && ["Published", "Approved"].includes(before.status)) {
  console.log("> Editorial action: published content changed. Review whether a dated correction entry, version increment, and updated publication date are required.");
}
