/**
 * Synthetic retrieval benchmark. Disposable database only. Makes no network or AI calls.
 *   node scripts/run-integration.js --script=scripts/benchmark-retrieval.ts
 * Accuracy figures describe this generated catalogue and its labels, not production data. Token figures are estimates
 * (characters / 4) of the prompt that would be sent, because no live model is called.
 */
import { performance } from 'node:perf_hooks';
import { PrismaClient } from '@prisma/client';
import {
  extractReferenceCandidates, isReferenceOnlyQuery, promptLine,
} from '../lib/technical-evidence';
import type { ReviewedAttribute } from '../lib/technical-attribute-registry';
import { findKnownReferences, isPureSkuQuery, parseCatalogQueryDeterministically, retrieveCatalogProductsFromDb, type CatalogSearchIntent } from '../lib/catalog-retrieval';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });

const registry: ReviewedAttribute[] = [
  { system: 'ETIM', version: '9', code: 'BENCH-AMPS', name: 'bench', classes: ['EC1'], reviewStatus: 'pending', checkedAgainst: [], key: 'currentRatingAmps', unit: 'A', reviewedBy: 'benchmark', reviewedOn: '2026-12-12' },
  { system: 'ETIM', version: '9', code: 'BENCH-POLES', name: 'bench', classes: ['EC1'], reviewStatus: 'pending', checkedAgainst: [], key: 'poles', unit: null, reviewedBy: 'benchmark', reviewedOn: '2026-12-12' },
  { system: 'ETIM', version: '9', code: 'BENCH-KA', name: 'bench', classes: ['EC1'], reviewStatus: 'pending', checkedAgainst: [], key: 'breakingCapacityKa', unit: 'kA', reviewedBy: 'benchmark', reviewedOn: '2026-12-12' },
];
const AMPS = [63, 80, 100, 125, 160, 200, 250, 400, 630];
const POLES = [3, 4];
const KA = [25, 36, 50, 70];
const COVERAGE = 0.4;   // share of products with manufacturer metadata
const NOISE = 0.15;     // share of metadata products whose description states a wrong rating
const COPIES = 40;      // catalogue rows per spec combination (distinct part numbers)

interface Truth { id: string; partNumber: string; amps: number; poles: number; ka: number }
const tokens = (text: string) => Math.ceil(text.length / 4);
const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))];
const pct = (n: number, d: number) => d ? (100 * n / d).toFixed(1) + '%' : 'n/a';

async function seed(prefix: string): Promise<Truth[]> {
  const maker = await db.manufacturer.upsert({ where: { key: 'schneider-electric' }, create: { key: 'schneider-electric', name: 'Schneider Electric' }, update: {} });
  const truth: Truth[] = [];
  let n = 0;
  for (const amps of AMPS) for (const poles of POLES) for (const ka of KA) for (let copy = 0; copy < COPIES; copy++) {
    n++;
    const partNumber = `${prefix}${String(n).padStart(5, '0')}`;
    const withMetadata = (n * 7919) % 100 < COVERAGE * 100;
    const noisy = withMetadata && (n * 104729) % 100 < NOISE * 100;
    const statedAmps = noisy ? AMPS[(AMPS.indexOf(amps) + 1) % AMPS.length] : amps;
    const row = await db.catalogItem.create({ data: {
      brand: 'Schneider Electric', partNumber, unitPrice: 100 + n, category: 'Switchboard', subcategory: 'MCCB',
      description: `${prefix} compact MCCB ${statedAmps}A ${poles}P ${ka}kA`,
    } });
    if (withMetadata) {
      await db.manufacturerProduct.create({ data: { manufacturerId: maker.id, partNumber, catalogueId: row.id, specifications: { schneider: { classifications: [{ version: '9', classCode: 'EC1', features: [
        { code: 'BENCH-AMPS', name: 'Rated current', unit: 'A', values: [amps] }, { code: 'BENCH-POLES', name: 'Poles', unit: null, values: [poles] }, { code: 'BENCH-KA', name: 'Breaking', unit: 'kA', values: [ka] },
      ] }] } } } });
    }
    truth.push({ id: row.id, partNumber, amps, poles, ka });
  }
  return truth;
}

const intentFor = (spec: { amps?: number; poles?: number; ka?: number }, prefix: string): CatalogSearchIntent => ({
  ...parseCatalogQueryDeterministically(''), keywords: [prefix],
  currentRatingAmps: spec.amps ?? null, poles: spec.poles ? `${spec.poles}P` : null, breakingCapacityKa: spec.ka ?? null,
});

