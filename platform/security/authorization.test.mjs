import assert from "node:assert/strict";
import test from "node:test";
import {
  authorizeMembershipRevocation,
  authorizeMembershipRoleChange,
  authorizeResourceWorkspace,
  authorizeRoleAssignment,
  authorizeWorkspaceAction,
  isAppendOnlyAuditAction,
  WORKSPACE_ROLES,
} from "./authorization.mjs";

const workspaceA = "workspace-a";
const workspaceB = "workspace-b";
const actor = Object.freeze({ authenticated: true, userId: "user-1" });
const membership = (overrides = {}) => ({
  workspaceId: workspaceA,
  userId: actor.userId,
  role: "investigator",
  status: "active",
  ...overrides,
});

test("all six contract roles are represented", () => {
  assert.deepEqual(WORKSPACE_ROLES, [
    "owner", "administrator", "investigator", "editor", "reviewer", "reader",
  ]);
});

test("authorization fails closed for missing, unverified or malformed actors", () => {
  for (const untrustedActor of [undefined, null, {}, { userId: actor.userId }, { authenticated: false, userId: actor.userId }]) {
    assert.equal(authorizeWorkspaceAction({
      actor: untrustedActor, membership: membership(), workspaceId: workspaceA, action: "investigation.read",
    }).allowed, false);
  }
});

