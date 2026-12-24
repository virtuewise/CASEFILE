import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const schemaDirectory = join(here, "..", "schema");

async function loadSchema(name) {
  return JSON.parse(await readFile(join(schemaDirectory, name), "utf8"));
}

test("all platform schemas declare the supported JSON Schema dialect", async () => {
  for (const name of [
    "workspace.schema.json",
    "membership.schema.json",
    "audit-event.schema.json",
    "dossier-publication.schema.json",
    "evidence-vault-record.schema.json"
  ]) {
    const schema = await loadSchema(name);
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.equal(schema.type, "object");
    assert.ok(schema.$id.startsWith("urn:casefile:schema:"));
  }
});

test("workspace kinds distinguish individual and team workspaces", async () => {
  const schema = await loadSchema("workspace.schema.json");
  assert.deepEqual(schema.properties.kind.enum, ["individual", "team"]);
  assert.ok(schema.required.includes("ownerId"));
  assert.equal(schema.additionalProperties, false);
});

test("membership roles are explicit and workspace-scoped", async () => {
  const schema = await loadSchema("membership.schema.json");
  assert.deepEqual(schema.properties.role.enum, [
    "owner", "administrator", "investigator", "editor", "reviewer", "reader"
  ]);
  assert.ok(schema.required.includes("workspaceId"));
  assert.ok(schema.required.includes("userId"));
  assert.equal(schema.additionalProperties, false);
});

test("audit events model append-only actions without credential fields", async () => {
  const schema = await loadSchema("audit-event.schema.json");
  assert.ok(schema.required.includes("occurredAt"));
  assert.ok(schema.required.includes("requestId"));
  assert.ok(schema.properties.action.enum.includes("access.denied"));
  assert.ok(schema.properties.action.enum.includes("evidence.integrity_verified"));
  assert.ok(schema.properties.action.enum.includes("evidence.integrity_failed"));
  assert.ok(schema.properties.resourceType.enum.includes("evidence"));
  assert.ok(!Object.hasOwn(schema.properties, "password"));
  assert.ok(!Object.hasOwn(schema.properties, "token"));
  assert.equal(schema.additionalProperties, false);
});

test("publication handoff requires both successful validation and human approval", async () => {
  const schema = await loadSchema("dossier-publication.schema.json");
  assert.equal(schema.properties.validation.properties.passed.const, true);
  assert.equal(schema.properties.approval.properties.status.const, "approved");
  assert.equal(
    schema.properties.dossier.$ref,
    "../../validator/schema/investigation.schema.json"
  );
  assert.ok(schema.required.includes("approval"));
  assert.ok(schema.required.includes("validation"));
});

test("publication handoff references the canonical validator schema", async () => {
  const validatorSchemaPath = join(schemaDirectory, "../../validator/schema/investigation.schema.json");
  const validatorSchema = JSON.parse(await readFile(validatorSchemaPath, "utf8"));
  assert.equal(validatorSchema.$id, "urn:casefile:schema:investigation:1.0");
});

test("evidence vault records bind private artifacts to provenance and workspace scope", async () => { const schema = await loadSchema("evidence-vault-record.schema.json"); assert.equal(schema.additionalProperties, false); assert.equal(schema.properties.artifact.properties.digest.properties.algorithm.const, "sha-256"); assert.match(schema.properties.artifact.properties.digest.properties.value.pattern, /64/); assert.ok(schema.properties.acquisition.required.includes("method")); assert.ok(schema.properties.custodyEvents.items.$ref.includes("custodyEvent")); });
test("evidence vault custody events support verifiable append-only hash chaining", async () => { const schema = await loadSchema("evidence-vault-record.schema.json"); const event = schema.$defs.custodyEvent; assert.ok(event.required.includes("eventHash")); assert.ok(event.required.includes("previousEventHash")); assert.ok(event.required.includes("requestId")); assert.equal(event.additionalProperties, false); });
test("evidence vault metadata excludes artifact bytes and credential material", async () => { const schema = await loadSchema("evidence-vault-record.schema.json"); assert.ok(!Object.hasOwn(schema.properties, "content")); assert.ok(!Object.hasOwn(schema.properties, "password")); assert.ok(!Object.hasOwn(schema.properties, "token")); assert.ok(!Object.hasOwn(schema.properties.artifact.properties, "publicUrl")); });
