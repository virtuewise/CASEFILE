/**
 * Tenant-scoped persistence boundary for the private intelligence inbox.
 *
 * The adapter is responsible for database transactions, workspace predicates,
 * row-level security, encryption at rest, and atomic revision checks. This
 * module is defence in depth, not a database or authentication provider.
 */
import { authorizeWorkspaceAction } from "../security/authorization.mjs";
import { isTrustedWorkspaceContext } from "../security/request-context.mjs";
import { validateIntelligenceSnapshot } from "./snapshot.mjs";
import { validateSourceHealthHistory } from "./source-health.mjs";
import {
  decideIntelligenceReview,
  validateIntelligenceReviewQueue,
} from "./review.mjs";

const clone = (value) => structuredClone(value);

function failure(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requireId(value, field) {
  if (typeof value !== "string" || !value.trim() || value.length > 256) {
    throw failure("INVALID_INPUT", `${field} must be a non-empty string of at most 256 characters`);
  }
}

function resolveScope(context, investigationId, action) {
  if (!isTrustedWorkspaceContext(context)) {
    throw failure("INVALID_REQUEST_CONTEXT", "A trusted workspace request context is required");
  }
  requireId(investigationId, "investigationId");
  const decision = authorizeWorkspaceAction({
    actor: { authenticated: true, userId: context.actorId },
    membership: {
      userId: context.actorId,
      workspaceId: context.workspaceId,
      role: context.role,
      status: "active",
    },
    workspaceId: context.workspaceId,
    action,
  });
  if (!decision.allowed) throw failure("FORBIDDEN", "Workspace role cannot perform this intelligence action");
  return { workspaceId: context.workspaceId, investigationId, actorId: context.actorId };
}

function validateStoredState(state, scope) {
  if (!state || state.workspaceId !== scope.workspaceId
    || state.investigationId !== scope.investigationId
    || !Number.isSafeInteger(state.revision) || state.revision < 1) {
    throw failure("INVALID_ADAPTER_RESPONSE", "Intelligence adapter returned an invalid revision");
  }
  validateIntelligenceSnapshot(state.snapshot);
  validateIntelligenceReviewQueue(state.reviewQueue);
  if (state.reviewQueue.generatedAt !== state.snapshot.generatedAt
    || state.reviewQueue.entries.length !== state.snapshot.items.length) {
    throw failure("INVALID_ADAPTER_RESPONSE", "Stored review queue does not match its snapshot");
  }
  const snapshotItems = new Map(state.snapshot.items.map((item) => [item.id, item]));
  for (const entry of state.reviewQueue.entries) {
    const source = snapshotItems.get(entry.itemId);
    if (!source || JSON.stringify(source) !== JSON.stringify(entry.item)) {
      throw failure("INVALID_ADAPTER_RESPONSE", "Stored review item does not match its source snapshot");
    }
  }
  if (state.sourceHealthHistory !== null && state.sourceHealthHistory !== undefined) {
    try {
      validateSourceHealthHistory(state.sourceHealthHistory);
    } catch {
      throw failure("INVALID_ADAPTER_RESPONSE", "Stored source health history is invalid");
    }
  }
  return state;
}

/**
 * Adapter contract:
 * - load({ workspaceId, investigationId })
 * - saveReviewDecision({ workspaceId, investigationId, expectedRevision,
 *     reviewQueue, auditEvent, updatedBy })
 *
 * saveReviewDecision MUST atomically compare-and-swap the revision, persist
 * the queue, and append the audit event in one database transaction. It must
 * never accept a client-provided workspace or actor identity.
 */
export function createIntelligenceRepository({ adapter } = {}) {
  if (!adapter || typeof adapter.load !== "function"
    || typeof adapter.saveReviewDecision !== "function") {
    throw new TypeError("Intelligence adapter must implement load and saveReviewDecision");
  }

  return Object.freeze({
    async load({ context, investigationId } = {}) {
      const scope = resolveScope(context, investigationId, "review.read");
      const state = await adapter.load({
        workspaceId: scope.workspaceId,
        investigationId: scope.investigationId,
      });
      if (state === null) return null;
      validateStoredState(state, scope);
      return clone(state);
    },

    async decide({ context, investigationId, expectedRevision, itemId, decision, rationale, duplicateOf, decidedAt } = {}) {
      const scope = resolveScope(context, investigationId, "review.decide");
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
        throw failure("INVALID_REVISION", "expectedRevision must be a positive safe integer");
      }
      const current = await adapter.load({
        workspaceId: scope.workspaceId,
        investigationId: scope.investigationId,
      });
      if (current === null) throw failure("RESOURCE_NOT_FOUND", "Intelligence inbox was not found");
      validateStoredState(current, scope);
      if (current.revision !== expectedRevision) {
        throw failure("REVISION_CONFLICT", "Intelligence inbox changed; reload before deciding");
      }
      const reviewQueue = decideIntelligenceReview(current.reviewQueue, {
        itemId,
        analystId: scope.actorId,
        decision,
        rationale,
        decidedAt,
        ...(duplicateOf === undefined ? {} : { duplicateOf }),
      });
      validateIntelligenceReviewQueue(reviewQueue);
      const auditEvent = {
        eventType: "intelligence.review.decided",
        workspaceId: scope.workspaceId,
        investigationId: scope.investigationId,
        actorId: scope.actorId,
        targetId: itemId,
        occurredAt: decidedAt,
        details: {
          decision,
          rationale: rationale.trim(),
          ...(duplicateOf === undefined ? {} : { duplicateOf }),
        },
      };
      const saved = await adapter.saveReviewDecision({
        workspaceId: scope.workspaceId,
        investigationId: scope.investigationId,
        expectedRevision,
        reviewQueue: clone(reviewQueue),
        auditEvent: clone(auditEvent),
        updatedBy: scope.actorId,
      });
      if (!saved || saved.workspaceId !== scope.workspaceId
        || saved.investigationId !== scope.investigationId
        || saved.revision !== expectedRevision + 1) {
        throw failure("INVALID_ADAPTER_RESPONSE", "Intelligence adapter returned an invalid committed state");
      }
      validateStoredState(saved, scope);
      if (JSON.stringify(saved.reviewQueue) !== JSON.stringify(reviewQueue)) {
        throw failure("INVALID_ADAPTER_RESPONSE", "Intelligence adapter changed the committed review queue");
      }
      return clone(saved);
    },
  });
}
