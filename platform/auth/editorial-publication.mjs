import { randomUUID } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REVIEW_KINDS = new Set(["verification", "legal", "editorial"]);
const REVIEW_DECISIONS = new Set(["approved", "changes_requested", "rejected"]);
const STORY_SECTIONS = new Set(["breaking", "crime-watch", "politics", "world", "business", "culture", "technology", "investigations", "opinion"]);
const STORY_FORMATS = new Set(["news", "analysis", "investigation", "opinion", "interview", "explainer", "live"]);
const PUBLIC_KEYS = new Set(["id", "slug", "headline", "dek", "section", "format", "authors", "body", "topics", "location", "heroImage", "publishedAt", "scheduledAt", "createdAt", "updatedAt", "relatedStoryIds", "liveUpdates", "corrections"]);

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function assertUuid(value, code) { if (typeof value !== "string" || !UUID.test(value)) fail(code); }
function assertContext(context) {
  assertUuid(context?.workspaceId, "INVALID_SCOPE");
  assertUuid(context?.actorId, "UNAUTHENTICATED");
}
function assertPlainObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validatePublicPayload(payload) {
  if (!assertPlainObject(payload) || Object.keys(payload).some((key) => !PUBLIC_KEYS.has(key))) fail("INVALID_PUBLIC_PAYLOAD");
  for (const key of ["id", "slug", "headline", "dek", "section", "format", "authors", "body", "createdAt", "updatedAt"]) if (!Object.hasOwn(payload, key)) fail("INVALID_PUBLIC_PAYLOAD");
  if (typeof payload.id !== "string" || !/^STORY-[0-9]{4,}$/.test(payload.id)
    || typeof payload.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug)
    || typeof payload.headline !== "string" || payload.headline.trim().length < 12 || payload.headline.length > 180
    || typeof payload.dek !== "string" || payload.dek.trim().length < 20 || payload.dek.length > 320
    || !STORY_SECTIONS.has(payload.section) || !STORY_FORMATS.has(payload.format)
    || !Array.isArray(payload.authors) || payload.authors.length < 1 || payload.authors.some((author) => typeof author !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(author))
    || !Array.isArray(payload.body) || typeof payload.createdAt !== "string" || typeof payload.updatedAt !== "string") fail("INVALID_PUBLIC_PAYLOAD");
  return payload;
}

