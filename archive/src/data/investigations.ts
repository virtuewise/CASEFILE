export type Investigation = {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  status: string;
  topic: string;
  published: string | null;
  updated: string;
  version: string;
  fictional: boolean;
  summary: string;
  finding: string;
  review?: { status?: string; reviewer?: string | null; reviewedAt?: string | null };
  [key: string]: any;
};

const records = Object.values(
  import.meta.glob("./investigations/*.json", { eager: true, import: "default" })
) as Investigation[];

// The public site is a release surface, not a research workspace.
// Drafts, approved-but-not-yet-published dossiers, and fictional examples
// remain in the repository but are never included in the generated archive.
export const investigations = records.filter(
  (item) =>
    item.status === "Published" &&
    item.fictional === false &&
    item.review?.status === "approved" &&
    typeof item.published === "string"
);

export function getInvestigation(slug: string) {
  return investigations.find((item) => item.slug === slug);
}
