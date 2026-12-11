import assert from 'node:assert/strict';
import test from 'node:test';
import { groupImports } from '../../lib/import-history';
import { mapImportRows, suggestMapping, strategiesForImport } from '../../lib/excel-import';

const at = (minute: number) => new Date(Date.UTC(2026, 8, 8, 0, minute));
const record = (id: string, minute: number, extra: object = {}) => ({
  id, filename: 'prices.xlsx', brand: 'NHP', userId: 'u1', timestamp: at(minute),
  itemsCreated: 1, itemsUpdated: 2, fieldsChangedCount: 3, status: 'SUCCESS', ...extra,
});

test('chunked uploads of one file read as one import', () => {
  const grouped = groupImports([record('c', 4), record('b', 2), record('a', 0)]);
  assert.equal(grouped.length, 1);
  assert.deepEqual(
    { batches: grouped[0].batches, created: grouped[0].itemsCreated, updated: grouped[0].itemsUpdated, fields: grouped[0].fieldsChangedCount, at: grouped[0].timestamp },
    { batches: 3, created: 3, updated: 6, fields: 9, at: at(4) },
  );
});

test('separate files, users or sittings stay separate, and a failure is not hidden', () => {
  const grouped = groupImports([
    record('d', 90), record('c', 5, { status: 'FAILED' }), record('b', 4), record('a', 3, { userId: 'u2' }),
  ]);
  assert.deepEqual(grouped.map(entry => entry.batches), [1, 2, 1]);
  assert.equal(grouped[1].status, 'FAILED');
});

test('suggests columns from familiar headings', () => {
  assert.deepEqual(suggestMapping(['Material Reference', 'Product Description', 'Price Break 1', 'HOURS', 'CATEGORY 1', 'CATEGORY 2', 'CATEGORY 3']), {
    partNumber: 'Material Reference', description: 'Product Description', unitPrice: 'Price Break 1', labourHours: 'HOURS',
    category1: 'CATEGORY 1', category2: 'CATEGORY 2', category3: 'CATEGORY 3',
  });
});

test('maps rows, parses prices, falls back to the part number and drops rows without one', () => {
  const mapping = { partNumber: 'Ref', description: 'Desc', unitPrice: 'Price', labourHours: 'Hrs' };
  const rows = mapImportRows([
    { Ref: ' A1 ', Price: '$1,234.50', Hrs: '0.5' },
    { Ref: '', Desc: 'no reference' },
    { Ref: 'B2', Desc: ' Breaker ' },
  ], mapping, 'NHP');
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map(row => [row.partNumber, row.description, row.unitPrice, row.labourHours]),
    [['A1', 'A1', 1234.5, 0.5], ['B2', 'Breaker', null, null]],
  );
  assert.ok(rows.every(row => row.brand === 'NHP' && row.category));
});

test('unmapped fields are ignored during the import', () => {
  const strategies = strategiesForImport({ unitPrice: 'ALWAYS_UPDATE', description: 'PREFER_EXISTING' }, { partNumber: 'Ref', unitPrice: 'Price' });
  assert.equal(strategies.unitPrice, 'ALWAYS_UPDATE');
  for (const field of ['description', 'labourHours', 'category1', 'category2', 'category3']) assert.equal(strategies[field], 'IGNORE');
});
