/**
 * Constraint correctness of catalogue ranking, on a synthetic catalogue. No database, network or embeddings.
 * The similarity legs use a stand-in that ranks by shared words and ignores every requirement, the worst case a
 * real embedding model could present. They measure constraint handling, not semantic recall.
 * Relevance comes from each product's declared truth, never from the code under test.
 *   node -r ./tests/regression/register-paths.js -r ts-node/register scripts/benchmark-constraints.ts
 * Set Q2C_BASELINE=<module path> to score a copy of an earlier lib/catalog-retrieval.ts on the same queries.
 */
import * as current from '../lib/catalog-retrieval';
import { hybridSearch } from '../lib/retrieval/hybrid';

type Device = 'RCD' | 'RCBO' | 'MCB' | 'MCCB' | 'Isolator' | 'Other';
interface Truth { device: Device; amps: number; poles: number; ka?: number; ma?: number; curve?: string; coil?: string; volts?: number; supply?: string; maker?: string; form?: string }
interface Product { partNumber: string; description: string; subcategory: string; truth: Truth; brand?: string }

const products: Product[] = [];
const add = (description: string, truth: Truth, subcategory = 'Synthetic > Switchboard') =>
  products.push({ partNumber: `SYN${String(products.length + 1).padStart(4, '0')}`, description, subcategory, truth });

for (const amps of [25, 40, 63]) for (const poles of [2, 4]) {
  for (const ma of [30, 300]) {
    add(`Fict RCCB ${poles}P ${amps}A ${ma}mA A`, { device: 'RCD', amps, poles, ma });
    add(`Fict RCBO ${poles}P ${amps}A C ${ma}mA 6kA`, { device: 'RCBO', amps, poles, ka: 6, ma });
  }
  add(`Fict RCD ${poles}P ${amps}A`, { device: 'RCD', amps, poles, ma: 30 });
  add(`Fict MCB ${poles}P ${amps}A C 6kA`, { device: 'MCB', amps, poles, ka: 6 });
  add(`Fict isolator main switch ${poles}P ${amps}A`, { device: 'Isolator', amps, poles });
  add(`Fict C60 ${poles}P ${amps}A C curve`, { device: 'MCB', amps, poles });
  add(`Fict socket with RCD ${poles}P ${amps}A 30mA`, { device: 'Other', amps, poles, ma: 30 });
}
add('Fict earthleakage relay 30mA', { device: 'Other', amps: 0, poles: 0, ma: 30 });
add('Fict toroid for residual current protection 63A', { device: 'Other', amps: 63, poles: 0 });
for (const amps of [160, 250, 400]) for (const poles of [3, 4]) for (const ka of [36, 50]) {
  add(`Fict NSX${amps} MCCB ${amps}A ${poles}P ${ka}kA`, { device: 'MCCB', amps, poles, ka });
}
add('Fict NSX250 MCCB 160A 3P 36kA', { device: 'MCCB', amps: 160, poles: 3, ka: 36 });

