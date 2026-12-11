import assert from 'node:assert/strict';
import test from 'node:test';
import { matchCatalogueItem, resolveCatalogueText } from '../../lib/suppliers/catalogue-identity';
import { SchneiderClient, schneiderConfig } from '../../lib/suppliers/schneider-client';

const config = {
  baseUrl: 'https://api.se.com', clientId: 'fake-client', clientSecret: 'fake-secret',
  supplierId: 'fake-supplier', supplierIdType: 'specific' as const,
  buyerId: 'Fake Buyer AU_AU', buyerIdType: 'specific' as const, netPriceAccount: 'fake-account',
  minimumIntervalMs: 0, maxRetries: 0,
};
const token = () => Response.json({ access_token: 'fake-token', token_type: 'Bearer', expires_in: 3600 });
const jsonPrice = (quantity = 1) => ({
  catalogNumber: '001-A', quantity, currencyCode: 'AUD', netPrice: 9.75,
  priceDate: '2026-12-11T06:00:00Z', minOrderQuantity: 1, errorMessages: [],
});
const identity = { manufacturerId: 'm1', partNumber: '001-A' };
const candidates = [
  { id: 'legacy-id', brand: 'Schneider', partNumber: '001-A' },
  { id: 'case', brand: 'Schneider', partNumber: '001-a' },
  { id: 'zeros', brand: 'Schneider', partNumber: '1-A' },
  { id: 'other', brand: 'Other', partNumber: '001-A' },
  { id: 'spaces', brand: 'Schneider', partNumber: ' 001-A' },
];
const aliases = new Map([['Schneider', 'm1'], ['Schneider Electric', 'm1'], ['Other', 'm2']]);

test('matches exact part numbers through explicitly mapped brands and preserves the original ID', () => {
  assert.deepEqual(matchCatalogueItem(identity, candidates, aliases), { status: 'matched', catalogueId: 'legacy-id' });
  assert.deepEqual(matchCatalogueItem(identity, [...candidates, { id: 'duplicate', brand: 'Schneider Electric', partNumber: '001-A' }], aliases), {
    status: 'ambiguous', catalogueIds: ['duplicate', 'legacy-id'],
  });
  assert.deepEqual(matchCatalogueItem({ ...identity, partNumber: '0001-A' }, candidates, aliases), { status: 'unmatched' });
  assert.deepEqual(matchCatalogueItem(identity, [{ id: 'unknown', brand: 'Unknown', partNumber: '001-A' }], aliases), { status: 'review', catalogueIds: ['unknown'] });
});

test('keeps unclassified legacy text and applies each explicitly approved text policy', () => {
  assert.deepEqual(resolveCatalogueText('Legacy wording', 'Supplier wording'), { value: 'Legacy wording', source: 'legacy', needsReview: true });
  assert.deepEqual(resolveCatalogueText(' Legacy wording ', 'Legacy wording'), { value: ' Legacy wording ', source: 'legacy', needsReview: false });
  assert.deepEqual(resolveCatalogueText('Legacy', 'Updated upstream', { mode: 'MANUFACTURER', overrideValue: null }), {
    value: 'Updated upstream', source: 'manufacturer', needsReview: false,
  });
  assert.deepEqual(resolveCatalogueText('Legacy', 'Changed upstream', { mode: 'OVERRIDE', overrideValue: 'Chadwick' }), {
    value: 'Chadwick', source: 'override', needsReview: false,
  });
  assert.deepEqual(resolveCatalogueText('Legacy', null, { mode: 'MANUFACTURER', overrideValue: null }), {
    value: 'Legacy', source: 'legacy', needsReview: false,
  });
});

test('builds the original authenticated requests, coalesces OAuth and renews before expiry', async () => {
  let now = 0;
  let tokens = 0;
  const seen: URL[] = [];
  const client = new SchneiderClient(config, {
    now: () => now,
    fetch: async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error');
      if (url.pathname === '/token') {
        tokens++;
        assert.equal(init?.method, 'POST');
        assert.equal(headers.get('authorization'), 'Basic ' + Buffer.from('fake-client:fake-secret').toString('base64'));
        assert.equal(String(init?.body), 'grant_type=client_credentials');
        return token();
      }
      assert.equal(headers.get('authorization'), 'Bearer fake-token');
      seen.push(url);
      if (url.pathname.endsWith('/products')) return Response.json({
        products: [{ manufacturer: { name: 'Fixture' }, identifiers: { manufacturerPID: '001-A' } }],
      });
      return Response.json(jsonPrice());
    },
  });
  const [catalogue, price] = await Promise.all([client.getProducts(['001-A', '001-B']), client.getNetPrice('001-A', 1)]);
  assert.equal(tokens, 1);
  assert.equal(catalogue[0].manufacturerPartNumber, '001-A');
  assert.equal(catalogue[0].lifecycle, 'UNVERIFIED');
  const request = seen.find(url => url.pathname.endsWith('/products'))!;
  assert.deepEqual(request.searchParams.getAll('product-reference'), ['001-A', '001-B']);
  assert.equal(request.searchParams.get('customerid'), 'Fake Buyer AU_AU');
  assert.equal(request.searchParams.get('etim-version'), 'ETIM-9.0');
  assert.equal(seen.find(url => url.pathname.endsWith('/product-reference'))?.searchParams.get('customer-id'), 'fake-account');
  assert.deepEqual([price.unitOfMeasure, price.priceBasisQuantity, price.taxTreatment, price.standardLeadTime], [null, null, 'UNVERIFIED', null]);
  now = 3_580_000;
  await client.getNetPrice('001-A', 1);
  assert.equal(tokens, 2);
});

