/**
 * Structured vs semantic vs hybrid retrieval on a synthetic catalogue, plus pgvector storage and latency at
 * catalogue scale. Disposable database only; needs a pgvector image:
 *   Q2C_TEST_DB_IMAGE=docker.io/pgvector/pgvector:pg18 node scripts/run-integration.js --script=scripts/benchmark-hybrid-retrieval.ts
 * Only the synthetic text below is ever sent to an embedding provider. Of .env, only OPENAI_API_KEY is read.
 * Corpus, queries and relevance labels were written by the same author, so accuracy figures are indicative only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { PrismaClient } from '@prisma/client';
import { findKnownReferences, parseCatalogQueryDeterministically, retrieveCatalogProductsFromDb } from '../lib/catalog-retrieval';
import { extractReferenceCandidates, isReferenceOnlyQuery } from '../lib/technical-evidence';
import { embeddingText } from '../lib/retrieval/embedding-content';
import { hybridSearch, type SemanticSource } from '../lib/retrieval/hybrid';
import { ollamaProvider, openAiProvider, type EmbeddingProvider } from '../lib/retrieval/providers';
import { pgVectorStore, statements } from '../lib/retrieval/vector-store';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });

const CATALOGUE_ROWS = Number(process.env.BENCH_ROWS ?? 28280);
const openAiKey = process.env.OPENAI_API_KEY?.trim()
  || (existsSync('.env') ? /^OPENAI_API_KEY\s*=\s*"?([^"\r\n]+)/m.exec(readFileSync('.env', 'utf8'))?.[1] : undefined);

interface Spec { family: string; amps?: number; poles?: number; ka?: number; text: string; group: string }
const corpus: Spec[] = [];
const add = (family: string, group: string, text: string, spec: Partial<Spec> = {}) => corpus.push({ family, group, text, ...spec });
for (const amps of [100, 160, 250, 400]) for (const poles of [3, 4]) for (const ka of [36, 50]) add('MCCB', 'Circuit Breakers > MCCB', `Moulded case cct bkr MCCB ${amps}A ${poles}P ${ka}kA TM-D`, { amps, poles, ka });
for (const amps of [10, 16, 20, 32, 63]) for (const poles of [1, 3]) add('MCB', 'Circuit Breakers > MCB', `MCB ${amps}A ${poles}P 6kA C curve`, { amps, poles, ka: 6 });
for (const amps of [10, 16, 20, 32]) for (const poles of [1, 2]) add('RCBO', 'Residual Current > RCBO', `RCBO ${amps}A ${poles}P 30mA Type A`, { amps, poles });
for (const amps of [40, 63]) for (const poles of [2, 4]) add('RCD', 'Residual Current > RCD', `RCD ${amps}A ${poles}P 30mA Type A`, { amps, poles });
for (const amps of [9, 18, 32, 65]) add('CONTACTOR', 'Motor Control > Contactors', `Contactor 3P ${amps}A AC-3 230VAC coil`, { amps, poles: 3 });
for (const amps of [63, 125, 250]) for (const poles of [3, 4]) add('ISOLATOR', 'Switches > Isolator', `Isolator switch disconnector ${amps}A ${poles}P lockable handle`, { amps, poles });
for (const text of ['SPD Type 1+2 3P+N 12.5kA Iimp', 'SPD Type 2 1P+N 40kA Imax', 'Surge arrester Type 2 3P+N pluggable']) add('SPD', 'Protection > SPD', text);
for (const text of ['Energy meter 3ph CT operated Modbus kWh', 'Energy meter 1ph 63A direct MID kWh', 'Sub-metering kWh meter 3ph pulse output']) add('METER', 'Metering > Meters', text);
add('PQ', 'Metering > Analysers', 'Power quality analyser THD harmonics Ethernet');
add('AMMETER', 'Metering > Analogue', 'Analogue ammeter 96x96 0-400A/5A');
add('CT', 'Metering > CT', 'Current transformer 400/5A class 0.5');
for (const text of ['Soft starter 3ph 45kW 400V internal bypass', 'Soft starter 3ph 22kW 400V']) add('SOFT', 'Motor Control > Soft Starters', text);
for (const text of ['Variable speed drive 11kW 400V HVAC IP21', 'Variable speed drive 4kW 400V IP55']) add('VSD', 'Motor Control > Drives', text);
add('ATS', 'Transfer > ATS', 'Automatic transfer switch 250A 4P controller', { amps: 250, poles: 4 });
add('MTS', 'Transfer > Manual', 'Manual changeover switch 250A 4P I-0-II', { amps: 250, poles: 4 });
add('ESTOP', 'Control > Pushbuttons', 'Emergency stop pushbutton mushroom head 40mm twist release');
add('START', 'Control > Pushbuttons', 'Flush pushbutton green 22mm 1NO');
add('LAMP', 'Control > Pilot Lights', 'Pilot light LED red 22mm 230VAC');
add('TIMER', 'Control > Relays', 'Time delay relay DIN multi-function 24-240V');
add('PHASE', 'Control > Relays', 'Phase failure and sequence monitoring relay');
add('FAN', 'Enclosure > Climate', 'Filter fan 230VAC 120m3/h with grille');
add('THERMO', 'Enclosure > Climate', 'Enclosure thermostat NO 0-60C');
add('HEATER', 'Enclosure > Climate', 'Anti-condensation heater 50W 230V');
add('TERMINAL', 'Wiring > Terminals', 'DIN rail terminal block 16mm2 grey');

type Query = { kind: 'natural' | 'specification'; q: string; family: string[]; amps?: number; poles?: number; ka?: number };
const natural = (q: string, ...family: string[]): Query => ({ kind: 'natural', q, family });
const specification = (q: string, family: string, spec: Partial<Query>): Query => ({ kind: 'specification', q, family: [family], ...spec });
const queries: Query[] = [
  natural('device that protects people from electric shock and also trips on overload', 'RCBO'),
  natural('safety switch that only detects earth leakage', 'RCD'),
  natural('something to remotely switch a motor on and off', 'CONTACTOR'),
  natural('protect the switchboard from lightning voltage spikes', 'SPD'),
  natural('measure how much electricity a tenant uses', 'METER'),
  natural('gently start a large pump motor without a current surge', 'SOFT'),
  natural('control the speed of a ventilation motor', 'VSD'),
  natural('automatically swap to the generator when the mains fails', 'ATS'),
  natural('big red button to stop the machine', 'ESTOP'),
  natural('keep the cabinet from overheating', 'FAN', 'THERMO'),
  natural('stop moisture building up inside the cabinet', 'HEATER'),
  natural('indicator lamp for the door', 'LAMP'),
  natural('lock the power off while doing maintenance', 'ISOLATOR'),
  natural('detect a missing or reversed phase', 'PHASE'),
  natural('record harmonic distortion on the supply', 'PQ'),
  natural('delay switching something on by a few seconds', 'TIMER'),
  specification('250A 3 pole moulded case breaker', 'MCCB', { amps: 250, poles: 3 }),
  specification('400A 4P MCCB 50kA', 'MCCB', { amps: 400, poles: 4, ka: 50 }),
  specification('160A three pole main breaker 36kA', 'MCCB', { amps: 160, poles: 3, ka: 36 }),
  specification('20A 1 pole residual current breaker with overcurrent', 'RCBO', { amps: 20, poles: 1 }),
  specification('32A 3 pole miniature circuit breaker', 'MCB', { amps: 32, poles: 3 }),
  specification('63A 4 pole RCD', 'RCD', { amps: 63, poles: 4 }),
  specification('125A 3 pole isolator', 'ISOLATOR', { amps: 125, poles: 3 }),
  specification('32A contactor', 'CONTACTOR', { amps: 32 }),
  specification('16A 1P MCB', 'MCB', { amps: 16, poles: 1 }),
  specification('100A 4 pole moulded case breaker', 'MCCB', { amps: 100, poles: 4 }),
];
const satisfies = (item: Spec, query: Query) => query.family.includes(item.family)
  && (query.amps === undefined || item.amps === query.amps) && (query.poles === undefined || item.poles === query.poles) && (query.ka === undefined || item.ka === query.ka);

const documents: [string, string][] = [
  ['torque', 'Installation instructions: terminal tightening torques for moulded case circuit breakers'],
  ['derate', 'Technical guide: current derating of circuit breakers at high ambient temperature'],
  ['curve', 'Time-current tripping curves for miniature circuit breakers'],
  ['select', 'Selectivity and cascading tables between upstream and downstream breakers'],
  ['wire', 'Wiring diagram for the automatic transfer switch controller'],
  ['modbus', 'Modbus register map for the three phase energy meter'],
  ['vsd', 'Commissioning manual: variable speed drive parameter setup'],
  ['ip', 'Declaration of conformity: enclosure ingress protection rating'],
  ['spd', 'Selection guide for surge protective devices and earthing arrangements'],
  ['coil', 'Data sheet: contactor coil consumption and auxiliary contact blocks'],
  ['maint', 'Maintenance schedule and end of life recycling instructions'],
  ['dims', 'Dimensional drawing with drilling template and door cut-out'],
];
const documentQueries: [string, string][] = [
  ['how tight should I do up the breaker lugs', 'torque'], ['breaker capacity in a hot switchroom', 'derate'], ['how fast does an MCB trip', 'curve'],
  ['will only the downstream breaker operate on a fault', 'select'], ['how to hook up the generator changeover controller', 'wire'],
  ['which address holds the kWh reading', 'modbus'], ['first time setup of the motor speed controller', 'vsd'], ['is the cabinet rated against water and dust', 'ip'],
  ['where to punch holes in the door', 'dims'], ['how much power does the contactor coil draw', 'coil'],
];

const cosine = (a: number[], b: number[]) => { let dot = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return dot / Math.sqrt(x * y || 1); };
const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))] ?? 0;
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);
const fixed = (value: number, digits = 2) => value.toFixed(digits);

type Row = Awaited<ReturnType<typeof db.catalogItem.create>>;

async function evaluate(rows: Row[], truth: Map<string, Spec>, search: (query: Query) => Promise<{ id: string; partNumber: string | null }[]>) {
  const out: Record<string, { recall: number[]; mrr: number[]; violations: number; returned: number; latency: number[] }> = {};
  for (const query of queries) {
    const bucket = out[query.kind] ??= { recall: [], mrr: [], violations: 0, returned: 0, latency: [] };
    const started = performance.now();
    const found = (await search(query)).slice(0, 5);
    bucket.latency.push(performance.now() - started);
    const relevant = rows.filter(row => satisfies(truth.get(row.id)!, query)).length;
    const hits = found.map(row => satisfies(truth.get(row.id)!, query));
    bucket.recall.push(hits.filter(Boolean).length / Math.min(5, relevant));
    bucket.mrr.push(hits.indexOf(true) < 0 ? 0 : 1 / (hits.indexOf(true) + 1));
    if (query.kind === 'specification') { found.forEach((row, i) => { if (!hits[i] && process.env.BENCH_DEBUG) console.log('   violation:', query.q, '->', truth.get(row.id)!.text); }); bucket.violations += hits.filter(hit => !hit).length; bucket.returned += found.length; }
  }
  return out;
}
function report(label: string, result: Awaited<ReturnType<typeof evaluate>>) {
  const { natural: n, specification: s } = result;
  console.log(`| ${label.padEnd(44)} | ${fixed(average(n.recall))} | ${fixed(average(n.mrr))} | ${fixed(average(s.recall))} | ${fixed(average(s.mrr))} | ${String(s.violations).padStart(3)}/${String(s.returned).padEnd(3)} | ${fixed(percentile([...n.latency, ...s.latency], 0.5), 0).padStart(5)} | ${fixed(percentile([...n.latency, ...s.latency], 0.95), 0).padStart(5)} |`);
}

async function scale() {
  console.log(`\nStorage and latency at ${CATALOGUE_ROWS} rows (random unit vectors, so HNSW recall here is a pessimistic floor)`);
  console.log('| dims | table MB | HNSW MB | build s | exact p50 ms | HNSW p50 ms | exact 5% filter p50 | HNSW 5% filter p50 | filtered rows returned | HNSW recall@10 |');
  for (const dims of [256, 512, 1536]) {
    const table = `retrieval.scale_${dims}`;
    await db.$executeRawUnsafe(`create table ${table} (id int primary key, bucket int not null, embedding retrieval.vector(${dims}) not null)`);
    await db.$executeRawUnsafe(`insert into ${table} select g, g % 20, retrieval.l2_normalize((select array_agg((random() - 0.5)::real) from generate_series(1, ${dims}) d where g > 0)::retrieval.vector) from generate_series(1, ${CATALOGUE_ROWS}) g`);
    const probes = await db.$queryRawUnsafe<{ q: string }[]>(`select retrieval.l2_normalize((select array_agg((random() - 0.5)::real) from generate_series(1, ${dims}) d where g > 0)::retrieval.vector)::text as q from generate_series(1, 30) g`);
    const run = async (filter: string, settings: string[]) => {
      const times: number[] = [], ids: number[][] = [];
      for (const { q } of probes) {
        await db.$transaction(async tx => {
          for (const setting of settings) await tx.$executeRawUnsafe(setting);
          const started = performance.now();
          const found = await tx.$queryRawUnsafe<{ id: number }[]>(`select id from ${table} ${filter} order by embedding operator(retrieval.<=>) $1::text::retrieval.vector limit 10`, q);
          times.push(performance.now() - started);
          ids.push(found.map(row => row.id));
        });
      }
      return { p50: percentile(times, 0.5), ids };
    };
    const exact = await run('', []), exactFiltered = await run('where bucket = 3', []);
    const building = performance.now();
    await db.$executeRawUnsafe(`create index scale_${dims}_hnsw on ${table} using hnsw (embedding retrieval.vector_cosine_ops)`);
    const build = (performance.now() - building) / 1000;
    await db.$executeRawUnsafe(`analyze ${table}`);
    const useIndex = ['set local enable_seqscan = off'];
    const approximate = await run('', useIndex), filtered = await run('where bucket = 3', useIndex);
    const [size] = await db.$queryRawUnsafe<{ heap: number; idx: number }[]>(`select pg_table_size('${table}')::float8 as heap, pg_relation_size('retrieval.scale_${dims}_hnsw')::float8 as idx`);
    const recall = average(approximate.ids.map((ids, i) => ids.filter(id => exact.ids[i].includes(id)).length / 10));
    console.log(`| ${dims} | ${fixed(size.heap / 1e6, 1)} | ${fixed(size.idx / 1e6, 1)} | ${fixed(build, 1)} | ${fixed(exact.p50, 1)} | ${fixed(approximate.p50, 1)} | ${fixed(exactFiltered.p50, 1)} | ${fixed(filtered.p50, 1)} | ${fixed(average(filtered.ids.map(ids => ids.length)), 1)}/10 | ${fixed(recall)} |`);
    await db.$executeRawUnsafe(`drop table ${table}`);
  }
}

async function main() {
  for (const sql of statements(readFileSync('scripts/retrieval/vector-schema.sql', 'utf8'))) await db.$executeRawUnsafe(sql);
  const prefix = 'HYB' + Date.now().toString(36).toUpperCase();
  const rows: Row[] = [], truth = new Map<string, Spec>();
  for (const [index, spec] of corpus.entries()) {
    const row = await db.catalogItem.create({ data: { brand: 'Voltane', partNumber: `${prefix}${String(index + 1).padStart(4, '0')}`, category: 'Switchboard', subcategory: spec.group, description: spec.text, unitPrice: 10 + index } });
    rows.push(row); truth.set(row.id, spec);
  }
  console.log(`Synthetic corpus: ${rows.length} products, ${queries.length} labelled queries, ${documents.length} documents`);

  const lexical = async (query: Query) => retrieveCatalogProductsFromDb({ intent: parseCatalogQueryDeterministically(query.q), limit: 20, registry: [] });
  console.log('\n| retrieval                                    | NL recall@5 | NL MRR | spec recall@5 | spec MRR | violations | p50 ms | p95 ms |');
  report('structured (current behaviour)', await evaluate(rows, truth, lexical));

  const candidates: { label: string; provider: EmbeddingProvider; queryPrefix?: string; docPrefix?: string }[] = [];
  if (openAiKey) for (const dimensions of [256, 512, 1536]) candidates.push({ label: `text-embedding-3-small ${dimensions}`, provider: openAiProvider({ apiKey: openAiKey, model: 'text-embedding-3-small', dimensions }) });
  else console.log('(no OPENAI_API_KEY: remote model not measured)');
  candidates.push({ label: 'nomic-embed-text 768 (local)', provider: ollamaProvider({ model: 'nomic-embed-text', dimensions: 768 }), queryPrefix: 'search_query: ', docPrefix: 'search_document: ' });

  const usage: string[] = [], documentResults: string[] = [];
  for (const { label, provider, queryPrefix = '', docPrefix = '' } of candidates) {
    try {
      const started = performance.now();
      const indexed = await provider.embed(rows.map(row => docPrefix + embeddingText(row)));
      const indexMs = performance.now() - started;
      const queryTokens: number[] = [], embedTimes: number[] = [];
      const source: SemanticSource<Row> = {
        available: async () => true,
        async nearest(text, limit) {
          const t0 = performance.now();
          const { vectors, tokens } = await provider.embed([queryPrefix + text]);
          embedTimes.push(performance.now() - t0); queryTokens.push(tokens);
          return rows.map((row, i) => ({ row, score: cosine(vectors[0], indexed.vectors[i]) })).sort((a, b) => b.score - a.score).slice(0, limit).map(entry => entry.row);
        },
      };
      report(`semantic only: ${label}`, await evaluate(rows, truth, query => source.nearest(query.q, 5, new AbortController().signal)));
      report(`hybrid: ${label}`, await evaluate(rows, truth, async query =>
        (await hybridSearch({ query: query.q, intent: parseCatalogQueryDeterministically(query.q), lexical: await lexical(query), limit: 5, semantic: source, timeoutMs: 15000 })).results));
      const chars = rows.reduce((sum, row) => sum + embeddingText(row).length, 0);
      usage.push(`${label}: ${indexed.tokens} tokens for ${rows.length} rows / ${chars} chars (${fixed(indexed.tokens / chars, 3)} tokens per char), batch ${fixed(indexMs, 0)} ms; query avg ${fixed(average(queryTokens), 1)} tokens, embed p50 ${fixed(percentile(embedTimes, 0.5), 0)} ms, p95 ${fixed(percentile(embedTimes, 0.95), 0)} ms`);

      const docVectors = (await provider.embed(documents.map(([, text]) => docPrefix + text))).vectors;
      let top1 = 0, top3 = 0;
      for (const [question, expected] of documentQueries) {
        const [vector] = (await provider.embed([queryPrefix + question])).vectors;
        const ranked = documents.map(([id], i) => ({ id, score: cosine(vector, docVectors[i]) })).sort((a, b) => b.score - a.score).map(entry => entry.id);
        top1 += ranked[0] === expected ? 1 : 0; top3 += ranked.slice(0, 3).includes(expected) ? 1 : 0;
      }
      documentResults.push(`${label}: top-1 ${top1}/${documentQueries.length}, top-3 ${top3}/${documentQueries.length}`);
    } catch (error) {
      console.log(`(${label} not measured: ${(error as Error).message})`);
    }
  }

  // Keyword baseline for documents: rank by how many query words the text contains.
  let top1 = 0, top3 = 0;
  for (const [question, expected] of documentQueries) {
    const words = question.toLowerCase().split(/\W+/).filter(word => word.length > 2 && !['the', 'how', 'does', 'will', 'which', 'should'].includes(word));
    const ranked = documents.map(([id, text]) => ({ id, score: words.filter(word => text.toLowerCase().includes(word)).length })).filter(entry => entry.score > 0).sort((a, b) => b.score - a.score).map(entry => entry.id);
    top1 += ranked[0] === expected ? 1 : 0; top3 += ranked.slice(0, 3).includes(expected) ? 1 : 0;
  }
  console.log(`\nDocument discovery\nkeyword match: top-1 ${top1}/${documentQueries.length}, top-3 ${top3}/${documentQueries.length}\n${documentResults.join('\n')}`);
  console.log(`\nTokens and embedding latency\n${usage.join('\n')}`);

  // Exact part numbers, bare and inside a sentence, with a counting source to prove no embedding call happens.
  let calls = 0, first = 0, total = 0;
  const counting: SemanticSource<Row> = { available: async () => true, nearest: async () => { calls++; return rows.slice(0, 5); } };
  for (const row of rows.filter((_, i) => i % 7 === 0)) for (const q of [row.partNumber!, `price for ${row.partNumber} please`]) {
    // As in production: references in the query are resolved against the catalogue first.
    const known = await findKnownReferences(extractReferenceCandidates(q));
    const intent = { ...parseCatalogQueryDeterministically(q), exactPartNumbers: known.map(k => k.toUpperCase()), ...(isReferenceOnlyQuery(q, known) ? { keywords: [] } : {}) };
    const found = await retrieveCatalogProductsFromDb({ intent, limit: 5, registry: [] });
    const outcome = await hybridSearch({ query: q, intent, lexical: found, limit: 5, semantic: counting });
    total++; if (outcome.results[0]?.id === row.id) first++;
  }
  console.log(`\nExact part numbers through hybrid: ${first}/${total} first, ${calls} embedding calls`);

  // The pgvector path returns the same neighbours as the in-memory ranking used above.
  if (openAiKey) {
    const provider = openAiProvider({ apiKey: openAiKey, model: 'text-embedding-3-small', dimensions: 512 });
    const store = pgVectorStore(db, provider);
    console.log('store sync:', JSON.stringify(await store.sync(rows, { maxProducts: rows.length })), 're-run:', JSON.stringify(await store.sync(rows, { maxProducts: rows.length })));
    report('hybrid via pgvector store (512)', await evaluate(rows, truth, async query =>
      (await hybridSearch({ query: query.q, intent: parseCatalogQueryDeterministically(query.q), lexical: await lexical(query), limit: 5, semantic: store.semanticSource(), timeoutMs: 15000 })).results));
  }

  await scale();
  await db.catalogItem.deleteMany({ where: { partNumber: { startsWith: prefix } } });
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