export function createEditorialPublicationService({ pool } = {}) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A node-postgres-compatible pool is required");

  async function transaction(context, operation) {
    assertContext(context);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('casefile.actor_id', $1, true)", [context.actorId]);
      await client.query("SELECT set_config('casefile.request_id', $1, true)", [randomUUID()]);
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  return Object.freeze({
    async list({ context, status, limit = 50 }) {
      return transaction(context, async (client) => {
        const result = await client.query(
          "SELECT id, workspace_id, slug, title, dek, section, format, status, author_id, assigned_editor_id, revision, approved_by, approved_at, scheduled_for, published_at, created_at, updated_at "
          + "FROM casefile_editorial_stories WHERE workspace_id = $1::uuid AND ($2::text IS NULL OR status = $2) "
          + "ORDER BY updated_at DESC, id LIMIT $3",
          [context.workspaceId, status ?? null, limit],
        );
        return result.rows;
      });
    },

    async get({ context, storyId }) {
      assertUuid(storyId, "INVALID_STORY_ID");
      return transaction(context, async (client) => {
        const result = await client.query(
          "SELECT id, workspace_id, slug, title, dek, section, format, status, body, private_notes, author_id, assigned_editor_id, revision, approved_by, approved_at, scheduled_for, published_at, created_at, updated_at "
          + "FROM casefile_editorial_stories WHERE workspace_id = $1::uuid AND id = $2::uuid",
          [context.workspaceId, storyId],
        );
        if (!result.rowCount) fail("RESOURCE_NOT_FOUND");
        return result.rows[0];
      });
    },

    async getReviewHistory({ context, storyId }) {
      assertUuid(storyId, "INVALID_STORY_ID");
      return transaction(context, async (client) => {
        const [assignments, reviews] = await Promise.all([
          client.query(
            "SELECT id, reviewer_id, review_kind, assigned_by, created_at FROM casefile_editorial_review_assignments WHERE workspace_id = $1::uuid AND story_id = $2::uuid ORDER BY created_at, id",
            [context.workspaceId, storyId],
          ),
          client.query(
            "SELECT id, reviewer_id, review_kind, decision, rationale, created_at FROM casefile_editorial_reviews WHERE workspace_id = $1::uuid AND story_id = $2::uuid ORDER BY created_at, id",
            [context.workspaceId, storyId],
          ),
        ]);
        return { assignments: assignments.rows, reviews: reviews.rows };
      });
    },

    async createDraft({ context, story }) {
      return transaction(context, async (client) => {
        const id = randomUUID();
        const result = await client.query(
          "INSERT INTO casefile_editorial_stories (id, workspace_id, slug, title, dek, section, format, body, private_notes, author_id) "
          + "VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::uuid) "
          + "RETURNING id, workspace_id, slug, title, dek, section, format, status, body, private_notes, author_id, revision, created_at, updated_at",
          [id, context.workspaceId, story.slug, story.title, story.dek ?? "", story.section, story.format, JSON.stringify(story.body ?? []), JSON.stringify(story.privateNotes ?? {}), context.actorId],
        );
        return result.rows[0];
      });
    },

    async saveDraft({ context, storyId, expectedRevision, patch }) {
      assertUuid(storyId, "INVALID_STORY_ID");
      return transaction(context, async (client) => {
        const result = await client.query(
          "UPDATE casefile_editorial_stories SET slug = COALESCE($4, slug), title = COALESCE($5, title), dek = COALESCE($6, dek), "
          + "section = COALESCE($7, section), format = COALESCE($8, format), body = COALESCE($9::jsonb, body), "
          + "private_notes = COALESCE($10::jsonb, private_notes), revision = revision + 1, updated_at = now() "
          + "WHERE workspace_id = $1::uuid AND id = $2::uuid AND revision = $3 AND status IN ('draft','changes_requested') "
          + "AND (author_id = $11::uuid OR EXISTS (SELECT 1 FROM casefile_workspace_memberships m WHERE m.workspace_id = $1::uuid AND m.user_id = $11::uuid AND m.status = 'active' AND m.role IN ('owner','administrator','editor'))) "
          + "RETURNING id, workspace_id, slug, title, dek, section, format, status, body, private_notes, author_id, revision, updated_at",
          [context.workspaceId, storyId, expectedRevision, patch.slug ?? null, patch.title ?? null, patch.dek ?? null, patch.section ?? null, patch.format ?? null, patch.body === undefined ? null : JSON.stringify(patch.body), patch.privateNotes === undefined ? null : JSON.stringify(patch.privateNotes), context.actorId],
        );
        if (!result.rowCount) fail("REVISION_CONFLICT_OR_NOT_EDITABLE");
        return result.rows[0];
      });
    },

    async submitForReview({ context, storyId, expectedRevision }) {
      assertUuid(storyId, "INVALID_STORY_ID");
      return transaction(context, async (client) => {
        const result = await client.query(
          "UPDATE casefile_editorial_stories SET status = 'in_review', revision = revision + 1, updated_at = now() "
          + "WHERE workspace_id = $1::uuid AND id = $2::uuid AND revision = $3 AND status IN ('draft','changes_requested') "
          + "AND (author_id = $4::uuid OR EXISTS (SELECT 1 FROM casefile_workspace_memberships m WHERE m.workspace_id = $1::uuid AND m.user_id = $4::uuid AND m.status = 'active' AND m.role IN ('owner','administrator','editor'))) "
          + "RETURNING id, workspace_id, slug, title, status, revision, updated_at",
          [context.workspaceId, storyId, expectedRevision, context.actorId],
        );
        if (!result.rowCount) fail("REVISION_CONFLICT_OR_NOT_EDITABLE");
        return result.rows[0];
      });
    },

    async assignReviewer({ context, storyId, reviewerId, reviewKind }) {
      assertUuid(storyId, "INVALID_STORY_ID");
      assertUuid(reviewerId, "INVALID_REVIEWER_ID");
      if (!REVIEW_KINDS.has(reviewKind)) fail("INVALID_REVIEW_KIND");
      return transaction(context, async (client) => {
        const result = await client.query(
          "INSERT INTO casefile_editorial_review_assignments (id, workspace_id, story_id, reviewer_id, review_kind, assigned_by) "
          + "VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid) RETURNING id, workspace_id, story_id, reviewer_id, review_kind, assigned_by, created_at",
          [randomUUID(), context.workspaceId, storyId, reviewerId, reviewKind, context.actorId],
        );
        return result.rows[0];
      });
    },

    async recordReview({ context, storyId, reviewKind, decision, rationale }) {
      assertUuid(storyId, "INVALID_STORY_ID");
      if (!REVIEW_KINDS.has(reviewKind) || !REVIEW_DECISIONS.has(decision)
        || typeof rationale !== "string" || !rationale.trim() || rationale.trim().length > 4000) fail("INVALID_REVIEW");
      return transaction(context, async (client) => {
        const result = await client.query(
          "INSERT INTO casefile_editorial_reviews (id, workspace_id, story_id, reviewer_id, review_kind, decision, rationale) "
          + "VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7) "
          + "RETURNING id, workspace_id, story_id, reviewer_id, review_kind, decision, rationale, created_at",
          [randomUUID(), context.workspaceId, storyId, context.actorId, reviewKind, decision, rationale.trim()],
        );
        return result.rows[0];
      });
    },

    async approve({ context, storyId }) {
      assertUuid(storyId, "INVALID_STORY_ID");
      return transaction(context, async (client) => {
        const result = await client.query(
          "UPDATE casefile_editorial_stories SET status = 'approved', approved_by = $3::uuid, approved_at = now(), updated_at = now(), revision = revision + 1 "
          + "WHERE workspace_id = $1::uuid AND id = $2::uuid AND status IN ('in_review','changes_requested') AND author_id <> $3::uuid "
          + "RETURNING id, workspace_id, slug, title, section, format, status, approved_by, approved_at, revision",
          [context.workspaceId, storyId, context.actorId],
        );
        if (!result.rowCount) fail("APPROVAL_REQUIRES_REVIEWS_OR_SEPARATE_EDITOR");
        return result.rows[0];
      });
    },

    async publish({ context, storyId, publicPayload }) {
      assertUuid(storyId, "INVALID_STORY_ID");
      const payload = validatePublicPayload(publicPayload);
      return transaction(context, async (client) => {
        const result = await client.query(
          "UPDATE casefile_editorial_stories SET status = 'published', publication_payload = $3::jsonb, published_at = now(), updated_at = now(), revision = revision + 1 "
          + "WHERE workspace_id = $1::uuid AND id = $2::uuid AND status = 'approved' AND approved_by <> $4::uuid "
          + "RETURNING id, workspace_id, slug, status, revision, published_at",
          [context.workspaceId, storyId, JSON.stringify(payload), context.actorId],
        );
        if (!result.rowCount) fail("STORY_NOT_APPROVED_OR_PUBLISHER_NOT_AUTHORIZED");
        return result.rows[0];
      });
    },
  });
}
