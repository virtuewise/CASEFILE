import express from "express";
import { timingSafeEqual } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createAuth0 } from "@auth0/auth0-express";
import { Pool } from "pg";
import { createIdentityProviderCatalogue } from "../security/identity-providers.mjs";
import { createPostgresAuthSessionStore } from "./postgres-session-store.mjs";
import { createAuthHandlers } from "./auth-handlers.mjs";
import { createAccountLinkingService } from "./account-linking.mjs";
import { createAccountLinkingHandlers } from "./account-linking-handlers.mjs";
import { createWorkspaceInvitationService } from "./workspace-invitations.mjs";
import { createWorkspaceInvitationHandlers } from "./workspace-invitation-handlers.mjs";
import { createPrivateWorkspace, getWorkspaceSummary, listUserWorkspaces } from "./workspace-service.mjs";
import { createAuth0WorkspaceResolver } from "./workspace-identity-resolver.mjs";
import { createPostgresResearchAdapter } from "../data/postgres-adapter.mjs";
import { createResearchRepository } from "../data/repository.mjs";
import { createPostgresIntelligenceAdapter } from "../data/postgres-intelligence-adapter.mjs";
import { createIntelligenceRepository } from "../intelligence/repository.mjs";
import { createIntelligenceHandlers } from "./intelligence-handlers.mjs";
import { createCollectionIngestionService, createWorkerWorkspaceResolver } from "./ingest-collection.mjs";
import { createResearchHandlers } from "./research-handlers.mjs";
import { createModelRuntimeAdapter } from "../ai-safety/runtimes.mjs";
import { createTrustedSafetyEvaluator } from "../ai-safety/trusted-evaluator.mjs";
import { createAIInvestigatorHandlers } from "./ai-investigator-handlers.mjs";
import { createAuditHandlers } from "./audit-handlers.mjs";
import { createEditorialPublicationService } from "./editorial-publication.mjs";
import { createEditorialPublicationHandlers } from "./editorial-publication-handlers.mjs";

const ACCOUNT_CSS = readFileSync(fileURLToPath(new URL("./account.css", import.meta.url)), "utf8");
const WORKBENCH_DIR = fileURLToPath(new URL("../../workbench/", import.meta.url));

function required(env, key, minimumLength = 1) {
  const value = env[key];
  if (typeof value !== "string" || value.length < minimumLength) {
    throw new Error("Missing or invalid required configuration: " + key);
  }
  return value;
}

