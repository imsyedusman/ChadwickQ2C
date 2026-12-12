import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { embeddingHash, embeddingText, planEmbeddingWork } from '@/lib/retrieval/embedding-content';
import { fuseRankings } from '@/lib/retrieval/fusion';
import { hybridSearch, type SemanticSource } from '@/lib/retrieval/hybrid';
import { specVerdict } from '@/lib/retrieval/spec-filter';
import { ollamaProvider, openAiProvider } from '@/lib/retrieval/providers';

const product = (id: string, description: string, partNumber = id) => ({ id, partNumber, description, brand: 'Synthetic', category: 'Switchboard', subcategory: 'Breakers' });
const wants = (over: Partial<{ currentRatingAmps: number; poles: string; breakingCapacityKa: number; productType: string | null; exactPartNumbers: string[] }> = {}) =>
  ({ exactPartNumbers: [], productType: null, currentRatingAmps: null, poles: null, breakingCapacityKa: null, ...over });
const source = (products: ReturnType<typeof product>[], over: Partial<SemanticSource<ReturnType<typeof product>>> = {}): SemanticSource<ReturnType<typeof product>> =>
  ({ available: async () => true, nearest: async () => products, ...over });

test('embedding text takes only descriptive fields, never price, cost, labour or notes', () => {
  const text = embeddingText({ ...product('A1', 'Compact breaker 250A'), unitPrice: 987.65, cost: 432.1, labourHours: 3, notes: 'net price 12' } as never);
  assert.match(text, /Compact breaker 250A/);
  assert.match(text, /Synthetic/);
  assert.doesNotMatch(text, /987|432|net price|labour/i);
});

test('the change hash moves with text, model and dimensions only', () => {
  const base = embeddingHash('t', 'm', 512);
  assert.equal(embeddingHash('t', 'm', 512), base);
  assert.equal(new Set([base, embeddingHash('u', 'm', 512), embeddingHash('t', 'n', 512), embeddingHash('t', 'm', 256)]).size, 4);
});

test('incremental planning embeds new and changed rows and removes orphans', () => {
  const rows = [product('same', 'one'), product('changed', 'two'), product('new', 'three')];
  const stored = new Map([['same', embeddingHash(embeddingText(rows[0]), 'm', 8)], ['changed', 'old-hash'], ['gone', 'x']]);
  const plan = planEmbeddingWork(rows, stored, 'm', 8);
  assert.deepEqual(plan.embed.map(entry => entry.id), ['changed', 'new']);
  assert.deepEqual(plan.remove, ['gone']);
  assert.equal(plan.unchanged, 1);
});

test('rank fusion rewards agreement and keeps pinned exact matches first', () => {
  assert.deepEqual(fuseRankings(['a', 'b', 'c'], ['c', 'd'], { limit: 3 }), ['c', 'a', 'b']);
  assert.equal(fuseRankings(['a', 'b'], ['b', 'c'], { pinned: ['x'], limit: 3 })[0], 'x');
});

test('a description that states another value conflicts, silence is unstated', () => {
  const intent = wants({ currentRatingAmps: 250, poles: '3P', breakingCapacityKa: 36 });
  assert.equal(specVerdict(product('1', 'MCCB 250A 3P 36kA'), intent), 'match');
  assert.equal(specVerdict(product('2', 'NSX250 3P 36kA'), intent), 'match');
  assert.equal(specVerdict(product('3', 'MCCB 160A 3P 36kA'), intent), 'conflict');
  assert.equal(specVerdict(product('4', 'MCCB 250A 4P 36kA'), intent), 'conflict');
  assert.equal(specVerdict(product('5', 'MCCB 250A 3P'), intent), 'unstated');
  assert.equal(specVerdict(product('6', 'RCD 30mA 2P'), wants({ productType: 'RCBO' })), 'conflict');
  assert.equal(specVerdict(product('7', 'MCB 160A'), wants({ currentRatingAmps: 250 }), { currentRatingAmps: [250] }), 'match', 'reviewed manufacturer values win');
});

test('without a semantic source the lexical results are returned untouched', async () => {
  const lexical = [product('a', 'MCCB 160A')];
  const outcome = await hybridSearch({ query: 'breaker', intent: wants({ currentRatingAmps: 250 }), lexical, limit: 5 });
  assert.equal(outcome.results, lexical);
  assert.equal(outcome.semantic, 'disabled');
});

