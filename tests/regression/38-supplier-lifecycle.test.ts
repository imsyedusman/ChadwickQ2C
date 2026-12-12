import * as auth from 'next-auth/next';
import assert from 'node:assert/strict';
import test from 'node:test';
import { lifecycleObservation, parseActivation } from '../../lib/suppliers/lifecycle-evidence';

const sourceStatus = { code: null, validFrom: null, expirationDate: null, commercialStatuses: [] };
const now = new Date('2026-12-12T00:00:00Z');

test('missing evidence, old products and expiry dates do not mark a product discontinued', () => {
  assert.equal(lifecycleObservation(undefined, [], '001', now), null);
  assert.equal(lifecycleObservation({ ...sourceStatus, code: 'old_product', expirationDate: '2026-01-01' }, [], '001', now)?.status, 'UNVERIFIED');
  assert.equal(lifecycleObservation({ ...sourceStatus, code: 'new_product', validFrom: '2027-01-01' }, [], '001', now)?.status, 'UNVERIFIED');
});

test('retains explicit supplier status and only confirmed successor references', () => {
  const observation = lifecycleObservation({
    ...sourceStatus, code: 'others', commercialStatuses: [{ locale: 'en-AU', text: 'Discontinued' }],
  }, [
    { kind: 'followup', targetReference: '002', quantity: 1 },
    { kind: 'accessories', targetReference: '003', quantity: null },
    { kind: 'replacement', targetReference: '001', quantity: null },
  ], '001', now);
  assert.equal(observation?.status, 'DISCONTINUED');
  assert.deepEqual(observation?.replacements.map(item => item.targetReference), ['002']);
  assert.equal(observation?.retrievedAt, now.toISOString());
  assert.equal(lifecycleObservation({ ...sourceStatus, code: 'core_product' }, [], '001', now)?.status, 'CURRENT');
});

test('activation requires explicit estimating configuration and approved finite costs', () => {
  const valid = { category: 'Switchboard', subcategory: 'Contactors', labourHours: 1, unitPrice: 50,
    approvedCost: true, configuration: 'STANDARD', nameOverride: 'Local label' };
  assert.equal(parseActivation(valid).nameOverride, 'Local label');
  for (const change of [{ approvedCost: false }, { labourHours: -1 }, { unitPrice: '50' },
    { category: ' ' }, { subcategory: '' }, { configuration: 'AUTO_ADD' }, { unitPrice: Infinity }]) {
    assert.throws(() => parseActivation({ ...valid, ...change }), /INVALID_SELECTION/);
  }
});

test('lifecycle review and activation require administrator access', async t => {
  const { GET, POST } = await import('../../app/api/admin/catalogue/supplier-sync/route');
  const session = t.mock.method(auth, 'getServerSession', async () => null);
  const url = 'http://local/api/admin/catalogue/supplier-sync?view=lifecycle';
  const apply = () => new Request(url, { method: 'POST', body: '{"action":"lifecycle","ticket":"invalid","choices":[],"reason":"test"}' });
  assert.equal((await POST(apply())).status, 401);
  session.mock.mockImplementation(async () => ({ user: { id: 'estimator', role: 'ESTIMATOR', permissions: ['catalog:manage'] } }) as never);
  assert.equal((await GET(new Request(url))).status, 403);
  assert.equal((await POST(apply())).status, 403);
});
