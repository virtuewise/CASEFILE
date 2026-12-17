import demo001 from "./investigations/demo-001.json";

export const investigations = [demo001];

export type Investigation = (typeof investigations)[number];

export function getInvestigation(slug: string) {
  return investigations.find((item) => item.slug === slug);
}
