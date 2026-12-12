import assert from 'node:assert/strict';
import test from 'node:test';
import { planRefresh, type RefreshCatalogue, type RefreshItem } from '../../lib/catalog-refresh';
import { calculateBoardTotals } from '../../lib/pricing-calc';

const item = (over: Partial<RefreshItem> = {}): RefreshItem => ({
  id: 'i1', name: 'PN-1', description: 'Old', subcategory: 'Sub', unitPrice: 100, labourHours: 1, quantity: 2, ...over,
});
const cat = (over: Partial<RefreshCatalogue> = {}): RefreshCatalogue => ({
  id: 'c1', partNumber: 'PN-1', description: 'Old', subcategory: 'Sub', category: 'Contactors', unitPrice: 100, labourHours: 1,
  isCopperPriced: false, totalCopperWeightKgPerMeter: null, ...over,
});
const plan = (items: RefreshItem[], catalogue: RefreshCatalogue[], formula: string[] = []) =>
  planRefresh({ items, catalogue, copperPrice: 15, isFormulaPriced: name => formula.includes(name) });

test('unchanged lines are not listed and the digest is stable', () => {
  const result = plan([item()], [cat()]);
  assert.deepEqual(result.lines, []);
  assert.equal(plan([item()], [cat()]).digest, result.digest);
});

test('price, labour and description changes are previewed with line impact', () => {
  const { lines } = plan([item()], [cat({ unitPrice: 110, labourHours: 2, description: 'New' })]);
  assert.equal(lines.length, 1);
  assert.deepEqual({ ...lines[0] }, { itemId: 'i1', name: 'PN-1', quantity: 2, oldUnitPrice: 100, newUnitPrice: 110, oldLabourHours: 1, newLabourHours: 2,
    descriptionChanged: true, newDescription: 'New', newSubcategory: 'Sub', materialDelta: 20, labourHoursDelta: 2, held: null });
});

test('ambiguous catalogue part numbers are skipped, never guessed', () => {
  assert.deepEqual(plan([item()], [cat({ id: 'a', unitPrice: 5 }), cat({ id: 'b', unitPrice: 6 })]).lines, []);
});

test('a zero catalogue price is held back and the line keeps its price', () => {
  const { lines } = plan([item()], [cat({ unitPrice: 0, labourHours: 3 })]);
  assert.equal(lines[0].held, 'MISSING_PRICE');
  assert.equal(lines[0].newUnitPrice, 100);
  assert.equal(lines[0].materialDelta, 0);
});

test('copper priced rows use the live copper context', () => {
  const { lines } = plan([item({ name: 'BB-1', unitPrice: 1 })], [cat({ partNumber: 'BB-1', category: 'Busbar', isCopperPriced: true, totalCopperWeightKgPerMeter: 2, unitPrice: 1 })]);
  assert.ok(lines[0].newUnitPrice > 1);
});

test('formula priced lines only sync metadata and never change price or labour', () => {
  const result = plan([item({ name: 'FORMULA' })], [cat({ partNumber: 'FORMULA', unitPrice: 999, labourHours: 9, description: 'Fresh' })], ['FORMULA']);
  assert.deepEqual(result.lines, []);
  assert.deepEqual(result.metadata.map(entry => [entry.itemId, entry.description]), [['i1', 'Fresh']]);
});

test('the preview impact flows through the existing pricing calculation including labour and margin', () => {
  const settings = { labourRate: 100, consumablesPct: 0, overheadPct: 0, engineeringPct: 0, targetMarginPct: 20, gstPct: 10, roundingIncrement: 1, copperPricePerKg: 15 };
  const before = calculateBoardTotals([{ name: 'PN-1', quantity: 2, unitPrice: 100, labourHours: 1 }], settings, false);
  const after = calculateBoardTotals([{ name: 'PN-1', quantity: 2, unitPrice: 110, labourHours: 1 }], settings, false);
  assert.equal(after.materialCost - before.materialCost, 20);
  assert.ok(after.sellPrice > before.sellPrice);
  assert.equal(after.labourCost, before.labourCost);
});
