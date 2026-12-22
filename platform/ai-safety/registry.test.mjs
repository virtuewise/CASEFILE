import test from "node:test";
import assert from "node:assert/strict";

import { createModelFleetRegistry } from "./registry.mjs";

const clock = () => "2026-12-22T12:00:00.000Z";

test("aggregates configured runtime catalogues without duplicate model IDs", async () => {
  const registry = createModelFleetRegistry({
    clock,
    runtimes: {
      ollama: { async listModels() { return ["llama3", "qwen", "llama3"]; } },
      vllm: { async listModels() { return ["mistral"]; } },
    },
  });

  const result = await registry.inspect();
  assert.equal(result.status, "available");
  assert.equal(result.runtimeCount, 2);
  assert.equal(result.availableRuntimeCount, 2);
  assert.equal(result.modelCount, 3);
  assert.deepEqual(result.models.map((model) => model.key), [
    "ollama:llama3",
    "ollama:qwen",
    "vllm:mistral",
  ]);
  assert.equal(result.models[0].safetyStatus, "not-evaluated");
  assert.equal(result.models[0].licenseStatus, "unknown");
  assert.equal(Object.isFrozen(result.models[0]), true);
});

test("keeps same model IDs distinct across runtime boundaries", async () => {
  const registry = createModelFleetRegistry({
    clock,
    runtimes: {
      ollama: { async listModels() { return ["model-a"]; } },
      vllm: { async listModels() { return ["model-a"]; } },
    },
  });

  const result = await registry.inspect();
  assert.equal(result.modelCount, 2);
  assert.notEqual(result.models[0].key, result.models[1].key);
});

test("isolates unavailable runtimes and does not leak upstream errors", async () => {
  const registry = createModelFleetRegistry({
    clock,
    runtimes: {
      healthy: { async listModels() { return ["model-a"]; } },
      offline: { async listModels() { throw new Error("secret endpoint token"); } },
    },
  });

  const result = await registry.inspect();
  assert.equal(result.status, "partial");
  assert.equal(result.availableRuntimeCount, 1);
  assert.equal(result.runtimes[1].status, "unavailable");
  assert.equal(result.runtimes[1].errorCode, "model-catalogue-unavailable");
  assert.equal(JSON.stringify(result).includes("secret endpoint token"), false);
});

test("reports unavailable when all configured runtimes fail", async () => {
  const registry = createModelFleetRegistry({
    clock,
    runtimes: {
      offline: { async listModels() { throw new Error("offline"); } },
    },
  });

  const result = await registry.inspect();
  assert.equal(result.status, "unavailable");
  assert.equal(result.modelCount, 0);
});

test("rejects missing adapters and invalid registry configuration", () => {
  assert.throws(() => createModelFleetRegistry({ runtimes: {} }), /at least one/);
  assert.throws(() => createModelFleetRegistry({ runtimes: { ollama: {} } }), /listModels/);
  assert.throws(() => createModelFleetRegistry({ runtimes: { "../bad": { listModels() {} } } }), /stable safe identifiers/);
});

test("rejects invalid observation timestamps", async () => {
  const registry = createModelFleetRegistry({
    clock: () => "not-a-date",
    runtimes: { ollama: { async listModels() { return []; } } },
  });
  await assert.rejects(registry.inspect(), /valid timestamp/);
});

test("fails closed on malformed model catalogue entries", async () => {
  const registry = createModelFleetRegistry({
    clock,
    runtimes: {
      malformed: { async listModels() { return ["valid-model", "", 42]; } },
    },
  });

  const result = await registry.inspect();
  assert.equal(result.status, "unavailable");
  assert.equal(result.modelCount, 0);
  assert.equal(result.runtimes[0].errorCode, "model-catalogue-unavailable");
});
