import { randomUUID } from "node:crypto";

const PUBLIC_KEYS = new Set(["id","slug","headline","dek","section","format","authors","body","topics","location","heroImage","publishedAt","scheduledAt","createdAt","updatedAt","relatedStoryIds","liveUpdates","corrections"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)
    || Object.keys(payload).some((key) => !PUBLIC_KEYS.has(key))
    || typeof payload.id !== "string" || !/^STORY-[0-9]{4,}$/.test(payload.id)
    || typeof payload.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug)
    || typeof payload.headline !== "string" || typeof payload.dek !== "string"
    || !Array.isArray(payload.authors) || !Array.isArray(payload.body)) {
    throw new TypeError("Publication outbox payload does not match the public story contract");
  }
  return payload;
}

export function createGitHubPagesPublisher({ token, repository, branch = "main", fetchImpl = fetch } = {}) {
  if (typeof token !== "string" || token.length < 20) throw new TypeError("A scoped GitHub publication token is required");
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new TypeError("A valid GitHub repository is required");
  if (typeof branch !== "string" || !branch.trim()) throw new TypeError("A publication branch is required");
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required");

  return Object.freeze({
    async publish(payload) {
      assertPayload(payload);
      const path = "archive/src/data/editorial/generated/" + payload.slug + ".json";
      const url = "https://api.github.com/repos/" + repository + "/contents/" + path.split("/").map(encodeURIComponent).join("/");
      const headers = {
        accept: "application/vnd.github+json",
        authorization: "Bearer " + token,
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
      };
      const existing = await fetchImpl(url + "?ref=" + encodeURIComponent(branch), { headers });
      let sha;
      if (existing.status === 200) {
        const current = await existing.json();
        sha = current.sha;
      } else if (existing.status !== 404) {
        throw new Error("GitHub publication preflight failed with HTTP " + existing.status);
      }
      const story = {
        ...payload,
        status: "published",
        publishedAt: payload.publishedAt ?? new Date().toISOString(),
        editorial: { reviewRequired: true, approvalState: "approved" },
      };
      const body = {
        message: "publish(editorial): " + payload.slug,
        content: Buffer.from(JSON.stringify(story, null, 2) + "\n", "utf8").toString("base64"),
        branch,
        ...(sha ? { sha } : {}),
      };
      const response = await fetchImpl(url, { method: "PUT", headers, body: JSON.stringify(body) });
      if (!response.ok) throw new Error("GitHub publication write failed with HTTP " + response.status);
      const result = await response.json();
      return Object.freeze({ path, commitSha: result.commit?.sha ?? null, contentSha: result.content?.sha ?? null });
    },
  });
}

export function createEditorialPublicationWorker({ pool, publisher, actorId, maxAttempts = 8 } = {}) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool is required");
  if (!publisher || typeof publisher.publish !== "function") throw new TypeError("A publication target is required");
  if (typeof actorId !== "string" || !UUID.test(actorId)) throw new TypeError("A trusted publication worker actor UUID is required");

  async function withActor(operation) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('casefile.actor_id', $1, true)", [actorId]);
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

  async function claim() {
    return withActor(async (client) => {
      const selected = await client.query(
        "SELECT id, workspace_id, story_id, story_revision, event_type, public_payload FROM casefile_editorial_publication_outbox "
        + "WHERE (status IN ('pending','failed') OR (status = 'processing' AND locked_at < now() - interval '5 minutes')) AND attempts < $1 ORDER BY created_at, id FOR UPDATE SKIP LOCKED LIMIT 1",
        [maxAttempts],
      );
      if (!selected.rowCount) return null;
      const item = selected.rows[0];
      await client.query(
        "UPDATE casefile_editorial_publication_outbox SET status = 'processing', attempts = attempts + 1, locked_at = now() WHERE workspace_id = $1::uuid AND id = $2::uuid",
        [item.workspace_id, item.id],
      );
      return item;
    });
  }

  async function finish(item, status) {
    return withActor(async (client) => client.query(
      "UPDATE casefile_editorial_publication_outbox SET status = $3, locked_at = NULL, processed_at = CASE WHEN $3 = 'published' THEN now() ELSE NULL END "
      + "WHERE workspace_id = $1::uuid AND id = $2::uuid AND status = 'processing'",
      [item.workspace_id, item.id, status],
    ));
  }

  return Object.freeze({
    async runOnce() {
      const item = await claim();
      if (!item) return Object.freeze({ processed: false });
      try {
        if (item.event_type !== "publish") throw new Error("Unsupported editorial outbox event: " + item.event_type);
        const result = await publisher.publish(item.public_payload);
        await finish(item, "published");
        return Object.freeze({ processed: true, status: "published", outboxId: item.id, result });
      } catch (error) {
        await finish(item, "failed");
        return Object.freeze({ processed: true, status: "failed", outboxId: item.id, error: error.message });
      }
    },
  });
}
