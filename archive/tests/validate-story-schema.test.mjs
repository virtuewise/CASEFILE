import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
test("editorial story schema is valid and aligned with newsroom sections", () => {
  const result = spawnSync(process.execPath, ["scripts/validate-story-schema.mjs"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /aligned with 9 newsroom sections/);
});
