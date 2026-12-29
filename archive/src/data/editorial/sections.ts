export const newsroomSections = [
  { id: "breaking", title: "Breaking News", slug: "breaking", description: "Verified developments as major stories unfold." },
  { id: "crime-watch", title: "Crime Watch", slug: "crime-watch", description: "Crime, justice, cybercrime, fraud and public safety." },
  { id: "politics", title: "Politics & Power", slug: "politics", description: "Government, elections, institutions and accountability." },
  { id: "world", title: "World", slug: "world", description: "International affairs, conflict, diplomacy and global change." },
  { id: "business", title: "Business & Economy", slug: "business", description: "Markets, companies, labour and economic life." },
  { id: "culture", title: "Culture & Celebrities", slug: "culture", description: "Entertainment, public figures, arts and cultural influence." },
  { id: "technology", title: "Technology", slug: "technology", description: "Platforms, science, digital life and emerging technology." },
  { id: "investigations", title: "Investigations", slug: "investigations", description: "Deep reporting grounded in traceable evidence." },
  { id: "opinion", title: "Opinion & Analysis", slug: "opinion", description: "Clearly labelled perspectives and expert analysis." },
] as const;

export type NewsroomSectionId = typeof newsroomSections[number]["id"];
export function getNewsroomSection(id: string) {
  return newsroomSections.find((section) => section.id === id);
}
