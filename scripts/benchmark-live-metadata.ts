/**
 * Live-sourced retrieval benchmark. Disposable database only.
 *   Q2C_LIVE_ETIM=<path to etim.json from scripts/sample-etim.ts> node scripts/run-integration.js --script=scripts/benchmark-live-metadata.ts
 * The metadata is real: ETIM features returned by Schneider's Product Catalog API for ten of Chadwick's own references.
 * The catalogue is a read-only copy of Chadwick's Schneider rows (part number, description, brand, category only; every
 * price is set to 1). Nothing is written to the development database and no AI is called. Ten linked products is a
 * small sample: it shows behaviour on real data, not statistical accuracy.
 */
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { PrismaClient } from '@prisma/client';
import { parseCatalogQueryDeterministically, retrieveCatalogProductsFromDb, type CatalogSearchIntent } from '../lib/catalog-retrieval';
import { reviewedAttributes } from '../lib/technical-attribute-registry';
import { normaliseMetadata } from '../lib/technical-metadata';

const target = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (target.hostname !== '127.0.0.1' || target.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: target.href });

// The runner points DATABASE_URL at the disposable database, so read the development URL from .env directly. Read-only use.
const devUrl = /^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m.exec(readFileSync('.env', 'utf8'))?.[1];
if (!devUrl) throw new Error('DATABASE_URL not found in .env');
const source = new PrismaClient({ datasourceUrl: devUrl, log: [] });
const samplePath = process.env.Q2C_LIVE_ETIM;
if (!samplePath) throw new Error('Set Q2C_LIVE_ETIM to the etim.json written by scripts/sample-etim.ts');
const sample = JSON.parse(readFileSync(samplePath, 'utf8')) as { reference: string | null; stored: unknown }[];

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))];

async function run() {
  const rows = await source.catalogItem.findMany({
    where: { brand: { equals: 'schneider electric', mode: 'insensitive' }, partNumber: { not: null } },
    select: { brand: true, partNumber: true, description: true, category: true, subcategory: true },
  });
  await source.$disconnect();
  for (let index = 0; index < rows.length; index += 2000) {
    await db.catalogItem.createMany({ data: rows.slice(index, index + 2000).map(row => ({ ...row, unitPrice: 1 })) });
  }
  console.log(`Copied ${rows.length} catalogue rows (descriptions only, prices set to 1).`);

  const maker = await db.manufacturer.upsert({ where: { key: 'schneider-electric' }, create: { key: 'schneider-electric', name: 'Schneider Electric' }, update: {} });
  await db.manufacturerAlias.createMany({ data: [{ manufacturerId: maker.id, alias: 'schneider electric' }], skipDuplicates: true }).catch(() => undefined);
  const linked: { partNumber: string; id: string; specs: ReturnType<typeof normaliseMetadata>['specs']; deviceType: string | null }[] = [];
  for (const entry of sample) {
    const item = entry.reference && entry.stored ? await db.catalogItem.findFirst({ where: { partNumber: entry.reference } }) : null;
    if (!item || !entry.reference) continue;
    const specifications = { schneider: { classifications: entry.stored } };
    await db.manufacturerProduct.create({ data: { manufacturerId: maker.id, partNumber: entry.reference, catalogueId: item.id, specifications: specifications as object } });
    const normalised = normaliseMetadata(specifications);
    linked.push({ partNumber: entry.reference, id: item.id, specs: normalised.specs, deviceType: normalised.deviceType?.label ?? null });
  }
  console.log(`Linked ${linked.length} of ${sample.length} sampled references to catalogue rows.`);

  const intent = (over: Partial<CatalogSearchIntent>): CatalogSearchIntent => ({ ...parseCatalogQueryDeterministically(''), ...over });
  const lines: string[] = [];
  const latencies: number[] = [];
  let rankedWith = 0, rankedWithout = 0, queries = 0, contradicted = 0, contradictionExcluded = 0;
  for (const product of linked) {
    const amps = product.specs.currentRatingAmps?.[0];
    const pole = product.specs.poles?.[0];
    const ka = product.specs.breakingCapacityKa?.[0];
    if (amps === undefined) { lines.push(`${product.partNumber} (${product.deviceType}): no reviewed rating, not queried`); continue; }
    const base = intent({ currentRatingAmps: amps, poles: pole ? `${pole}P` : null, breakingCapacityKa: ka ?? null, limit: 10 } as Partial<CatalogSearchIntent>);
    const rank = async (registry: typeof reviewedAttributes) => {
      const t0 = performance.now();
      const found = await retrieveCatalogProductsFromDb({ intent: base, limit: 10, registry });
      latencies.push(performance.now() - t0);
      const position = found.findIndex(item => item.id === product.id);
      return position < 0 ? null : position + 1;
    };
    const without = await rank([]);
    const withMetadata = await rank(reviewedAttributes);
    queries++;
    if (withMetadata !== null) rankedWith++;
    if (without !== null) rankedWithout++;
    lines.push(`${product.partNumber} (${product.deviceType}) query ${amps}A${pole ? ' ' + pole + 'P' : ''}${ka ? ' ' + ka + 'kA' : ''}: rank without metadata ${without ?? 'not in top 10'}, with ${withMetadata ?? 'not in top 10'}`);

    // A request that contradicts the manufacturer's rating must not return the product unless it was asked for by part number.
    const wrong = intent({ currentRatingAmps: amps + 1 });
    const found = await retrieveCatalogProductsFromDb({ intent: wrong, limit: 50, registry: reviewedAttributes });
    contradicted++;
    if (!found.some(item => item.id === product.id)) contradictionExcluded++;
  }

  const exact = [];
  for (const product of linked) {
    const found = await retrieveCatalogProductsFromDb({ intent: intent({ exactPartNumbers: [product.partNumber.toUpperCase()] }), limit: 5, registry: reviewedAttributes });
    exact.push(found[0]?.id === product.id);
  }
  console.log(lines.join('\n'));
  console.log(`\nSpecification queries: ${queries}. Target in top 10 without metadata ${rankedWithout}/${queries}, with metadata ${rankedWith}/${queries}.`);
  console.log(`Contradicting rating (+1 A) excluded the linked product in ${contradictionExcluded}/${contradicted} queries.`);
  console.log(`Exact part number top-1: ${exact.filter(Boolean).length}/${exact.length}.`);
  console.log(`Query latency over ${rows.length} real rows: p50 ${Math.round(percentile(latencies, 0.5))} ms, p95 ${Math.round(percentile(latencies, 0.95))} ms (n=${latencies.length}).`);
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
