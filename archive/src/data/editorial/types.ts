/** Shared editorial domain types. Public story content must never contain confidential source notes. */
export type StoryStatus =
  | "draft" | "reporting" | "fact-check" | "editorial-review" | "approved"
  | "scheduled" | "published" | "updated" | "corrected" | "retracted" | "archived";
export type StoryFormat = "news" | "analysis" | "investigation" | "opinion" | "interview" | "explainer" | "live";
export type ApprovalState = "not-submitted" | "in-review" | "approved" | "rejected" | "withdrawn";

export interface AuthorProfile {
  id: string;
  slug: string;
  name: string;
  role: string;
  biography: string;
  region?: string;
  expertise: string[];
  avatar?: { url: string; alt: string; credit: string };
  publicEmail?: string;
  socialLinks?: Array<{ label: string; url: string }>;
}
export interface StoryBlock {
  type: "paragraph" | "heading" | "quote" | "image" | "video" | "list" | "embed";
  text?: string;
  level?: 2 | 3 | 4;
  credit?: string;
  alt?: string;
  url?: string;
  items?: string[];
}
export interface LiveUpdate {
  id: string;
  at: string;
  text: string;
  editor: string;
  label?: "update" | "correction" | "context";
}
export interface EditorialStory {
  id: string;
  slug: string;
  headline: string;
  dek: string;
  section: string;
  format: StoryFormat;
  status: StoryStatus;
  authors: string[];
  body: StoryBlock[];
  topics?: string[];
  location?: { countryCode: string; country: string; region?: string; city?: string };
  heroImage?: { url: string; alt: string; credit: string; caption?: string };
  publishedAt?: string | null;
  scheduledAt?: string | null;
  createdAt: string;
  updatedAt: string;
  relatedStoryIds?: string[];
  liveUpdates?: LiveUpdate[];
  corrections?: Array<{ at: string; description: string; approvedBy: string }>;
  editorial: {
    reviewRequired: boolean;
    approvalState: ApprovalState;
    reviewerIds?: string[];
    approvedAt?: string | null;
    approvalNote?: string;
  };
}
