import { randomUUID } from "node:crypto";

/**
 * Provider-neutral server request context boundary.
 *
 * The host application supplies a session verifier and a workspace-scoped
 * membership loader. Neither browser-supplied identity nor role data is used.
 * This module does not parse cookies, validate tokens, or access a database.
 */
import { authorizeWorkspaceAction } from "./authorization.mjs";

const trustedContexts = new WeakSet();

export function isTrustedWorkspaceContext(context) {
  return context !== null && typeof context === "object" && trustedContexts.has(context);
}

const failure = (status, code) => Object.freeze({
  ok: false,
  status,
  error: code,
});

const success = (context) => {
  const trustedContext = Object.freeze(context);
  trustedContexts.add(trustedContext);
  return Object.freeze({ ok: true, context: trustedContext });
};

/**
 * Create a request context only after verifying the session and loading the
 * membership by BOTH verified user ID and requested workspace ID.
 *
 * verifySession(request) must validate the provider session cryptographically
 * and return { userId } or null. loadMembership({ userId, workspaceId }) must
 * execute a tenant-scoped trusted database query and return the current
 * membership record or null. Both functions run on the server only.
 */
export function createWorkspaceRequestContext({
  verifySession,
  loadMembership,
} = {}) {
  if (typeof verifySession !== "function" || typeof loadMembership !== "function") {
    throw new TypeError("A session verifier and membership loader are required");
  }

  return async function resolveWorkspaceRequest({
    request,
    workspaceId,
    action,
  } = {}) {
    if (!request || typeof request !== "object") {
      return failure(400, "invalid_request");
    }

    if (typeof workspaceId !== "string" || !workspaceId.trim()) {
      return failure(400, "invalid_workspace");
    }

    if (typeof action !== "string" || !action.trim()) {
      return failure(400, "invalid_action");
    }

    let identity;
    try {
      identity = await verifySession(request);
    } catch {
      return failure(401, "unauthenticated");
    }

    if (!identity || typeof identity.userId !== "string" || !identity.userId.trim()) {
      return failure(401, "unauthenticated");
    }

    let membership;
    try {
      membership = await loadMembership({
        userId: identity.userId,
        workspaceId,
      });
    } catch {
      // Do not turn database errors into an authorization bypass.
      return failure(503, "membership_unavailable");
    }

    const decision = authorizeWorkspaceAction({
      actor: { authenticated: true, userId: identity.userId },
      membership,
      workspaceId,
      action,
      requestId: randomUUID(),
    });

    if (!decision.allowed) {
      const status = decision.reason === "inactive_membership" ? 403 : 403;
      return failure(status, "forbidden");
    }

    return success({
      actorId: identity.userId,
      workspaceId,
      role: membership.role,
      action,
      requestId: randomUUID(),
    });
  };
}
