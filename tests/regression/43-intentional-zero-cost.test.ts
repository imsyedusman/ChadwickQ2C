import * as auth from 'next-auth/next';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { catalogueCost } from '../../lib/catalogue-cost';
import { priceBlockers, type ObservationFacts } from '../../lib/suppliers/pricing';

const root = path.join(__dirname, '../..');
const base = { hasComponents: false, approvedZero: false };

test('a recorded intentional-zero decision makes a zero cost deliberate, and nothing else does', () => {
  assert.equal(catalogueCost({ unitPrice: 0, ...base, declaredZero: true }).state, 'zero-by-design');
  assert.equal(catalogueCost({ unitPrice: 0, ...base, declaredZero: false }).state, 'not-set');
  assert.equal(catalogueCost({ unitPrice: 0, ...base }).state, 'not-set');
});

test('a declaration never overrides a real cost or an invalid one', () => {
  assert.deepEqual(catalogueCost({ unitPrice: 10, ...base, declaredZero: true }), { state: 'priced', amount: 10 });
  assert.equal(catalogueCost({ unitPrice: -1, ...base, declaredZero: true }).state, 'not-set');
  assert.equal(catalogueCost({ unitPrice: Number.NaN, ...base, declaredZero: true }).state, 'not-set');
});

const facts: ObservationFacts = {
  currency: 'AUD', requestedQuantity: 1, netAmount: 90, listAmount: null, unitOfMeasure: 'EA', priceBasisQuantity: 1,
  taxTreatment: 'TAX_EXCLUSIVE', accountKnown: true, retrievedAt: new Date('2026-12-12T11:00:00Z'), sourcePriceDate: null,
};
const product = { partNumber: 'X1', category: 'Contactors', isCopperPriced: false, hasComponents: false, formulaPriced: false };
const now = new Date('2026-12-12T12:00:00Z');

test('a supplier price cannot silently replace an intentional zero cost', () => {
  assert.ok(priceBlockers({ ...product, intentionalZero: true }, facts, now).hard.includes('INTENTIONAL_ZERO'));
  assert.deepEqual(priceBlockers({ ...product, intentionalZero: false }, facts, now), { hard: [], unverified: [] });
  assert.deepEqual(priceBlockers(product, facts, now), { hard: [], unverified: [] });
});

test('the zero-cost table is additive and the migration backfills nothing', () => {
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  assert.match(schema, /model CatalogueZeroCostDecision \{/);
  const dir = fs.readdirSync(path.join(root, 'prisma/migrations')).find(name => /zero_cost/.test(name));
  assert.ok(dir, 'migration present');
  const sql = fs.readFileSync(path.join(root, 'prisma/migrations', dir!, 'migration.sql'), 'utf8').replace(/^--.*$/gm, '').replace(/ON UPDATE CASCADE/g, '');
  assert.match(sql, /CREATE TABLE "CatalogueZeroCostDecision"/);
  assert.doesNotMatch(sql, /ALTER TABLE "CatalogItem"|UPDATE |INSERT INTO|DROP /i);
  assert.match(sql, /CHECK/);
});

test('zero-cost review needs an administrator before reading the request', async t => {
  const { GET, POST } = await import('../../app/api/admin/catalogue/zero-costs/route');
  const session = t.mock.method(auth, 'getServerSession', async () => null);
  let read = false;
  const request = () => { const value = new Request('http://local/x', { method: 'POST', body: '{}' }); value.json = async () => { read = true; return {}; }; return value; };
  assert.equal((await GET(new Request('http://local/x'))).status, 401);
  assert.equal((await POST(request())).status, 401);
  session.mock.mockImplementation(async () => ({ user: { id: 'u', role: 'ESTIMATOR', permissions: ['catalog:manage'] } }) as never);
  assert.equal((await GET(new Request('http://local/x'))).status, 403);
  assert.equal((await POST(request())).status, 403);
  assert.equal(read, false);
});

test('pricing calculation code is untouched by zero-cost handling', () => {
  for (const file of ['lib/pricing.ts', 'lib/pricing-calc.ts', 'lib/pricing-service.ts', 'lib/catalog-refresh.ts']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /zero-cost|ZeroCost|catalogueCost/);
  }
});
