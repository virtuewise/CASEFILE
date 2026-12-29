/**
 * CASEFILE workspace authorization policy.
 *
 * This module is deliberately dependency-free and fail-closed. It is a policy
 * primitive for trusted server code, not an authentication mechanism.
 * Callers MUST derive actor identity from a verified server session and load
 * membership from the database with a workspace-scoped query on every request.
 * Never pass browser-supplied roles or membership objects as trusted inputs.
 */

export const WORKSPACE_ROLES = Object.freeze([
  "owner",
  "administrator",
  "investigator",
  "editor",
  "reviewer",
  "reader",
]);

export const WORKSPACE_ACTIONS = Object.freeze([
  "workspace.read",
  "workspace.update",
  "workspace.delete",
  "membership.read",
  "membership.invite",
  "membership.role.change",
  "membership.revoke",
  "investigation.read",
  "investigation.create",
  "investigation.update",
  "investigation.delete",
  "source.read",
  "source.create",
  "source.update",
  "claim.read",
  "claim.create",
  "claim.update",
  "evidence.read",
  "evidence.create",
  "evidence.integrity.verify",
  "chronology.read",
  "chronology.update",
  "entity.read",
  "entity.update",
  "task.read",
  "task.create",
  "task.update",
  "review.read",
  "review.submit",
  "review.decide",
  "intelligence.ingest",
  "publication.request",
  "publication.release",
  "audit.read",
  "export.create",
]);

const readActions = [
  "workspace.read",
  "investigation.read",
  "source.read",
  "claim.read",
  "evidence.read",
  "chronology.read",
  "entity.read",
  "task.read",
  "review.read",
];

const permissions = Object.freeze({
  owner: new Set(WORKSPACE_ACTIONS.filter((action) => action !== "review.decide")),
  administrator: new Set(WORKSPACE_ACTIONS.filter((action) => ![
    "workspace.delete",
    "publication.release",
    "review.decide",
  ].includes(action))),
  investigator: new Set([
    ...readActions,
    "investigation.create",
    "investigation.update",
    "publication.request",
    "source.create",
    "source.update",
    "claim.create",
    "claim.update",
    "evidence.create",
    "evidence.integrity.verify",
    "chronology.update",
    "entity.update",
    "task.create",
    "task.update",
    "export.create",
  ]),
  editor: new Set([
    ...readActions,
    "investigation.update",
    "source.create",
    "source.update",
    "claim.create",
    "claim.update",
    "evidence.create",
    "evidence.integrity.verify",
    "chronology.update",
    "entity.update",
    "task.create",
    "task.update",
    "review.submit",
    "publication.request",
    "publication.release",
    "export.create",
  ]),
  reviewer: new Set([
    ...readActions,
    "review.decide",
    "intelligence.ingest",
    "audit.read",
  ]),
  reader: new Set(readActions),
});

const deny = (reason) => Object.freeze({ allowed: false, reason });
const allow = () => Object.freeze({ allowed: true, reason: "permitted" });

/**
 * Evaluate one action against a verified actor and a database-loaded
 * membership. This function does not fetch or authenticate either object.
 */
export function authorizeWorkspaceAction({
  actor,
  membership,
  workspaceId,
  action,
} = {}) {
  if (!actor || actor.authenticated !== true || typeof actor.userId !== "string" || !actor.userId.trim()) {
    return deny("unauthenticated");
  }

  if (typeof workspaceId !== "string" || !workspaceId.trim()) {
    return deny("invalid_workspace");
  }

  if (!WORKSPACE_ACTIONS.includes(action)) {
    return deny("unknown_action");
  }

  if (!membership || membership.status !== "active") {
    return deny("inactive_membership");
  }

  if (membership.workspaceId !== workspaceId) {
    return deny("workspace_mismatch");
  }

  if (membership.userId !== actor.userId) {
    return deny("member_mismatch");
  }

  if (!WORKSPACE_ROLES.includes(membership.role)) {
    return deny("unknown_role");
  }

  return permissions[membership.role].has(action)
    ? allow()
    : deny("insufficient_role");
}

/**
 * Invitations cannot grant ownership. Ownership transfer must be a separate,
 * explicit server workflow with its own confirmation and audit event.
 */
export function authorizeRoleAssignment({
  actor,
  membership,
  workspaceId,
  targetRole,
} = {}) {
  const decision = authorizeWorkspaceAction({
    actor,
    membership,
    workspaceId,
    action: "membership.invite",
  });

  if (!decision.allowed) return decision;
  if (!WORKSPACE_ROLES.includes(targetRole) || targetRole === "owner") {
    return deny("invalid_target_role");
  }

  if (membership.role === "owner") return allow();
  if (membership.role === "administrator" && targetRole !== "administrator") return allow();
  return deny("role_assignment_not_permitted");
}

/**
 * Role changes require context about the target membership. Do not replace
 * this check with a generic membership.role.change permission check.
 */
export function authorizeMembershipRoleChange({
  actor,
  membership,
  workspaceId,
  targetMembership,
  targetRole,
} = {}) {
  const decision = authorizeWorkspaceAction({
    actor, membership, workspaceId, action: "membership.role.change",
  });
  if (!decision.allowed) return decision;
  if (!targetMembership || targetMembership.workspaceId !== workspaceId) {
    return deny("target_membership_workspace_mismatch");
  }
  if (!WORKSPACE_ROLES.includes(targetRole) || targetRole === "owner") {
    return deny("invalid_target_role");
  }
  if (targetMembership.role === "owner") return deny("owner_membership_protected");
  if (membership.role === "administrator" && targetMembership.role === "administrator") {
    return deny("administrator_cannot_change_peer");
  }
  if (targetMembership.userId === actor.userId) return deny("self_role_change_denied");
  return allow();
}

/**
 * Membership revocation is contextual: administrators cannot revoke an owner
 * or another administrator, and users cannot revoke their own membership.
 */
export function authorizeMembershipRevocation({
  actor,
  membership,
  workspaceId,
  targetMembership,
} = {}) {
  const decision = authorizeWorkspaceAction({
    actor, membership, workspaceId, action: "membership.revoke",
  });
  if (!decision.allowed) return decision;
  if (!targetMembership || targetMembership.workspaceId !== workspaceId) {
    return deny("target_membership_workspace_mismatch");
  }
  if (targetMembership.role === "owner") return deny("owner_membership_protected");
  if (membership.role === "administrator" && targetMembership.role === "administrator") {
    return deny("administrator_cannot_revoke_peer");
  }
  if (targetMembership.userId === actor.userId) return deny("self_revocation_denied");
  return allow();
}

/**
 * Prevent an object fetched by identifier from crossing the active workspace
 * boundary. The database query must still include workspaceId in its predicate.
 */
export function authorizeResourceWorkspace({ workspaceId, resource } = {}) {
  if (typeof workspaceId !== "string" || !workspaceId.trim()) {
    return deny("invalid_workspace");
  }
  if (!resource || typeof resource.workspaceId !== "string") {
    return deny("resource_workspace_missing");
  }
  return resource.workspaceId === workspaceId
    ? allow()
    : deny("workspace_mismatch");
}

/**
 * Audit events are append-only. The application API intentionally exposes no
 * update/delete permission for audit records.
 */
export function isAppendOnlyAuditAction(action) {
  return action === "audit.append" || action === "audit.read";
}
