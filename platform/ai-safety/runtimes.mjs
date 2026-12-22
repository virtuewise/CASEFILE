/**
 * Runtime adapters for open-weight and self-hosted model servers.
 *
 * Endpoints must come from trusted server configuration, never user input.
 * The adapter performs inference only; CASEFILE policy enforcement belongs
 * in gateway.mjs before and after this transport boundary.
 */

const RUNTIMES = Object.freeze({
  ollama: Object.freeze({ protocol: "ollama-chat", path: "/api/chat" }),
  vllm: Object.freeze({ protocol: "openai-chat", path: "/v1/chat/completions" }),
  "llama.cpp": Object.freeze({ protocol: "openai-chat", path: "/v1/chat/completions" }),
  sglang: Object.freeze({ protocol: "openai-chat", path: "/v1/chat/completions" }),
  localai: Object.freeze({ protocol: "openai-chat", path: "/v1/chat/completions" }),
  "lm-studio": Object.freeze({ protocol: "openai-chat", path: "/v1/chat/completions" }),
  "huggingface-tgi": Object.freeze({ protocol: "openai-chat", path: "/v1/chat/completions" }),
  "openai-compatible": Object.freeze({ protocol: "openai-chat", path: "/v1/chat/completions" }),
});

function validateBaseUrl(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError("trusted runtime baseUrl is required");
  }

  const url = new URL(value);
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

  if (
    !["https:", ...(localHost ? ["http:"] : [])].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new TypeError("runtime URL must be HTTPS (HTTP is allowed only for localhost)");
  }

  return url;
}

function endpointFor(baseUrl, path) {
  const url = validateBaseUrl(baseUrl);
  const prefix = url.pathname.replace(/\/$/, "");
  url.pathname = prefix + path;
  return url;
}

async function readJsonBounded(response, maxBytes) {
  let text;
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let output = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          await reader.cancel();
          throw new Error("model response exceeded configured size limit");
        }
        output += decoder.decode(value, { stream: true });
      }
      text = output + decoder.decode();
    } finally {
      reader.releaseLock();
    }
  } else {
    text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error("model response exceeded configured size limit");
    }
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error("model runtime returned invalid JSON");
  }
}

function normalizeOpenAI(payload) {
  const choice = payload?.choices?.[0];
  if (!choice || !choice.message || typeof choice.message !== "object") {
    throw new Error("model runtime response is missing a chat completion");
  }

  return {
    content: typeof choice.message.content === "string" ? choice.message.content : "",
    toolCalls: Array.isArray(choice.message.tool_calls) ? choice.message.tool_calls : [],
    finishReason: typeof choice.finish_reason === "string" ? choice.finish_reason : "unknown",
    usage: payload.usage && typeof payload.usage === "object" ? payload.usage : null,
    model: typeof payload.model === "string" ? payload.model : null,
  };
}

function normalizeOllama(payload) {
  if (!payload?.message || typeof payload.message !== "object") {
    throw new Error("Ollama response is missing a chat message");
  }

  return {
    content: typeof payload.message.content === "string" ? payload.message.content : "",
    toolCalls: Array.isArray(payload.message.tool_calls) ? payload.message.tool_calls : [],
    finishReason: payload.done === true ? "stop" : "unknown",
    usage: null,
    model: typeof payload.model === "string" ? payload.model : null,
  };
}

/**
 * Create a server-configured adapter for an explicitly supported runtime.
 *
 * tokenProvider is called at request time so secrets remain in the host's
 * secret manager. Never pass API keys in baseUrl or log request headers.
 */
export function createModelRuntimeAdapter({
  runtime,
  baseUrl,
  tokenProvider,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30_000,
  maxResponseBytes = 1_048_576,
}) {
  const definition = RUNTIMES[runtime];
  if (!definition) {
    throw new TypeError("unsupported model runtime");
  }

  if (typeof fetchImpl !== "function") {
    throw new TypeError("fetch implementation is required");
  }

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 100 ||
    timeoutMs > 120_000 ||
    !Number.isInteger(maxResponseBytes) ||
    maxResponseBytes < 1_024 ||
    maxResponseBytes > 10_485_760
  ) {
    throw new RangeError("runtime timeout or response limit is outside safe bounds");
  }

  const endpoint = endpointFor(baseUrl, definition.path);

  async function requestHeaders() {
    const headers = { accept: "application/json" };
    if (tokenProvider !== undefined) {
      if (typeof tokenProvider !== "function") {
        throw new TypeError("tokenProvider must be a function");
      }
      const token = await tokenProvider();
      if (typeof token !== "string" || token.trim() === "") {
        throw new Error("model runtime credential is unavailable");
      }
      headers.authorization = `Bearer ${token}`;
    }
    return headers;
  }

  async function getJson(path) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = await requestHeaders();
      const response = await fetchImpl(endpointFor(baseUrl, path), {
        method: "GET",
        headers,
        redirect: "error",
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`model runtime request failed with HTTP ${response.status}`);
      }
      return await readJsonBounded(response, maxResponseBytes);
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new Error("model runtime request timed out");
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  return Object.freeze({
    runtime,
    async listModels() {
      const payload = await getJson(
        definition.protocol === "ollama-chat" ? "/api/tags" : "/v1/models",
      );
      const models = definition.protocol === "ollama-chat"
        ? payload.models
        : payload.data;
      if (!Array.isArray(models)) {
        throw new Error("model runtime returned an invalid model catalogue");
      }
      return models
        .map((entry) => definition.protocol === "ollama-chat" ? entry?.name : entry?.id)
        .filter((model) => typeof model === "string" && model.trim() !== "");
    },
    async health() {
      try {
        const models = await this.listModels();
        return Object.freeze({ status: "available", modelCount: models.length });
      } catch {
        return Object.freeze({ status: "unavailable", modelCount: 0 });
      }
    },
    async chat({ model, messages, temperature, maxTokens }) {
      if (typeof model !== "string" || model.trim() === "") {
        throw new TypeError("model identifier is required");
      }
      if (!Array.isArray(messages) || messages.length === 0) {
        throw new TypeError("at least one chat message is required");
      }

      const headers = {
        ...(await requestHeaders()),
        "content-type": "application/json",
      };

      const body = definition.protocol === "ollama-chat"
        ? {
            model,
            messages,
            stream: false,
            ...(temperature === undefined ? {} : { options: { temperature } }),
            ...(maxTokens === undefined ? {} : { options: { num_predict: maxTokens } }),
          }
        : {
            model,
            messages,
            stream: false,
            ...(temperature === undefined ? {} : { temperature }),
            ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
          };

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetchImpl(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          redirect: "error",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`model runtime request failed with HTTP ${response.status}`);
        }

        const payload = await readJsonBounded(response, maxResponseBytes);
        return definition.protocol === "ollama-chat"
          ? normalizeOllama(payload)
          : normalizeOpenAI(payload);
      } catch (error) {
        if (error?.name === "AbortError") {
          throw new Error("model runtime request timed out");
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    },
  });
}

export function listSupportedModelRuntimes() {
  return Object.entries(RUNTIMES).map(([id, definition]) => ({
    id,
    protocol: definition.protocol,
    endpointPath: definition.path,
    supportsNativeToolCalls: true,
    notes: id === "ollama"
      ? "Ollama native chat API; tool-call format depends on model and server version."
      : "OpenAI-compatible chat endpoint; verify compatibility and tool-call support on the deployed server.",
  }));
}
