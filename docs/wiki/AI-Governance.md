# AI governance

CASEFILE includes an AI safety and governance foundation intended to evaluate model inputs, outputs and proposed tool calls when traffic is routed through the policy gateway.

## Policy outcomes

The deterministic policy boundary supports:

- **Allow** — the evaluated interaction may continue under the configured policy.
- **Review** — withhold or pause the interaction for human review.
- **Block** — reject the interaction.

Low-confidence, untrusted or ambiguous signals should fail closed to review rather than being treated as safe by default.

## Gateway behavior

The gateway evaluates input before a model call, evaluates model output before returning it, and evaluates proposed tool calls. The gateway does not execute tools itself. Audit failure prevents the interaction from proceeding where durable audit is required.

Runtime adapters have been designed for several local and hosted inference servers and OpenAI-compatible interfaces. Runtime inventory metadata must not be treated as proof that a model's license is open source or OSI-approved.

## Important limitations

- The gateway only governs traffic that actually passes through it.
- It cannot control arbitrary models, applications or tools that bypass the integration.
- A tool-call policy decision is not permission to execute the tool.
- Model evaluation does not certify factual accuracy, legal compliance or safety in every context.
- Human review remains required for ambiguous or consequential outcomes.

## Evaluation records

Evaluation suites should be versioned and retain provenance. Run projections should avoid exposing raw prompts, responses, credentials or other unnecessary sensitive content.

## Operational requirements

Production use requires trusted identity, durable audit storage, authorized runtime administration, secure endpoint configuration, secret management, monitoring and adversarial regression tests. The presence of policy modules and adapters does not by itself constitute a deployed production AI gateway.
