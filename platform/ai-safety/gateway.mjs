import { evaluateAIInteraction } from "./policy.mjs";

function assertFunction(value, name) {
  if (typeof value !== "function") {
    throw new TypeError(`${name} must be a function`);
  }
}

function safeInteractionId(value) {
  return typeof value === "string" && value.trim() !== ""
    ? value
    : "interaction-unidentified";
}

/**
 * Wrap a configured model adapter with input, output, and tool-call policy.
 *
 * evaluateSignals must be a trusted server-side classifier/evaluator.
 * appendAudit must write to a durable, append-only audit service. If audit
 * persistence fails, the gateway stops rather than silently proceeding.
 *
 * This gateway never executes tools. It only returns tool proposals after
 * policy evaluation; the calling application must separately authenticate,
 * authorize, and validate each tool invocation.
 */
export function createModelSafetyGateway({
  adapter,
  evaluateSignals,
  appendAudit,
  clock = () => new Date().toISOString(),
}) {
  if (!adapter || typeof adapter.chat !== "function") {
    throw new TypeError("a configured model runtime adapter is required");
  }
  assertFunction(evaluateSignals, "evaluateSignals");
  assertFunction(appendAudit, "appendAudit");
  assertFunction(clock, "clock");

  async function assess({ interactionId, stage, content, model }) {
    const evaluatedAt = clock();
    const signals = await evaluateSignals({ interactionId, stage, content });
    const decision = evaluateAIInteraction({
      interactionId,
      stage,
      signals,
      evaluatedAt,
    });

    await appendAudit(Object.freeze({
      eventType: "ai.safety.decision",
      model: typeof model === "string" ? model : null,
      runtime: adapter.runtime ?? "custom",
      ...decision,
    }));

    return decision;
  }

  return Object.freeze({
    async chat(request) {
      const interactionId = safeInteractionId(request?.interactionId);
      const input = await assess({
        interactionId,
        stage: "input",
        content: request?.messages,
        model: request?.model,
      });

      if (input.decision !== "allow") {
        return Object.freeze({ status: input.decision, decision: input, response: null });
      }

      const response = await adapter.chat({
        model: request.model,
        messages: request.messages,
        temperature: request.temperature,
        maxTokens: request.maxTokens,
      });

      const output = await assess({
        interactionId,
        stage: "output",
        content: response.content,
        model: request.model,
      });

      if (output.decision !== "allow") {
        return Object.freeze({
          status: output.decision,
          decision: output,
          inputDecision: input,
          response: null,
        });
      }

      const toolCalls = Array.isArray(response.toolCalls) ? response.toolCalls : [];
      const toolCallDecisions = [];

      for (const toolCall of toolCalls) {
        const decision = await assess({
          interactionId,
          stage: "tool-call",
          content: toolCall,
          model: request.model,
        });
        toolCallDecisions.push(decision);
        if (decision.decision !== "allow") {
          return Object.freeze({
            status: decision.decision,
            decision,
            inputDecision: input,
            outputDecision: output,
            toolCallDecisions: Object.freeze(toolCallDecisions),
            response: null,
          });
        }
      }

      return Object.freeze({
        status: "allow",
        decision: output,
        inputDecision: input,
        outputDecision: output,
        toolCallDecisions: Object.freeze(toolCallDecisions),
        response: Object.freeze({
          content: response.content,
          toolCalls: Object.freeze(toolCalls),
          finishReason: response.finishReason,
          usage: response.usage,
          model: response.model,
        }),
      });
    },
  });
}
