import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const demo = fileURLToPath(new URL("../src/data/investigations/demo-001.json", import.meta.url));
const validator = fileURLToPath(new URL("../scripts/validate-investigation.mjs", import.meta.url));
const data = JSON.parse(await readFile(demo, "utf8"));

async function run(value, strict = false) {
  const dir = await mkdtemp(join(tmpdir(), "casefile-test-"));
  const file = join(dir, "case.json");
  try {
    await writeFile(file, JSON.stringify(value));
    return spawnSync(process.execPath, [validator, file, ...(strict ? ["--strict-publication"] : [])], { encoding: "utf8" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("fictional demonstration dossier passes structural validation", async () => {
  const result = await run(data);
  assert.equal(result.status, 0, result.stderr);
});
test("unknown evidence references are rejected", async () => {
  const changed = structuredClone(data);
  changed.claims[0].supportingEvidence.push("DEMO-001-EV-999");
  const result = await run(changed);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unknown supporting evidence/);
});
test("a claim marked supported without evidence is rejected", async () => {
  const changed = structuredClone(data);
  changed.claims[0].supportingEvidence = [];
  const result = await run(changed);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /marked supported but has no supporting evidence/);
});
test("demonstration cannot pass strict publication gate", async () => {
  const result = await run(data, true);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /requires status Approved or Published/);
});

test("duplicate identifiers across registers are rejected", async () => {
  const changed = structuredClone(data);
  changed.evidence[0].id = changed.sources[0].id;
  const result = await run(changed);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Duplicate identifier across registers/);
});

test("relationship edges must follow source-supports-evidence and evidence-informs-claim", async () => {
  const changed = structuredClone(data);
  changed.relationships[0].to = changed.claims[0].id;
  const result = await run(changed);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /invalid direction or type/);
});
test("unknown and duplicate relationship edges are rejected", async () => {
  const unknown = structuredClone(data);
  unknown.relationships[0].from = "DEMO-001-SRC-999";
  const unknownResult = await run(unknown);
  assert.equal(unknownResult.status, 1);
  assert.match(unknownResult.stderr, /unknown 'from' reference/);
  const duplicate = structuredClone(data);
  duplicate.relationships.push(structuredClone(duplicate.relationships[0]));
  const duplicateResult = await run(duplicate);
  assert.equal(duplicateResult.status, 1);
  assert.match(duplicateResult.stderr, /Duplicate relationship/);
});