async function run() {
  const prefix = 'BNCH' + Date.now().toString(36).toUpperCase();
  const started = performance.now();
  const truth = await seed(prefix);
  console.log(`Seeded ${truth.length} products (${Math.round(COVERAGE * 100)}% with metadata, ${Math.round(NOISE * 100)}% of those with a misleading description) in ${Math.round(performance.now() - started)} ms\n`);

  const byId = new Map(truth.map(t => [t.id, t]));
  const matches = (t: Truth, spec: { amps?: number; poles?: number; ka?: number }) =>
    (spec.amps === undefined || t.amps === spec.amps) && (spec.poles === undefined || t.poles === spec.poles) && (spec.ka === undefined || t.ka === spec.ka);

  // Labelled specification queries: every combination of the three specifications.
  const specQueries: { amps?: number; poles?: number; ka?: number }[] = [];
  for (const amps of AMPS) for (const poles of POLES) for (const ka of KA) specQueries.push({ amps, poles, ka });
  for (const amps of AMPS) specQueries.push({ amps });

  const results: Record<string, { top1: number; p5Hits: number; p5Total: number; latencies: number[]; n: number }> = {};
  for (const [label, reg] of [['description only (current behaviour)', []], ['with manufacturer metadata', registry]] as const) {
    const stat = { top1: 0, p5Hits: 0, p5Total: 0, latencies: [] as number[], n: 0 };
    for (const spec of specQueries) {
      const t0 = performance.now();
      const found = await retrieveCatalogProductsFromDb({ intent: intentFor(spec, prefix), limit: 5, registry: reg });
      stat.latencies.push(performance.now() - t0);
      stat.n++;
      const top = found.map(item => byId.get(item.id)).filter((item): item is Truth => Boolean(item));
      if (top[0] && matches(top[0], spec)) stat.top1++;
      stat.p5Hits += top.filter(item => matches(item, spec)).length;
      stat.p5Total += top.length;
    }
    results[label] = stat;
  }

  // Exact part number queries, bare and inside a sentence.
  const exactSample = truth.filter((_, i) => i % 71 === 0).slice(0, 40);
  const exact = { bare: 0, sentence: 0, latencies: [] as number[] };
  for (const item of exactSample) {
    for (const query of [item.partNumber, `price for ${item.partNumber.toLowerCase()} please`]) {
      const t0 = performance.now();
      const known = await findKnownReferences(extractReferenceCandidates(query));
      const found = await retrieveCatalogProductsFromDb({ intent: { ...parseCatalogQueryDeterministically(query), exactPartNumbers: known.map(k => k.toUpperCase()), keywords: [] }, limit: 5, registry });
      exact.latencies.push(performance.now() - t0);
      if (found[0]?.id === item.id) query === item.partNumber ? exact.bare++ : exact.sentence++;
    }
  }

  // AI calls and estimated tokens, before and after reference detection.
  const developer = 'Extract structured electrical switchboard catalogue search filters from the user query. Never invent SKUs or brands. If previousIntent is provided and the query refines it, merge unchanged filters. Keep keywords concise.';
  const aiTokens = (query: string) => tokens(developer) + tokens(JSON.stringify({ query, previousIntent: null })) + 140 /* schema */;
  const sample = exactSample.slice(0, 20);
  const queries = [
    ...sample.map(item => item.partNumber),
    ...sample.map(item => `find ${item.partNumber} and ${sample[0].partNumber} please`),
    ...sample.map(item => `price for ${item.partNumber}`),
    ...specQueries.slice(0, 20).map(spec => `${spec.amps}A ${spec.poles ?? 3}P MCCB`),
  ];
  let before = 0, after = 0, tokensBefore = 0, tokensAfter = 0;
  for (const query of queries) {
    const known = await findKnownReferences(extractReferenceCandidates(query));
    const oldCall = !isPureSkuQuery(query);
    const newCall = !isPureSkuQuery(query) && !isReferenceOnlyQuery(query, known);
    if (oldCall) { before++; tokensBefore += aiTokens(query); }
    if (newCall) { after++; tokensAfter += aiTokens(query); }
  }

  // Grounding context size: compact verified line against the whole catalogue row.
  const rows = await db.catalogItem.findMany({ where: { partNumber: { startsWith: prefix } }, take: 20 });
  const rowTokens = rows.reduce((sum, row) => sum + tokens(JSON.stringify(row)), 0);
  const lineTokens = rows.reduce((sum, row) => sum + tokens(promptLine({ partNumber: row.partNumber, brand: row.brand, description: row.description })), 0);

  const report = (label: string) => {
    const r = results[label];
    return `| ${label.padEnd(36)} | ${pct(r.top1, r.n).padStart(7)} | ${pct(r.p5Hits, r.p5Total).padStart(9)} | ${percentile(r.latencies, 0.5).toFixed(1).padStart(8)} | ${percentile(r.latencies, 0.95).toFixed(1).padStart(8)} |`;
  };
  console.log(`Specification queries (${specQueries.length}, catalogue ${truth.length} rows)`);
  console.log('| retrieval                            |  top-1  | precision@5 | p50 ms   | p95 ms   |');
  console.log('|--------------------------------------|---------|-----------|----------|----------|');
  console.log(report('description only (current behaviour)'));
  console.log(report('with manufacturer metadata'));
  console.log(`\nExact part numbers (${exactSample.length}): bare top-1 ${pct(exact.bare, exactSample.length)}, inside a sentence top-1 ${pct(exact.sentence, exactSample.length)}, p50 ${percentile(exact.latencies, 0.5).toFixed(1)} ms, p95 ${percentile(exact.latencies, 0.95).toFixed(1)} ms`);
  console.log(`\nAI interpretation calls over ${queries.length} mixed queries: before ${before}, after ${after}. Estimated input tokens: before ${tokensBefore}, after ${tokensAfter} (${pct(tokensBefore - tokensAfter, tokensBefore)} fewer).`);
  console.log(`Assistant grounding context for 20 products: ${lineTokens} estimated tokens as compact lines, against ${rowTokens} for whole catalogue rows.`);

  await db.catalogItem.deleteMany({ where: { partNumber: { startsWith: prefix } } });
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
