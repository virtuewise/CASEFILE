#!/usr/bin/env node
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const [inputPath, outputPath = "exports"] = process.argv.slice(2);
if (!inputPath) {
  console.error("Usage: node scripts/export-investigation.mjs <investigation.json> [output-directory]");
  process.exit(2);
}
const item = JSON.parse(await readFile(resolve(inputPath), "utf8"));
const out = resolve(outputPath);
await mkdir(out, { recursive: true });
const csvCell = (value) => {
  const text = Array.isArray(value) ? value.join("; ") : value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const csv = (headers, rows) => [headers.join(","), ...rows.map((row) => headers.map((h) => csvCell(row[h])).join(","))].join("\n") + "\n";
const files = [];
const markdown = [
  `# ${item.id} — ${item.title}`,
  "",
  item.fictional ? "**FICTIONAL TRAINING EXAMPLE**" : "",
  item.subtitle ?? "",
  "",
  `**Status:** ${item.status}  `,
  `**Version:** ${item.version}  `,
  `**Updated:** ${item.updated}`,
  "",
  "## Summary",
  item.summary ?? "",
  "",
  "## Finding",
  item.finding ?? "",
  "",
  "## Scope",
  ...(item.scope ?? []).map((x) => `- ${x}`),
  "",
  "## Limitations",
  ...(item.limitations ?? []).map((x) => `- ${x}`),
  "",
  "## Claims",
  ...(item.claims ?? []).flatMap((claim) => [
    `### ${claim.id}: ${claim.text}`,
    `- Status: ${claim.status}`,
    `- Supporting evidence: ${(claim.supportingEvidence ?? []).join(", ") || "None"}`,
    `- Publication wording: ${claim.publicationWording ?? "Not supplied"}`,
    ""
  ]),
  "## Chronology",
  ...(item.events ?? []).map((event) => `- **${event.date} (${event.precision})** — ${event.label} [${(event.sourceIds ?? []).join(", ")}]`),
  "",
  "## Version history",
  ...(item.history ?? []).map((entry) => `- ${entry.date} — v${entry.version}: ${entry.detail}`),
  "",
  "## Corrections",
  ...(item.corrections ?? []).map((entry) => `- ${entry.date}: ${entry.detail}`)
].filter((line) => line !== undefined).join("\n") + "\n";
await writeFile(join(out, `${item.id}-dossier.md`), markdown);
files.push(`${item.id}-dossier.md`);
const presentation = [
  `# ${item.id} — Presentation outline`,
  "",
  "## Slide 1 — Title and status",
  item.title,
  item.subtitle ?? "",
  `Status: ${item.status} · Version: ${item.version}`,
  item.fictional ? "**FICTIONAL TRAINING EXAMPLE — NOT A REAL-WORLD INVESTIGATION**" : "",
  "",
  "## Slide 2 — Research question and scope",
  item.summary ?? "",
  ...(item.scope ?? []).map((x) => `- ${x}`),
  "",
  "## Slide 3 — Principal finding",
  item.finding ?? "",
  "",
  "## Slide 4 — Claim assessment",
  ...(item.claims ?? []).map((claim) => `- ${claim.id} [${claim.status}]: ${claim.publicationWording ?? claim.text}`),
  "",
  "## Slide 5 — Chronology",
  ...(item.events ?? []).map((event) => `- ${event.date} (${event.precision}): ${event.label}`),
  "",
  "## Slide 6 — Sources and evidence",
  `Sources: ${item.sources?.length ?? 0} · Evidence items: ${item.evidence?.length ?? 0}`,
  "Use the source and evidence registers in the accompanying dossier export.",
  "",
  "## Slide 7 — Limitations and open questions",
  ...(item.limitations ?? []).map((x) => `- ${x}`),
  "",
  "## Slide 8 — Version and correction record",
  ...(item.history ?? []).map((entry) => `- ${entry.date} · v${entry.version}: ${entry.detail}`),
  ...(item.corrections ?? []).map((entry) => `- Correction (${entry.date}): ${entry.detail}`)
].filter((line) => line !== undefined).join("\\n") + "\\n";
await writeFile(join(out, `${item.id}-presentation-outline.md`), presentation);
files.push(`${item.id}-presentation-outline.md`);
const datasets = [
  ["sources", ["id","title","type","originDate","accessedDate","provenance","limitations","url"]],
  ["evidence", ["id","sourceId","description","supports","status","confidence","notes"]],
  ["claims", ["id","text","type","supportingEvidence","limitingEvidence","status","publicationWording"]],
  ["events", ["id","date","precision","label","sourceIds","status","notes"]]
];
for (const [name, fields] of datasets) {
  const rows = (item[name] ?? []).map((record) => Object.fromEntries(fields.map((field) => [field, record[field]])));
  const filename = `${item.id}-${name}-register.csv`;
  await writeFile(join(out, filename), csv(fields, rows));
  files.push(filename);
}
console.log(`Exported ${files.length} files to ${out}:\n${files.map((name) => `- ${name}`).join("\n")}`);
