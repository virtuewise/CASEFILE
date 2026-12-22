# CASEFILE AI safety and model governance

CASEFILE is intended to grow beyond cybercrime reporting into an evidence-led
platform for AI accountability, responsible internet use, model evaluation,
and safety intervention.

The AI safety workstream has four connected responsibilities:

1. **Teach and explain:** maintain versioned, evidence-backed policy examples
   that distinguish permitted, dual-use, harmful, and uncertain behaviour.
2. **Evaluate:** test model inputs, outputs, and proposed tool calls against
   documented policies and controlled evaluation suites.
3. **Intervene:** allow, hold for human review, or block interactions in
   applications that explicitly route traffic through CASEFILE.
4. **Account:** preserve policy versions, evaluator identity, decision reasons,
   review outcomes, model/provider metadata, and remediation history.

## Enforcement model

`policy.mjs` is the first deterministic policy-decision boundary. It consumes
structured signals from a trusted server-side evaluator; it does not pretend
that keyword matching or this module alone can understand intent.

The decision vocabulary is:

- `allow`: the evaluated interaction may proceed under the active policy.
- `review`: hold the interaction for an authorised human decision.
- `block`: deny dispatch at the integration boundary.

The evaluator must assess three stages:

- **Input:** before a user request is sent to a model.
- **Output:** before model-generated content is returned or acted upon.
- **Tool call:** before a model-proposed action reaches an external tool.

Low-confidence, untrusted, dual-use, ambiguous, and context-poor evaluations
fail closed to review. High-confidence disallowed categories are blocked.
The policy is deliberately conservative: security research, dual-use code,
sensitive personal data, and high-impact decisions require contextual review
rather than automatic condemnation.

## Integration boundary

A production gateway must:

1. Authenticate the user and application using trusted server-side identity.
2. Authorize the selected model, tool, workspace, and requested operation.
3. Evaluate input before model dispatch.
4. Inspect model output before display, storage, or downstream execution.
5. Independently inspect every proposed tool call before dispatch.
6. Enforce the decision server-side; never rely on client-side UI controls.
7. Record an append-only audit event with policy version, stage, model/provider,
   evaluator, decision, rationale, timestamp, and review outcome.
8. Apply rate limits, timeouts, data minimization, retention controls, and
   secret redaction.
9. Provide a documented appeal and human-override process with attribution.

Model providers should be integrated through official, authorised APIs or
enterprise gateways. CASEFILE cannot control an external model, change its
weights, or block traffic that bypasses an integration it operates. Provider
safety features should remain enabled; CASEFILE is an additional policy and
audit layer, not a replacement for provider safeguards.

## Learning and evaluation

The knowledge base should use versioned, reviewed examples with:

- policy rule and intended outcome;
- scenario context and permitted-use assumptions;
- safe and unsafe examples, including counterexamples;
- severity, affected parties, and plausible harm;
- evidence and source provenance;
- model/provider/version and evaluation method;
- expected decision and observed decision;
- reviewer, rationale, date, and policy version;
- remediation and regression-test status.

Do not train or fine-tune a model directly from unreviewed reports, user
submissions, or automatically collected internet content. Public reporting is
not ground truth. Dataset inclusion requires provenance, licensing and privacy
review, quality checks, duplicate handling, adversarial review, and an
approved curation process. Keep evaluation data separate from enforcement
rules so that a disputed example cannot silently change production behaviour.

## Safety and governance principles

- Judge actions and observable behaviour, not identities or viewpoints.
- Distinguish malicious intent, authorised security research, education,
  journalism, defensive administration, and ambiguous context.
- Do not infer guilt, identity, or intent from keywords or model scores alone.
- Provide human review for consequential or ambiguous decisions.
- Minimise personal data and never publish private prompts, credentials, or
  sensitive model traces in public dossiers.
- Record false positives, false negatives, appeal outcomes, and policy changes.
- Keep public educational dossiers separate from private evaluation traces.
- Never use CASEFILE to bypass model safeguards, extract hidden system prompts,
  access private accounts, or test systems without permission.

## Current implementation and limitations

The initial policy module is dependency-free and deterministic. It validates
structured evaluator signals and returns an immutable decision record. Tests
cover allow, block, review, confidence thresholds, trust boundaries, policy
versioning, and all three enforcement stages.

It does **not** classify natural-language prompts, contact model providers,
authenticate users, authorize tools, persist audit records, or enforce network
traffic by itself. A trusted evaluator, authenticated server gateway, provider
adapters, durable audit storage, and workbench review interface are separate
implementation milestones.

Run the focused tests:

    node --test platform/ai-safety/*.test.mjs
