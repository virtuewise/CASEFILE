import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { createModelSafetyGateway } from "../ai-safety/gateway.mjs";
import { createAuthenticatedAIInvestigator } from "../ai-investigator/service.mjs";
import { createPostgresAIInvestigationRepository } from "../data/postgres-ai-investigator-adapter.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function send(res, status, body) {
  return res.set({ "cache-control": "private, no-store, max-age=0", "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff" }).status(status).json(body);
}
function mapError(error) {
  if (error?.code === "FORBIDDEN") return [403, "forbidden"];
  if (error?.code === "RESOURCE_NOT_FOUND") return [404, "investigation_not_found"];
  if (error?.code === "AI_SAFETY_HOLD") return [409, "ai_safety_review_required"];
  if (["INVALID_INPUT", "INVALID_AI_OUTPUT", "INVALID_REQUEST_CONTEXT"].includes(error?.code)) return [400, "invalid_ai_investigation"];
  return [503, "ai_investigator_unavailable"];
}
async function appendSafetyAudit(pool, context, event) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('casefile.actor_id', $1, true)", [context.actorId]);
    await client.query(
      "INSERT INTO casefile_audit_events (id, workspace_id, actor_id, action, resource_type, resource_id, occurred_at, request_id, summary, metadata) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::timestamptz, $8, $9, $10::jsonb)",
      [randomUUID(), context.workspaceId, context.actorId, "ai.safety.decision", "ai_investigation", event.interactionId, event.evaluatedAt, context.requestId, "AI safety policy decision recorded.", JSON.stringify({ stage: event.stage, decision: event.decision, reason: event.reason, policyVersion: event.policyVersion, evaluatorId: event.evaluatorId, categories: event.categories })],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}
