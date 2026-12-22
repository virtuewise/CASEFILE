#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
const strictPublication = args.includes("--strict-publication");
if (!file) {
  console.error("Usage: node scripts/validate-investigation.mjs <file.json> [--strict-publication]");
  process.exit(2);
}

let data;
try {
  data = JSON.parse(await readFile(resolve(file), "utf8"));
} catch (error) {
  console.error(`ERROR: Cannot read valid JSON: ${error.message}`);
  process.exit(2);
}

const errors = [];
const warnings = [];
const requiredStrings = ["id", "slug", "title", "status", "topic", "updated", "version", "summary", "finding"];
for (const key of requiredStrings) {
  if (typeof data[key] !== "string" || !data[key].trim()) errors.push(`Missing required string: ${key}`);
}
const arrays = ["scope", "exclusions", "limitations", "sources", "evidence", "claims", "events", "relationships", "history", "corrections", "downloads"];
for (const key of arrays) if (!Array.isArray(data[key])) errors.push(`Expected an array: ${key}`);
const validStatuses = ["Draft", "Researching", "In review", "Approved", "Published", "Demonstration", "Archived"];
if (data.status && !validStatuses.includes(data.status)) errors.push(`Unknown publication status '${data.status}'. Allowed: ${validStatuses.join(", ")}`);
if (data.published !== null && data.published !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(data.published)) errors.push("published must be null or an ISO date (YYYY-MM-DD)");
if (data.updated && !/^\d{4}-\d{2}-\d{2}$/.test(data.updated)) errors.push("updated must be an ISO date (YYYY-MM-DD)");
if (!Array.isArray(data.sources) || !Array.isArray(data.evidence) || !Array.isArray(data.claims) || !Array.isArray(data.events)) {
  console.error([...errors, ...warnings].map((x) => `ERROR: ${x}`).join("\n"));
  process.exit(1);
}

const idPattern = /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/;
const registries = [
  ["sources", "id"],
  ["evidence", "id"],
  ["claims", "id"],
  ["events", "id"]
];
const allIds = new Map();
for (const [name, key] of registries) {
  for (const [index, item] of data[name].entries()) {
    const id = item?.[key];
    if (typeof id !== "string" || !idPattern.test(id)) errors.push(`${name}[${index}] has missing or malformed stable identifier`);
    else if (allIds.has(id)) errors.push(`Duplicate identifier across registers: ${id} (${allIds.get(id)} and ${name})`);
    else allIds.set(id, name);
  }
}
const sourceIds = new Set(data.sources.map((x) => x?.id).filter(Boolean));
const evidenceIds = new Set(data.evidence.map((x) => x?.id).filter(Boolean));
const claimIds = new Set(data.claims.map((x) => x?.id).filter(Boolean));
const knownIds = new Set([...sourceIds, ...evidenceIds, ...claimIds, new Set(data.events.map((x) => x?.id).filter(Boolean))].flat());

for (const source of data.sources) {
  if (!source.title) errors.push(`${source.id ?? "Source"} is missing a title`);
  if (!source.provenance) warnings.push(`${source.id ?? "Source"} has no provenance description`);
  if (source.url && !/^https?:\/\//i.test(source.url)) errors.push(`${source.id}: source URL must use http or https`);
}
for (const item of data.evidence) {
  if (!sourceIds.has(item.sourceId)) errors.push(`${item.id}: sourceId does not resolve to a source (${item.sourceId})`);
  if (!item.description || !item.supports) warnings.push(`${item.id}: description or supported point is missing`);
}
for (const claim of data.claims) {
  if (!Array.isArray(claim.supportingEvidence)) { errors.push(`${claim.id}: supportingEvidence must be an array`); continue; }
  for (const evidenceId of claim.supportingEvidence) if (!evidenceIds.has(evidenceId)) errors.push(`${claim.id}: unknown supporting evidence ${evidenceId}`);
  if (claim.supportingEvidence.length === 0 && !/not supported|unsupported|rejected/i.test(claim.status ?? "")) warnings.push(`${claim.id}: no supporting evidence is linked; review whether this claim is publishable`);
  if (/\b(supported|verified|documented)\b/i.test(claim.status ?? "") && !/not supported|unsupported|not verified|not documented/i.test(claim.status ?? "") && claim.supportingEvidence.length === 0) errors.push(`${claim.id}: claim is marked supported but has no supporting evidence`);
}
for (const event of data.events) {
  for (const sourceId of event.sourceIds ?? []) if (!sourceIds.has(sourceId)) errors.push(`${event.id}: unknown source reference ${sourceId}`);
  if (!event.date || !event.precision) warnings.push(`${event.id}: date or date precision is missing`);
}
const relationshipKeys = new Set();
for (const link of data.relationships) {
  if (!knownIds.has(link.from)) errors.push(`Relationship has unknown 'from' reference: ${link.from}`);
  if (!knownIds.has(link.to)) errors.push(`Relationship has unknown 'to' reference: ${link.to}`);
  const fromType = sourceIds.has(link.from) ? "source" : evidenceIds.has(link.from) ? "evidence" : claimIds.has(link.from) ? "claim" : "unknown";
  const toType = sourceIds.has(link.to) ? "source" : evidenceIds.has(link.to) ? "evidence" : claimIds.has(link.to) ? "claim" : "unknown";
  const validPair = (fromType === "source" && toType === "evidence" && link.type === "supports")
    || (fromType === "evidence" && toType === "claim" && link.type === "informs");
  if (knownIds.has(link.from) && knownIds.has(link.to) && !validPair) {
    errors.push(`Relationship has invalid direction or type: ${fromType} ${link.type} ${toType} (${link.from} -> ${link.to})`);
  }
  const key = `${link.from}| ${link.type}| ${link.to}`;
  if (relationshipKeys.has(key)) errors.push(`Duplicate relationship: ${link.from} -> ${link.to} (${link.type})`);
  relationshipKeys.add(key);
}
for (const entry of data.history) {
  if (!entry.version || !entry.date || !entry.detail) warnings.push("A version history entry is missing version, date, or detail");
}
for (const entry of data.corrections) {
  if (!entry.date || !entry.detail) errors.push("Each correction must include a date and detail");
}

const review = data.review ?? {};
if (["Approved", "Published"].includes(data.status)) {
  if (review.status !== "approved" || !review.reviewer || !review.reviewedAt) errors.push("Approved/Published records require review.status='approved', reviewer, and reviewedAt");
  if (!data.published) errors.push("Approved/Published records require a publication date");
}
if (strictPublication && !["Approved", "Published"].includes(data.status)) errors.push("--strict-publication requires status Approved or Published");
if (data.status === "Demonstration" && data.fictional !== true) warnings.push("Demonstration status should explicitly set fictional=true");
if (!data.limitations?.length) warnings.push("No limitations are recorded; add them or explain why none apply");
if (!data.history?.length) warnings.push("No version history is recorded");

for (const message of errors) console.error(`ERROR: ${message}`);
for (const message of warnings) console.warn(`WARNING: ${message}`);
console.log(`\n${data.id ?? "Investigation"}: ${errors.length} error(s), ${warnings.length} warning(s).`);
if (errors.length) process.exit(1);
if (strictPublication && warnings.length) {
  console.error("Strict publication gate failed: resolve all warnings before release.");
  process.exit(1);
}