test('an unavailable, failing or slow semantic source falls back to the lexical results', async () => {
  const lexical = [product('a', 'MCCB 250A')];
  const run = (semantic: SemanticSource<ReturnType<typeof product>>) => hybridSearch({ query: 'breaker', intent: wants(), lexical, limit: 5, semantic, timeoutMs: 20 });
  for (const [semantic, status] of [
    [source([], { available: async () => false }), 'unavailable'],
    [source([], { available: async () => { throw new Error('no schema'); } }), 'failed'],
    [source([], { nearest: async () => { throw new Error('provider down'); } }), 'failed'],
    [source([], { nearest: () => new Promise(() => {}) }), 'failed'],
    [source([]), 'unavailable'],
  ] as const) {
    const outcome = await run(semantic);
    assert.equal(outcome.results, lexical, status);
    assert.equal(outcome.semantic, status);
  }
});

test('an exact part number is answered without any embedding call', async () => {
  let calls = 0;
  const lexical = [product('a', 'Contactor', 'LC1D09M7'), product('b', 'Contactor', 'LC1D09P7')];
  const semantic = source([], { nearest: async () => { calls++; return []; } });
  const outcome = await hybridSearch({ query: 'LC1D09M7', intent: wants({ exactPartNumbers: ['LC1D09M7'] }), lexical, limit: 5, semantic });
  assert.deepEqual([calls, outcome.semantic, outcome.results[0].id], [0, 'skipped-exact', 'a']);
});

test('hybrid results drop conflicting rows and admit semantic rows only when every requested value is stated', async () => {
  const lexical = [product('wrong', 'MCCB 160A 3P'), product('right', 'MCCB 250A 3P')];
  const semantic = source([product('silent', 'Moulded case device'), product('near', 'Moulded case 400A 3P'), product('found', 'Moulded case device 250A 3P')]);
  const outcome = await hybridSearch({ query: 'moulded case 250A 3P', intent: wants({ currentRatingAmps: 250, poles: '3P' }), lexical, limit: 5, semantic });
  assert.equal(outcome.semantic, 'used');
  assert.deepEqual(outcome.results.map(row => row.id).sort(), ['found', 'right']);
});

test('providers request the configured model and size and report tokens', async () => {
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl = (payload: unknown) => (async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(payload), { status: 200 });
  }) as typeof fetch;
  const remote = openAiProvider({ apiKey: 'test', model: 'text-embedding-3-small', dimensions: 2, fetchImpl: fetchImpl({ data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }], usage: { total_tokens: 7 } }) });
  assert.deepEqual(await remote.embed(['a', 'b']), { vectors: [[1, 0], [0, 1]], tokens: 7 });
  const local = ollamaProvider({ model: 'local', dimensions: 2, fetchImpl: fetchImpl({ embeddings: [[3, 4]], prompt_eval_count: 4 }) });
  assert.deepEqual(await local.embed(['a']), { vectors: [[3, 4]], tokens: 4 });
  assert.equal(bodies[0].dimensions, 2);
  await assert.rejects(openAiProvider({ apiKey: 'test', model: 'm', dimensions: 3, fetchImpl: fetchImpl({ data: [{ index: 0, embedding: [1] }], usage: { total_tokens: 1 } }) }).embed(['a']), /dimensions/);
});

test('the retrieval module has no framework imports, so other services can reuse it', () => {
  const dir = __dirname + '/../../lib/retrieval';
  for (const file of readdirSync(dir)) assert.doesNotMatch(readFileSync(`${dir}/${file}`, 'utf8'), /from ['"](next|react)/, file);
});

test('residual-current wording in the query decides the device, whatever the parser called it', async () => {
  const lexical = [product('rcd', 'RCD 63A 4P 30mA'), product('rcbo', 'RCBO 63A 4P 30mA'), product('mcb', 'MCB 63A 4P 6kA')];
  const run = async (query: string, productType: string | null) => (await hybridSearch({ query, intent: wants({ currentRatingAmps: 63, poles: '4P', productType }), lexical, limit: 5, semantic: source(lexical) })).results.map(row => row.id);
  assert.deepEqual(await run('63A 4 pole RCD', 'RCBO'), ['rcd']);
  assert.deepEqual(await run('63A 4P earth leakage breaker with overload protection', null), ['rcbo']);
  assert.deepEqual(await run('63A 4P residual current breaker with overcurrent', null), ['rcbo']);
  assert.deepEqual(await run('63A 4P RCBO', 'RCBO'), ['rcbo']);
});

test('a part number written inside a sentence short-circuits even if the caller did not resolve it', async () => {
  let calls = 0;
  const lexical = [product('a', 'Contactor', 'LC1D09M7')];
  const outcome = await hybridSearch({ query: 'price for lc1d09m7, please', intent: wants(), lexical, limit: 5, semantic: source([], { nearest: async () => { calls++; return []; } }) });
  assert.deepEqual([calls, outcome.semantic], [0, 'skipped-exact']);
});
