import type { EditorialStory } from "./types";

/**
 * Public newsroom story snapshots.
 *
 * Keep this collection empty until a story has a verified author profile,
 * completed editorial approval and an explicit published status. Never place
 * private source notes or unpublished reporting in this public module.
 */
// Files in generated/ are written only by the authenticated publication worker after
// the private editorial approval gate and outbox hand-off have completed.
const generatedStories = import.meta.glob<{ default: EditorialStory }>("./generated/*.json", { eager: true });
export const editorialStories: EditorialStory[] = Object.values(generatedStories).map((module) => module.default);

export function isPublicEditorialStory(story: EditorialStory): boolean {
  return story.status === "published" && story.editorial.approvalState === "approved";
}

export function getPublicEditorialStories(): EditorialStory[] {
  return editorialStories
    .filter(isPublicEditorialStory)
    .sort((left, right) => {
      const leftDate = Date.parse(left.publishedAt ?? left.updatedAt);
      const rightDate = Date.parse(right.publishedAt ?? right.updatedAt);
      return rightDate - leftDate;
    });
}

export function getPublicEditorialStory(slug: string): EditorialStory | undefined {
  return getPublicEditorialStories().find((story) => story.slug === slug);
}