/* Wording classes added with the voltage, curve, maker, device-form and duty-rating requirements. */
for (const curve of ['B', 'C', 'D']) add(`Fict MCB 1P ${curve} 16A 415V`, { device: 'MCB', amps: 16, poles: 1, curve, volts: 415, form: 'complete' });
add('Fict MCB 1P 16A', { device: 'MCB', amps: 16, poles: 1, form: 'complete' });
add('Fict MCB 1P C 16A 230V', { device: 'MCB', amps: 16, poles: 1, curve: 'C', volts: 230, form: 'complete' });
for (const coil of ['24VDC', '24VAC', '240VAC']) add(`Fict 3P CTR 9A AC3 4KW ${coil} COIL`, { device: 'Contactor', amps: 9, poles: 3, coil, form: 'complete' });
add('Fict 4P CONT 9A AC-1 24VDC COIL', { device: 'Contactor', amps: 0, poles: 4, coil: '24VDC', form: 'complete' });
add('Fict COIL FOR contactor 9A 3P 24VDC', { device: 'Other', amps: 9, poles: 3, coil: '24VDC', form: 'accessory' });
add('Fict MCB 2P C 10A 500V-DC', { device: 'MCB', amps: 10, poles: 2, curve: 'C', supply: 'DC', form: 'complete' });
add('Fict MCB 2P C 10A 415VAC', { device: 'MCB', amps: 10, poles: 2, curve: 'C', supply: 'AC', form: 'complete' });
for (const maker of ['Schneider Electric', 'ABB']) {
  add('Fict MCB 3P C 32A', { device: 'MCB', amps: 32, poles: 3, curve: 'C', maker, form: 'complete' });
  products[products.length - 1].brand = maker;
}
const big = { device: 'MCCB' as const, amps: 630, poles: 3, ka: 50 };
add('Fict NSX630 MCCB 630A 3P 50kA', { ...big, form: 'complete' });
add('Fict BASIC FRAME NSX630 630A 3P 50kA', { ...big, form: 'frame' });
add('Fict TRIP UNIT NSX630 630A 3P 50kA', { ...big, form: 'trip-unit' });
add('Fict terminal shield NSX630 MCCB 630A 3P 50kA', { ...big, form: 'accessory' });
add('Fict direct rotary handle NSX630 MCCB 630A 3P 50kA', { ...big, form: 'accessory' });
add('Fict shunt trip MX 24VDC for NSX630 MCCB', { device: 'Other', amps: 0, poles: 0, coil: '24VDC', form: 'accessory' });
add('Fict overload relay 17-23A', { device: 'Other', amps: 0, poles: 0, form: 'complete' });

interface Query { q: string; want: Partial<Truth> }
const queries: Query[] = [
  { q: '63A 4P RCD', want: { device: 'RCD', amps: 63, poles: 4 } },
  { q: '40A 2P RCD 30mA', want: { device: 'RCD', amps: 40, poles: 2, ma: 30 } },
  { q: 'RCCB 25A 4P 300mA', want: { device: 'RCD', amps: 25, poles: 4, ma: 300 } },
  { q: 'residual current device 63A 2 pole', want: { device: 'RCD', amps: 63, poles: 2 } },
  { q: '63A 4P RCBO 30mA', want: { device: 'RCBO', amps: 63, poles: 4, ma: 30 } },
  { q: 'earth leakage breaker with overload protection 40A 2P', want: { device: 'RCBO', amps: 40, poles: 2 } },
  { q: '25A 2P MCB 6kA', want: { device: 'MCB', amps: 25, poles: 2, ka: 6 } },
  { q: '250A 3P 36kA MCCB', want: { device: 'MCCB', amps: 250, poles: 3, ka: 36 } },
  { q: '400A 4P MCCB', want: { device: 'MCCB', amps: 400, poles: 4 } },
  { q: '63A 4 pole isolator', want: { device: 'Isolator', amps: 63, poles: 4 } },
  { q: '63A 4P RCD 30mA', want: { device: 'RCD', amps: 63, poles: 4, ma: 30 } },
  { q: '40A RCBO', want: { device: 'RCBO', amps: 40 } },
  { q: '16A 1P C curve MCB', want: { device: 'MCB', amps: 16, poles: 1, curve: 'C' } },
  { q: '16A 1P MCB 415V', want: { device: 'MCB', amps: 16, poles: 1, volts: 415 } },
  { q: '9A 3P contactor 24VDC coil', want: { device: 'Contactor', amps: 9, poles: 3, coil: '24VDC' } },
  { q: '9A AC3 contactor 240VAC coil', want: { device: 'Contactor', amps: 9, coil: '240VAC' } },
  { q: '10A 2P DC MCB', want: { device: 'MCB', amps: 10, poles: 2, supply: 'DC' } },
  { q: 'Schneider 32A 3P MCB', want: { device: 'MCB', amps: 32, poles: 3, maker: 'Schneider Electric' } },
  { q: '630A 3P 50kA MCCB', want: { device: 'MCCB', amps: 630, poles: 3, ka: 50, form: 'complete' } },
];
const satisfies = (truth: Truth, want: Partial<Truth>) => (Object.keys(want) as (keyof Truth)[]).every(key => truth[key] === want[key]);