test("membership must be active and match both actor and requested workspace", () => {
  const cases = [
    [membership({ status: "invited" }), workspaceA, "inactive_membership"],
    [membership({ status: "suspended" }), workspaceA, "inactive_membership"],
    [membership({ status: "revoked" }), workspaceA, "inactive_membership"],
    [membership({ workspaceId: workspaceB }), workspaceA, "workspace_mismatch"],
    [membership({ userId: "someone-else" }), workspaceA, "member_mismatch"],
    [membership({ role: "superuser" }), workspaceA, "unknown_role"],
  ];

  for (const [member, requestedWorkspace, reason] of cases) {
    const decision = authorizeWorkspaceAction({
      actor, membership: member, workspaceId: requestedWorkspace, action: "investigation.read",
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.reason, reason);
  }
});

test("unknown actions and empty workspace identifiers are denied", () => {
  assert.equal(authorizeWorkspaceAction({
    actor, membership: membership(), workspaceId: workspaceA, action: "root.access",
  }).reason, "unknown_action");
  assert.equal(authorizeWorkspaceAction({
    actor, membership: membership(), workspaceId: "", action: "investigation.read",
  }).reason, "invalid_workspace");
});

test("investigator can work on research but cannot administer members or approve publication", () => {
  for (const action of ["investigation.read", "investigation.create", "publication.request", "source.create", "claim.update", "evidence.read", "evidence.create", "evidence.integrity.verify", "chronology.update", "task.create"]) {
    assert.equal(authorizeWorkspaceAction({
      actor, membership: membership(), workspaceId: workspaceA, action,
    }).allowed, true, action);
  }

  for (const action of ["membership.invite", "membership.role.change", "review.decide", "publication.release", "audit.read", "workspace.delete"]) {
    assert.equal(authorizeWorkspaceAction({
      actor, membership: membership(), workspaceId: workspaceA, action,
    }).allowed, false, action);
  }
});

test("editor may submit reviews and release an approved publication but cannot decide its independent reviews", () => {
  const editor = membership({ role: "editor" });
  for (const action of ["review.submit", "publication.request", "publication.release", "investigation.update"]) {
    assert.equal(authorizeWorkspaceAction({ actor, membership: editor, workspaceId: workspaceA, action }).allowed, true);
  }
  for (const action of ["review.decide", "intelligence.ingest", "membership.invite"]) {
    assert.equal(authorizeWorkspaceAction({ actor, membership: editor, workspaceId: workspaceA, action }).allowed, false);
  }
});

test("reviewer can decide reviews and ingest collections without gaining research administration rights", () => {
  const reviewer = membership({ role: "reviewer" });
  assert.equal(authorizeWorkspaceAction({ actor, membership: reviewer, workspaceId: workspaceA, action: "review.decide" }).allowed, true);
  assert.equal(authorizeWorkspaceAction({ actor, membership: reviewer, workspaceId: workspaceA, action: "audit.read" }).allowed, true);
  assert.equal(authorizeWorkspaceAction({ actor, membership: reviewer, workspaceId: workspaceA, action: "intelligence.ingest" }).allowed, true);
  assert.equal(authorizeWorkspaceAction({ actor, membership: reviewer, workspaceId: workspaceA, action: "source.update" }).allowed, false);
  assert.equal(authorizeWorkspaceAction({ actor, membership: reviewer, workspaceId: workspaceA, action: "membership.invite" }).allowed, false);
});

test("reader is read-only", () => {
  const reader = membership({ role: "reader" });
  assert.equal(authorizeWorkspaceAction({ actor, membership: reader, workspaceId: workspaceA, action: "investigation.read" }).allowed, true);
  assert.equal(authorizeWorkspaceAction({ actor, membership: reader, workspaceId: workspaceA, action: "evidence.read" }).allowed, true);
  assert.equal(authorizeWorkspaceAction({ actor, membership: reader, workspaceId: workspaceA, action: "evidence.create" }).allowed, false);
  assert.equal(authorizeWorkspaceAction({ actor, membership: reader, workspaceId: workspaceA, action: "source.create" }).allowed, false);
  assert.equal(authorizeWorkspaceAction({ actor, membership: reader, workspaceId: workspaceA, action: "export.create" }).allowed, false);
});

test("administrators cannot delete a workspace or release a publication", () => {
  const administrator = membership({ role: "administrator" });
  assert.equal(authorizeWorkspaceAction({ actor, membership: administrator, workspaceId: workspaceA, action: "membership.invite" }).allowed, true);
  assert.equal(authorizeWorkspaceAction({ actor, membership: administrator, workspaceId: workspaceA, action: "workspace.delete" }).allowed, false);
  assert.equal(authorizeWorkspaceAction({ actor, membership: administrator, workspaceId: workspaceA, action: "publication.release" }).allowed, false);
});

test("only owner and administrator can invite; invitations cannot grant ownership", () => {
  const owner = membership({ role: "owner" });
  const administrator = membership({ role: "administrator" });
  assert.equal(authorizeRoleAssignment({ actor, membership: owner, workspaceId: workspaceA, targetRole: "administrator" }).allowed, true);
  assert.equal(authorizeRoleAssignment({ actor, membership: administrator, workspaceId: workspaceA, targetRole: "investigator" }).allowed, true);
  assert.equal(authorizeRoleAssignment({ actor, membership: administrator, workspaceId: workspaceA, targetRole: "administrator" }).allowed, false);
  assert.equal(authorizeRoleAssignment({ actor, membership: owner, workspaceId: workspaceA, targetRole: "owner" }).reason, "invalid_target_role");
  assert.equal(authorizeRoleAssignment({ actor, membership: membership(), workspaceId: workspaceA, targetRole: "reader" }).allowed, false);
});

test("resource workspace checks deny cross-tenant identifiers", () => {
  assert.equal(authorizeResourceWorkspace({ workspaceId: workspaceA, resource: { workspaceId: workspaceA } }).allowed, true);
  assert.equal(authorizeResourceWorkspace({ workspaceId: workspaceA, resource: { workspaceId: workspaceB } }).allowed, false);
  assert.equal(authorizeResourceWorkspace({ workspaceId: workspaceA, resource: {} }).allowed, false);
});

test("audit policy exposes append and read only, never mutation or deletion", () => {
  assert.equal(isAppendOnlyAuditAction("audit.append"), true);
  assert.equal(isAppendOnlyAuditAction("audit.read"), true);
  assert.equal(isAppendOnlyAuditAction("audit.update"), false);
  assert.equal(isAppendOnlyAuditAction("audit.delete"), false);
});

test("role changes protect owners, administrators and self-service escalation", () => {
  const owner = membership({ role: "owner" });
  const administrator = membership({ role: "administrator" });
  const target = { workspaceId: workspaceA, userId: "user-2", role: "investigator", status: "active" };
  assert.equal(authorizeMembershipRoleChange({
    actor, membership: owner, workspaceId: workspaceA, targetMembership: target, targetRole: "editor",
  }).allowed, true);
  assert.equal(authorizeMembershipRoleChange({
    actor, membership: owner, workspaceId: workspaceA, targetMembership: { ...target, role: "owner" }, targetRole: "editor",
  }).reason, "owner_membership_protected");
  assert.equal(authorizeMembershipRoleChange({
    actor, membership: administrator, workspaceId: workspaceA, targetMembership: { ...target, role: "administrator" }, targetRole: "editor",
  }).reason, "administrator_cannot_change_peer");
  assert.equal(authorizeMembershipRoleChange({
    actor, membership: owner, workspaceId: workspaceA, targetMembership: { ...target, userId: actor.userId }, targetRole: "editor",
  }).reason, "self_role_change_denied");
  assert.equal(authorizeMembershipRoleChange({
    actor, membership: owner, workspaceId: workspaceA, targetMembership: { ...target, workspaceId: workspaceB }, targetRole: "editor",
  }).reason, "target_membership_workspace_mismatch");
});

test("membership revocation protects owners, peers and the acting user's own membership", () => {
  const owner = membership({ role: "owner" });
  const administrator = membership({ role: "administrator" });
  const target = { workspaceId: workspaceA, userId: "user-2", role: "investigator", status: "active" };
  assert.equal(authorizeMembershipRevocation({
    actor, membership: owner, workspaceId: workspaceA, targetMembership: target,
  }).allowed, true);
  assert.equal(authorizeMembershipRevocation({
    actor, membership: owner, workspaceId: workspaceA, targetMembership: { ...target, role: "owner" },
  }).reason, "owner_membership_protected");
  assert.equal(authorizeMembershipRevocation({
    actor, membership: administrator, workspaceId: workspaceA, targetMembership: { ...target, role: "administrator" },
  }).reason, "administrator_cannot_revoke_peer");
  assert.equal(authorizeMembershipRevocation({
    actor, membership: owner, workspaceId: workspaceA, targetMembership: { ...target, userId: actor.userId },
  }).reason, "self_revocation_denied");
});

test("editorial decisions are reserved for the reviewer role, not research or workspace administrators", () => {
  for (const role of ["owner", "administrator", "investigator", "editor", "reader"]) {
    assert.equal(authorizeWorkspaceAction({
      actor, membership: membership({ role }), workspaceId: workspaceA, action: "review.decide",
    }).allowed, false, role);
  }
  assert.equal(authorizeWorkspaceAction({
    actor, membership: membership({ role: "reviewer" }), workspaceId: workspaceA, action: "review.decide",
  }).allowed, true);
});
