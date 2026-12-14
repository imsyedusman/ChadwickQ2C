import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { describeSupplierError } from '../../lib/suppliers/preview-service';
import { SchneiderClient, schneiderConfig } from '../../lib/suppliers/schneider-client';
import { parseListingStream, parsePrice, SupplierApiError } from '../../lib/suppliers/schneider-response';
import { loadPrivateNetPriceAccount } from '../../lib/suppliers/schneider-server';

const baseConfig = {
  baseUrl: 'https://api.se.com', clientId: 'id', clientSecret: 'secret',
  supplierId: 'Schneider_AU', supplierIdType: 'specific' as const,
  buyerId: 'Buyer AU_AU', buyerIdType: 'specific' as const,
  netPriceAccount: '0000135232',
  minimumIntervalMs: 0, maxRetries: 0,
};
const token = () => Response.json({ access_token: 'tok', expires_in: 3600, token_type: 'Bearer' });
const buyer401 = () => Response.json({
  code: 'UNAUTHORIZED',
  userMessage: 'Not authorized',
  developerMessage: 'Unauthorized access for the Supplier and Buyer.',
  moreInfo: '',
}, { status: 401 });
const detail = (...refs: string[]) => Response.json({
  products: refs.map(ref => ({ manufacturer: { name: 'Schneider Electric' }, identifiers: { manufacturerPID: ref } })),
});

test('out-of-scope product 401 is distinguished from buyer auth failure via one bounded probe', async () => {
  const seen: string[][] = [];
  const counted: string[] = [];
  const client = new SchneiderClient({ ...baseConfig, probeReference: 'LC1D09M7' }, {
    onRequest: op => counted.push(op),
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      const refs = new URL(String(input)).searchParams.getAll('product-reference');
      seen.push(refs);
      if (refs.includes('LC1D09M7')) return detail('LC1D09M7');
      return buyer401();
    },
  });

  // Unknown reference triggers 401, probe of LC1D09M7 succeeds -> returns [] instead of BUYER_UNAUTHORIZED.
  assert.deepEqual(await client.getProducts(['UNKNOWN-999']), []);
  assert.deepEqual(seen, [['UNKNOWN-999'], ['LC1D09M7']]);
  assert.deepEqual(counted, ['token', 'catalogue', 'catalogue']);
});

test('a learned known-valid reference disambiguates subsequent out-of-scope 401s without extra config', async () => {
  const seen: string[][] = [];
  const client = new SchneiderClient(baseConfig, {
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      const refs = new URL(String(input)).searchParams.getAll('product-reference');
      seen.push(refs);
      if (refs.includes('LC1D09M7')) return detail('LC1D09M7');
      return buyer401();
    },
  });

  assert.equal((await client.getProducts(['LC1D09M7'])).length, 1);
  assert.deepEqual(await client.getProducts(['OUT-OF-SCOPE-1']), []);
  assert.deepEqual(seen, [['LC1D09M7'], ['OUT-OF-SCOPE-1'], ['LC1D09M7']]);
});

test('genuine buyer 401 still fails as BUYER_UNAUTHORIZED when the probe also fails or is already in the batch', async () => {
  let probeCalls = 0;
  const failing = new SchneiderClient({ ...baseConfig, probeReference: 'LC1D09M7' }, {
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      probeCalls++;
      return buyer401();
    },
  });
  await assert.rejects(failing.getProducts(['UNKNOWN-1']), { code: 'BUYER_UNAUTHORIZED', status: 401 });
  assert.equal(probeCalls, 2, 'original request plus one bounded probe');

  probeCalls = 0;
  await assert.rejects(failing.getProducts(['LC1D09M7']), { code: 'BUYER_UNAUTHORIZED', status: 401 });
  assert.equal(probeCalls, 1, 'no redundant probe when the batch already contained the probe reference');
});

