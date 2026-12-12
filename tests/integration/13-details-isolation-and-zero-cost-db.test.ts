import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { loadProductDetails } from '../../lib/catalogue-details';
import { decideZeroCost, listAmbiguousZeros, ZeroCostError } from '../../lib/catalogue-zero-cost';
import { checkPrices, listPricing } from '../../lib/suppliers/pricing-store';
import { parsePrice } from '../../lib/suppliers/schneider-response';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());

const now = new Date('2026-12-12T12:00:00Z');
const SECRET = 31.4159;

async function pricedProduct() {
  const partNumber = 'ISO-' + randomUUID();
  const row = await db.catalogItem.create({ data: { brand: 'Schneider Electric', partNumber, description: 'Isolation fixture', unitPrice: 50, category: 'Local' } });
  const client = { getNetPrice: async (reference: string, quantity: number) => parsePrice({
    catalogNumber: reference, quantity, currencyCode: 'AUD', netPrice: SECRET, totalNetPrice: SECRET, listPrice: 99, priceDate: now.toISOString() }, reference, quantity, {}, now) };
  await checkPrices(db, client, { actor: 'admin', references: [partNumber], now, env: { SCHNEIDER_PRICE_RETENTION_APPROVED: 'true' } });
  return row;
}

test('supplier prices never appear in product details for an unprivileged viewer', async () => {
  const row = await pricedProduct();
  const hidden = await loadProductDetails(db, row.id, { canViewSupplierPricing: false, now });
  assert.equal(hidden!.supplierPricing, null);
  assert.doesNotMatch(JSON.stringify(hidden), /31\.4159|netAmount/);
  const shown = await loadProductDetails(db, row.id, { canViewSupplierPricing: true, now });
  assert.equal(shown!.supplierPricing?.netAmount, SECRET);
});

test('the details route gates supplier pricing by role and permission against the real database', async t => {
  const auth = require('next-auth/next');
  const row = await pricedProduct();
  const { GET } = await import('../../app/api/catalog/[id]/details/route');
  const session = t.mock.method(auth, 'getServerSession', async () => null);
  const call = async (user: unknown) => {
    session.mock.mockImplementation(async () => (user ? { user } : null));
    const response = await GET(new Request('http://local/x'), { params: Promise.resolve({ id: row.id }) });
    return { status: response.status, text: await response.text() };
  };
  assert.equal((await call(null)).status, 401);
  for (const user of [{ id: 'e', role: 'ESTIMATOR', permissions: ['quotes:edit'] }, { id: 'e', role: 'ESTIMATOR' }]) {
    const result = await call(user);
    assert.equal(result.status, 200);
    assert.doesNotMatch(result.text, /31\.4159|supplierPricing":\{/);
  }
  for (const user of [{ id: 'm', role: 'ESTIMATOR', permissions: ['catalog:manage'] }, { id: 'a', role: 'ADMIN' }]) {
    const result = await call(user);
    assert.equal(result.status, 200);
    assert.match(result.text, /31\.4159/);
  }
});

test('an unknown product is a 404 and an oversized id a 400', async t => {
  const auth = require('next-auth/next');
  t.mock.method(auth, 'getServerSession', async () => ({ user: { id: 'a', role: 'ADMIN' } }));
  const { GET } = await import('../../app/api/catalog/[id]/details/route');
  assert.equal((await GET(new Request('http://local/x'), { params: Promise.resolve({ id: randomUUID() }) })).status, 404);
  assert.equal((await GET(new Request('http://local/x'), { params: Promise.resolve({ id: 'x'.repeat(80) }) })).status, 400);
});

test('ambiguous legacy zeros are listed until an administrator decides, and decisions do not change prices', async () => {
  const zero = await db.catalogItem.create({ data: { brand: 'Acme', partNumber: 'Z-' + randomUUID(), description: 'Legacy zero', unitPrice: 0 } });
  const composite = await db.catalogItem.create({ data: { brand: 'Acme', partNumber: 'C-' + randomUUID(), description: 'Composite', unitPrice: 0, components: [{ partNumber: 'A', quantity: 1 }] } });
  const priced = await db.catalogItem.create({ data: { brand: 'Acme', partNumber: 'P-' + randomUUID(), description: 'Priced', unitPrice: 5 } });
  const ids = async () => (await listAmbiguousZeros(db, { take: 100000 })).rows.map(item => item.id);
  const before = await ids();
  assert.ok(before.includes(zero.id));
  assert.ok(!before.includes(composite.id) && !before.includes(priced.id));

  await assert.rejects(decideZeroCost(db, 'admin', { catalogueId: priced.id, intentional: true, reason: 'Free item supplied by customer' }), (e: unknown) => e instanceof ZeroCostError && e.code === 'NOT_ZERO');
  await assert.rejects(decideZeroCost(db, 'admin', { catalogueId: composite.id, intentional: true, reason: 'Free item supplied by customer' }), (e: unknown) => e instanceof ZeroCostError && e.code === 'COMPOSITE');
  await assert.rejects(decideZeroCost(db, 'admin', { catalogueId: zero.id, intentional: true, reason: ' ' }), (e: unknown) => e instanceof ZeroCostError && e.code === 'REASON_REQUIRED');

  await decideZeroCost(db, 'admin', { catalogueId: zero.id, intentional: true, reason: 'Customer-supplied item, no cost' });
  assert.ok(!(await ids()).includes(zero.id));
  const details = await loadProductDetails(db, zero.id, { canViewSupplierPricing: false, now });
  assert.equal(details!.cost.state, 'zero-by-design');
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: zero.id } })).unitPrice, 0);
});

test('a decision lapses when the cost stops being zero and a reviewed-missing zero stays unpriced', async () => {
  const row = await db.catalogItem.create({ data: { brand: 'Acme', partNumber: 'L-' + randomUUID(), description: 'Lapse', unitPrice: 0 } });
  await decideZeroCost(db, 'admin', { catalogueId: row.id, intentional: false, reason: 'Price still to be sourced' });
  assert.equal((await loadProductDetails(db, row.id, { canViewSupplierPricing: false, now }))!.cost.state, 'not-set');
  await decideZeroCost(db, 'admin', { catalogueId: row.id, intentional: true, reason: 'Confirmed free of charge' });
  await db.catalogItem.update({ where: { id: row.id }, data: { unitPrice: 12 } });
  const details = await loadProductDetails(db, row.id, { canViewSupplierPricing: false, now });
  assert.equal(details!.cost.state, 'priced');
});

test('pricing review blocks a supplier price over an intentional zero', async () => {
  const partNumber = 'IZ-' + randomUUID();
  const row = await db.catalogItem.create({ data: { brand: 'Schneider Electric', partNumber, description: 'Intentional zero', unitPrice: 0 } });
  await decideZeroCost(db, 'admin', { catalogueId: row.id, intentional: true, reason: 'Free issue item' });
  const client = { getNetPrice: async (reference: string, quantity: number) => parsePrice({
    catalogNumber: reference, quantity, currencyCode: 'AUD', netPrice: 10, totalNetPrice: 10, listPrice: 20, priceDate: now.toISOString() }, reference, quantity, {}, now) };
  await checkPrices(db, client, { actor: 'admin', references: [partNumber], now, env: { SCHNEIDER_PRICE_RETENTION_APPROVED: 'true' } });
  const [listed] = (await listPricing(db, { search: partNumber, now })).rows;
  assert.equal(listed.costState, 'zero-by-design');
  assert.ok(listed.blockers?.hard.includes('INTENTIONAL_ZERO'));
  assert.equal(listed.action, 'BLOCKED');
});
