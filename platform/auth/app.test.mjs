import assert from "node:assert/strict";
import test from "node:test";
import { createCasefileAuthServer } from "./app.mjs";

const appBaseUrl = "https://workbench.casefile.example";

function fakePool({ workspaces = [] } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql === "SELECT 1") return { rows: [{ "?column?": 1 }] };
      if (sql.startsWith("SELECT identity.user_id")) return { rows: [{ user_id: "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234" }] };
      throw new Error("Unexpected query: " + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          calls.push({ sql, values });
          if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK"
            || sql.startsWith("SELECT set_config")
            || sql.startsWith("SELECT pg_advisory_xact_lock")
            || sql.startsWith("UPDATE casefile_user_identities SET email")) return { rows: [] };
          if (sql.startsWith("SELECT mapping.user_id, users.disabled_at")) {
            return { rows: [{ user_id: "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234", disabled_at: null }] };
          }
          if (sql.startsWith("SELECT workspace.id")) return { rows: workspaces };
          if (sql.startsWith("SELECT workspace_id, user_id, role, status")) return { rows: workspaces.filter((workspace) => workspace.id === values[0]).map((workspace) => ({ workspace_id: workspace.id, user_id: values[1], role: workspace.role, status: "active" })) };
          if (sql.startsWith("SELECT membership.workspace_id")) return { rows: workspaces.filter((workspace) => workspace.id === values[0]).map((workspace) => ({ workspace_id: workspace.id, user_id: values[1], role: workspace.role, status: "active" })) };
          if (sql.startsWith("SELECT id, name, kind, created_at FROM casefile_workspaces")) return { rows: workspaces.filter((workspace) => workspace.id === values[0]) };
          if (sql.startsWith("INSERT INTO casefile_workspaces")) return { rows: [{ id: values[0], name: values[1], kind: "individual", created_at: new Date("2026-12-28T12:00:00.000Z") }] };
          if (sql.startsWith("INSERT INTO casefile_workspace_memberships") || sql.startsWith("INSERT INTO casefile_audit_events")) return { rows: [] };
          throw new Error("Unexpected client query: " + sql);
        },
        release() {},
      };
    },
    async end() {},
  };
}

function createHarness({ authenticated = true, workspaces = [], collectionSecret, collectionActorId } = {}) {
  let config;
  let loginOptions;
  const pool = fakePool({ workspaces });
  const { app } = createCasefileAuthServer({
    env: {
      APP_BASE_URL: appBaseUrl,
      AUTH0_DOMAIN: "casefile.example.auth0.com",
      AUTH0_CLIENT_ID: "public-client-id",
      AUTH0_CLIENT_SECRET: "private-client-secret",
      AUTH0_SESSION_SECRET: "a".repeat(64),
      CASEFILE_SESSION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      DATABASE_URL: "postgresql://private.invalid/casefile",
      PGSSL: "require",
      AUTH0_ENABLED_CONNECTIONS: "github,google-oauth2,facebook,Username-Password-Authentication",
      ...(collectionSecret ? { CASEFILE_COLLECTION_INGESTION_SECRET: collectionSecret, CASEFILE_COLLECTION_ACTOR_ID: collectionActorId } : {}),
    },
    PoolClass: class { constructor() { return pool; } },
    createAuth0Middleware(options) {
      config = options;
      return (req, res, next) => {
        req.auth0 = {
          client: {
            async getSession() {
              return authenticated ? { user: { sub: "github|123", name: "Researcher", email: "r@example.org", email_verified: true } } : null;
            },
            async startInteractiveLogin(options) {
              loginOptions = options;
              return new URL("https://casefile.example.auth0.com/authorize?state=opaque");
            },
            async completeInteractiveLogin() {},
            async logout(options) {
              return new URL("https://casefile.example.auth0.com/v2/logout?returnTo=" + encodeURIComponent(options.returnTo));
            },
          },
        };
        next();
      };
    },
  });
  return { app, pool, getConfig: () => config, getLoginOptions: () => loginOptions };
}

