/** Shared horizontal workspace scroll calculations. No DOM mutation. */
export type HorizontalMetrics = { maximum: number; position: number; thumbPercent: number };
export function getHorizontalMetrics(scrollWidth: number, clientWidth: number, scrollLeft: number, rtl = false): HorizontalMetrics {
  const maximum = Math.max(0, Math.round(scrollWidth - clientWidth));
  const position = Math.min(maximum, Math.max(0, Math.round(rtl ? -scrollLeft : scrollLeft)));
  return { maximum, position, thumbPercent: scrollWidth > 0 ? Math.min(100, Math.max(0, clientWidth / scrollWidth * 100)) : 100 };
}
export type VisibleHorizontalArea<T> = { target: T; pixels: number; kind: "table" | "page" | "other"; maximum: number };
/** A user-selected target stays selected while visible; otherwise prefer the largest visible table, then the page. */
export function chooseHorizontalArea<T>(areas: VisibleHorizontalArea<T>[], preferred: T | null): T | null {
  const visible = areas.filter(area => area.maximum > 1 && area.pixels > 1);
  if (preferred !== null && visible.some(area => area.target === preferred)) return preferred;
  const rank = { table: 2, page: 1, other: 0 };
  return [...visible].sort((a, b) => rank[b.kind] - rank[a.kind] || b.pixels - a.pixels || b.maximum - a.maximum)[0]?.target ?? null;
}
