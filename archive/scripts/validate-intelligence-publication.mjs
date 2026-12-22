#!/usr/bin/env node
import { readdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { intelligenceBriefingIssues } from "../src/data/intelligence-policy.mjs";
import { INTELLIGENCE_SOURCES } from "../../platform/intelligence/sources.mjs";

export function validatePublicIntelligenceBriefing(item, name = "briefing") {
  const issues = intelligenceBriefingIssues(item, name);
  if (!item || typeof item !== "object" || Array.isArray(item)) return issues;
  const source = INTELLIGENCE_SOURCES.find((candidate) => candidate.id === item.sourceId);
  if (!source) issues.push(name + ": sourceId is not in the curated source registry");
  else {
    if (item.sourceName !== source.name) issues.push(name + ": sourceName does not match the curated source registry");
    if (item.publisher !== source.publisher) issues.push(name + ": publisher does not match the curated source registry");
    try {
      const sourceHost = new URL(source.url).hostname;
      const itemHost = new URL(item.sourceUrl).hostname;
      if (sourceHost !== itemHost) issues.push(name + ": sourceUrl host does not match its registered source");
    } catch {
      issues.push(name + ": sourceUrl is invalid");
    }
  }
  if (typeof item.title === "string" && item.title.length > 180) issues.push(name + ": title exceeds 180 characters");
  if (typeof item.summary === "string" && (item.summary.length < 30 || item.summary.length > 500)) issues.push(name + ": summary must be 30–500 characters");
  for (const field of ["body", "content", "rawHtml", "fullText"]) {
    if (Object.hasOwn(item, field)) issues.push(name + ": full article content is not permitted in the public briefing record (" + field + ")");
  }
  if (Array.isArray(item.tags) && item.tags.some((tag) => typeof tag !== "string" || tag.length > 48)) {
    issues.push(name + ": tags must be short strings");
  }
  return issues;
}

async function main() {
  const directory = resolve("src/data/intelligence");
  const files = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort();
  const errors = [];
  const ids = new Set();
  const slugs = new Set();

  for (const name of files) {
    let item;
    try {
      item = JSON.parse(await readFile(join(directory, name), "utf8"));
    } catch (error) {
      errors.push(name + ": invalid JSON (" + error.message + ")");
      continue;
    }
    errors.push(...validatePublicIntelligenceBriefing(item, name));
    if (item?.id && ids.has(item.id)) errors.push(name + ": duplicate briefing id");
    if (item?.slug && slugs.has(item.slug)) errors.push(name + ": duplicate briefing slug");
    if (item?.id) ids.add(item.id);
    if (item?.slug) slugs.add(item.slug);
  }

  if (errors.length) {
    for (const error of errors) console.error("INTELLIGENCE PUBLICATION ERROR: " + error);
    console.error("Intelligence publication gate failed with " + errors.length + " issue(s).");
    process.exit(1);
  }
  console.log("Intelligence publication gate passed. " + files.length + " explicitly approved briefing(s) checked; pending leads are not part of the public dataset.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
