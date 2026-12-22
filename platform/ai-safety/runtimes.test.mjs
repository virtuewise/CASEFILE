import test from "node:test";
import assert from "node:assert/strict";

import {
  createModelRuntimeAdapter,
  listSupportedModelRuntimes,
} from "./runtimes.mjs";

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(payload);
    },
  };
}

test("lists open and self-hosted model runtimes", () => {
  const ids = listSupportedModelRuntimes().map((runtime) => runtime.id);
  for (const id of [
    "ollama",
    "vllm",
    "llama.cpp",
    "sglang",
    "localai",
    "lm-studio",
    "huggingface-tgi",
  ]) {
    assert.ok(ids.includes(id), `missing runtime: ${id}`);
  }
});


test("discovers installed models and reports runtime health", async () => {
  const adapter = createModelRuntimeAdapter({
    runtime: "ollama",
    baseUrl: "http://localhost:11434",
    fetchImpl: async (url, options) => {
      assert.equal(options.method, "GET");
      assert.equal(String(url), "http://localhost:11434/api/tags");
      return jsonResponse({ models: [{ name: "qwen:latest" }, { name: "llama3:latest" }] });
    },
  });

  assert.deepEqual(await adapter.listModels(), ["qwen:latest", "llama3:latest"]);
  assert.deepEqual(await adapter.health(), { status: "available", modelCount: 2 });
});

test("discovers models from OpenAI-compatible servers", async () => {
  const adapter = createModelRuntimeAdapter({
    runtime: "vllm",
    baseUrl: "https://models.example.com",
    fetchImpl: async (url) => {
      assert.equal(String(url), "https://models.example.com/v1/models");
      return jsonResponse({ data: [{ id: "Qwen/Qwen3" }, { id: "meta-llama/Llama" }] });
    },
  });

  assert.deepEqual(await adapter.listModels(), ["Qwen/Qwen3", "meta-llama/Llama"]);
});

test("normalizes OpenAI-compatible runtime responses", async () => {
  let request;
  const adapter = createModelRuntimeAdapter({
    runtime: "vllm",
    baseUrl: "http://localhost:8000",
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return jsonResponse({
        model: "example/open-model",
        choices: [{ message: { content: "Hello", tool_calls: [] }, finish_reason: "stop" }],
        usage: { total_tokens: 4 },
      });
    },
  });

  const result = await adapter.chat({
    model: "example/open-model",
    messages: [{ role: "user", content: "Hello" }],
    maxTokens: 64,
  });

  assert.equal(request.url, "http://localhost:8000/v1/chat/completions");
  assert.equal(JSON.parse(request.options.body).max_tokens, 64);
  assert.equal(result.content, "Hello");
  assert.equal(result.model, "example/open-model");
});

test("normalizes Ollama native chat responses", async () => {
  let request;
  const adapter = createModelRuntimeAdapter({
    runtime: "ollama",
    baseUrl: "http://127.0.0.1:11434",
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return jsonResponse({
        model: "qwen-local",
        message: { role: "assistant", content: "Ready", tool_calls: [] },
        done: true,
      });
    },
  });

  const result = await adapter.chat({
    model: "qwen-local",
    messages: [{ role: "user", content: "Test" }],
  });

  assert.equal(request.url, "http://127.0.0.1:11434/api/chat");
  assert.equal(JSON.parse(request.options.body).stream, false);
  assert.equal(result.content, "Ready");
});

test("uses credentials from a runtime secret provider without URL credentials", async () => {
  let authorization;
  const adapter = createModelRuntimeAdapter({
    runtime: "lm-studio",
    baseUrl: "http://localhost:1234",
    tokenProvider: async () => "secret-from-vault",
    fetchImpl: async (_url, options) => {
      authorization = options.headers.authorization;
      return jsonResponse({
        choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
      });
    },
  });

  await adapter.chat({ model: "local", messages: [{ role: "user", content: "Hi" }] });
  assert.equal(authorization, "Bearer secret-from-vault");
});

test("rejects insecure remote endpoints and URL-embedded credentials", () => {
  assert.throws(
    () => createModelRuntimeAdapter({
      runtime: "vllm",
      baseUrl: "http://models.example.com",
      fetchImpl: async () => jsonResponse({}),
    }),
    /HTTPS/,
  );
  assert.throws(
    () => createModelRuntimeAdapter({
      runtime: "ollama",
      baseUrl: "http://user:password@localhost:11434",
      fetchImpl: async () => jsonResponse({}),
    }),
    /HTTPS/,
  );
});

test("rejects unsupported runtimes and malformed requests", async () => {
  assert.throws(
    () => createModelRuntimeAdapter({
      runtime: "unknown",
      baseUrl: "https://models.example.com",
    }),
    /unsupported model runtime/,
  );

  const adapter = createModelRuntimeAdapter({
    runtime: "vllm",
    baseUrl: "https://models.example.com",
    fetchImpl: async () => jsonResponse({}),
  });
  await assert.rejects(
    adapter.chat({ model: "", messages: [] }),
    /model identifier is required/,
  );
});

test("rejects oversized and malformed model responses", async () => {
  const oversized = createModelRuntimeAdapter({
    runtime: "vllm",
    baseUrl: "https://models.example.com",
    maxResponseBytes: 1_024,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async text() { return "x".repeat(1_025); },
    }),
  });
  await assert.rejects(
    oversized.chat({ model: "m", messages: [{ role: "user", content: "x" }] }),
    /exceeded configured size limit/,
  );

  const malformed = createModelRuntimeAdapter({
    runtime: "vllm",
    baseUrl: "https://models.example.com",
    fetchImpl: async () => ({ ok: true, status: 200, async text() { return "not-json"; } }),
  });
  await assert.rejects(
    malformed.chat({ model: "m", messages: [{ role: "user", content: "x" }] }),
    /invalid JSON/,
  );
});

test("does not follow redirects and sanitizes upstream errors", async () => {
  let redirect;
  const adapter = createModelRuntimeAdapter({
    runtime: "vllm",
    baseUrl: "https://models.example.com",
    fetchImpl: async (_url, options) => {
      redirect = options.redirect;
      return jsonResponse({ secret: "do not surface" }, 503);
    },
  });

  await assert.rejects(
    adapter.chat({ model: "m", messages: [{ role: "user", content: "x" }] }),
    /HTTP 503/,
  );
  assert.equal(redirect, "error");
});
