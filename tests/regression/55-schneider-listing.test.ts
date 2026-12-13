import assert from 'node:assert/strict';
import test from 'node:test';
import { SchneiderClient } from '../../lib/suppliers/schneider-client';
import { SupplierApiError } from '../../lib/suppliers/schneider-response';

const config = { baseUrl: 'https://api.se.com', clientId: 'id', clientSecret: 'secret', supplierId: 's', supplierIdType: 'specific' as const,
  buyerId: 'b', buyerIdType: 'specific' as const, minimumIntervalMs: 0, maxRetries: 0 };
const token = () => Response.json({ access_token: 't', expires_in: 3600, token_type: 'Bearer' });
function client(body: unknown, urls: URL[] = []) {
  return new SchneiderClient(config, { fetch: async input => {
    if (String(input).endsWith('/token')) return token();
    urls.push(new URL(String(input)));
    return body instanceof Response ? body : Response.json(body);
  } });
}
const scope = (...references: string[]) => ({ products: references.map(commercialReference => ({ identifiers: { commercialReference, gtin: '1' } })) });

test('the scope list sends only the identity parameters and reads commercial references', async () => {
  const urls: URL[] = [];
  assert.deepEqual(await client(scope('A', 'B', 'A'), urls).getScope(), ['A', 'B']);
  assert.deepEqual([...urls[0].searchParams.keys()].sort(), ['customerid', 'customerid-type', 'supplierid', 'supplierid-type']);
});

test('the change query is date based, never names a product, and reads the productReference field', async () => {
  const urls: URL[] = [];
  const changes = await client({ products: [{ identifiers: { productReference: 'A' }, delta: 'NEW' }, { identifiers: { productReference: 'B' }, delta: 'DELETE' }] }, urls)
    .getChanges('2026-12-01');
  assert.deepEqual(changes, [{ reference: 'A', change: 'NEW' }, { reference: 'B', change: 'DELETE' }]);
  assert.equal(urls[0].searchParams.get('date-of-reference'), '2026-12-01');
  assert.equal(urls[0].searchParams.get('change-type'), 'all');
  assert.equal(urls[0].searchParams.has('product-reference'), false);
  assert.deepEqual(await client({}).getChanges('2026-12-01'), [], 'the spec does not require a products field');
  await assert.rejects(client({}).getChanges('yesterday'), { code: 'INVALID_REQUEST' });
});

test('a listing that is empty, unreadable or looks paged is refused rather than guessed at', async () => {
  for (const body of [{}, { products: [] }, { products: [{ identifiers: {} }] }, { ...scope('A'), nextPage: '2' }, { ...scope('A'), totalCount: 9 }]) {
    await assert.rejects(client(body).getScope(), { code: 'INVALID_RESPONSE' }, JSON.stringify(body));
  }
});

test('a buyer authorization 401 on scope or delta listing fails fast as BUYER_UNAUTHORIZED', async () => {
  let tokenCalls = 0;
  const unauthorised = new SchneiderClient(config, {
    fetch: async input => {
      if (String(input).endsWith('/token')) {
        tokenCalls++;
        return token();
      }
      return Response.json({ message: 'Unauthorized access for the Supplier and Buyer.' }, { status: 401 });
    },
  });
  await assert.rejects(unauthorised.getScope(), { code: 'BUYER_UNAUTHORIZED', status: 401 });
  await assert.rejects(unauthorised.getChanges('2026-12-01'), { code: 'BUYER_UNAUTHORIZED', status: 401 });
  assert.equal(tokenCalls, 1, 'buyer 401 does not trigger a pointless token renewal');
});

test('a listing may be far larger than a detail response, but is still bounded', async () => {
  const many = scope(...Array.from({ length: 60_000 }, (_, index) => 'SYNTHETIC-' + index));
  assert.equal((await client(many).getScope()).length, 60_000);
  await assert.rejects(client(new Response('x'.repeat(65 * 1024 * 1024))).getScope(), { code: 'INVALID_RESPONSE' });
});

test('each endpoint is paced and cooled down on its own', async () => {
  const { createPacer } = await import('../../lib/suppliers/schneider-limiter');
  let time = 0;
  const waits: number[] = [];
  const pacer = createPacer({ now: () => time, sleep: async ms => { waits.push(ms); time += ms; },
    intervals: async () => ({ token: 0, catalogue: 100, 'net-price': 300, listing: 5000 }) });
  await pacer.acquire('catalogue');
  await pacer.acquire('net-price');
  await pacer.acquire('catalogue');
  assert.deepEqual(waits, [100]);
  pacer.penalise('net-price', 2000);
  await pacer.acquire('catalogue');
  await pacer.acquire('net-price');
  assert.equal(waits.at(-1), 1900, 'only the price endpoint waits out its penalty');
  pacer.penalise('net-price', 120_000);
  await assert.rejects(pacer.acquire('net-price'), (error: SupplierApiError) => error.status === 429 && error.retryAfterMs === 120_000);
});

test('the client asks the shared limiter before every attempt and reports throttling to it', async () => {
  const seen: string[] = [];
  const limiter = { acquire: async (endpoint: string) => { seen.push(endpoint); }, penalise: (endpoint: string, ms: number) => { seen.push(`${endpoint}:${ms}`); } };
  const throttled = new SchneiderClient(config, { limiter, fetch: async input => String(input).endsWith('/token') ? token()
    : new Response('', { status: 429, headers: { 'Retry-After': '90' } }) });
  await assert.rejects(throttled.getProducts(['A']));
  assert.deepEqual(seen, ['token', 'catalogue', 'catalogue:90000']);
});

test('a preview stopped by Q2C’s own allowance does not blame Schneider', async () => {
  const { runPreview } = await import('../../lib/suppliers/reconciliation');
  const preview = await runPreview(['A'], { getProducts: async () => { throw new SupplierApiError('BUDGET_EXHAUSTED', 429); } },
    async () => ({ rows: [], aliases: [], links: [], coveragePopulation: 0 }), { manufacturerId: 'm' });
  assert.equal(preview.summary.stopReason, 'allowance-spent');
});