test('keeps SAP configuration optional and distinct from the catalogue buyer', () => {
  const loaded = schneiderConfig({
    SCHNEIDER_API_BASE_URL: config.baseUrl, SCHNEIDER_CLIENT_ID: config.clientId,
    SCHNEIDER_CLIENT_SECRET: config.clientSecret, SCHNEIDER_SUPPLIER_ID: config.supplierId,
    SCHNEIDER_SUPPLIER_ID_TYPE: 'specific', SCHNEIDER_CUSTOMER_ID: config.buyerId, SCHNEIDER_CUSTOMER_ID_TYPE: 'specific',
  });
  assert.equal(loaded.buyerId, config.buyerId);
  assert.equal(loaded.netPriceAccount, undefined);
  assert.throws(() => new SchneiderClient({ ...config, baseUrl: 'https://example.com' }));
});

test('validates product reference, quantities and price shape without assuming missing commercial data', async () => {
  const cases = [
    { ...jsonPrice(), catalogNumber: 'different' },
    jsonPrice(2),
    { ...jsonPrice(), currencyCode: 'aud' },
    { ...jsonPrice(), netPrice: '9.75' },
    { ...jsonPrice(), priceDate: '2026-02-30T06:00:00Z' },
    { ...jsonPrice(), errorMessages: ['fake-account fake-token'] },
  ];
  for (const sample of cases) {
    const client = new SchneiderClient(config, { fetch: async input => String(input).endsWith('/token') ? token() : Response.json(sample) });
    await assert.rejects(client.getNetPrice('001-A', 1), { code: 'INVALID_RESPONSE' });
  }
  const response = { ...jsonPrice(), netPriceUOM: 5, standardLeadTime: 10 };
  const client = new SchneiderClient(config, { fetch: async input => String(input).endsWith('/token') ? token() : Response.json(response) });
  const price = await client.getNetPrice('001-A', 1);
  assert.deepEqual([price.sourceNetPriceUom, price.priceBasisQuantity, price.unitOfMeasure, price.standardLeadTime, price.leadTimeUnit], [5, null, null, 10, null]);
});

test('honours Retry-After, caps attempts and logs only safe event fields', async () => {
  let now = 1000;
  let reads = 0;
  const sleeps: number[] = [];
  const events: unknown[] = [];
  const client = new SchneiderClient({ ...config, maxRetries: 2, minimumIntervalMs: 100 }, {
    now: () => now,
    sleep: async ms => { sleeps.push(ms); now += ms; },
    log: event => events.push(event),
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      reads++;
      return new Response('fake-secret fake-account fake-token', { status: 429, headers: { 'Retry-After': '1' } });
    },
  });
  await assert.rejects(client.getNetPrice('001-A', 1), { code: 'HTTP_ERROR', status: 429 });
  assert.equal(reads, 3);
  assert.deepEqual(sleeps, [100, 1000, 1000]);
  assert.doesNotMatch(JSON.stringify(events), /fake-|001-A|https:/);
  assert.match(JSON.stringify(events), /429/);
});

test('refreshes once on a generic 401 and surfaces supplier-buyer authorization without renewal', async () => {
  for (const buyerDenied of [false, true]) {
    let tokens = 0;
    let reads = 0;
    const client = new SchneiderClient(config, {
      fetch: async input => {
        if (String(input).endsWith('/token')) { tokens++; return token(); }
        reads++;
        if (reads === 1) return Response.json({ userMessage: buyerDenied ? 'Unauthorized access for the Supplier and Buyer.' : 'Expired' }, { status: 401 });
        return Response.json({ products: [] });
      },
    });
    if (buyerDenied) await assert.rejects(client.getProducts(['001-A']), { code: 'BUYER_UNAUTHORIZED' });
    else assert.deepEqual(await client.getProducts(['001-A']), []);
    assert.equal(tokens, buyerDenied ? 1 : 2);
  }
});

test('times out stalled body reads and rejects unbounded catalogue requests', async () => {
  let requests = 0;
  const client = new SchneiderClient({ ...config, timeoutMs: 25 }, {
    fetch: async (input, init) => {
      requests++;
      if (String(input).endsWith('/token')) return token();
      return new Response(new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.error(new Error('fake-token')), { once: true });
        },
      }));
    },
  });
  await assert.rejects(client.getProducts([]), { code: 'INVALID_REQUEST' });
  assert.equal(requests, 0);
  await assert.rejects(client.getNetPrice('001-A', 1), { code: 'TIMEOUT' });
});

