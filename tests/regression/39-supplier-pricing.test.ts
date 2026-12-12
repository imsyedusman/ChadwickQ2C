import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareCost, evaluatePolicy, freshness, priceBlockers, type ObservationFacts, type ProductFacts,
} from '../../lib/suppliers/pricing';
import { parsePrice } from '../../lib/suppliers/schneider-response';

const now = new Date('2026-12-12T12:00:00Z');
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
const verified: ObservationFacts = {
  currency: 'AUD', requestedQuantity: 1, netAmount: 90, listAmount: 150, unitOfMeasure: 'EA', priceBasisQuantity: 1,
  taxTreatment: 'TAX_EXCLUSIVE', accountKnown: true, retrievedAt: hoursAgo(1), sourcePriceDate: hoursAgo(1),
};
const plain: ProductFacts = { partNumber: 'X1', category: 'Contactors', isCopperPriced: false, hasComponents: false, formulaPriced: false };
const policy = { mode: 'AUTOMATIC' as const, manualException: false, maxPercent: 10, maxAbsolute: 20 };
const autoOn = { automaticEnabled: true };

test('comparison reports absolute and percentage change from the approved cost', () => {
  assert.deepEqual(compareCost(100, verified), { comparable: true, noApprovedCost: false, delta: -10, percent: -10, direction: 'down' });
  assert.equal(compareCost(90, verified).direction, 'same');
  assert.equal(compareCost(0.1 + 0.2, { ...verified, netAmount: 0.3 }).direction, 'same');
});

test('a missing or zero approved cost has no percentage and a missing supplier price is never zero', () => {
  const none = compareCost(0, verified);
  assert.equal(none.noApprovedCost, true);
  assert.equal(none.percent, null);
  assert.equal(none.delta, null);
  for (const netAmount of [null, 0, -1, Number.NaN]) {
    const result = compareCost(100, { ...verified, netAmount });
    assert.equal(result.comparable, false);
    assert.equal(result.delta, null);
    assert.ok(priceBlockers(plain, { ...verified, netAmount }, now).hard.includes('MISSING_PRICE'));
  }
});

test('other currencies and quantity tiers are not comparable with the unit cost', () => {
  assert.equal(compareCost(100, { ...verified, currency: 'NZD' }).comparable, false);
  assert.equal(compareCost(100, { ...verified, requestedQuantity: 20 }).comparable, false);
});

test('list price is never used as a cost fallback', () => {
  const result = compareCost(100, { ...verified, netAmount: null, listAmount: 150 });
  assert.equal(result.comparable, false);
  assert.equal(result.delta, null);
});

test('freshness uses retrieval and supplier effective dates, not catalogue edits', () => {
  assert.equal(freshness({ retrievedAt: hoursAgo(2), sourcePriceDate: hoursAgo(3) }, now).level, 'fresh');
  assert.equal(freshness({ retrievedAt: hoursAgo(48), sourcePriceDate: hoursAgo(48) }, now).level, 'aging');
  assert.equal(freshness({ retrievedAt: hoursAgo(24 * 30), sourcePriceDate: null }, now).level, 'stale');
  assert.equal(freshness({ retrievedAt: null, sourcePriceDate: null }, now).level, 'unknown');
  // Retrieved moments ago but priced for an old date: the effective date governs.
  assert.equal(freshness({ retrievedAt: hoursAgo(1), sourcePriceDate: hoursAgo(24 * 30) }, now).level, 'stale');
});

test('unknown GST, unit of measure or account context are recorded as unverified', () => {
  const blockers = priceBlockers(plain, { ...verified, taxTreatment: 'UNVERIFIED', unitOfMeasure: null, priceBasisQuantity: null, accountKnown: false }, now);
  assert.deepEqual(blockers.unverified.sort(), ['ACCOUNT_UNKNOWN', 'GST_UNVERIFIED', 'UOM_UNKNOWN']);
  assert.deepEqual(blockers.hard, []);
  assert.deepEqual(priceBlockers(plain, verified, now), { hard: [], unverified: [] });
});

