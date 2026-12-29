const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sections = new Set(["breaking","crime-watch","politics","world","business","culture","technology","investigations","opinion"]);
const formats = new Set(["news","analysis","investigation","opinion","interview","explainer","live"]);
const reviewKinds = new Set(["verification","legal","editorial"]);
const decisions = new Set(["approved","changes_requested","rejected"]);
const publicKeys = new Set(["id","slug","headline","dek","section","format","authors","body","topics","location","heroImage","publishedAt","scheduledAt","createdAt","updatedAt","relatedStoryIds","liveUpdates","corrections"]);

function sendJson(res, status, payload) {
  return res.set({ "cache-control": "private, no-store, max-age=0", "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }).status(status).json(payload);
}
function object(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function invalidBody(body, allowed) { return !object(body) || Object.keys(body).some((key) => !allowed.includes(key)); }
function mapError(error) {
  if (error?.code === "FORBIDDEN" || error?.code === "42501") return [403, "forbidden"];
  if (error?.code === "RESOURCE_NOT_FOUND") return [404, "story_not_found"];
  if (["INVALID_SCOPE","UNAUTHENTICATED","INVALID_STORY_ID","INVALID_REVIEWER_ID","INVALID_REVIEW_KIND","INVALID_REVIEW","INVALID_PUBLIC_PAYLOAD"].includes(error?.code)) return [400, error.code.toLowerCase()];
  if (["REVISION_CONFLICT_OR_NOT_EDITABLE","STORY_NOT_APPROVED_OR_PUBLISHER_NOT_AUTHORIZED","APPROVAL_REQUIRES_REVIEWS_OR_SEPARATE_EDITOR"].includes(error?.code)
    || ["23505","23514","23503"].includes(error?.code)) return [409, error?.code === "23505" ? "duplicate_public_identifier" : "editorial_transition_conflict"];
  return [503, "editorial_service_unavailable"];
}

export function createEditorialPublicationHandlers({ service, resolveWorkspaceRequest } = {}) {
  if (!service || typeof service.createDraft !== "function" || typeof service.publish !== "function") throw new TypeError("A CASEFILE editorial publication service is required");
  if (typeof resolveWorkspaceRequest !== "function") throw new TypeError("A trusted workspace request resolver is required");

  async function run(req, res, action, operation, status = 200) {
    try {
      const decision = await resolveWorkspaceRequest({ request: req, workspaceId: req.params.workspaceId, action });
      if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });
      const data = await operation(decision.context);
      return sendJson(res, status, { data });
    } catch (error) {
      const [code, message] = mapError(error);
      return sendJson(res, code, { error: message });
    }
  }

  return Object.freeze({
    list(req, res) {
      const status = req.query.status;
      if (status !== undefined && !["draft","in_review","changes_requested","approved","scheduled","published","withdrawn"].includes(status)) {
        return sendJson(res, 400, { error: "invalid_story_status" });
      }
      return run(req, res, "review.read", (context) => service.list({ context, status, limit: 50 }));
    },
    get(req, res) {
      if (!UUID.test(req.params.storyId)) return sendJson(res, 400, { error: "invalid_story_id" });
      return run(req, res, "review.read", (context) => service.get({ context, storyId: req.params.storyId }));
    },
    reviewHistory(req, res) {
      if (!UUID.test(req.params.storyId)) return sendJson(res, 400, { error: "invalid_story_id" });
      return run(req, res, "review.read", (context) => service.getReviewHistory({ context, storyId: req.params.storyId }));
    },
    create(req, res) {
      const body = req.body;
      if (invalidBody(body, ["slug","title","dek","section","format","body","privateNotes"])
        || typeof body.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.slug)
        || typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 240
        || (body.dek !== undefined && (typeof body.dek !== "string" || body.dek.length > 1200))
        || !sections.has(body.section) || !formats.has(body.format)
        || (body.body !== undefined && !Array.isArray(body.body))
        || (body.privateNotes !== undefined && !object(body.privateNotes))) return sendJson(res, 400, { error: "invalid_editorial_draft" });
      return run(req, res, "publication.request", (context) => service.createDraft({ context, story: body }), 201);
    },
    update(req, res) {
      const body = req.body;
      if (!UUID.test(req.params.storyId) || invalidBody(body, ["expectedRevision","patch"])
        || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1
        || !object(body.patch) || Object.keys(body.patch).length === 0
        || Object.keys(body.patch).some((key) => !["slug","title","dek","section","format","body","privateNotes"].includes(key))
        || (body.patch.slug !== undefined && (typeof body.patch.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.patch.slug)))
        || (body.patch.title !== undefined && (typeof body.patch.title !== "string" || !body.patch.title.trim() || body.patch.title.trim().length > 240))
        || (body.patch.dek !== undefined && (typeof body.patch.dek !== "string" || body.patch.dek.length > 1200))
        || (body.patch.section !== undefined && !sections.has(body.patch.section))
        || (body.patch.format !== undefined && !formats.has(body.patch.format))
        || (body.patch.body !== undefined && !Array.isArray(body.patch.body))
        || (body.patch.privateNotes !== undefined && !object(body.patch.privateNotes))) return sendJson(res, 400, { error: "invalid_editorial_update" });
      return run(req, res, "investigation.update", (context) => service.saveDraft({ context, storyId: req.params.storyId, expectedRevision: body.expectedRevision, patch: body.patch }));
    },
    submit(req, res) {
      if (!UUID.test(req.params.storyId) || invalidBody(req.body, ["expectedRevision"]) || !Number.isSafeInteger(req.body.expectedRevision)) return sendJson(res, 400, { error: "invalid_submission" });
      return run(req, res, "publication.request", (context) => service.submitForReview({ context, storyId: req.params.storyId, expectedRevision: req.body.expectedRevision }));
    },
    assign(req, res) {
      const body = req.body;
      if (!UUID.test(req.params.storyId) || invalidBody(body, ["reviewerId","reviewKind"]) || !UUID.test(body.reviewerId) || !reviewKinds.has(body.reviewKind)) return sendJson(res, 400, { error: "invalid_review_assignment" });
      return run(req, res, "review.submit", (context) => service.assignReviewer({ context, storyId: req.params.storyId, reviewerId: body.reviewerId, reviewKind: body.reviewKind }), 201);
    },
    review(req, res) {
      const body = req.body;
      if (!UUID.test(req.params.storyId) || invalidBody(body, ["reviewKind","decision","rationale"]) || !reviewKinds.has(body.reviewKind) || !decisions.has(body.decision) || typeof body.rationale !== "string" || !body.rationale.trim()) return sendJson(res, 400, { error: "invalid_review" });
      return run(req, res, "review.decide", (context) => service.recordReview({ context, storyId: req.params.storyId, reviewKind: body.reviewKind, decision: body.decision, rationale: body.rationale }), 201);
    },
    approve(req, res) {
      if (!UUID.test(req.params.storyId) || invalidBody(req.body, [])) return sendJson(res, 400, { error: "invalid_approval" });
      return run(req, res, "publication.release", (context) => service.approve({ context, storyId: req.params.storyId }));
    },
    publish(req, res) {
      const body = req.body;
      if (!UUID.test(req.params.storyId) || invalidBody(body, ["publicPayload"]) || !object(body.publicPayload)
        || Object.keys(body.publicPayload).some((key) => !publicKeys.has(key))
        || typeof body.publicPayload.id !== "string" || !/^STORY-[0-9]{4,}$/.test(body.publicPayload.id)
        || typeof body.publicPayload.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.publicPayload.slug)
        || typeof body.publicPayload.headline !== "string" || body.publicPayload.headline.trim().length < 12
        || typeof body.publicPayload.dek !== "string" || body.publicPayload.dek.trim().length < 20
        || !sections.has(body.publicPayload.section) || !formats.has(body.publicPayload.format)
        || !Array.isArray(body.publicPayload.authors) || body.publicPayload.authors.length < 1
        || !Array.isArray(body.publicPayload.body) || typeof body.publicPayload.createdAt !== "string"
        || typeof body.publicPayload.updatedAt !== "string") return sendJson(res, 400, { error: "invalid_publication_payload" });
      return run(req, res, "publication.release", (context) => service.publish({ context, storyId: req.params.storyId, publicPayload: body.publicPayload }));
    },
  });
}