const K = 10;
const candidates = products.map(p => ({ id: p.partNumber, partNumber: p.partNumber, description: p.description, subcategory: p.subcategory, category: 'Switchboard', brand: p.brand ?? 'Fict', unitPrice: 1, labourHours: 0 }));

const words = (text: string) => new Set(text.toLowerCase().split(/\W+/).filter(Boolean));
const similar = (query: string, limit: number) => {
  const wanted = words(query);
  const score = (description: string) => [...words(description)].filter(word => wanted.has(word)).length;
  return [...candidates].sort((a, b) => score(b.description) - score(a.description)).slice(0, limit);
};
type Run = (query: string) => Promise<{ partNumber?: string | null }[]>;
const ranking = (engine: typeof current): Run => async q => engine.scoreAndRankCatalogCandidates(candidates, engine.parseCatalogQueryDeterministically(q), { limit: 30 });

async function measure(name: string, run: Run) {
  const truth = new Map(products.map(p => [p.partNumber, p.truth]));
  let confirmed = 0, confirmedWrong = 0, returned = 0, relevantReturned = 0, relevantPossible = 0, reciprocal = 0, returnedAll = 0, violationsAll = 0;
  for (const { q, want } of queries) {
    const all = await run(q);
    const ok = all.map(item => satisfies(truth.get(item.partNumber!)!, want));
    const top = ok.slice(0, K);
    all.forEach((item, i) => { if ((item as { matchStatus?: string }).matchStatus === 'confirmed') { confirmed++; if (!ok[i]) confirmedWrong++; } });
    const relevant = products.filter(p => satisfies(p.truth, want)).length;
    returned += top.length;
    relevantReturned += top.filter(Boolean).length;
    relevantPossible += Math.min(K, relevant);
    reciprocal += ok.indexOf(true) < 0 ? 0 : 1 / (ok.indexOf(true) + 1);
    returnedAll += ok.length;
    violationsAll += ok.filter(value => !value).length;
  }
  let exact = 0;
  for (const p of products) {
    const [first] = await run(p.partNumber);
    if (first?.partNumber === p.partNumber) exact++;
  }
  console.log(`| ${name} | ${relevantReturned}/${returned} | ${relevantReturned}/${relevantPossible} | ${(reciprocal / queries.length).toFixed(2)} | ${violationsAll}/${returnedAll} | ${exact}/${products.length} | ${confirmed ? `${confirmedWrong}/${confirmed}` : '-'} |`);
}

console.log(`${products.length} synthetic products, ${queries.length} queries, k=${K}, violations over up to 30 results`);
console.log('| Ranking | Precision@10 | Recall@10 | MRR | Constraint violations | Exact part number first | Wrong among confirmed |\n|---|---|---|---|---|---|---|');
(async () => {
  if (process.env.Q2C_BASELINE) await measure('Ranking before', ranking(require(process.env.Q2C_BASELINE) as typeof current));
  await measure('Ranking now', ranking(current));
  await measure('Similarity stand-in alone', async q => similar(q, 30));
  await measure('Hybrid (ranking now + stand-in)', async q => (await hybridSearch({
    query: q, intent: current.parseCatalogQueryDeterministically(q), limit: 30,
    lexical: current.scoreAndRankCatalogCandidates(candidates, current.parseCatalogQueryDeterministically(q), { limit: 30 }),
    semantic: { available: async () => true, nearest: async (query, limit) => similar(query, limit) },
  })).results);
})();
