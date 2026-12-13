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
interface Truth { device: Device; amps: number; poles: number; ka?: number; ma?: number }
interface Product { partNumber: string; description: string; subcategory: string; truth: Truth }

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
];
const satisfies = (truth: Truth, want: Partial<Truth>) => (Object.keys(want) as (keyof Truth)[]).every(key => truth[key] === want[key]);

const K = 10;
const candidates = products.map(p => ({ id: p.partNumber, partNumber: p.partNumber, description: p.description, subcategory: p.subcategory, category: 'Switchboard', brand: 'Fict', unitPrice: 1, labourHours: 0 }));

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
  let returned = 0, relevantReturned = 0, relevantPossible = 0, reciprocal = 0, returnedAll = 0, violationsAll = 0;
  for (const { q, want } of queries) {
    const all = await run(q);
    const ok = all.map(item => satisfies(truth.get(item.partNumber!)!, want));
    const top = ok.slice(0, K);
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
  console.log(`| ${name} | ${relevantReturned}/${returned} | ${relevantReturned}/${relevantPossible} | ${(reciprocal / queries.length).toFixed(2)} | ${violationsAll}/${returnedAll} | ${exact}/${products.length} |`);
}

console.log(`${products.length} synthetic products, ${queries.length} queries, k=${K}, violations over up to 30 results`);
console.log('| Ranking | Precision@10 | Recall@10 | MRR | Constraint violations | Exact part number first |\n|---|---|---|---|---|---|');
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
