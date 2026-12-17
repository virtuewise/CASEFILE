import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const archiveRoot = fileURLToPath(new URL("../", import.meta.url));
const exporter = join(archiveRoot, "scripts/export-investigation.mjs");
const dossier = join(archiveRoot, "src/data/investigations/demo-001.json");

test("exporter creates a dossier, four registers, and a presentation outline", async () => {
  const dir = await mkdtemp(join(tmpdir(), "casefile-export-"));
  try {
    const result = spawnSync(process.execPath, [exporter, dossier, dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const files = await readdir(dir);
    assert.equal(files.length, 6);
    assert.ok(files.some((name) => name.endsWith("-dossier.md")));
    assert.ok(files.some((name) => name.endsWith("-presentation-outline.md")));
    assert.equal(files.filter((name) => name.endsWith(".csv")).length, 4);
    const outline = await readFile(join(dir, "DEMO-001-presentation-outline.md"), "utf8");
    assert.match(outline, /Slide 1 — Title and status/);
    assert.match(outline, /FICTIONAL TRAINING EXAMPLE/);
    const claims = await readFile(join(dir, "DEMO-001-claims-register.csv"), "utf8");
    assert.match(claims, /DEMO-001-CLM-003/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