test('GST-inclusive prices, stale observations and unsafe catalogue rows are hard blockers', () => {
  assert.ok(priceBlockers(plain, { ...verified, taxTreatment: 'TAX_INCLUSIVE' }, now).hard.includes('GST_INCLUSIVE'));
  assert.ok(priceBlockers(plain, { ...verified, retrievedAt: hoursAgo(30) }, now).hard.includes('STALE_OBSERVATION'));
  assert.ok(priceBlockers({ ...plain, isCopperPriced: true }, verified, now).hard.includes('COPPER_PRICED'));
  assert.ok(priceBlockers({ ...plain, hasComponents: true }, verified, now).hard.includes('COMPOSITE'));
  assert.ok(priceBlockers({ ...plain, formulaPriced: true }, verified, now).hard.includes('FORMULA_PRICED'));
  assert.ok(priceBlockers({ ...plain, category: 'Busbar' }, verified, now).hard.includes('AUTO_REPRICED_BUSBAR'));
  assert.ok(priceBlockers({ ...plain, partNumber: 'BB-100' }, verified, now).hard.includes('AUTO_REPRICED_BUSBAR'));
});

const decide = (overrides: Partial<Parameters<typeof evaluatePolicy>[0]> = {}) => evaluatePolicy({
  policy, comparison: compareCost(100, verified), blockers: { hard: [], unverified: [] }, environment: autoOn, ...overrides,
});

test('automatic application requires every condition', () => {
  assert.equal(decide().action, 'AUTO_APPLY');
  assert.equal(decide({ environment: { automaticEnabled: false } }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ policy: { ...policy, manualException: true } }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ policy: { ...policy, maxPercent: null } }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ policy: { ...policy, maxAbsolute: null } }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ policy: { ...policy, maxPercent: 5 } }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ policy: { ...policy, maxAbsolute: 5 } }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ comparison: compareCost(0, verified) }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ blockers: { hard: [], unverified: ['GST_UNVERIFIED'] } }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ blockers: { hard: ['COMPOSITE'], unverified: [] } }).action, 'BLOCKED');
});

test('manual policy never auto-applies and approval needs an exception reason', () => {
  assert.equal(decide({ policy: { ...policy, mode: 'MANUAL' } }).action, 'MANUAL_ONLY');
  assert.equal(decide({ policy: { ...policy, mode: 'APPROVAL_REQUIRED' } }).action, 'NEEDS_APPROVAL');
  assert.equal(decide({ policy: null }).action, 'NEEDS_APPROVAL');
});

test('a live-shaped NetPrice response can never trigger automatic application', () => {
  const quote = parsePrice({ catalogNumber: 'TPRST025', quantity: 1, currencyCode: 'AUD', netPrice: 12.5, totalNetPrice: 12.5,
    listPrice: 20, priceDate: '2026-12-12T01:00:00Z' }, 'TPRST025', 1, {}, now);
  const facts: ObservationFacts = { ...quote, accountKnown: false };
  const result = decide({ comparison: compareCost(10, facts), blockers: priceBlockers(plain, facts, now) });
  assert.notEqual(result.action, 'AUTO_APPLY');
  assert.deepEqual(priceBlockers(plain, facts, now).unverified.sort(), ['ACCOUNT_UNKNOWN', 'GST_UNVERIFIED', 'UOM_UNKNOWN']);
});

test('commercial semantics stay unverified unless explicitly configured', async () => {
  const { commercialSemantics } = await import('../../lib/suppliers/pricing');
  assert.deepEqual(commercialSemantics({}), { taxTreatment: 'UNVERIFIED', unitOfMeasure: null, priceBasisQuantity: null });
  assert.deepEqual(commercialSemantics({ SCHNEIDER_NETPRICE_TAX_TREATMENT: 'guess', SCHNEIDER_NETPRICE_UOM_CONFIRMED: 'each 1' }),
    { taxTreatment: 'UNVERIFIED', unitOfMeasure: null, priceBasisQuantity: null });
  assert.deepEqual(commercialSemantics({ SCHNEIDER_NETPRICE_TAX_TREATMENT: 'TAX_EXCLUSIVE', SCHNEIDER_NETPRICE_UOM_CONFIRMED: 'EA' }),
    { taxTreatment: 'TAX_EXCLUSIVE', unitOfMeasure: 'EA', priceBasisQuantity: 1 });
});

test('account scope is an opaque key and never contains the SAP number', async () => {
  const { accountScope } = await import('../../lib/suppliers/pricing-env');
  assert.deepEqual(accountScope({}), { key: 'buyer-default', known: false });
  const scoped = accountScope({ SCHNEIDER_NETPRICE_SAP_ACCOUNT: '0012345678' });
  assert.equal(scoped.known, true);
  assert.match(scoped.key, /^sap:[a-f0-9]{16}$/);
  assert.ok(!scoped.key.includes('12345678'));
});
