import * as auth from 'next-auth/next';
import assert from 'node:assert/strict';
import test from 'node:test';
import { isCatalogueReference } from '../../lib/catalogue-deletion';
import { selectedMetadata } from '../../lib/suppliers/sync-metadata';

test('catalogue references match exact IDs and case-insensitive part numbers', () => {
  const matches = isCatalogueReference([{ id: 'id-1', partNumber: '001-A' }]);
  assert.equal(matches('001-a'), true);
  assert.equal(matches('id-1'), true);
  assert.equal(matches('01-A'), false);
});

test('metadata selection never copies prices or protected catalogue fields', () => {
  const evidence = { specifications: { height: 12 }, classifications: [], assets: [], relationships: [],
    manufacturer: 'Synthetic', descriptions: [], prices: [12], labourHours: 7 };
  assert.deepEqual(selectedMetadata(evidence, ['specifications']), { specifications: { height: 12 } });
});

test('compare enforces catalogue management before parsing the request or reading prices', async t => {
  const { POST } = await import('../../app/api/catalog/compare/route');
  const session = t.mock.method(auth, 'getServerSession', async () => null);
  const request = () => new Request('http://local/api/catalog/compare', { method: 'POST', body: '{"items":[]}' });
  assert.equal((await POST(request())).status, 401);
  session.mock.mockImplementation(async () => ({ user: { role: 'ESTIMATOR', permissions: [] } }) as never);
  assert.equal((await POST(request())).status, 403);
  session.mock.mockImplementation(async () => ({ user: { role: 'ESTIMATOR', permissions: ['catalog:manage'] } }) as never);
  assert.equal((await POST(request())).status, 400);
  session.mock.mockImplementation(async () => ({ user: { role: 'ADMIN' } }) as never);
  assert.equal((await POST(request())).status, 400);
});

test('metadata evidence keeps known dimensions and verified relationships and excludes untrusted URLs', async () => {
  const { metadataEvidence } = await import('../../lib/suppliers/sync-metadata');
  const evidence = metadataEvidence({
    manufacturer: 'Synthetic', manufacturerPartNumber: 'X', supplierReference: null, descriptions: [],
    lifecycle: 'UNVERIFIED', sourceStatus: { code: null, validFrom: null, expirationDate: null, commercialStatuses: [] },
    specifications: { logistics: { netHeight: '30 mm', packingUnits: [], price: 123 }, price: 456 },
    etim: [],
    assets: ['https://media.se.com/file', 'https://se.com.example.test/file', 'http://se.com/file'].map(url => ({ url, locales: [], kind: 'image' })),
    relationships: [
      { kind: 'followup', targetReference: 'Y', quantity: 1 },
      { kind: 'followup', targetReference: 'unknown', quantity: 1 },
      { kind: 'followup', targetReference: 'X', quantity: 1 },
      { kind: 'unknown', targetReference: 'Y', quantity: 1 },
    ],
  }, new Set(['X', 'Y']));
  assert.deepEqual(evidence.dimensions, { netHeight: '30 mm' });
  assert.deepEqual(evidence.specifications, {});
  assert.deepEqual(evidence.assets.map(asset => asset.url), ['https://media.se.com/file']);
  assert.deepEqual(evidence.relationships.map(relationship => relationship.targetReference), ['Y']);
});
