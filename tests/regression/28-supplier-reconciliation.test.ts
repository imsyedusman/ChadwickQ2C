import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { makePreview, runPreview, assertFreshPreview } from '../../lib/suppliers/reconciliation';
import type { PreviewSnapshot } from '../../lib/suppliers/reconciliation';
import { SchneiderClient } from '../../lib/suppliers/schneider-client';
import { SupplierApiError } from '../../lib/suppliers/schneider-response';

// Previews stamp the retrieval time. A frozen clock keeps equality checks between two previews deterministic.
mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-12T00:00:00Z') });
import type { SupplierProductDetail } from '../../lib/suppliers/schneider-response';

const detail = (part: string, changes: Partial<SupplierProductDetail> = {}): SupplierProductDetail => ({
  manufacturer: 'Manufacturer X', manufacturerPartNumber: part, supplierReference: null,
  descriptions: [{ locale: 'eng', short: 'Source description', long: null }], lifecycle: 'UNVERIFIED',
  sourceStatus: { code: 'others', validFrom: null, expirationDate: null, commercialStatuses: [] },
  etim: [], assets: [], relationships: [], specifications: {},
  ...changes,
});
const row = (partNumber: string, props: Partial<PreviewSnapshot['rows'][number]> = {}) => ({
  id: partNumber, partNumber, brand: 'Manufacturer X', description: 'Source description',
  updatedAt: '2026-12-11T01:00:00Z', components: null, ...props,
});
const snapshot: PreviewSnapshot = {
  aliases: [{ alias: 'Manufacturer X', manufacturerId: 'm' }, { alias: 'MX', manufacturerId: 'm' }],
  rows: [], links: [], coveragePopulation: 100,
};
const make = (products: SupplierProductDetail[], state = snapshot, references = products.map(p => p.manufacturerPartNumber)) =>
  makePreview(references, products, state, { manufacturerId: 'm' });

test('candidates require literal text equality and protect differing or overridden descriptions', () => {
  const state = { ...snapshot, rows: [
    row('001-A'), row('B', { brand: 'MX', description: 'Legacy description ' }), row('C', { description: 'Historical' }), row('D', { description: 'Old' }),
  ], links: [
    { manufacturerId: 'm', partNumber: 'C', catalogueId: 'C', revision: 3, lifecycle: 'CURRENT' as const, policies: [{ field: 'DESCRIPTION' as const, mode: 'OVERRIDE' as const, overrideValue: 'Private override' }] },
    { manufacturerId: 'm', partNumber: 'D', catalogueId: 'D', revision: 4, lifecycle: 'CURRENT' as const, policies: [{ field: 'DESCRIPTION' as const, mode: 'MANUFACTURER' as const, overrideValue: null }] },
  ] };
  const result = make(['001-A', 'B', 'C', 'D'].map(p => detail(p)), state);
  assert.deepEqual(result.entries.map(e => e.fields.DESCRIPTION?.action), ['supplier-managed-candidate', 'review', 'protected-override', 'propose-update']);
  assert.equal(result.entries[1].fields.DESCRIPTION?.proposed, null);
  assert.equal(result.entries[1].fields.NAME?.action, 'review');
  assert.equal(result.entries[2].fields.DESCRIPTION?.current, 'Private override');
  assert.equal(result.entries[3].fields.DESCRIPTION?.proposed, 'Source description');
  assert.ok(result.entries[3].protectedFields.includes('unitPrice'));
  assert.ok(result.entries[3].approvals.includes('text-update'));
  assert.doesNotMatch(JSON.stringify(result.summary), /001-A|Private override|Source description/);
});

test('separates supplier duplicates, catalogue ambiguity, unverified identities, composite and unseen references', () => {
  const products = [detail('DUP'), detail('DUP'), detail('AMB'), detail('UNKNOWN', { manufacturer: 'Unverified' }),
    detail('KIT'), detail('NEW'), detail('WRONG'), detail('001-B')];
  const state = { ...snapshot, rows: [
    row('AMB'), row('AMB', { id: 'second', brand: 'MX' }),
    row('KIT', { components: '[{"partNumber":"CHILD","quantity":2}]' }),
    row('WRONG', { brand: 'Another brand' }), row('1-B'),
  ] };
  const result = make(products, state, [...new Set([...products.map(p => p.manufacturerPartNumber), 'OMITTED'])]);
  assert.deepEqual(Object.fromEntries(result.entries.map(e => [e.reference, e.status])), {
    '001-B': 'new-candidate', AMB: 'ambiguous', DUP: 'duplicate', KIT: 'composite',
    NEW: 'new-candidate', OMITTED: 'unreturned', UNKNOWN: 'unverified-manufacturer', WRONG: 'ambiguous',
  });
  assert.deepEqual(result.entries.find(e => e.reference === 'KIT')?.fields, {});
  assert.ok(result.entries.find(e => e.reference === 'NEW')?.approvals.includes('activation'));
});