function parseConnections(value) {
  if (!value) return [];
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

export function createCasefileAuthServer({
  env = process.env,
  PoolClass = Pool,
  createAuth0Middleware = createAuth0,
} = {}) {
  const appBaseUrl = new URL(required(env, "APP_BASE_URL"));
  if (appBaseUrl.protocol !== "https:" && appBaseUrl.hostname !== "localhost") {
    throw new Error("APP_BASE_URL must use HTTPS outside localhost");
  }
  if (appBaseUrl.username || appBaseUrl.password || appBaseUrl.pathname !== "/" || appBaseUrl.search || appBaseUrl.hash) {
    throw new Error("APP_BASE_URL must be an origin without a path, query or fragment");
  }

  const domain = required(env, "AUTH0_DOMAIN");
  const domainUrl = new URL("https://" + domain);
  if (domainUrl.hostname !== domain || domainUrl.pathname !== "/" || domainUrl.port || domainUrl.username || domainUrl.password) {
    throw new Error("AUTH0_DOMAIN must be a hostname without scheme, port or path");
  }
  if (appBaseUrl.hostname !== "localhost" && env.PGSSL !== "require") {
    throw new Error("PGSSL=require is mandatory outside localhost");
  }
  const databaseUrl = new URL(required(env, "DATABASE_URL"));
  if (!["postgres:", "postgresql:"].includes(databaseUrl.protocol)) {
    throw new Error("DATABASE_URL must use PostgreSQL");
  }
  const clientId = required(env, "AUTH0_CLIENT_ID");
  const clientSecret = required(env, "AUTH0_CLIENT_SECRET");
  const sessionSecret = required(env, "AUTH0_SESSION_SECRET", 64);
  const encryptionKey = required(env, "CASEFILE_SESSION_ENCRYPTION_KEY");
  const catalogue = createIdentityProviderCatalogue({
    auth0Domain: domain,
    auth0ClientId: clientId,
    enabledConnections: parseConnections(env.AUTH0_ENABLED_CONNECTIONS),
    openAIClientId: env.OPENAI_SIGNIN_CLIENT_ID,
    openAIApprovalStatus: env.OPENAI_SIGNIN_APPROVAL_STATUS,
    openAIRedirectUri: env.OPENAI_SIGNIN_REDIRECT_URI,
  });

  const pool = new PoolClass({
    connectionString: databaseUrl,
    max: 12,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
    application_name: "casefile-private-auth",
    ...(env.PGSSL === "require" ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  const resolveWorkspaceRequest = createAuth0WorkspaceResolver({ pool });
  const researchRepository = createResearchRepository({ adapter: createPostgresResearchAdapter({ pool }) });
  const editorialPublicationService = createEditorialPublicationService({ pool });
  const intelligenceRepository = createIntelligenceRepository({ adapter: createPostgresIntelligenceAdapter({ pool }) });
  const aiConfigKeys = ["CASEFILE_AI_RUNTIME", "CASEFILE_AI_RUNTIME_URL", "CASEFILE_AI_MODEL", "CASEFILE_AI_RUNTIME_TOKEN", "CASEFILE_AI_EVALUATOR_URL", "CASEFILE_AI_EVALUATOR_TOKEN", "CASEFILE_AI_EVALUATOR_ID"];
  const configuredAIKeys = aiConfigKeys.filter((key) => Boolean(env[key]));
  if (configuredAIKeys.length !== 0 && configuredAIKeys.length !== aiConfigKeys.length) {
    throw new Error("CASEFILE AI runtime and trusted evaluator configuration must be supplied together");
  }
  const aiRuntime = configuredAIKeys.length === aiConfigKeys.length ? createModelRuntimeAdapter({
    runtime: required(env, "CASEFILE_AI_RUNTIME"),
    baseUrl: required(env, "CASEFILE_AI_RUNTIME_URL"),
    tokenProvider: async () => required(env, "CASEFILE_AI_RUNTIME_TOKEN"),
  }) : null;
  const aiEvaluator = aiRuntime ? createTrustedSafetyEvaluator({
    endpoint: required(env, "CASEFILE_AI_EVALUATOR_URL"),
    evaluatorId: required(env, "CASEFILE_AI_EVALUATOR_ID"),
    tokenProvider: async () => required(env, "CASEFILE_AI_EVALUATOR_TOKEN"),
  }) : null;
  const collectionIngestionSecret = env.CASEFILE_COLLECTION_INGESTION_SECRET;
  const collectionActorId = env.CASEFILE_COLLECTION_ACTOR_ID;
  if (Boolean(collectionIngestionSecret) !== Boolean(collectionActorId)) {
    throw new Error("Collection ingestion secret and worker actor must be configured together");
  }
  if (collectionIngestionSecret && collectionIngestionSecret.length < 64) {
    throw new Error("Collection ingestion secret must contain at least 64 characters");
  }
  const collectionIngestion = collectionIngestionSecret
    ? createCollectionIngestionService({
      repository: intelligenceRepository,
      resolveWorkspaceRequest: createWorkerWorkspaceResolver({ pool, actorId: collectionActorId }),
    })
    : null;
  const sessionStore = createPostgresAuthSessionStore({
    pool,
    encryptionKey,
    absoluteDurationSeconds: 3 * 24 * 60 * 60,
    inactivityDurationSeconds: 12 * 60 * 60,
  });

  const trustProxyHops = Number(env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
    throw new Error("TRUST_PROXY_HOPS must be an integer between 0 and 5");
  }
  const app = express();
  app.set("trust proxy", trustProxyHops);
  const authRateLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "too_many_requests" } });
  const accountReadRateLimit = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "too_many_requests" } });
  const workspaceReadRateLimit = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "too_many_requests" } });
  const workspaceWriteRateLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "too_many_requests" } });
  const healthRateLimit = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "too_many_requests" } });
  const collectionIngestRateLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 4, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "too_many_requests" } });
  const workbenchPageRateLimit = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "too_many_requests" } });
  const workbenchAssetRateLimit = rateLimit({ windowMs: 60 * 1000, limit: 180, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "too_many_requests" } });
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set({
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-resource-policy": "same-origin",
      "permissions-policy": "camera=(), microphone=(), geolocation=()",
      ...(appBaseUrl.protocol === "https:" ? { "strict-transport-security": "max-age=31536000" } : {}),
    });
    next();
  });

  app.use(createAuth0Middleware({
    domain,
    clientId,
    clientSecret,
    appBaseUrl: appBaseUrl.origin,
    sessionSecret,
    sessionStore,
    mountRoutes: true,
    routes: { login: "/auth/sdk-login", logout: "/auth/sdk-logout" },
    sessionConfiguration: {
      absoluteDuration: 3 * 24 * 60 * 60,
      inactivityDuration: 12 * 60 * 60,
      rolling: true,
      cookie: {
        name: "casefile_session",
        secure: appBaseUrl.protocol === "https:",
        sameSite: "lax",
        path: "/",
      },
    },
  }));

  const accountLinkingService = createAccountLinkingService({ pool, catalogue });
  const workspaceInvitationService = createWorkspaceInvitationService({
    pool,
    resolveWorkspaceRequest,
    appBaseUrl: appBaseUrl.origin,
  });
  const handlers = createAuthHandlers({
    catalogue,
    appBaseUrl: appBaseUrl.origin,
    pool,
    accountLinkingService,
    workspaceInvitationService,
  });
  const linkingHandlers = createAccountLinkingHandlers({ service: accountLinkingService, appBaseUrl: appBaseUrl.origin });
  const researchHandlers = createResearchHandlers({ repository: researchRepository, resolveWorkspaceRequest });
  const intelligenceHandlers = createIntelligenceHandlers({ repository: intelligenceRepository, resolveWorkspaceRequest });
  const auditHandlers = createAuditHandlers({ pool, resolveWorkspaceRequest });
  const editorialPublicationHandlers = createEditorialPublicationHandlers({ service: editorialPublicationService, resolveWorkspaceRequest });
  const requireSameOriginJson = (limit) => (req, res, next) => {
    if (req.get("origin") !== appBaseUrl.origin) return res.status(403).set("cache-control", "no-store").json({ error: "origin_rejected" });
    if (!req.is("application/json")) return res.status(415).set("cache-control", "no-store").json({ error: "json_required" });
    return express.json({ limit, strict: true })(req, res, next);
  };
  const aiInvestigatorHandlers = createAIInvestigatorHandlers({
    pool, resolveWorkspaceRequest, intelligenceRepository, runtime: aiRuntime,
    model: env.CASEFILE_AI_MODEL, evaluateSignals: aiEvaluator, evaluatorId: env.CASEFILE_AI_EVALUATOR_ID,
  });
  const invitationHandlers = createWorkspaceInvitationHandlers({
    service: workspaceInvitationService,
    appBaseUrl: appBaseUrl.origin,
  });
  app.get("/", workbenchPageRateLimit, async (req, res, next) => {
    try {
      const session = await req.auth0?.client?.getSession();
      if (!session?.user || typeof session.user.sub !== "string") {
        return res.redirect(303, "/account?mode=login&returnTo=%2F");
      }
      const workspaces = await listUserWorkspaces({ request: req, pool });
      if (workspaces.length === 0) return res.redirect(303, "/account?notice=workspace-required");
      const requestedWorkspaceId = typeof req.query.workspaceId === "string" ? req.query.workspaceId : "";
      if (!requestedWorkspaceId) {
        if (workspaces.length === 1) return res.redirect(303, "/?workspaceId=" + encodeURIComponent(workspaces[0].id));
        return res.redirect(303, "/account?notice=choose-workspace");
      }
      const result = await getWorkspaceSummary({ request: req, pool, workspaceId: requestedWorkspaceId, resolveWorkspaceRequest });
      if (!result.ok) {
        return res.status(result.status).set("cache-control", "no-store")
          .send("This account does not have access to the requested workspace.");
      }
      res.set({
        "cache-control": "private, no-store, max-age=0",
        "content-type": "text/html; charset=utf-8",
        "x-robots-tag": "noindex, nofollow",
        "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'",
      });
      return res.sendFile(join(WORKBENCH_DIR, "index.html"));
    } catch (error) {
      return next(error);
    }
  });
  app.get("/styles.css", workbenchAssetRateLimit, (_req, res, next) => {
    res.set({ "cache-control": "public, max-age=300", "content-type": "text/css; charset=utf-8" });
    return res.sendFile(join(WORKBENCH_DIR, "styles.css"), (error) => { if (error) next(error); });
  });
  app.get("/app.js", workbenchAssetRateLimit, (_req, res, next) => {
    res.set({ "cache-control": "no-store", "content-type": "text/javascript; charset=utf-8", "x-content-type-options": "nosniff" });
    return res.sendFile(join(WORKBENCH_DIR, "app.js"), (error) => { if (error) next(error); });
  });
  app.get("/caseboard.js", workbenchAssetRateLimit, (_req, res, next) => {
    res.set({ "cache-control": "no-store", "content-type": "text/javascript; charset=utf-8", "x-content-type-options": "nosniff" });
    return res.sendFile(join(WORKBENCH_DIR, "caseboard.js"), (error) => { if (error) next(error); });
  });
  app.get("/account.css", (_req, res) => {
    res.set({ "cache-control": "public, max-age=300", "content-type": "text/css; charset=utf-8" });
    res.send(ACCOUNT_CSS);
  });
  app.get("/account", accountReadRateLimit, handlers.account);
  app.post("/api/workspaces/:workspaceId/invitations", workspaceWriteRateLimit, express.urlencoded({ extended: false, limit: "4kb" }), invitationHandlers.create);
  app.post("/api/workspaces/:workspaceId/invitations/:invitationId/revoke", workspaceWriteRateLimit, express.urlencoded({ extended: false, limit: "1kb" }), invitationHandlers.revoke);
  app.get("/invitations/accept", authRateLimit, invitationHandlers.acceptPage);
  app.post("/api/workspace-invitations/accept", authRateLimit, express.urlencoded({ extended: false, limit: "1kb" }), invitationHandlers.accept);
  app.get("/auth/start/:method", authRateLimit, handlers.startLogin);
  app.post("/api/account/links", authRateLimit, express.urlencoded({ extended: false, limit: "4kb" }), linkingHandlers.start);
  app.get("/auth/link/secondary-complete", authRateLimit, linkingHandlers.completeSecondary);
  app.post("/api/account/links/:attemptId/confirm", authRateLimit, express.urlencoded({ extended: false, limit: "1kb" }), linkingHandlers.confirm);
  app.post("/auth/logout", authRateLimit, handlers.logout);
  app.get("/api/session", accountReadRateLimit, handlers.session);
  app.get("/api/workspaces/:workspaceId/audit", workspaceReadRateLimit, auditHandlers.list);
  app.get("/api/workspaces/:workspaceId/editorial/stories", workspaceReadRateLimit, editorialPublicationHandlers.list);
  app.get("/api/workspaces/:workspaceId/editorial/stories/:storyId", workspaceReadRateLimit, editorialPublicationHandlers.get);
  app.get("/api/workspaces/:workspaceId/editorial/stories/:storyId/reviews", workspaceReadRateLimit, editorialPublicationHandlers.reviewHistory);
  app.post("/api/workspaces/:workspaceId/editorial/stories", workspaceWriteRateLimit, requireSameOriginJson("128kb"), editorialPublicationHandlers.create);
  app.patch("/api/workspaces/:workspaceId/editorial/stories/:storyId", workspaceWriteRateLimit, requireSameOriginJson("256kb"), editorialPublicationHandlers.update);
  app.post("/api/workspaces/:workspaceId/editorial/stories/:storyId/submit", workspaceWriteRateLimit, requireSameOriginJson("2kb"), editorialPublicationHandlers.submit);
  app.post("/api/workspaces/:workspaceId/editorial/stories/:storyId/assign-reviewer", workspaceWriteRateLimit, requireSameOriginJson("2kb"), editorialPublicationHandlers.assign);
  app.post("/api/workspaces/:workspaceId/editorial/stories/:storyId/reviews", workspaceWriteRateLimit, requireSameOriginJson("8kb"), editorialPublicationHandlers.review);
  app.post("/api/workspaces/:workspaceId/editorial/stories/:storyId/approve", workspaceWriteRateLimit, requireSameOriginJson("1kb"), editorialPublicationHandlers.approve);
  app.post("/api/workspaces/:workspaceId/editorial/stories/:storyId/publish", workspaceWriteRateLimit, requireSameOriginJson("64kb"), editorialPublicationHandlers.publish);
  app.get("/api/workspaces/:workspaceId/investigations", workspaceReadRateLimit, researchHandlers.list);
  app.post("/api/workspaces/:workspaceId/investigations", workspaceWriteRateLimit, requireSameOriginJson("8kb"), researchHandlers.create);
  app.get("/api/workspaces/:workspaceId/investigations/:investigationId", workspaceReadRateLimit, researchHandlers.get);
  app.get("/api/workspaces/:workspaceId/investigations/:investigationId/records/:recordType", workspaceReadRateLimit, researchHandlers.listRecords);
  app.post("/api/workspaces/:workspaceId/investigations/:investigationId/records/:recordType", workspaceWriteRateLimit, requireSameOriginJson("16kb"), researchHandlers.createRecord);
  app.patch("/api/workspaces/:workspaceId/investigations/:investigationId/records/:recordType/:recordId", workspaceWriteRateLimit, requireSameOriginJson("16kb"), researchHandlers.updateRecord);
  app.get("/api/workspaces/:workspaceId/investigations/:investigationId/intelligence", workspaceReadRateLimit, intelligenceHandlers.get);
  app.get("/api/workspaces/:workspaceId/investigations/:investigationId/ai-findings", workspaceReadRateLimit, aiInvestigatorHandlers.list);
  app.post("/api/workspaces/:workspaceId/investigations/:investigationId/ai-investigate", workspaceWriteRateLimit, (req, res, next) => {
    if (req.get("origin") !== appBaseUrl.origin) return res.status(403).set("cache-control", "no-store").json({ error: "origin_rejected" });
    if (!req.is("application/json")) return res.status(415).set("cache-control", "no-store").json({ error: "json_required" });
    return express.json({ limit: "1kb", strict: true })(req, res, next);
  }, aiInvestigatorHandlers.run);
  app.post("/api/workspaces/:workspaceId/investigations/:investigationId/ai-findings/:findingId/review", workspaceWriteRateLimit, (req, res, next) => {
    if (req.get("origin") !== appBaseUrl.origin) return res.status(403).set("cache-control", "no-store").json({ error: "origin_rejected" });
    if (!req.is("application/json")) return res.status(415).set("cache-control", "no-store").json({ error: "json_required" });
    return express.json({ limit: "32kb", strict: true })(req, res, next);
  }, aiInvestigatorHandlers.review);
  app.post("/internal/collections/ingest", collectionIngestRateLimit, (req, res, next) => {
    if (!collectionIngestion || !collectionIngestionSecret) {
      return res.set("cache-control", "no-store").status(404).json({ error: "not_found" });
    }
    const authorization = req.get("authorization") ?? "";
    const supplied = authorization.startsWith("Bearer ")
      ? Buffer.from(authorization.slice(7), "utf8") : Buffer.alloc(0);
    const expected = Buffer.from(collectionIngestionSecret, "utf8");
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      return res.set("cache-control", "no-store").status(401).json({ error: "unauthorized" });
    }
    if (!req.is("application/json")) {
      return res.set("cache-control", "no-store").status(415).json({ error: "json_required" });
    }
    return express.json({ limit: "26mb", strict: true })(req, res, next);
  }, async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).some((key) => !["workspaceId", "investigationId", "snapshot"].includes(key))
      || !Object.hasOwn(body, "workspaceId") || !Object.hasOwn(body, "investigationId")
      || !Object.hasOwn(body, "snapshot")) {
      return res.set("cache-control", "no-store").status(400).json({ error: "invalid_collection_request" });
    }
    try {
      const data = await collectionIngestion({
        workspaceId: body.workspaceId,
        investigationId: body.investigationId,
        snapshot: body.snapshot,
      });
      return res.set("cache-control", "private, no-store").status(201).json({ data });
    } catch (error) {
      const status = error?.code === "FORBIDDEN" ? 403
        : error?.code === "INVALID_SCOPE" || error instanceof TypeError ? 400 : 503;
      const code = status === 403 ? "forbidden"
        : status === 400 ? "invalid_collection_snapshot" : "collection_ingestion_unavailable";
      return res.set("cache-control", "no-store").status(status).json({ error: code });
    }
  });
  app.post("/api/workspaces/:workspaceId/investigations/:investigationId/intelligence/decisions", workspaceWriteRateLimit, (req, res, next) => {
    if (req.get("origin") !== appBaseUrl.origin) return res.status(403).set("cache-control", "no-store").json({ error: "origin_rejected" });
    if (!req.is("application/json")) return res.status(415).set("cache-control", "no-store").json({ error: "json_required" });
    return express.json({ limit: "8kb", strict: true })(req, res, next);
  }, intelligenceHandlers.decide);

  app.get("/api/workspaces/:workspaceId", workspaceReadRateLimit, async (req, res) => {
    try {
      const result = await getWorkspaceSummary({
        request: req,
        pool,
        workspaceId: req.params.workspaceId,
        resolveWorkspaceRequest,
      });
      if (!result.ok) return res.set("cache-control", "no-store").status(result.status).json({ error: result.error });
      return res.set("cache-control", "private, no-store").status(200).json({ data: result.workspace });
    } catch {
      return res.set("cache-control", "no-store").status(503).json({ error: "workspace_service_unavailable" });
    }
  });
  app.get("/api/workspaces", workspaceReadRateLimit, async (req, res) => {
    try {
      const workspaces = await listUserWorkspaces({ request: req, pool });
      return res.set("cache-control", "private, no-store").status(200).json({ data: workspaces });
    } catch (error) {
      const status = error.code === "UNAUTHENTICATED" ? 401 : 503;
      return res.set("cache-control", "no-store").status(status).json({ error: status === 401 ? "unauthenticated" : "workspace_service_unavailable" });
    }
  });
  app.post("/api/workspaces", workspaceWriteRateLimit, express.urlencoded({ extended: false, limit: "2kb" }), express.json({ limit: "2kb", strict: true }), async (req, res) => {
    if (req.get("origin") !== appBaseUrl.origin) return res.status(403).send("Request origin rejected.");
    if (!req.is("application/json") && !req.is("application/x-www-form-urlencoded")) return res.status(415).send("A supported request content type is required.");
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "name")) {
      return res.status(400).send("Workspace request is invalid.");
    }
    try {
      const workspace = await createPrivateWorkspace({ request: req, pool, name: body.name });
      res.set("cache-control", "private, no-store");
      if ((req.get("accept") ?? "").includes("text/html")) return res.redirect(303, "/account?notice=workspace-created&workspaceId=" + encodeURIComponent(workspace.id));
      return res.status(201).json({ data: workspace });
    } catch (error) {
      const status = error.code === "UNAUTHENTICATED" ? 401 : error.code === "INVALID_WORKSPACE_NAME" ? 400 : error.code === "42501" ? 403 : 503;
      return res.set("cache-control", "no-store").status(status).json({ error: status === 401 ? "unauthenticated" : status === 400 ? "invalid_workspace_name" : status === 403 ? "forbidden" : "workspace_creation_unavailable" });
    }
  });

  app.get("/health", healthRateLimit, (_req, res) => {
    res.set("cache-control", "no-store").status(200).json({ status: "ok" });
  });
  app.get("/ready", healthRateLimit, async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      return res.set("cache-control", "no-store").status(200).json({ status: "ready" });
    } catch {
      return res.set("cache-control", "no-store").status(503).json({ status: "unavailable" });
    }
  });

  app.use((error, _req, res, next) => {
    // Never return provider errors, tokens, database messages or stack traces.
    if (res.headersSent) return next(error);
    res.set("cache-control", "no-store");
    if (error?.type === "entity.too.large") return res.status(413).send("Request is too large.");
    if (error?.type === "entity.parse.failed" || error?.status === 400) return res.status(400).send("Request body is invalid.");
    return res.status(503).send("The identity service could not complete this request. Please try again.");
  });

  return Object.freeze({ app, pool, catalogue, sessionStore, resolveWorkspaceRequest, researchRepository, intelligenceRepository, editorialPublicationService, accountLinkingService, workspaceInvitationService });
}
