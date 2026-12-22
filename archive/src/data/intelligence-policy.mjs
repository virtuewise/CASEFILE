export function intelligenceBriefingIssues(item, name = "briefing") {
  const issues = [];
  if (!item || typeof item !== "object" || Array.isArray(item)) return [name + ": record must be an object"];
  if (!item.id || !item.slug || !item.title || !item.summary) issues.push(name + ": id, slug, title and summary are required");
  if (item.status !== "Published") issues.push(name + ": status must be Published");
  if (item.fictional !== false) issues.push(name + ": fictional must be explicitly false");
  if (item.assessment !== "reported" && item.assessment !== "documented") issues.push(name + ": assessment must be reported or documented");
  if (!item.publisher || !item.sourceId || !item.sourceName) issues.push(name + ": source identity and publisher are required");
  if (!item.sourceUrl || !/^https:\/\//i.test(item.sourceUrl)) issues.push(name + ": sourceUrl must use HTTPS");
  if (!item.sourcePublishedAt || Number.isNaN(Date.parse(item.sourcePublishedAt))) issues.push(name + ": sourcePublishedAt must be a valid date");
  if (!item.collectedAt || Number.isNaN(Date.parse(item.collectedAt))) issues.push(name + ": collectedAt must be a valid date");
  if (item.review?.status !== "approved") issues.push(name + ": review.status must be approved");
  if (!item.review?.reviewer || !item.review?.reviewedAt || Number.isNaN(Date.parse(item.review?.reviewedAt))) issues.push(name + ": reviewer and reviewedAt are required");
  if (item.publication?.status !== "published") issues.push(name + ": publication.status must be published");
  if (!item.publication?.approvedBy || !item.publication?.publishedAt || Number.isNaN(Date.parse(item.publication?.publishedAt))) issues.push(name + ": publication approval metadata is required");
  if (!Array.isArray(item.tags)) issues.push(name + ": tags must be an array");
  return issues;
}

export function isPublishableIntelligenceBriefing(item) {
  return intelligenceBriefingIssues(item).length === 0;
}