test('reports explicit discontinuation and grouped replacements, and leaves expiry-only signals unverified', () => {
  const withdrawn = detail('A', { sourceStatus: { code: 'others', validFrom: null, expirationDate: '2026-12-11',
    commercialStatuses: [{ locale: 'eng', text: 'Discontinued' }] },
    relationships: [{ kind: 'replacement', targetReference: 'NEXT', quantity: 2, groupKey: 'u' }, { kind: 'accessories', targetReference: 'ACC', quantity: 1 }] });
  const uncertain = detail('B', { sourceStatus: { ...withdrawn.sourceStatus, commercialStatuses: [] } });
  const result = make([withdrawn, uncertain], { ...snapshot, rows: [row('A'), row('B')] });
  assert.equal(result.entries[0].lifecycle, 'DISCONTINUED');
  assert.equal(result.entries[0].replacements[0].targetReference, 'NEXT');
  assert.equal(result.entries[0].replacements.length, 1);
  assert.ok(result.entries[0].approvals.includes('retirement'));
  assert.equal(result.entries[1].lifecycle, 'UNVERIFIED');
});

test('fingerprints deterministic previews and rejects changed rows, aliases, policies, new conflicts and incomplete runs', async () => {
  const state = { ...snapshot, rows: [row('A'), row('B')] };
  const preview = make([detail('A'), detail('B')], state);
  assert.deepEqual(preview, make([detail('B'), detail('A')], { ...state, rows: [...state.rows].reverse() }));
  assert.doesNotThrow(() => assertFreshPreview(preview, state));
  for (const changed of [
    { ...state, rows: [row('A', { updatedAt: 'changed' }), row('B')] },
    { ...state, rows: [...state.rows, row('A', { id: 'alias', brand: 'MX' })] },
    { ...state, aliases: [...state.aliases, { alias: 'brand', manufacturerId: 'm' }] },
    { ...state, links: [{ manufacturerId: 'm', partNumber: 'A', catalogueId: 'A', revision: 1, lifecycle: 'CURRENT' as const, policies: [] }] },
  ]) assert.throws(() => assertFreshPreview(preview, changed), /STALE_PREVIEW/);
  const partial = await runPreview(['A'], { getProducts: async () => { throw new Error('private'); } }, async () => state, { manufacturerId: 'm' });
  assert.throws(() => assertFreshPreview(partial, state), /INCOMPLETE_PREVIEW/);
});

test('bounds work, distinguishes omissions from failures, recovers after a failed batch, and stops on exhausted rate limits', async () => {
  const calls: string[][] = [];
  const client = { getProducts: async (batch: readonly string[]) => {
    calls.push([...batch]);
    if (batch.includes('C')) throw new Error('private data');
    if (batch.includes('E')) throw new SupplierApiError('HTTP_ERROR', 429);
    return [detail(batch[0])];
  } };
  const result = await runPreview(['G', 'F', 'E', 'D', 'A', 'B', 'C', 'A'], client, async () => snapshot,
    { manufacturerId: 'm', batchSize: 2 });
  assert.deepEqual(calls, [['A', 'B'], ['C', 'D'], ['E', 'F']]);
  assert.deepEqual(result.entries.map(e => e.status), ['new-candidate', 'unreturned', 'unavailable', 'unavailable', 'unavailable', 'unavailable', 'not-attempted']);
  assert.equal(result.summary.plannedRequests, 4);
  assert.equal(result.summary.attemptedRequests, 3);
  assert.equal(result.summary.duplicateInputs, 1);
  assert.equal(result.summary.requested, 7);
  assert.doesNotMatch(JSON.stringify(result), /private data/);
  await assert.rejects(runPreview(Array.from({ length: 21 }, (_, i) => String(i)), client, async () => snapshot, { manufacturerId: 'm' }), /INVALID_PREVIEW_SCOPE/);
});

