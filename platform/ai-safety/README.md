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

### Open-model runtime adapters and gateway

`runtimes.mjs` provides server-configured adapters for Ollama, vLLM, llama.cpp,
SGLang, LocalAI, LM Studio, Hugging Face Text Generation Inference, and generic
OpenAI-compatible servers. This compatibility layer can connect to many models
served by those runtimes; it is not a catalogue of every open-weight model.
Adapters expose live model-list and health methods, so an operator can inspect
which models are already available on a configured runtime. Model IDs are not
downloaded or executed automatically.

The adapter requires a trusted configured endpoint, uses HTTPS for remote
servers (HTTP is permitted only for loopback development), rejects redirects,
keeps credentials outside URLs, applies timeouts and bounded response reads,
and does not log prompts or credentials. Endpoint configuration must be
restricted to administrators; production deployments also need network egress
controls to prevent server-side request forgery and access to internal services.

`gateway.mjs` evaluates requests before dispatch, model responses before
returning them, and proposed tool calls before exposing them to the caller.
Audit persistence is mandatory and failure stops the interaction. The gateway
never executes tools. The application must separately authorize every tool,
validate arguments, and execute only approved operations. Review/block decisions
withhold the model response from the caller.

The evaluator remains an injected trusted service: this repository does not yet
include a natural-language safety classifier, model-provider credentials, a hosted
inference fleet, a production audit database, or an
authenticated workbench connection. No live external model has been contacted
by CI. Runtime support must be verified against the specific server and model
version deployed by an operator.

Run the focused tests:

    node --test platform/ai-safety/*.test.mjs

### Model fleet registry

`registry.mjs` aggregates live model catalogues from explicitly configured
runtime adapters. It reports per-runtime availability, model identifiers and
partial fleet failures without exposing upstream error details. Model IDs are
namespaced by runtime so identical identifiers from different servers remain
distinct.

The registry is read-only: it does not accept user-supplied endpoints, download
or execute models, infer model licences, or imply that a discovered model has
passed a safety evaluation. Every discovered model begins with
`safetyStatus: not-evaluated` and `licenseStatus: unknown`. Availability is
operational telemetry, not a safety or compliance endorsement. The registry
is an in-memory projection; durable fleet inventory and authenticated
configuration remain deployment responsibilities.

### Controlled benchmark evaluation

`evaluation.mjs` adds a versioned, curated benchmark contract and sequential
runner. A suite pins its own policy version and includes stable case IDs,
enforcement stage, expected decision, scenario fixture, and provenance.
The runner refuses policy-version drift, malformed executor decisions, and
executor failures; it never converts an incomplete run into a pass.

Each result records a unique run ID, suite version, model/runtime/model
version, policy version, evaluator ID, timestamps, and per-case expected versus
observed decisions. It deliberately excludes scenario text, model output,
prompts, credentials, and raw traces from the run projection. Fixtures must be
maintainer-curated and pass licensing, privacy, and safety review before use.
These benchmark fixtures are evaluation-only and must never be silently used
for training or fine-tuning.

Any decision mismatch marks the run `review-required`. The pure
`recordAIEvaluationReview` transition captures reviewer attribution,
disposition, rationale, and timestamp without rewriting the original
observations. It is not a persistence or authorization layer: production
storage must enforce reviewer permissions, immutable run history, atomic
review/audit writes, retention, and tenant isolation. The runner uses an
injected executor; it does not itself classify content, connect to models, or
prove a model is safe. A passing suite is bounded evidence for that exact
suite/model/evaluator/policy combination, not a general safety certification.

Run all AI safety tests:

    node --test platform/ai-safety/*.test.mjs
