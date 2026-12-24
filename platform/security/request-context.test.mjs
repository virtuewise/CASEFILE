import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspaceRequestContext } from "./request-context.mjs";

const request = Object.freeze({ headers: Object.freeze({ cookie: "opaque-session" }) });
const workspaceId = "workspace-a";

function membership(userId = "user-1", overrides = {}) {
  return {
    userId,
    workspaceId,
    role: "investigator",
    status: "active",
    ...overrides,
  };
}

test("requires server session verifier and membership loader", () => {
  assert.throws(() => createWorkspaceRequestContext(), TypeError);
  assert.throws(() => createWorkspaceRequestContext({ verifySession() {} }), TypeError);
  assert.throws(() => createWorkspaceRequestContext({ loadMembership() {} }), TypeError);
});

test("derives actor identity from verified session and scopes membership lookup", async () => {
  const lookups = [];
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => ({ userId: "user-1" }),
    loadMembership: async (query) => {
      lookups.push(query);
      return membership();
    },
  });

  const result = await resolve({ request, workspaceId, action: "investigation.read" });
  assert.equal(result.ok, true);
  assert.deepEqual(lookups, [{ userId: "user-1", workspaceId }]);
  assert.equal(result.context.actorId, "user-1");
  assert.equal(result.context.workspaceId, workspaceId);
  assert.equal(result.context.role, "investigator");
  assert.equal(result.context.action, "investigation.read");
  assert.match(result.context.requestId, /^[0-9a-f-]{36}$/i);
});

test("rejects missing and invalid sessions without loading membership", async () => {
  let lookupCount = 0;
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => null,
    loadMembership: async () => { lookupCount += 1; return membership(); },
  });

  const result = await resolve({ request, workspaceId, action: "investigation.read" });
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.error, "unauthenticated");
  assert.equal(lookupCount, 0);
});

test("fails closed when session verification throws", async () => {
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => { throw new Error("invalid signature"); },
    loadMembership: async () => membership(),
  });
  const result = await resolve({ request, workspaceId, action: "investigation.read" });
  assert.deepEqual(result, { ok: false, status: 401, error: "unauthenticated" });
});

test("fails closed when membership storage is unavailable", async () => {
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => ({ userId: "user-1" }),
    loadMembership: async () => { throw new Error("database unavailable"); },
  });
  const result = await resolve({ request, workspaceId, action: "investigation.read" });
  assert.deepEqual(result, { ok: false, status: 503, error: "membership_unavailable" });
});

test("rejects inactive, mismatched and unauthorized memberships", async () => {
  for (const member of [
    membership("user-1", { status: "revoked" }),
    membership("user-2"),
    membership("user-1", { workspaceId: "workspace-b" }),
    membership("user-1", { role: "reader" }),
  ]) {
    const resolve = createWorkspaceRequestContext({
      verifySession: async () => ({ userId: "user-1" }),
      loadMembership: async () => member,
    });
    const action = member.role === "reader" ? "investigation.update" : "investigation.read";
    const result = await resolve({ request, workspaceId, action });
    assert.equal(result.ok, false);
    assert.equal(result.status, 403);
  }
});

test("ignores browser-supplied user and role fields", async () => {
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => ({ userId: "verified-user" }),
    loadMembership: async ({ userId }) => membership(userId),
  });
  const result = await resolve({
    request: { userId: "attacker", role: "owner", membership: membership("attacker", { role: "owner" }) },
    workspaceId,
    action: "workspace.delete",
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, "forbidden");
});

test("rejects malformed request context inputs before provider calls", async () => {
  let verifyCount = 0;
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => { verifyCount += 1; return { userId: "user-1" }; },
    loadMembership: async () => membership(),
  });
  assert.equal((await resolve({ request: null, workspaceId, action: "investigation.read" })).status, 400);
  assert.equal((await resolve({ request, workspaceId: " ", action: "investigation.read" })).status, 400);
  assert.equal((await resolve({ request, workspaceId, action: "" })).status, 400);
  assert.equal(verifyCount, 0);
});