test('partial and unordered batch responses reconcile by exact manufacturer part number', async () => {
  const client = new SchneiderClient(baseConfig, {
    fetch: async input => String(input).endsWith('/token') ? token() : detail('002-B', '001-A'),
  });
  const result = await client.getProducts(['001-A', 'MISSING', '002-B']);
  assert.deepEqual(result.map(p => p.manufacturerPartNumber), ['002-B', '001-A']);

  const mismatched = new SchneiderClient(baseConfig, {
    fetch: async input => String(input).endsWith('/token') ? token() : detail('001-a'),
  });
  await assert.rejects(mismatched.getProducts(['001-A']), { code: 'INVALID_RESPONSE' });
});

test('parseListingStream parses chunked large delta responses with bounded memory and refuses paging or huge items', async () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({
    identifiers: { gtin: String(3389110000000 + i), productReference: `REF-${i}` },
    delta: i % 3 === 0 ? 'NEW' : i % 3 === 1 ? 'UPDATE' : 'DELETE',
  }));
  const json = JSON.stringify({
    supplierID: 'Schneider_AU',
    customerID: 'Buyer AU_AU',
    products: items,
  });
  const encoded = new TextEncoder().encode(json);
  // Feed in tiny 37-byte slices to stress-test chunk boundaries mid-token and mid-key.
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < encoded.length; offset += 37) {
        controller.enqueue(encoded.subarray(offset, offset + 37));
      }
      controller.close();
    },
  });
  const parsed = await parseListingStream(stream, 10 * 1024 * 1024);
  assert.equal(parsed.length, 5000);
  assert.deepEqual(parsed[0], { reference: 'REF-0', change: 'NEW' });
  assert.deepEqual(parsed[1], { reference: 'REF-1', change: 'UPDATE' });
  assert.deepEqual(parsed[2], { reference: 'REF-2', change: 'DELETE' });

  // Refuses paging key immediately.
  const paged = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"products":[{"identifiers":{"productReference":"A"},"delta":"UPDATE"}],"nextPage":"2"}'));
      controller.close();
    },
  });
  await assert.rejects(parseListingStream(paged, 1024 * 1024), { code: 'INVALID_RESPONSE' });

  // Refuses an oversized single product object (e.g. accidental full-data listing).
  const hugeItem = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`{"products":[{"identifiers":{"productReference":"A"},"blob":"${'x'.repeat(70_000)}"}]}`));
      controller.close();
    },
  });
  await assert.rejects(parseListingStream(hugeItem, 10 * 1024 * 1024), { code: 'INVALID_RESPONSE' });
});

