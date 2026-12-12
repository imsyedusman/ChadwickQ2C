import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { loadProductDetails } from '../../lib/catalogue-details';
import { loadComparable } from '../../lib/catalogue-evidence-store';
import { parseCatalogQueryDeterministically, retrieveCatalogProductsFromDb } from '../../lib/catalog-retrieval';
import { parseCatalogue } from '../../lib/suppliers/schneider-response';
import { reviewedAttributes } from '../../lib/technical-attribute-registry';
import { compareProducts } from '../../lib/technical-evidence';

/** Synthetic persistence of metadata taken from a live Schneider ETIM 9 sample. The database is disposable. */
const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());

interface Sample { products: { version: string; class: string; className: unknown[]; features: unknown[] }[] }
const sample = JSON.parse(readFileSync(__dirname + '/../regression/fixtures/etim-synthetic-sample.json', 'utf8')) as Sample;
const stored = (classCode: string, nth = 0) => {
  const entry = sample.products.filter(item => item.class === classCode)[nth];
  return { schneider: { classifications: parseCatalogue({ products: [{ identifiers: { manufacturerPID: 'X' }, manufacturer: { name: 'Schneider Electric' }, etim: [entry] }] }, ['X'])[0].etim } };
};

async function linked(description: string, specifications: object) {
  const maker = await db.manufacturer.upsert({ where: { key: 'schneider-electric' }, create: { key: 'schneider-electric', name: 'Schneider Electric' }, update: {} });
  const partNumber = 'SYN-' + randomUUID().slice(0, 8).toUpperCase();
  const row = await db.catalogItem.create({ data: { brand: 'Schneider Electric', partNumber, description, unitPrice: 10, category: 'Local' } });
  await db.manufacturerProduct.create({ data: { manufacturerId: maker.id, partNumber, catalogueId: row.id, specifications } });
  return row;
}

test('the details drawer data includes synchronised specifications, not only typed rows', async () => {
  const row = await linked('Contactor fixture', stored('EC000066'));
  const details = await loadProductDetails(db, row.id, { canViewSupplierPricing: false, now: new Date() });
  assert.ok(details!.specifications.some(spec => spec.code === 'EF001392' && spec.value === '12 A'));
  assert.equal(details!.deviceType, 'Power contactor, AC switching');
  assert.ok(details!.specifications.every(spec => spec.value !== '-'));
});

test('the technical comparison reads the same synchronised metadata', async () => {
  const a = await linked('Contactor nine', stored('EC000066', 0));
  const b = await linked('Contactor one fifteen', stored('EC000066', 1));
  const products = await loadComparable(db, [a.id, b.id]);
  const comparison = compareProducts(products);
  assert.deepEqual(comparison.rows.find(row => row.code === 'EF001392')!.values, ['12 A', '95 A']);
  assert.ok(comparison.products.every(product => product.deviceType === 'Power contactor, AC switching'));
});

test('retrieval with the shipped registry prefers verified ratings and excludes contradicted ones', async () => {
  const token = 'RCB' + randomUUID().slice(0, 6).toUpperCase();
  const verified = await linked(`${token} circuit breaker`, stored('EC000042'));          // 40 A in manufacturer data, not in the description
  const contradicted = await linked(`${token} breaker 16A`, { schneider: { classifications: [{ version: '9', classCode: 'EC000042', features: [
    { code: 'EF000227', name: 'Rated current', unit: 'EU570459', values: ['32'] }] }] } });
  const intent = { ...parseCatalogQueryDeterministically(''), keywords: [token.toLowerCase()], currentRatingAmps: 40 };
  const found = await retrieveCatalogProductsFromDb({ intent, limit: 10, registry: reviewedAttributes });
  assert.equal(found[0]?.id, verified.id);
  assert.ok(!found.some(item => item.id === contradicted.id), 'a manufacturer rating of 32 A contradicts a request for 40 A');
});