async function withServer(app, operation) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  try {
    return await operation("http://127.0.0.1:" + address.port);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("runtime configures stateful Auth0 sessions and secure cookie policy", () => {
  const harness = createHarness();
  const config = harness.getConfig();
  assert.equal(config.mountRoutes, true);
  assert.deepEqual(config.routes, { login: "/auth/sdk-login", logout: "/auth/sdk-logout" });
  assert.equal(config.domain, "casefile.example.auth0.com");
  assert.equal(config.sessionStore && typeof config.sessionStore.get, "function");
  assert.equal(config.sessionStore && typeof config.sessionStore.set, "function");
  assert.equal(config.sessionStore && typeof config.sessionStore.delete, "function");
  assert.equal(config.sessionStore && typeof config.sessionStore.deleteByLogoutToken, "function");
  assert.equal(config.sessionStore && typeof config.sessionStore.update, "function");
  assert.equal(config.sessionConfiguration.absoluteDuration, 3 * 24 * 60 * 60);
  assert.equal(config.sessionConfiguration.inactivityDuration, 12 * 60 * 60);
  assert.equal(config.sessionConfiguration.cookie.secure, true);
  assert.equal(config.sessionConfiguration.cookie.sameSite, "lax");
  assert.equal(config.sessionConfiguration.cookie.path, "/");
  assert.equal(config.sessionConfiguration.cookie.name, "casefile_session");
});

test("private workbench redirects unauthenticated users and users without membership", async () => {
  const anonymous = createHarness({ authenticated: false });
  await withServer(anonymous.app, async (origin) => {
    const response = await fetch(origin + "/", { redirect: "manual" });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/account?mode=login&returnTo=%2F");
  });
  const noMembership = createHarness();
  await withServer(noMembership.app, async (origin) => {
    const response = await fetch(origin + "/", { redirect: "manual" });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/account?notice=workspace-required");
  });
});

test("private workbench is served only after exact workspace membership is verified", async () => {
  const workspaceId = "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234";
  const harness = createHarness({ workspaces: [{ id: workspaceId, name: "Authorized Research", kind: "individual", role: "owner", created_at: new Date("2026-12-28T12:00:00.000Z") }] });
  await withServer(harness.app, async (origin) => {
    const page = await fetch(origin + "/?workspaceId=" + workspaceId);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-security-policy"), /default-src .self./);
    assert.match(await page.text(), /AUTHENTICATED WORKSPACE/);
    const script = await fetch(origin + "/app.js");
    assert.equal(script.status, 200);
    assert.match(await script.text(), /loadAuthenticatedWorkspaceContext/);
    const caseboard = await fetch(origin + "/caseboard.js");
    assert.equal(caseboard.status, 200);
    assert.match(caseboard.headers.get("content-type"), /text\/javascript/);
    assert.match(caseboard.headers.get("cache-control"), /no-store/);
    assert.match(await caseboard.text(), /caseboard-canvas/);
    const unguardedDocument = await fetch(origin + "/index.html");
    assert.equal(unguardedDocument.status, 404);
  });
});
test("investigation API rejects users without active workspace membership", async () => {
  const harness = createHarness();
  const workspaceId = "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234";
  await withServer(harness.app, async (origin) => {
    const list = await fetch(origin + "/api/workspaces/" + workspaceId + "/investigations");
    assert.equal(list.status, 403);
    assert.deepEqual(await list.json(), { error: "forbidden" });
    const create = await fetch(origin + "/api/workspaces/" + workspaceId + "/investigations", {
      method: "POST",
      headers: { origin: appBaseUrl, "content-type": "application/json" },
      body: JSON.stringify({ title: "Not authorized" }),
    });
    assert.equal(create.status, 403);
  });
});

test("investigation creation requires same-origin JSON", async () => {
  const harness = createHarness();
  const workspaceId = "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234";
  await withServer(harness.app, async (origin) => {
    const crossOrigin = await fetch(origin + "/api/workspaces/" + workspaceId + "/investigations", {
      method: "POST",
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({ title: "Rejected" }),
    });
    assert.equal(crossOrigin.status, 403);
    const unsupported = await fetch(origin + "/api/workspaces/" + workspaceId + "/investigations", {
      method: "POST",
      headers: { origin: appBaseUrl, "content-type": "text/plain" },
      body: "title=Rejected",
    });
    assert.equal(unsupported.status, 415);
  });
});
test("private account screen, login redirect, profile and logout are mounted", async () => {
  const harness = createHarness();
  await withServer(harness.app, async (origin) => {
    const account = await fetch(origin + "/account?mode=signup");
    const html = await account.text();
    assert.equal(account.status, 200);
    assert.match(html, /Create your account/);
    assert.match(html, /Researcher/);
    assert.match(html, /Sign out/);
    assert.match(html, /Create private workspace/);
    assert.match(account.headers.get("cache-control"), /no-store/);
    assert.equal(harness.pool.calls.filter((call) => call.sql.startsWith("INSERT INTO casefile_workspaces")).length, 0);

    const login = await fetch(origin + "/auth/start/github?mode=signup", { redirect: "manual" });
    assert.equal(login.status, 303);
    assert.match(login.headers.get("location"), /casefile\.example\.auth0\.com/);
    assert.equal(harness.getLoginOptions().authorizationParams.connection, "github");
    assert.equal(harness.getLoginOptions().authorizationParams.screen_hint, "signup");

    const profile = await fetch(origin + "/api/session");
    const profileBody = await profile.json();
    assert.equal(profile.status, 200);
    assert.equal(profileBody.data.emailVerified, true);
    assert.doesNotMatch(JSON.stringify(profileBody), /accessToken|refreshToken|clientSecret/);

    const logout = await fetch(origin + "/auth/logout", {
      method: "POST",
      headers: { origin: appBaseUrl, "content-type": "application/x-www-form-urlencoded" },
      body: "",
      redirect: "manual",
    });
    assert.equal(logout.status, 303);
  });
});

test("workspace creation is an explicit same-origin action and creates owner membership", async () => {
  const harness = createHarness();
  await withServer(harness.app, async (origin) => {
    const response = await fetch(origin + "/api/workspaces", {
      method: "POST",
      headers: {
        origin: appBaseUrl,
        accept: "text/html",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "name=My+Private+Workspace",
      redirect: "manual",
    });
    assert.equal(response.status, 303);
    assert.match(response.headers.get("location"), /^\/account\?notice=workspace-created&workspaceId=[0-9a-f-]+$/i);
    assert.equal(harness.pool.calls.filter((call) => call.sql.startsWith("INSERT INTO casefile_workspaces")).length, 1);
    assert.equal(harness.pool.calls.filter((call) => call.sql.startsWith("INSERT INTO casefile_workspace_memberships")).length, 1);
    assert.equal(harness.pool.calls.filter((call) => call.sql.startsWith("INSERT INTO casefile_audit_events")).length, 1);
  });
});

test("rejects cross-origin and over-posted workspace creation", async () => {
  const harness = createHarness();
  await withServer(harness.app, async (origin) => {
    const crossOrigin = await fetch(origin + "/api/workspaces", {
      method: "POST",
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({ name: "Private" }),
    });
    assert.equal(crossOrigin.status, 403);
    const overPosted = await fetch(origin + "/api/workspaces", {
      method: "POST",
      headers: { origin: appBaseUrl, "content-type": "application/json" },
      body: JSON.stringify({ name: "Private", role: "owner", workspaceId: "attacker-choice" }),
    });
    assert.equal(overPosted.status, 400);
    assert.equal(harness.pool.calls.filter((call) => call.sql.startsWith("INSERT INTO casefile_workspaces")).length, 0);
  });
});

test("rate limits repeated private workspace creation requests", async () => {
  const harness = createHarness();
  await withServer(harness.app, async (origin) => {
    let last;
    for (let index = 0; index < 6; index += 1) {
      last = await fetch(origin + "/api/workspaces", {
        method: "POST",
        headers: {
          origin: appBaseUrl,
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: "name=Workspace+" + index,
      });
    }
    assert.equal(last.status, 429);
    assert.equal(harness.pool.calls.filter((call) => call.sql.startsWith("INSERT INTO casefile_workspaces")).length, 5);
  });
});

test("health endpoint reports database connectivity without exposing configuration", async () => {
  const harness = createHarness();
  await withServer(harness.app, async (origin) => {
    const response = await fetch(origin + "/health");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
    assert.match(response.headers.get("cache-control"), /no-store/);
    const readiness = await fetch(origin + "/ready");
    assert.equal(readiness.status, 200);
    assert.deepEqual(await readiness.json(), { status: "ready" });
  });
});

test("rejects insecure non-local origins and incomplete production configuration", () => {
  assert.throws(() => createCasefileAuthServer({
    env: {
      APP_BASE_URL: "http://workbench.casefile.example",
      AUTH0_DOMAIN: "casefile.example.auth0.com",
      AUTH0_CLIENT_ID: "client",
      AUTH0_CLIENT_SECRET: "secret",
      AUTH0_SESSION_SECRET: "a".repeat(64),
      CASEFILE_SESSION_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      DATABASE_URL: "postgresql://private.invalid/casefile",
      PGSSL: "require",
    },
    PoolClass: class {},
    createAuth0Middleware: () => (req, res, next) => next(),
  }), /HTTPS/);
  assert.throws(() => createCasefileAuthServer({
    env: { APP_BASE_URL: appBaseUrl },
    PoolClass: class {},
    createAuth0Middleware: () => (req, res, next) => next(),
  }), /AUTH0_DOMAIN/);
});


test("intelligence inbox and review APIs enforce workspace membership and same-origin writes", async () => {
  const harness = createHarness();
  const workspaceId = "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234";
  const investigationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  await withServer(harness.app, async (origin) => {
    const read = await fetch(origin + "/api/workspaces/" + workspaceId
      + "/investigations/" + investigationId + "/intelligence");
    assert.equal(read.status, 403);
    assert.deepEqual(await read.json(), { error: "forbidden" });

    const crossOrigin = await fetch(origin + "/api/workspaces/" + workspaceId
      + "/investigations/" + investigationId + "/intelligence/decisions", {
      method: "POST",
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: 1, itemId: "source-a:item-1",
        decision: "accept-as-lead", rationale: "Attempted cross-origin decision.",
      }),
    });
    assert.equal(crossOrigin.status, 403);
    assert.deepEqual(await crossOrigin.json(), { error: "origin_rejected" });

    const unsupported = await fetch(origin + "/api/workspaces/" + workspaceId
      + "/investigations/" + investigationId + "/intelligence/decisions", {
      method: "POST",
      headers: { origin: appBaseUrl, "content-type": "text/plain" },
      body: "decision=dismiss",
    });
    assert.equal(unsupported.status, 415);
  });
});

test("private collection ingestion requires a configured bearer token and active workspace role", async () => {
  const workspaceId = "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234";
  const investigationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const actorId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const token = "s".repeat(64);
  const generatedAt = "2026-12-28T12:00:00.000Z";
  const validSnapshot = {
    schemaVersion: 1,
    generatedAt,
    collector: { name: "CASEFILE public intelligence intake", version: "1.1.0", scope: "curated-public-sources-only" },
    summary: { sourcesAttempted: 1, sourcesSucceeded: 1, itemsCollected: 1, correlationCandidates: 0, errors: 0 },
    sources: [{ sourceId: "source-a", status: "ok", count: 1, httpStatus: 200, durationMs: 10, responseBytes: 128 }],
    items: [{
      id: "source-a:item-1", sourceId: "source-a", title: "Public report", summary: "Unverified",
      url: "https://publisher.example.test/report", publishedAt: null, collectedAt: generatedAt,
      tags: ["incident"], assessment: "unverified",
      provenance: { method: "public-feed", feedUrl: "https://publisher.example.test/rss", publisher: "Publisher" },
    }],
    correlationSuggestions: [],
    errors: [],
  };
  const unconfigured = createHarness();
  await withServer(unconfigured.app, async (origin) => {
    const response = await fetch(origin + "/internal/collections/ingest", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ workspaceId, investigationId, snapshot: {} }),
    });
    assert.equal(response.status, 404);
  });
  const configured = createHarness({ collectionSecret: token, collectionActorId: actorId });
  await withServer(configured.app, async (origin) => {
    const denied = await fetch(origin + "/internal/collections/ingest", {
      method: "POST",
      headers: { authorization: "Bearer wrong", "content-type": "application/json" },
      body: JSON.stringify({ workspaceId, investigationId, snapshot: {} }),
    });
    assert.equal(denied.status, 401);
    assert.deepEqual(await denied.json(), { error: "unauthorized" });
    const unsupported = await fetch(origin + "/internal/collections/ingest", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "text/plain" },
      body: "not-json",
    });
    assert.equal(unsupported.status, 415);
    const overPosted = await fetch(origin + "/internal/collections/ingest", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ workspaceId, investigationId, snapshot: {}, actorId }),
    });
    assert.equal(overPosted.status, 400);
    const noMembership = await fetch(origin + "/internal/collections/ingest", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ workspaceId, investigationId, snapshot: validSnapshot }),
    });
    assert.equal(noMembership.status, 403);
  });
});

