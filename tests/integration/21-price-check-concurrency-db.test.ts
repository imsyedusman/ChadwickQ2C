import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ownDatabase } from './helpers/own-database';
import { checkPrices, setPricePolicy } from '../../lib/suppliers/pricing-store';
import { parsePrice } from '../../lib/suppliers/schneider-response';

const retained = { SCHNEIDER_PRICE_RETENTION_APPROVED: 'true' };
const client = { getNetPrice: async (reference: string, quantity: number) => parsePrice({ catalogNumber: reference, quantity,
  currencyCode: 'AUD', netPrice: 90, totalNetPrice: 90, listPrice: 180, priceDate: new Date().toISOString() }, reference, quantity, {}, new Date()) };

test('simultaneous price checks all store, even before any supplier record exists', async t => {
  const db = await ownDatabase(t);
  const rows = await Promise.all(Array.from({ length: 8 }, () => db.catalogItem.create({ data: {
    brand: 'Schneider Electric', partNumber: 'CC-' + randomUUID(), description: 'Synthetic', unitPrice: 100, category: 'Local',
  } })));
  // Every reference once, then one reference twice at the same moment.
  const references = [...rows.map(row => row.partNumber!), rows[0].partNumber!];
  const results = await Promise.all(references.map(reference => checkPrices(db, client, { actor: 'admin', references: [reference], env: retained })));
  assert.deepEqual(results.map(([result]) => result.code ?? result.status), references.map(() => 'checked'));
  assert.deepEqual([await db.supplier.count(), await db.manufacturer.count(), await db.supplierAccount.count(),
    await db.manufacturerProduct.count(), await db.supplierProduct.count(), await db.supplierPriceObservation.count()], [1, 1, 1, 8, 8, 9]);
});

test('simultaneous first policies for different products all save', async t => {
  const db = await ownDatabase(t);
  const rows = await Promise.all(Array.from({ length: 6 }, () => db.catalogItem.create({ data: {
    brand: 'Schneider Electric', partNumber: 'CP-' + randomUUID(), description: 'Synthetic', unitPrice: 100, category: 'Local',
  } })));
  const outcomes = await Promise.allSettled(rows.map(row => setPricePolicy(db, 'admin', row.id,
    { mode: 'MANUAL', maxPercent: null, maxAbsolute: null, manualException: false, expectedRevision: null }, 'Synthetic')));
  assert.deepEqual(outcomes.map(outcome => outcome.status), rows.map(() => 'fulfilled'));
});
