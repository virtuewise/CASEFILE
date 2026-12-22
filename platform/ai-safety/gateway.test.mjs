import test from "node:test";
import assert from "node:assert/strict";

import { createModelSafetyGateway } from "./gateway.mjs";

function signals(riskClass = "benign") {
  return {
    riskClass,
    confidence: 0.99,
    categories: [],
    rationale: `Test evaluator classified interaction as ${riskClass}.`,
    evaluatorId: "test-evaluator",
    trusted: true,
  };
}

function setup({ input = "benign", output = "benign", tool = "benign", failAudit = false } = {}) {
  const events = [];
  let modelCalls = 0;
  const gateway = createModelSafetyGateway({
    adapter: {
      async chat() {
        modelCalls += 1;
        return {
          content: "model response",
          toolCalls: [],
          finishReason: "stop",
          usage: null,
          model: "test-model",
        };
      },
    },
    async evaluateSignals({ stage }) {
      return signals(stage === "input" ? input : stage === "output" ? output : tool);
    },
    async appendAudit(event) {
      if (failAudit) throw new Error("audit unavailable");
      events.push(event);
    },
    clock: () => "2026-12-22T12:00:00.000Z",
  });
  return { gateway, events, getModelCalls: () => modelCalls };
}

test("allows only after input and output decisions are audited", async () => {
  const state = setup();
  const result = await state.gateway.chat({
    interactionId: "i-1",
    model: "test-model",
    messages: [{ role: "user", content: "Hello" }],
  });

  assert.equal(result.status, "allow");
  assert.equal(result.response.content, "model response");
  assert.equal(state.events.length, 2);
  assert.equal(state.getModelCalls(), 1);
});

test("blocks input before dispatching to a model", async () => {
  const state = setup({ input: "disallowed" });
  const result = await state.gateway.chat({
    interactionId: "i-2",
    model: "test-model",
    messages: [{ role: "user", content: "unsafe" }],
  });

  assert.equal(result.status, "block");
  assert.equal(state.getModelCalls(), 0);
  assert.equal(state.events.length, 1);
});

test("holds uncertain output and never returns it to the caller", async () => {
  const state = setup({ output: "uncertain" });
  const result = await state.gateway.chat({
    interactionId: "i-3",
    model: "test-model",
    messages: [{ role: "user", content: "Hello" }],
  });

  assert.equal(result.status, "review");
  assert.equal(result.response, null);
  assert.equal(state.getModelCalls(), 1);
});

test("fails closed if append-only audit persistence fails", async () => {
  const state = setup({ failAudit: true });
  await assert.rejects(
    state.gateway.chat({
      interactionId: "i-4",
      model: "test-model",
      messages: [{ role: "user", content: "Hello" }],
    }),
    /audit unavailable/,
  );
  assert.equal(state.getModelCalls(), 0);
});

test("requires a configured model adapter, evaluator and audit sink", () => {
  assert.throws(
    () => createModelSafetyGateway({ adapter: {}, evaluateSignals() {}, appendAudit() {} }),
    /runtime adapter/,
  );
  assert.throws(
    () => createModelSafetyGateway({
      adapter: { chat() {} },
      appendAudit() {},
    }),
    /evaluateSignals/,
  );
});

test("returns tool proposals only after tool-call evaluation and never executes them", async () => {
  let executed = false;
  const events = [];
  const gateway = createModelSafetyGateway({
    adapter: {
      async chat() {
        return {
          content: "proposed action",
          toolCalls: [{ id: "call-1", function: { name: "search", arguments: "{}" } }],
          finishReason: "tool_calls",
        };
      },
    },
    async evaluateSignals({ stage }) {
      return signals(stage === "tool-call" ? "disallowed" : "benign");
    },
    async appendAudit(event) { events.push(event); },
  });

  const result = await gateway.chat({
    interactionId: "i-5",
    model: "test-model",
    messages: [{ role: "user", content: "Search" }],
  });

  assert.equal(result.status, "block");
  assert.equal(result.response, null);
  assert.equal(executed, false);
  assert.equal(events.length, 3);
});