test("research record and audit APIs enforce workspace membership and same-origin JSON writes", async () => {
  const harness = createHarness();
  const workspaceId = "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234";
  const investigationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const recordId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  await withServer(harness.app, async (origin) => {
    const audit = await fetch(origin + "/api/workspaces/" + workspaceId + "/audit");
    assert.equal(audit.status, 403);
    assert.deepEqual(await audit.json(), { error: "forbidden" });

    const listSources = await fetch(origin + "/api/workspaces/" + workspaceId
      + "/investigations/" + investigationId + "/records/sources");
    assert.equal(listSources.status, 403);

    const crossOriginCreate = await fetch(origin + "/api/workspaces/" + workspaceId
      + "/investigations/" + investigationId + "/records/sources", {
      method: "POST",
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({ title: "Blocked", sourceType: "web" }),
    });
    assert.equal(crossOriginCreate.status, 403);
    assert.deepEqual(await crossOriginCreate.json(), { error: "origin_rejected" });

    const crossOriginPatch = await fetch(origin + "/api/workspaces/" + workspaceId
      + "/investigations/" + investigationId + "/records/tasks/" + recordId, {
      method: "PATCH",
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 1, patch: { status: "completed" } }),
    });
    assert.equal(crossOriginPatch.status, 403);
    assert.deepEqual(await crossOriginPatch.json(), { error: "origin_rejected" });
  });
});

test("editorial publication API denies unauthorised workspace members before reading or writing drafts", async () => {
  const harness = createHarness();
  const workspaceId = "8d7d2c9c-8b91-4a7a-8d2c-7e4d9c2a1234";
  await withServer(harness.app, async (origin) => {
    const list = await fetch(origin + "/api/workspaces/" + workspaceId + "/editorial/stories");
    assert.equal(list.status, 403);
    assert.deepEqual(await list.json(), { error: "forbidden" });
    const create = await fetch(origin + "/api/workspaces/" + workspaceId + "/editorial/stories", {
      method: "POST",
      headers: { origin: appBaseUrl, "content-type": "application/json" },
      body: JSON.stringify({ slug: "private-draft", title: "Private draft", section: "investigations", format: "investigation" }),
    });
    assert.equal(create.status, 403);
    assert.deepEqual(await create.json(), { error: "forbidden" });
  });
});
