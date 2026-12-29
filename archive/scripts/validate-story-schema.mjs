import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schema = JSON.parse(fs.readFileSync(path.join(root, "schemas/story.schema.json"), "utf8"));
const sectionsSource = fs.readFileSync(path.join(root, "src/data/editorial/sections.ts"), "utf8");
const errors = [];
const required = ["id", "slug", "headline", "dek", "section", "format", "status", "authors", "body", "createdAt", "updatedAt", "editorial"];
if (schema.$schema !== "https://json-schema.org/draft/2020-12/schema") errors.push("schema must declare JSON Schema 2020-12");
if (schema.type !== "object" || schema.additionalProperties !== false) errors.push("story schema must be a closed object");
for (const field of required) {
  if (!schema.required.includes(field) || !schema.properties[field]) errors.push("missing required story field: " + field);
}
const registryIds = [...sectionsSource.matchAll(/\{ id: "([^"]+)", title:/g)].map((match) => match[1]);
const schemaIds = schema.properties.section?.enum ?? [];
for (const id of registryIds) if (!schemaIds.includes(id)) errors.push("schema is missing section " + id);
for (const id of schemaIds) if (!registryIds.includes(id)) errors.push("section registry is missing " + id);
if (new Set(registryIds).size !== registryIds.length) errors.push("section IDs must be unique");
if (!schema.properties.editorial?.properties?.approvalState?.enum?.includes("approved")) errors.push("editorial approval state must support explicit approval");
if (!schema.properties.corrections || !schema.properties.liveUpdates) errors.push("story schema must support corrections and live updates");
if (errors.length) {
  process.stderr.write(errors.map((error) => "ERROR " + error).join("\n") + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("Story schema contract is valid and aligned with " + registryIds.length + " newsroom sections.\n");
}
