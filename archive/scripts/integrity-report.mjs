#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const asArray = (value) => Array.isArray(value) ? value : [];
const idOf = (value) => typeof value === "string" ? value : "";
const isExplicitlyUnsupported = (status) =>
  /not supported|unsupported|rejected|not verified|not documented/i.test(String(status ?? ""));
const isAffirmativelySupported = (status) =>
  /\b(supported|verified|documented|confirmed)\b/i.test(String(status ?? "")) &&
  !isExplicitlyUnsupported(status);

function domainOf(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

function addSignal(signals, code, severity, message, count = 1, references = []) {
  if (count > 0) signals.push({ code, severity, count, message, references: [...new Set(references)].sort() });
}

/**
 * Creates a deterministic, non-scoring integrity review of an investigation dossier.
 * This report measures record completeness and traceability, never truth or guilt.
 */
export function buildIntegrityReport(dossier) {
  if (!dossier || typeof dossier !== "object" || Array.isArray(dossier)) {
    throw new TypeError("An investigation dossier object is required");
  }

  const sources = asArray(dossier.sources);
  const evidence = asArray(dossier.evidence);
  const claims = asArray(dossier.claims);
  const events = asArray(dossier.events);
  const relationships = asArray(dossier.relationships);
  const limitations = asArray(dossier.limitations);
  const sourceIds = new Set(sources.map((item) => idOf(item?.id)).filter(Boolean));
  const evidenceIds = new Set(evidence.map((item) => idOf(item?.id)).filter(Boolean));
  const claimIds = new Set(claims.map((item) => idOf(item?.id)).filter(Boolean));
  const usedEvidence = new Set(claims.flatMap((claim) => asArray(claim?.supportingEvidence).map(idOf)));
  const usedSources = new Set([
    ...evidence.map((item) => idOf(item?.sourceId)),
    ...events.flatMap((event) => asArray(event?.sourceIds).map(idOf)),
  ]);
  const domains = sources.map((source) => domainOf(source?.url)).filter(Boolean);
  const domainCounts = new Map();
  for (const domain of domains) domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);

  const signals = [];
  const missingProvenance = sources.filter((source) => !String(source?.provenance ?? "").trim());
  const missingAccessDate = sources.filter((source) => !source?.accessedDate);
  const missingOriginDate = sources.filter((source) => !source?.originDate);
  const unresolvedEvidenceSource = evidence.filter((item) => !sourceIds.has(idOf(item?.sourceId)));
  const unreferencedEvidence = evidence.filter((item) => !usedEvidence.has(idOf(item?.id)));
  const claimsWithoutEvidence = claims.filter((claim) => asArray(claim?.supportingEvidence).length === 0);
  const unsupportedClaims = claimsWithoutEvidence.filter((claim) => !isExplicitlyUnsupported(claim?.status));
  const affirmativelySupportedWithoutEvidence = claims.filter((claim) =>
    isAffirmativelySupported(claim?.status) && asArray(claim?.supportingEvidence).length === 0
  );
  const eventsWithoutSources = events.filter((event) => asArray(event?.sourceIds).length === 0);
  const eventsWithoutPrecision = events.filter((event) => !String(event?.precision ?? "").trim());
  const orphanSources = sources.filter((source) => !usedSources.has(idOf(source?.id)));
  const missingLimitations = limitations.length === 0;
  const review = dossier.review ?? {};
  const publicationState = ["Approved", "Published"].includes(dossier.status);
  const missingApproval = publicationState &&
    (review.status !== "approved" || !review.reviewer || !review.reviewedAt);
  let largestDomainCount = 0;
  for (const count of domainCounts.values()) largestDomainCount = Math.max(largestDomainCount, count);
  const domainConcentration = domains.length >= 3 && largestDomainCount / domains.length >= 0.8;
  const unresolvedClaimEvidence = claims.flatMap((claim) =>
    asArray(claim?.supportingEvidence)
      .filter((evidenceId) => !evidenceIds.has(idOf(evidenceId)))
      .map((evidenceId) => ({ claimId: idOf(claim?.id), evidenceId: idOf(evidenceId) }))
  );
  const unresolvedEventSources = events.flatMap((event) =>
    asArray(event?.sourceIds)
      .filter((sourceId) => !sourceIds.has(idOf(sourceId)))
      .map((sourceId) => ({ eventId: idOf(event?.id), sourceId: idOf(sourceId) }))
  );
  const invalidRelationships = relationships.filter((link) => {
    const validPair =
      (sourceIds.has(idOf(link?.from)) && evidenceIds.has(idOf(link?.to)) && link?.type === "supports") ||
      (evidenceIds.has(idOf(link?.from)) && claimIds.has(idOf(link?.to)) && link?.type === "informs");
    return !validPair;
  });
  const relationshipKeys = new Set();
  const duplicateRelationships = relationships.filter((link) => {
    const key = [idOf(link?.from), String(link?.type ?? ""), idOf(link?.to)].join("|");
    if (relationshipKeys.has(key)) return true;
    relationshipKeys.add(key);
    return false;
  });

  addSignal(signals, "NO_SOURCE_REGISTER", "blocker", "No source register is present.", sources.length === 0);
  addSignal(signals, "NO_EVIDENCE_REGISTER", "blocker", "No evidence register is present.", evidence.length === 0);
  addSignal(signals, "NO_CLAIM_REGISTER", "warning", "No claim register is present.", claims.length === 0);
  addSignal(signals, "SOURCE_PROVENANCE_MISSING", "warning", "Sources are missing provenance descriptions.", missingProvenance.length,
    missingProvenance.map((item) => item.id));
  addSignal(signals, "SOURCE_ACCESS_DATE_MISSING", "warning", "Sources are missing retrieval/access dates.", missingAccessDate.length,
    missingAccessDate.map((item) => item.id));
  addSignal(signals, "SOURCE_ORIGIN_DATE_MISSING", "info", "Sources are missing original publication/creation dates.", missingOriginDate.length,
    missingOriginDate.map((item) => item.id));
  addSignal(signals, "EVIDENCE_SOURCE_UNRESOLVED", "blocker", "Evidence items do not resolve to a registered source.", unresolvedEvidenceSource.length,
    unresolvedEvidenceSource.map((item) => item.id));
  addSignal(signals, "CLAIM_EVIDENCE_UNRESOLVED", "blocker", "Claims reference evidence IDs that do not exist in the evidence register.", unresolvedClaimEvidence.length,
    unresolvedClaimEvidence.map((item) => item.claimId + " -> " + item.evidenceId));
  addSignal(signals, "EVENT_SOURCE_UNRESOLVED", "blocker", "Chronology events reference source IDs that do not exist in the source register.", unresolvedEventSources.length,
    unresolvedEventSources.map((item) => item.eventId + " -> " + item.sourceId));
  addSignal(signals, "EVIDENCE_NOT_LINKED_TO_CLAIM", "warning", "Evidence items are not referenced by any claim.", unreferencedEvidence.length,
    unreferencedEvidence.map((item) => item.id));
  addSignal(signals, "CLAIM_WITHOUT_SUPPORT", "warning", "Claims have no linked supporting evidence and need explicit editorial treatment.", unsupportedClaims.length,
    unsupportedClaims.map((item) => item.id));
  addSignal(signals, "SUPPORTED_CLAIM_WITHOUT_EVIDENCE", "blocker", "Claims labelled supported/verified/documented have no linked supporting evidence.", affirmativelySupportedWithoutEvidence.length,
    affirmativelySupportedWithoutEvidence.map((item) => item.id));
  addSignal(signals, "EVENT_WITHOUT_SOURCE", "warning", "Chronology events have no linked source.", eventsWithoutSources.length,
    eventsWithoutSources.map((item) => item.id));
  addSignal(signals, "EVENT_PRECISION_MISSING", "warning", "Chronology events do not disclose date precision.", eventsWithoutPrecision.length,
    eventsWithoutPrecision.map((item) => item.id));
  addSignal(signals, "SOURCE_NOT_USED", "info", "Registered sources are not linked to evidence or chronology.", orphanSources.length,
    orphanSources.map((item) => item.id));
  addSignal(signals, "LIMITATIONS_MISSING", "warning", "No investigation limitations are recorded.", missingLimitations ? 1 : 0);
  addSignal(signals, "SOURCE_DOMAIN_CONCENTRATION", "warning", "Most URL-backed sources resolve to one publisher domain; assess independence before relying on corroboration.", domainConcentration ? 1 : 0);
  addSignal(signals, "RELATIONSHIP_INVALID", "blocker", "Relationships contain unknown endpoints or violate the allowed source-supports-evidence / evidence-informs-claim direction.", invalidRelationships.length,
    invalidRelationships.map((item) => idOf(item?.from) + " -> " + idOf(item?.to)));
  addSignal(signals, "RELATIONSHIP_DUPLICATE", "warning", "Duplicate relationship edges are present.", duplicateRelationships.length,
    duplicateRelationships.map((item) => idOf(item?.from) + " -> " + idOf(item?.to)));
  addSignal(signals, "REVIEW_APPROVAL_INCOMPLETE", "blocker", "An Approved/Published dossier lacks a complete recorded human approval.", missingApproval ? 1 : 0);

  const linkedRelationshipCount = relationships.filter((link) =>
    (sourceIds.has(idOf(link?.from)) && evidenceIds.has(idOf(link?.to)) && link?.type === "supports") ||
    (evidenceIds.has(idOf(link?.from)) && claimIds.has(idOf(link?.to)) && link?.type === "informs")
  ).length;

  const signalOrder = { blocker: 0, warning: 1, info: 2 };
  signals.sort((a, b) => signalOrder[a.severity] - signalOrder[b.severity] || a.code.localeCompare(b.code));

  const blockers = signals.filter((signal) => signal.severity === "blocker").reduce((sum, signal) => sum + signal.count, 0);
  const warnings = signals.filter((signal) => signal.severity === "warning").reduce((sum, signal) => sum + signal.count, 0);
  const infos = signals.filter((signal) => signal.severity === "info").reduce((sum, signal) => sum + signal.count, 0);

  return {
    reportVersion: 1,
    assessmentType: "record-integrity-and-traceability",
    disclaimer: "This is a deterministic completeness and traceability review, not a truth score, credibility rating, legal opinion, or editorial approval.",
    dossier: {
      id: String(dossier.id ?? "unknown"),
      title: String(dossier.title ?? "Untitled investigation"),
      status: String(dossier.status ?? "Unknown"),
      version: String(dossier.version ?? "Unknown"),
    },
    counts: {
      sources: sources.length,
      urlBackedSources: domains.length,
      distinctSourceDomains: domainCounts.size,
      evidence: evidence.length,
      claims: claims.length,
      chronologyEvents: events.length,
      relationships: relationships.length,
      validTypedRelationships: linkedRelationshipCount,
      limitations: limitations.length,
    },
    coverage: {
      sourcesWithProvenance: sources.length - missingProvenance.length,
      sourcesWithAccessDate: sources.length - missingAccessDate.length,
      sourcesWithOriginDate: sources.length - missingOriginDate.length,
      evidenceWithRegisteredSource: evidence.length - unresolvedEvidenceSource.length,
      evidenceLinkedToClaim: evidence.length - unreferencedEvidence.length,
      claimsWithSupportingEvidence: claims.length - claimsWithoutEvidence.length,
      eventsWithSources: events.length - eventsWithoutSources.length,
      eventsWithDatePrecision: events.length - eventsWithoutPrecision.length,
    },
    review: {
      status: String(review.status ?? "not-recorded"),
      reviewerRecorded: Boolean(review.reviewer),
      reviewedAtRecorded: Boolean(review.reviewedAt),
      publicationApprovalComplete: publicationState ? !missingApproval : null,
    },
    signalSummary: { blockers, warnings, informational: infos, total: blockers + warnings + infos },
    signals,
  };
}

