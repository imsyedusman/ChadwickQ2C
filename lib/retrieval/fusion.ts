/** Reciprocal rank fusion. `pinned` ids (exact part numbers) always come first, in the order given. */
export function fuseRankings(
  lexical: readonly string[],
  semantic: readonly string[],
  options: { limit: number; pinned?: readonly string[]; k?: number }
): string[] {
  const k = options.k ?? 60;
  const score = new Map<string, number>();
  for (const list of [lexical, semantic]) list.forEach((id, rank) => score.set(id, (score.get(id) ?? 0) + 1 / (k + rank + 1)));
  const pinned = options.pinned ?? [];
  const rest = [...score.keys()].filter(id => !pinned.includes(id)).sort((a, b) => score.get(b)! - score.get(a)!);
  return [...pinned, ...rest].slice(0, options.limit);
}