test('listing requests send Cache-Control: no-cache and detect stale Age or Date headers', async () => {
  const now = Date.parse('2026-12-14T00:00:00Z');
  let sentCacheControl: string | null = null;
  const freshClient = new SchneiderClient(baseConfig, {
    now: () => now,
    fetch: async (input, init) => {
      if (String(input).endsWith('/token')) return token();
      sentCacheControl = new Headers(init?.headers).get('cache-control');
      return new Response(JSON.stringify({ products: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', Date: 'Mon, 14 Dec 2026 00:00:00 GMT' },
      });
    },
  });
  await freshClient.getChanges('2026-12-13');
  assert.equal(sentCacheControl, 'no-cache');
  assert.equal(freshClient.lastListingFreshness()?.cached, false);

  const staleAgeClient = new SchneiderClient(baseConfig, {
    now: () => now,
    fetch: async input => String(input).endsWith('/token') ? token()
      : new Response(JSON.stringify({ products: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', Age: '3600', Date: 'Mon, 14 Dec 2026 00:00:00 GMT' },
        }),
  });
  await staleAgeClient.getChanges('2026-12-13');
  assert.equal(staleAgeClient.lastListingFreshness()?.cached, true);
  assert.equal(staleAgeClient.lastListingFreshness()?.ageSeconds, 3600);

  const staleDateClient = new SchneiderClient(baseConfig, {
    now: () => now,
    fetch: async input => String(input).endsWith('/token') ? token()
      : new Response(JSON.stringify({ products: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', Date: 'Sun, 13 Dec 2026 23:00:00 GMT' },
        }),
  });
  await staleDateClient.getChanges('2026-12-13');
  assert.equal(staleDateClient.lastListingFreshness()?.cached, true);
});

test('discontinued zero-price NetPrice responses are treated as PRICE_UNAVAILABLE', () => {
  // Exact shape returned by Schneider NetPrice V1 for blocked/discontinued SKU A9F74106.
  assert.throws(
    () => parsePrice({
      catalogNumber: 'A9F74106',
      productNumber: '3606480079450',
      productDescription: 'DISCONTINUED MCB',
      quantity: 1,
      netPrice: 0,
      currencyCode: 'AUD',
      priceDate: '2026-12-13T23:31:44Z',
      minOrderQuantity: 1,
      warningMessages: [],
      errorMessages: [],
    }, 'A9F74106', 1, {}, new Date('2026-12-13T23:31:45Z')),
    { code: 'PRICE_UNAVAILABLE' },
  );
  assert.equal(describeSupplierError(new SupplierApiError('PRICE_UNAVAILABLE')).code, 'PRICE_UNAVAILABLE');
});

test('explicit SAP customer account is validated, sent on NetPrice, and fails fast on Invalid_CustomerId', async () => {
  // Rejects accidentally configuring the Catalog buyer ID as the NetPrice SAP account.
  assert.throws(() => new SchneiderClient({ ...baseConfig, netPriceAccount: baseConfig.buyerId }), { code: 'INVALID_CONFIG' });

  const parsed = schneiderConfig({
    SCHNEIDER_API_BASE_URL: baseConfig.baseUrl,
    SCHNEIDER_CLIENT_ID: baseConfig.clientId,
    SCHNEIDER_CLIENT_SECRET: baseConfig.clientSecret,
    SCHNEIDER_SUPPLIER_ID: baseConfig.supplierId,
    SCHNEIDER_SUPPLIER_ID_TYPE: 'specific',
    SCHNEIDER_CUSTOMER_ID: baseConfig.buyerId,
    SCHNEIDER_CUSTOMER_ID_TYPE: 'specific',
    SCHNEIDER_NETPRICE_SAP_ACCOUNT: ' 0000135232 ',
    SCHNEIDER_PROBE_REFERENCE: ' LC1D09M7 ',
  });
  assert.equal(parsed.netPriceAccount, '0000135232');
  assert.equal(parsed.probeReference, 'LC1D09M7');

  // HTTP 400 Invalid_CustomerId maps to INVALID_CONFIG for fast failure.
  const badAccountClient = new SchneiderClient(baseConfig, {
    fetch: async input => String(input).endsWith('/token') ? token()
      : Response.json({ code: 'Invalid_CustomerId', userMessage: 'Invalid', developerMessage: 'Customer IDs do not exist' }, { status: 400 }),
  });
  await assert.rejects(badAccountClient.getNetPrice('LC1D09M7', 1), { code: 'INVALID_CONFIG', status: 400 });

  // loadPrivateNetPriceAccount ignores private local files in production and isolated test mode.
  const dir = mkdtempSync(join(tmpdir(), 'q2c-sap-env-'));
  try {
    const file = join(dir, '.env.netprice');
    writeFileSync(file, 'SCHNEIDER_NETPRICE_SAP_ACCOUNT=0000135232\n', 'utf8');
    const prod: Record<string, string | undefined> = { NODE_ENV: 'production' };
    assert.equal(loadPrivateNetPriceAccount(prod, file), undefined);
    assert.equal(prod.SCHNEIDER_NETPRICE_SAP_ACCOUNT, undefined);
    const prodWithEnv: Record<string, string | undefined> = { NODE_ENV: 'production', SCHNEIDER_NETPRICE_SAP_ACCOUNT: '0000135232' };
    assert.equal(loadPrivateNetPriceAccount(prodWithEnv, file), '0000135232');
    const isolated: Record<string, string | undefined> = { Q2C_TEST_ISOLATED: '1' };
    assert.equal(loadPrivateNetPriceAccount(isolated, file), undefined);
    const dev: Record<string, string | undefined> = { NODE_ENV: 'development' };
    assert.equal(loadPrivateNetPriceAccount(dev, file), '0000135232');
    assert.equal(dev.SCHNEIDER_NETPRICE_SAP_ACCOUNT, '0000135232');
    const preset: Record<string, string | undefined> = { SCHNEIDER_NETPRICE_SAP_ACCOUNT: '0000999999' };
    assert.equal(loadPrivateNetPriceAccount(preset, file), '0000999999');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('temporary or inconclusive probe failures are never misclassified as BUYER_UNAUTHORIZED', async () => {
  // 1. Probe hits 503 (transient server error) -> surfaces HTTP_ERROR 503, not BUYER_UNAUTHORIZED.
  const serverErr = new SchneiderClient({ ...baseConfig, probeReference: 'LC1D09M7' }, {
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      const refs = new URL(String(input)).searchParams.getAll('product-reference');
      return refs.includes('LC1D09M7') ? new Response('', { status: 503 }) : buyer401();
    },
  });
  await assert.rejects(serverErr.getProducts(['UNKNOWN-1']), { code: 'HTTP_ERROR', status: 503 });

  // 2. Probe hits 429 rate limit -> surfaces HTTP_ERROR 429 with retryAfterMs, not BUYER_UNAUTHORIZED.
  const throttled = new SchneiderClient({ ...baseConfig, probeReference: 'LC1D09M7' }, {
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      const refs = new URL(String(input)).searchParams.getAll('product-reference');
      return refs.includes('LC1D09M7') ? new Response('', { status: 429, headers: { 'Retry-After': '60' } }) : buyer401();
    },
  });
  await assert.rejects(throttled.getProducts(['UNKNOWN-1']), (err: SupplierApiError) => err.code === 'HTTP_ERROR' && err.status === 429 && err.retryAfterMs === 60_000);

  // 3. Probe hits network failure -> surfaces NETWORK_ERROR, not BUYER_UNAUTHORIZED.
  const netErr = new SchneiderClient({ ...baseConfig, probeReference: 'LC1D09M7' }, {
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      const refs = new URL(String(input)).searchParams.getAll('product-reference');
      if (refs.includes('LC1D09M7')) throw new TypeError('fetch failed');
      return buyer401();
    },
  });
  await assert.rejects(netErr.getProducts(['UNKNOWN-1']), { code: 'NETWORK_ERROR' });

  // 4. Probe hits daily budget exhaustion -> surfaces BUDGET_EXHAUSTED, not BUYER_UNAUTHORIZED.
  let acquires = 0;
  const budgetErr = new SchneiderClient({ ...baseConfig, probeReference: 'LC1D09M7' }, {
    limiter: {
      acquire: async endpoint => {
        if (endpoint === 'catalogue' && ++acquires === 2) throw new SupplierApiError('BUDGET_EXHAUSTED', 429);
      },
      penalise: () => {},
    },
    fetch: async input => String(input).endsWith('/token') ? token() : buyer401(),
  });
  await assert.rejects(budgetErr.getProducts(['UNKNOWN-1']), { code: 'BUDGET_EXHAUSTED', status: 429 });

  // 5. Probe returns HTTP 200 with empty products (inconclusive) -> surfaces INVALID_RESPONSE, not BUYER_UNAUTHORIZED.
  const inconclusive = new SchneiderClient({ ...baseConfig, probeReference: 'LC1D09M7' }, {
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      const refs = new URL(String(input)).searchParams.getAll('product-reference');
      return refs.includes('LC1D09M7') ? Response.json({ products: [] }) : buyer401();
    },
  });
  await assert.rejects(inconclusive.getProducts(['UNKNOWN-1']), { code: 'INVALID_RESPONSE' });
});