function markdown(report) {
  const lines = [
    "# Investigative integrity and traceability report",
    "",
    "**Dossier:** " + report.dossier.id + " — " + report.dossier.title,
    "**Status:** " + report.dossier.status + " · **Version:** " + report.dossier.version,
    "",
    "> " + report.disclaimer,
    "",
    "## Register coverage",
    "",
    "| Register | Records | Coverage / notes |",
    "| --- | ---: | --- |",
    "| Sources | " + report.counts.sources + " | " + report.coverage.sourcesWithProvenance + " with provenance; " + report.coverage.sourcesWithAccessDate + " with access dates |",
    "| Evidence | " + report.counts.evidence + " | " + report.coverage.evidenceWithRegisteredSource + " linked to registered sources; " + report.coverage.evidenceLinkedToClaim + " linked to claims |",
    "| Claims | " + report.counts.claims + " | " + report.coverage.claimsWithSupportingEvidence + " with supporting evidence |",
    "| Chronology | " + report.counts.chronologyEvents + " | " + report.coverage.eventsWithSources + " events with sources; " + report.coverage.eventsWithDatePrecision + " with date precision |",
    "| Relationships | " + report.counts.relationships + " | " + report.counts.validTypedRelationships + " valid typed links |",
    "",
    "## Review record",
    "",
    "- Review status: " + report.review.status,
    "- Reviewer recorded: " + (report.review.reviewerRecorded ? "yes" : "no"),
    "- Review date recorded: " + (report.review.reviewedAtRecorded ? "yes" : "no"),
    "- Approval record complete for current publication state: " + (report.review.publicationApprovalComplete ? "yes" : "no"),
    "",
    "## Findings",
    "",
    "- Blocker signals: " + report.signalSummary.blockers,
    "- Warning signals: " + report.signalSummary.warnings,
    "- Informational signals: " + report.signalSummary.informational,
    "",
  ];
  if (report.signals.length === 0) lines.push("No completeness or traceability signals were raised.");
  for (const signal of report.signals) {
    lines.push("### " + signal.severity.toUpperCase() + ": " + signal.code + " (" + signal.count + ")");
    lines.push("");
    lines.push(signal.message);
    if (signal.references.length) lines.push("", "References: " + signal.references.join(", "));
    lines.push("");
  }
  lines.push("## Interpretation", "", "Resolve structural blockers and assess warnings in context. A clean report does not establish that a claim is true, that sources are independent or authentic, or that publication is lawful or appropriate. Human editorial, legal, privacy, and safety review remains mandatory.", "");
  return lines.join("\n");
}

async function main(argv) {
  const file = argv.find((arg) => !arg.startsWith("--"));
  const formatArg = argv.find((arg) => arg.startsWith("--format="));
  const outputArg = argv.find((arg) => arg.startsWith("--out="));
  const format = formatArg?.slice("--format=".length) ?? "json";
  const output = outputArg?.slice("--out=".length);
  if (!file || !["json", "markdown"].includes(format)) {
    console.error("Usage: node scripts/integrity-report.mjs <file.json> [--format=json|markdown] [--out=report.ext]");
    process.exitCode = 2;
    return;
  }
  let dossier;
  try {
    dossier = JSON.parse(await readFile(resolve(file), "utf8"));
  } catch (error) {
    console.error("ERROR: Cannot read valid dossier JSON: " + error.message);
    process.exitCode = 2;
    return;
  }
  const report = buildIntegrityReport(dossier);
  const content = format === "markdown" ? markdown(report) : JSON.stringify(report, null, 2) + "\n";
  if (output) await writeFile(resolve(output), content, { encoding: "utf8", mode: 0o600 });
  else process.stdout.write(content);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main(process.argv.slice(2));
}
