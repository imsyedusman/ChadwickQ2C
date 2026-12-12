import * as auth from 'next-auth/next';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { loadDrawingMetadata } from '../../lib/drawing-metadata-store';

/** Synthetic supplier data in a disposable database. */
const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());

const specifications = { schneider: { classifications: [{ version: '9', classCode: 'EC000066', features: [
  { code: 'EF000008', name: 'Width', unit: 'EU570448', values: ['50'] }, { code: 'EF000040', name: 'Height', unit: 'EU570448', values: ['80'] },
] }] } };

async function catalogueRow(partNumber: string, brand: string) {
  return db.catalogItem.create({ data: { brand, partNumber, description: 'Drawing fixture', unitPrice: 12, category: 'Local' } });
}
async function link(catalogueId: string, partNumber: string) {
  const maker = await db.manufacturer.upsert({ where: { key: 'schneider-electric' }, create: { key: 'schneider-electric', name: 'Schneider Electric' }, update: {} });
  await db.manufacturerProduct.create({ data: { manufacturerId: maker.id, partNumber, catalogueId, specifications } });
}

test('drawing metadata resolves verified links only, skips shared part numbers and changes nothing', async () => {
  const good = 'DRW-' + randomUUID().slice(0, 8).toUpperCase();
  const shared = 'DRW-' + randomUUID().slice(0, 8).toUpperCase();
  const unverified = 'DRW-' + randomUUID().slice(0, 8).toUpperCase();
  const row = await catalogueRow(good, 'Schneider Electric');
  await link(row.id, good);
  const sharedRow = await catalogueRow(shared, 'Schneider Electric');
  await catalogueRow(shared, 'Another Brand');
  await link(sharedRow.id, shared);
  await link((await catalogueRow(unverified, 'Unreviewed Brand')).id, unverified);

  const result = await loadDrawingMetadata(db, [good, shared, unverified, 'DRW-ABSENT']);
  assert.deepEqual(Object.keys(result), [good]);
  assert.equal(result[good].physical.productDimensions.widthMm, 50);
  assert.equal(result[good].physical.productDimensions.reviewStatus, 'pending');
  assert.doesNotMatch(JSON.stringify(result), /unitPrice|price|cost/i);
  assert.deepEqual((await db.catalogItem.findUnique({ where: { id: row.id } }))!.updatedAt, row.updatedAt, 'the catalogue record is untouched');
});

test('the drawing metadata route rejects anonymous and oversized requests', async t => {
  const { POST } = await import('../../app/api/catalog/drawing-metadata/route');
  const session = t.mock.method(auth, 'getServerSession', async () => null);
  const call = (partNumbers: unknown) => POST(new Request('http://local/x', { method: 'POST', body: JSON.stringify({ partNumbers }) }));
  assert.equal((await call(['A'])).status, 401);
  session.mock.mockImplementation(async () => ({ user: { id: 'u', role: 'ESTIMATOR' } }) as never);
  assert.equal((await call(Array.from({ length: 61 }, (_, index) => 'P' + index))).status, 400);
  assert.equal((await call([])).status, 400);
  assert.equal((await call(['DRW-ABSENT'])).status, 200);
});