test('cancels active reads without scheduling any later batch', async () => {
  const controller = new AbortController();
  let count = 0;
  const result = await runPreview(['A', 'B'], {
    async getProducts(_batch, signal) {
      count++;
      assert.equal(signal, controller.signal);
      controller.abort();
      throw new Error('secret');
    },
  }, async () => snapshot, { manufacturerId: 'm', batchSize: 1, signal: controller.signal });
  assert.equal(count, 1);
  assert.equal(result.summary.stopReason, 'cancelled');
  assert.equal(result.entries[1].status, 'not-attempted');
});

test('the Schneider detail request aborts a stalled production-shaped fetch', async () => {
  const controller = new AbortController();
  let attempted = false;
  const client = new SchneiderClient({
    baseUrl: 'https://api.se.com', clientId: 'fixture', clientSecret: 'fixture-secret', supplierId: 'fixture', supplierIdType: 'specific',
    buyerId: 'fixture', buyerIdType: 'specific', minimumIntervalMs: 0,
  }, { fetch: async (url, options) => {
    if (String(url).endsWith('/token')) return Response.json({ access_token: 'fixture-token', expires_in: 3600 });
    attempted = true;
    controller.abort();
    assert.equal(options?.signal?.aborted, true);
    throw new Error('private body');
  } });
  await assert.rejects(client.getProducts(['A'], controller.signal), { code: 'CANCELLED' });
  assert.ok(attempted);
});

test('classifies a Schneider batch with duplicate returned references as an unusable duplicate response', async () => {
  const product = { manufacturer: { name: 'Manufacturer X' }, identifiers: { manufacturerPID: 'A' } };
  const client = new SchneiderClient({
    baseUrl: 'https://api.se.com', clientId: 'fixture', clientSecret: 'fixture-secret', supplierId: 'fixture', supplierIdType: 'specific',
    buyerId: 'fixture', buyerIdType: 'specific', minimumIntervalMs: 0,
  }, { fetch: async url => String(url).endsWith('/token')
    ? Response.json({ access_token: 'fixture-token', expires_in: 3600 })
    : Response.json({ products: [product, product] }) });
  const preview = await runPreview(['A'], client, async () => snapshot, { manufacturerId: 'm' });
  assert.equal(preview.entries[0].status, 'unavailable');
  assert.equal(preview.entries[0].failure, 'duplicate-response');
  assert.equal(preview.summary.complete, false);
});

test('competing upstream descriptions require review without selecting one by response ordering', () => {
  const alternatives = [{ locale: 'eng', short: 'First', long: null }, { locale: 'eng', short: 'Second', long: null }];
  const state = { ...snapshot, rows: [row('A')] };
  const preview = make([detail('A', { descriptions: alternatives })], state);
  assert.deepEqual(preview, make([detail('A', { descriptions: [...alternatives].reverse() })], state));
  assert.equal(preview.entries[0].fields.DESCRIPTION?.action, 'review');
  assert.deepEqual(preview.entries[0].fields.DESCRIPTION?.upstreamChoices, ['First', 'Second']);
  assert.ok(preview.entries[0].approvals.includes('legacy-review'));
});

test('reports proposed new text privately and estimates coverage and normalized storage', () => {
  const preview = make([detail('NEW')]);
  const { summary } = preview;
  assert.equal(preview.entries[0].fields.DESCRIPTION?.proposed, 'Source description');
  assert.equal(summary.requestedCoverage, 1);
  assert.equal(summary.estimatedChanges.newCandidates, 1);
  assert.equal(summary.storage.projectedCatalogueJsonBytes, summary.storage.sampleBytes * 100);
  assert.doesNotMatch(JSON.stringify(summary), /Source description|Manufacturer X/);
});

test('includes documented follow-up references as replacement suggestions without inferring discontinuation', () => {
  const result = make([detail('A', { relationships: [{ kind: 'followup', targetReference: 'SUCCESSOR', quantity: null }] })],
    { ...snapshot, rows: [row('A')] });
  assert.equal(result.entries[0].lifecycle, 'UNVERIFIED');
  assert.equal(result.entries[0].replacements[0]?.kind, 'followup');
  assert.ok(result.entries[0].approvals.includes('replacement-review'));
});
