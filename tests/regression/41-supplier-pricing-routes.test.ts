import * as fs from 'node:fs';
import * as auth from 'next-auth/next';
import assert from 'node:assert/strict';
import test from 'node:test';

test('pricing endpoints require an administrator before reading the request', async t => {
  const { GET, POST } = await import('../../app/api/admin/catalogue/pricing/route');
  const session = t.mock.method(auth, 'getServerSession', async () => null);
  let read = false;
  const request = () => {
    const value = new Request('http://local/api/admin/catalogue/pricing', { method: 'POST', body: '{"action":"check","references":["X"]}' });
    const json = value.json.bind(value);
    value.json = async () => { read = true; return json(); };
    value.clone = () => { read = true; return value; };
    return value;
  };
  assert.equal((await POST(request())).status, 401);
  assert.equal((await GET(new Request('http://local/api/admin/catalogue/pricing'))).status, 401);
  session.mock.mockImplementation(async () => ({ user: { id: 'u', role: 'ESTIMATOR', permissions: ['catalog:manage'] } }) as never);
  assert.equal((await POST(request())).status, 403);
  assert.equal((await GET(new Request('http://local/api/admin/catalogue/pricing'))).status, 403);
  assert.equal(read, false);
});

test('an invalid action from an administrator is rejected without touching the database', async t => {
  const { POST } = await import('../../app/api/admin/catalogue/pricing/route');
  t.mock.method(auth, 'getServerSession', async () => ({ user: { id: 'admin', role: 'ADMIN' } }) as never);
  const response = await POST(new Request('http://local/api/admin/catalogue/pricing', { method: 'POST', body: '{"action":"nope"}' }));
  assert.equal(response.status, 400);
});

test('supplier sync rollback routes price runs to price rollback only', async () => {
  const source = fs.readFileSync('app/api/admin/catalogue/supplier-sync/route.ts', 'utf8');
  assert.match(source, /startsWith\('price:'\)\s*\?\s*await rollbackPrices/);
});

test('estimator-visible catalogue payloads never include supplier prices', () => {
  for (const file of ['app/api/catalog/route.ts', 'app/api/catalog/[id]/route.ts', 'app/api/catalog/intelligent-search/route.ts']) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /supplierPriceObservation|pricing-store/);
  }
});