export function createAIInvestigatorHandlers({ pool, resolveWorkspaceRequest, intelligenceRepository, runtime, model, evaluateSignals, evaluatorId }) {
  const configured = Boolean(runtime && model && evaluateSignals && evaluatorId);
  const findingsRepository = createPostgresAIInvestigationRepository({ pool });
  async function scoped(req, action) {
    return resolveWorkspaceRequest({ request: req, workspaceId: req.params.workspaceId, action });
  }
  return Object.freeze({
    async run(req, res) {
      if (!configured) return send(res, 503, { error: "ai_runtime_not_configured" });
      const { workspaceId, investigationId } = req.params;
      if (!UUID.test(workspaceId) || !UUID.test(investigationId)) return send(res, 400, { error: "invalid_investigation_scope" });
      try {
        const decision = await scoped(req, "investigation.update");
        if (!decision.ok) return send(res, decision.status, { error: decision.error });
        const safetyGateway = createModelSafetyGateway({
          adapter: runtime,
          evaluateSignals,
          appendAudit: (event) => appendSafetyAudit(pool, decision.context, event),
        });
        const investigator = createAuthenticatedAIInvestigator({ intelligenceRepository, safetyGateway, findingsRepository });
        const record = await investigator.investigate({ context: decision.context, investigationId, model });
        return send(res, 201, { data: record });
      } catch (error) {
        const [status, code] = mapError(error);
        return send(res, status, { error: code });
      }
    },
    async list(req, res) {
      const { workspaceId, investigationId } = req.params;
      if (!UUID.test(workspaceId) || !UUID.test(investigationId)) return send(res, 400, { error: "invalid_investigation_scope" });
      let client;
      try {
        const decision = await scoped(req, "investigation.read");
        if (!decision.ok) return send(res, decision.status, { error: decision.error });
        client = await pool.connect();
        await client.query("BEGIN");
        await client.query("SELECT set_config('casefile.actor_id', $1, true)", [decision.context.actorId]);
        const result = await client.query(
          "SELECT f.id, f.workspace_id, f.investigation_id, f.actor_id, f.model_id, f.evidence_generated_at, f.evidence_count, f.findings, f.status, f.created_at, r.decision AS review_decision, r.rationale AS review_rationale, r.amended_findings, r.created_at AS reviewed_at FROM casefile_ai_investigation_findings f LEFT JOIN LATERAL (SELECT decision, rationale, amended_findings, created_at FROM casefile_ai_investigation_reviews WHERE finding_id = f.id ORDER BY created_at DESC, id DESC LIMIT 1) r ON true WHERE f.workspace_id = $1::uuid AND f.investigation_id = $2 ORDER BY f.created_at DESC, f.id LIMIT 100",
          [workspaceId, investigationId],
        );
        await client.query("COMMIT");
        return send(res, 200, { data: result.rows });
      } catch {
        if (client) await client.query("ROLLBACK").catch(() => {});
        return send(res, 503, { error: "ai_findings_unavailable" });
      } finally { client?.release(); }
    },
    async review(req, res) {
      const { workspaceId, investigationId, findingId } = req.params;
      const body = req.body;
      if (!UUID.test(workspaceId) || !UUID.test(investigationId) || !UUID.test(findingId)
        || !body || typeof body !== "object" || Array.isArray(body)
        || !["accept", "amend", "dismiss"].includes(body.decision)
        || typeof body.rationale !== "string" || !body.rationale.trim() || body.rationale.length > 4000
        || (body.decision === "amend" ? !body.amendedFindings || typeof body.amendedFindings !== "object" || Array.isArray(body.amendedFindings) : body.amendedFindings !== undefined)
        || Object.keys(body).some((key) => !["decision", "rationale", "amendedFindings"].includes(key))) {
        return send(res, 400, { error: "invalid_analyst_review" });
      }
      let client;
      try {
        const decision = await scoped(req, "review.decide");
        if (!decision.ok) return send(res, decision.status, { error: decision.error });
        client = await pool.connect();
        await client.query("BEGIN");
        await client.query("SELECT set_config('casefile.actor_id', $1, true)", [decision.context.actorId]);
        const exists = await client.query("SELECT id, findings FROM casefile_ai_investigation_findings WHERE id = $1::uuid AND workspace_id = $2::uuid AND investigation_id = $3", [findingId, workspaceId, investigationId]);
        if (exists.rows.length !== 1) { await client.query("ROLLBACK"); return send(res, 404, { error: "finding_not_found" }); }
        if (body.decision === "amend") {
          const original = typeof exists.rows[0].findings === "string" ? JSON.parse(exists.rows[0].findings) : exists.rows[0].findings;
          const amended = body.amendedFindings;
          const originalKeys = Object.keys(original ?? {}).sort();
          const amendedKeys = Object.keys(amended).sort();
          if (!isDeepStrictEqual(originalKeys, amendedKeys)
            || amendedKeys.some((key) => key !== "summary" && !isDeepStrictEqual(amended[key], original[key]))
            || typeof amended.summary !== "string" || !amended.summary.trim() || amended.summary.length > 4000) {
            await client.query("ROLLBACK");
            return send(res, 400, { error: "amendment_must_preserve_evidence_and_claims" });
          }
        }
        const inserted = await client.query(
          "INSERT INTO casefile_ai_investigation_reviews (id, finding_id, workspace_id, investigation_id, actor_id, decision, rationale, amended_findings, created_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4::uuid, $5, $6, $7::jsonb, now()) RETURNING id, decision, rationale, amended_findings, created_at",
          [findingId, workspaceId, investigationId, decision.context.actorId, body.decision, body.rationale.trim(), body.amendedFindings === undefined ? null : JSON.stringify(body.amendedFindings)],
        );
        await client.query("INSERT INTO casefile_audit_events (id, workspace_id, actor_id, action, resource_type, resource_id, occurred_at, request_id, summary, metadata) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, now(), $6, $7, $8::jsonb)",
          [workspaceId, decision.context.actorId, "ai.investigation.reviewed", "ai_investigation", findingId, decision.context.requestId, "Analyst reviewed AI investigation findings.", JSON.stringify({ decision: body.decision })]);
        await client.query("COMMIT");
        return send(res, 201, { data: inserted.rows[0] });
      } catch {
        if (client) await client.query("ROLLBACK").catch(() => {});
        return send(res, 503, { error: "analyst_review_unavailable" });
      } finally { client?.release(); }
    },
  });
}
