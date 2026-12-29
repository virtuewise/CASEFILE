import type { AuthorProfile } from "./types";

/**
 * Public author profiles only. Do not add private contact details, source
 * identities, unpublished leads or internal review information here.
 */
export const editorialAuthors: AuthorProfile[] = [];

export function getPublicAuthor(slug: string): AuthorProfile | undefined {
  return editorialAuthors.find((author) => author.slug === slug);
}
