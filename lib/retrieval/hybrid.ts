import { fuseRankings } from './fusion';
import { requestedDevice, specVerdict, type RequestedSpecs, type ReviewedValues, type SpecCandidate } from './spec-filter';

export type HybridCandidate = SpecCandidate & { id: string; evidence?: { mapped?: ReviewedValues }; matchStatus?: 'confirmed' | 'review' };

export interface SemanticSource<T extends HybridCandidate> {
  /** Extension, schema, stored vectors for this model, and provider configuration are all present. */
  available(): Promise<boolean>;
  /** Nearest products to the query, closest first. */
  nearest(query: string, limit: number, signal: AbortSignal): Promise<T[]>;
}

export type SemanticStatus = 'used' | 'disabled' | 'unavailable' | 'failed' | 'skipped-exact';

/**
 * Adds semantic recall to an existing lexical ranking. Whenever semantic search cannot contribute, the lexical array
 * is returned as is. Exact part numbers stay first and never cause an embedding call.
 */
export async function hybridSearch<T extends HybridCandidate, S extends HybridCandidate = T>(params: {
  query: string;
  intent: RequestedSpecs & { exactPartNumbers: string[] };
  lexical: T[];
  limit: number;
  /** May return plainer rows than the lexical ranking, for example without scores or evidence. */
  semantic?: SemanticSource<S>;
  timeoutMs?: number;
}): Promise<{ results: (T | S)[]; semantic: SemanticStatus }> {
  const { query, intent, lexical, limit, semantic, timeoutMs = 1500 } = params;
  const unchanged = (status: SemanticStatus) => ({ results: lexical, semantic: status });
  if (!semantic) return unchanged('disabled');

  // Part numbers count whether the caller resolved them or they are simply written in the query.
  const written = query.split(/[\s,;]+/).map(token => token.replace(/^[("']+|[)"'.:?]+$/g, '')).filter(token => /\d/.test(token) && /[a-z]/i.test(token));
  const exact = new Set([...intent.exactPartNumbers, ...written].map(reference => reference.toUpperCase()));
  const isExact = (item: HybridCandidate) => exact.has((item.partNumber ?? '').toUpperCase());
  if (lexical.some(isExact)) return unchanged('skipped-exact');

  const abort = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let near: S[];
  try {
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { abort.abort(); reject(new Error('Semantic search timed out')); }, timeoutMs);
    });
    near = await Promise.race([
      (async () => (await semantic.available()) ? semantic.nearest(query, limit * 4, abort.signal) : [])(),
      expired,
    ]);
  } catch {
    return unchanged('failed');
  } finally {
    clearTimeout(timer);
  }
  if (!near.length) return unchanged('unavailable');

  const requested = { ...intent, productType: requestedDevice(query, intent.productType) };
  const verdict = (item: HybridCandidate) => specVerdict(item, requested, item.evidence?.mapped);
  // A lexical row may stay silent about a value; a row found only by similarity has to state every requested one.
  const kept = lexical.filter(item => verdict(item) !== 'conflict');
  const admitted = near.filter(item => verdict(item) === 'match');
  // A row found both ways keeps its richer lexical form.
  const byId = new Map<string, T | S>([...admitted, ...kept].map(item => [item.id, item]));
  const fused = fuseRankings(kept.map(item => item.id), admitted.map(item => item.id), { limit: kept.length + admitted.length });
  // Products that settle every requirement come before those silent about one or awaiting review, whatever their similarity.
  const unsettled = (item: HybridCandidate) => Number(verdict(item) !== 'match' || item.matchStatus === 'review');
  const results = fused.map(id => byId.get(id)!).sort((a, b) => unsettled(a) - unsettled(b));
  return { results: results.slice(0, limit), semantic: 'used' };
}
