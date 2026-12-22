import { createHash } from "node:crypto";
import { validateIntelligenceReviewQueue } from "./review.mjs";

function requiredText(value, field, max = 4_000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(`Invalid dossier handoff field: ${field}`);
  }
  return value.trim();
}

function httpsUrl(value, field) {
  let url;
  try { url = new URL(requiredText(value, field, 4_096)); }
  catch { throw new TypeError(`Invalid HTTPS URL: ${field}`); }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new TypeError(`Unsafe HTTPS URL: ${field}`);
  }
  return url.href;
}

function stableId(sourceId, itemId) {
  const digest = createHash("sha256").update(itemId).digest("hex").slice(0, 10).toUpperCase();
  const prefix = sourceId.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24).replace(/-$/, "") || "SOURCE";
  return `INTEL-${prefix}-${digest}`;
}

function dateOnly(value) { return new Date(value).toISOString().slice(0, 10); }
function safeSlug(value) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64).replace(/-$/, "") || "public-intelligence-lead";
}

/**
 * Compile analyst-accepted public-source leads into unpublished archive dossier
 * drafts. Acceptance means "retain as a lead", never factual verification.
 */
export function compileAcceptedIntelligenceDossiers(queue) {
  validateIntelligenceReviewQueue(queue);
  const dossiers = [];
  for (const entry of queue.entries) {
    if (entry.status !== "accepted") continue;
    const proposal = entry.leadProposal;
    const item = entry.item;
    const decision = entry.decisions[0];
    const dossierId = stableId(item.sourceId, item.id);
    const sourceId = `${dossierId}-SRC-001`;
    const evidenceId = `${dossierId}-EV-001`;
    const claimId = `${dossierId}-CLM-001`;
    const eventId = `${dossierId}-EVT-001`;
    const publishedAt = item.publishedAt ? dateOnly(item.publishedAt) : null;
    const collectedAt = dateOnly(item.collectedAt);
    const updated = dateOnly(decision.decidedAt);
    const sourceUrl = httpsUrl(item.url, "item.url");
    const feedUrl = httpsUrl(item.provenance.feedUrl, "item.provenance.feedUrl");
    const publisher = requiredText(item.provenance.publisher, "publisher", 500);
    const title = requiredText(item.title, "title", 1_200);
    const reportSummary = typeof item.summary === "string" ? item.summary.trim().slice(0, 2_000) : "";
    const reportDescription = reportSummary || `Public source item titled "${title}". The original publisher page remains the primary record.`;

    dossiers.push({
      id: dossierId,
      slug: safeSlug(`${dossierId}-${title}`),
      title: `Public intelligence lead: ${title}`,
      subtitle: `Unverified public-source intake from ${publisher}`,
      status: "Researching",
      topic: item.tags[0] ?? "Cyber intelligence",
      published: null,
      updated,
      version: "0.1-draft",
      fictional: false,
      summary: `CASEFILE retained a public report published by ${publisher}. This dossier records the existence and provenance of that report; it does not establish that the reported activity occurred as described.`,
      finding: `The available record establishes only that ${publisher} published the referenced item. The underlying activity, attribution, affected parties, and any alleged criminal conduct remain unverified and require independent corroboration.`,
      scope: ["One public source item and its publisher metadata", "A provenance-preserving intake record", "A preliminary lead for further human investigation"],
      exclusions: ["A finding that a crime occurred", "Attribution to a person, group, organization, or infrastructure operator", "A conclusion about intent, responsibility, or legal liability"],
      limitations: [
        "The source report has not been independently corroborated by this intake step.",
        "Keyword matches and publisher statements are not proof of criminal activity.",
        "The source may be incomplete, inaccurate, corrected, withdrawn, or unavailable later.",
        "No private accounts, restricted systems, or non-public sources were accessed."
      ],
      sources: [{
        id: sourceId, title, type: "Public reporting", originDate: publishedAt, accessedDate: collectedAt,
        provenance: `Publisher: ${publisher}. Collected from public feed: ${feedUrl}. Original item: ${sourceUrl}`,
        limitations: "Publisher reporting is preserved as a lead, not as independent verification.", url: sourceUrl
      }],
      evidence: [{
        id: evidenceId, sourceId, description: reportDescription,
        supports: "The existence and wording of this publisher's public report only; not the truth of the underlying allegation.",
        status: "Reported", confidence: "Not assessed",
        notes: "Automatically assembled from public metadata. Human corroboration is required before any substantive claim is treated as supported."
      }],
      claims: [{
        id: claimId, text: `${publisher} published a public report titled "${title}".`,
        type: "Source-publication claim", supportingEvidence: [evidenceId], contradictingEvidence: [],
        limitingEvidence: "This source item alone does not establish the underlying event, alleged conduct, actor identity, or attribution.",
        status: "Unverified",
        publicationWording: `${publisher} reported "${title}". CASEFILE has not independently verified the underlying claims.`
      }],
      events: [{
        id: eventId, date: publishedAt ?? collectedAt,
        precision: "Calendar day; report publication date when supplied, otherwise collection date",
        label: publishedAt ? "Publisher report published" : "CASEFILE collected public source item",
        sourceIds: [sourceId], status: "Reported",
        notes: publishedAt
          ? "This is the publication date of the source report, not a verified date of the alleged activity."
          : "Collection timestamp only; the underlying activity date is unknown."
      }],
      relationships: [
        { from: sourceId, to: evidenceId, type: "supports" },
        { from: evidenceId, to: claimId, type: "informs" },
        { from: sourceId, to: eventId, type: "documents" }
      ],
      history: [{ version: "0.1-draft", date: updated, type: "Automated intake draft", detail: "Compiled from an analyst-accepted public-source lead. Not approved for publication." }],
      corrections: [],
      downloads: [],
      review: {
        status: "in-review", reviewer: proposal.reviewedBy, reviewedAt: proposal.reviewedAt,
        notes: "Accepted as a research lead only. This is not factual verification, corroboration, editorial approval, or publication authorization."
      },
      intake: {
        kind: "public-intelligence-lead", sourceItemId: item.id, sourceId: item.sourceId,
        collectedAt: item.collectedAt, originalAssessment: item.assessment,
        leadDecision: decision.decision, leadRationale: decision.rationale,
        leadReviewedBy: decision.analystId, leadReviewedAt: decision.decidedAt, tags: [...item.tags]
      }
    });
  }
  return dossiers;
}
