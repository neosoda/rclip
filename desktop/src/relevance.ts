export type SearchKind = "text" | "image" | "combined";
export function defaultThreshold(kind: SearchKind): number | null {
  // Heuristics only. Text/image score distributions differ; combined queries are not normalized.
  return kind === "text" ? 0.25 : kind === "image" ? 0.50 : null;
}
export function filterMatches<T extends { score: number }>(candidates: T[], threshold: number | null): T[] {
  return candidates.filter(m => Number.isFinite(m.score) && (threshold === null || m.score >= threshold));
}