test('validates catalogue identity, extracts typed catalogue data and accepts only HTTPS asset URLs', async () => {
  let product: unknown = {
    manufacturer: { name: 'Fixture' }, identifiers: { manufacturerPID: '001-A', supplierPID: 'S-001' },
    status: { statusCode: 'others', commercialStatus: [{ lang: 'eng', value: 'Example' }] },
    descriptions: [{ lang: 'eng', short: 'Contactor' }],
    etim: [{ version: '9', class: 'EC1', features: [{ id: 'EF1', value: { value: 16, unit: 'A' } }] }],
    mimeInfos: [{ type: 'Image', sources: ['https://example.com/image', 'http://example.com/image', 'https://u:p@example.com/image'] }],
    references: [{ type: 'accessories', productReference: 'ACC-1', qty: 2 }],
  };
  const client = new SchneiderClient(config, {
    fetch: async input => String(input).endsWith('/token') ? token() : Response.json({ products: [product] }),
  });
  const [result] = await client.getProducts(['001-A']);
  assert.equal(result.supplierReference, 'S-001');
  assert.equal(result.descriptions[0].short, 'Contactor');
  assert.equal(result.etim[0].features[0].code, 'EF1');
  assert.deepEqual(result.assets.map(asset => asset.url), ['https://example.com/image']);
  assert.equal(result.relationships[0].targetReference, 'ACC-1');
  product = { manufacturer: { name: 'Fixture' }, identifiers: { manufacturerPID: 'WRONG' } };
  await assert.rejects(client.getProducts(['001-A']), { code: 'INVALID_RESPONSE' });
});

test('preserves specification extensions and grouped replacement quantities without inferring lifecycle', async () => {
  const productSpecifications = { category: [{ characteristics: [{ charKey: 'CURRENT', values: [{ lang: 'eng', value: ['16 A'] }] }] }] };
  const client = new SchneiderClient(config, { fetch: async input => String(input).endsWith('/token') ? token() : Response.json({
    products: [{
      manufacturer: { name: 'Fixture' }, identifiers: { manufacturerPID: '001-A' },
      status: { statusCode: 'others', expirationDate: '2026-12-11' },
      productSpecifications,
      etim: [{ version: '9', class: 'EC1', features: [
        { id: 'RANGE', value: [4, 8], unit: 'EU1' },
        { id: 'FLAG', value: false },
        { id: 'CODE', value: 'EV001234' },
      ] }],
      substitutions: [{ replacementType: 'kit', ranking: 1, details: { oldQty: 3, substitutionGroups: [
        { productReference: 'NEXT-1', newQty: 1 }, { productReference: 'NEXT-2', newQty: 2 },
      ] } }],
    }],
  }) });
  const [product] = await client.getProducts(['001-A']);
  assert.equal(product.lifecycle, 'UNVERIFIED');
  assert.equal(product.sourceStatus.expirationDate, '2026-12-11');
  assert.deepEqual(product.specifications.productSpecifications, productSpecifications);
  assert.deepEqual(product.etim[0].features.map(feature => feature.values), [[4, 8], [false], ['EV001234']]);
  assert.deepEqual(product.relationships.map(item => [item.targetReference, item.groupKey, item.quantity, item.sourceQuantity]), [
    ['NEXT-1', '0', 1, 3], ['NEXT-2', '0', 2, 3],
  ]);
});

test('does not retry before a large Retry-After or leak text in transport errors', async () => {
  let reads = 0;
  const sleeps: number[] = [];
  const client = new SchneiderClient({ ...config, maxRetries: 2 }, {
    sleep: async ms => { sleeps.push(ms); },
    fetch: async input => {
      if (String(input).endsWith('/token')) return token();
      reads++;
      return new Response('fake-account', { status: 503, headers: { 'Retry-After': '120' } });
    },
  });
  await assert.rejects(client.getNetPrice('001-A', 1), { code: 'HTTP_ERROR', status: 503, message: 'HTTP_ERROR (HTTP 503)' });
  assert.equal(reads, 1);
  assert.deepEqual(sleeps, []);
  const failing = new SchneiderClient(config, { fetch: async () => { throw new Error('fake-secret fake-token'); } });
  await assert.rejects(failing.getNetPrice('001-A', 1), { code: 'NETWORK_ERROR', message: 'NETWORK_ERROR' });
});

test('bounds Catalogue batches and rejects duplicate or malformed returned products', async () => {
  let requests = 0;
  const product = { manufacturer: { name: 'Fixture' }, identifiers: { manufacturerPID: '001-A' } };
  let body: unknown = { products: [product, product] };
  const client = new SchneiderClient({ ...config, maxCatalogueReferences: 1 }, { fetch: async input => {
    requests++;
    return String(input).endsWith('/token') ? token() : Response.json(body);
  } });
  await assert.rejects(client.getProducts(['001-A', '001-B']), { code: 'INVALID_REQUEST' });
  assert.equal(requests, 0);
  await assert.rejects(client.getProducts(['001-A']), { code: 'INVALID_RESPONSE' });
  body = { products: [null] };
  await assert.rejects(client.getProducts(['001-A']), { code: 'INVALID_RESPONSE' });
});
