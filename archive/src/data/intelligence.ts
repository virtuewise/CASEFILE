import status from "./intelligence-status.json";
import { isPublishableIntelligenceBriefing } from "./intelligence-policy.mjs";

export type IntelligenceBriefing = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  status: "Published";
  fictional: false;
  assessment: "reported" | "documented";
  publisher: string;
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  sourcePublishedAt: string;
  collectedAt: string;
  tags: string[];
  review: { status: "approved"; reviewer: string; reviewedAt: string };
  publication: { status: "published"; approvedBy: string; publishedAt: string };
};

const records = Object.values(
  import.meta.glob("./intelligence/*.json", { eager: true, import: "default" })
) as IntelligenceBriefing[];

// Only fully reviewed and explicitly released briefings enter the public archive.
export const intelligenceBriefings = records.filter(isPublishableIntelligenceBriefing);
export const intelligenceStatus = status;

export function getIntelligenceBriefing(slug: string) {
  return intelligenceBriefings.find((item) => item.slug === slug);
}
