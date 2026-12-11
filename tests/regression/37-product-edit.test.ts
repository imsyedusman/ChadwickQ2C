import assert from 'node:assert/strict';
import test from 'node:test';
import { productChanges, productDraft } from '../../lib/product-edit';

const product = { description: 'Breaker', category: 'Switchboard', subcategory: null, meterType: null, notes: null, unitPrice: 10, labourHours: 0.5 };

test('only edited fields are sent, with numbers as numbers', () => {
  const draft = { ...productDraft(product), unitPrice: '12.5', notes: 'Check' };
  assert.deepEqual(productChanges(product, draft), { changes: { unitPrice: 12.5, notes: 'Check' }, error: null });
  assert.deepEqual(productChanges(product, productDraft(product)), { changes: {}, error: null });
});

test('blank descriptions and invalid or negative numbers are refused', () => {
  assert.match(productChanges(product, { ...productDraft(product), description: ' ' }).error!, /Description/);
  assert.match(productChanges(product, { ...productDraft(product), unitPrice: '' }).error!, /price/i);
  assert.match(productChanges(product, { ...productDraft(product), labourHours: '-1' }).error!, /Labour/);
});
