import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Board, Item } from '@/context/QuoteContext';
import { placementStatusFor, type ComponentDimensionMetadata } from '@/lib/drawing-placement';
import { buildVisualBoardModel } from '@/lib/visual-board-model';

const item = (overrides: Partial<Item> & { id: string; name: string }): Item => ({
  boardId: 'b', category: 'Switchboard', subcategory: 'Circuit Breakers > MCCB', description: overrides.name, quantity: 1,
  unitPrice: 500, labourHours: 1, cost: 500, notes: null, partNumber: overrides.name, ...overrides,
});
const board = (items: Item[], config: Record<string, unknown> = {}): Board => ({
  id: 'b', quoteId: 'q', name: 'MSB-1', type: 'Main Switchboard', order: 0, description: null, internalNotes: null,
  useCustomDescription: false, hideAutoDescription: false, customDescription: null,
  config: JSON.stringify({ enclosureType: 'Custom', tierCount: 2, boardWidth: 1600, ...config }), items,
});
const verified = (widthMm: number | null, heightMm: number | null, depthMm: number | null): ComponentDimensionMetadata => ({
  widthMm, heightMm, depthMm, provenance: 'manufacturer-etim', reviewStatus: 'pending', manufacturer: 'Schneider Electric',
});
const slotOf = (model: ReturnType<typeof buildVisualBoardModel>, id: string) => model.placement.tiers.flatMap(tier => tier.slots).find(slot => slot.device.item.id === id);

test('manufacturer dimensions are labelled with their source and review status, and clearances are never assumed', () => {
  const model = buildVisualBoardModel(board([item({ id: 'a', name: 'LV431630', description: '250A MCCB Feeder' })]), undefined, undefined, {
    componentDimensionsByPartNumber: { LV431630: verified(105, 161, 86) },
  });
  const dims = slotOf(model, 'a')!.dimensions;
  assert.equal(dims.provenance, 'manufacturer-etim');
  assert.equal(dims.reviewStatus, 'pending');
  assert.match(dims.basis, /Manufacturer ETIM 9 data.*mapping pending Chadwick review/);
  assert.equal(dims.clearances, 'not-stated');
  assert.ok(model.placement.unresolvedConstraints.some(entry => entry.code === 'CLEARANCES_NOT_STATED' && !entry.itemId), 'one layout-level statement that no clearances were applied');
});

test('dimensions stated in a description are an indicative fallback and never count as confirmed', () => {
  const model = buildVisualBoardModel(board([item({ id: 'a', name: 'GEN1', description: 'Feeder 105 x 161 mm' })]));
  const slot = slotOf(model, 'a')!;
  assert.equal(slot.dimensions.provenance, 'description-text');
  assert.match(slot.dimensions.basis, /Stated in the description/i);
  assert.match(slot.dimensions.basis, /orientation assumed/i);
  assert.ok(model.placement.unresolvedConstraints.some(entry => entry.itemId === 'a' && entry.code === 'DIMENSIONS_FROM_DESCRIPTION'));
  assert.equal(placementStatusFor(true, slot.dimensions), 'indicative', 'a confirmed SLD match is not enough without manufacturer dimensions');
  assert.equal(placementStatusFor(true, { ...slot.dimensions, source: 'metadata', provenance: 'manufacturer-etim' }), 'confirmed');
  assert.equal(placementStatusFor(false, { ...slot.dimensions, source: 'metadata', provenance: 'manufacturer-etim' }), 'indicative');
});

test('missing dimensions stay visible as unresolved constraints and are never invented', () => {
  const model = buildVisualBoardModel(board([item({ id: 'a', name: 'NODIM', description: 'Feeder' })]));
  const slot = slotOf(model, 'a')!;
  assert.deepEqual([slot.dimensions.widthMm, slot.dimensions.heightMm, slot.dimensions.depthMm, slot.dimensions.provenance], [null, null, null, 'none']);
  assert.ok(model.placement.unresolvedConstraints.some(entry => entry.itemId === 'a' && entry.code === 'DIMENSIONS_NOT_STATED'));
});

test('tier occupancy counts verified heights only and says when it is incomplete', () => {
  const items = [item({ id: 'a', name: 'P1', description: 'Feeder A' }), item({ id: 'b', name: 'P2', description: 'Feeder B' })];
  const model = buildVisualBoardModel(board(items, { tierCount: 1 }), undefined, undefined, { componentDimensionsByPartNumber: { P1: verified(100, 160, 80) } });
  const [tier] = model.placement.tiers;
  assert.equal(tier.usedHeightMm, 160);
  assert.equal(tier.occupancyComplete, false, 'P2 has no height, so 160 mm is a minimum');
  assert.equal(tier.usableHeightMm, 1800);
  const none = buildVisualBoardModel(board([items[1]], { tierCount: 1 }));
  assert.equal(none.placement.tiers[0].usedHeightMm, null);
});

test('a device deeper than the stated enclosure depth is flagged unallocated, and an unstated depth is reported as unchecked', () => {
  const items = [item({ id: 'deep', name: 'DEEP', description: 'Feeder deep' }), item({ id: 'ok', name: 'SHALLOW', description: 'Feeder shallow' })];
  const dims = { DEEP: verified(100, 160, 400), SHALLOW: verified(100, 160, 120) };
  const checked = buildVisualBoardModel(board(items, { enclosureDepth: 300 }), undefined, undefined, { componentDimensionsByPartNumber: dims });
  assert.deepEqual(checked.placement.unallocatedDevices.map(entry => entry.device.item.id), ['deep']);
  assert.match(checked.placement.unallocatedDevices[0].reason, /400 mm deep.*300 mm/);
  assert.equal(checked.placement.unallocatedDevices[0].cause, 'depth', 'screen and export must not call a depth problem a capacity problem');
  assert.ok(slotOf(checked, 'ok'));
  const unchecked = buildVisualBoardModel(board(items), undefined, undefined, { componentDimensionsByPartNumber: dims });
  assert.equal(unchecked.placement.unallocatedDevices.length, 0);
  assert.ok(unchecked.placement.unresolvedConstraints.some(entry => entry.code === 'DEPTH_NOT_CHECKED'));
  assert.ok(unchecked.placement.unresolvedConstraints.some(entry => entry.code === 'COLUMN_WIDTH_NOT_STATED'), 'device widths are known but the column width is not');
});

test('slot capacity rules for Custom and Cubic enclosures and composite grouping are unchanged', () => {
  const custom = buildVisualBoardModel(board([item({ id: 'a', name: 'A', description: 'Feeder' })]));
  assert.deepEqual([custom.placement.tiers[0].capacitySlots, custom.placement.tiers[0].usableHeightMm], [6, 1800]);
  const cubic = buildVisualBoardModel(board([item({ id: 'a', name: 'A', description: 'Feeder' })], { enclosureType: 'Cubic' }));
  assert.deepEqual([cubic.placement.tiers[0].capacitySlots, cubic.placement.tiers[0].usableHeightMm], [10, 2000]);
  const parent = item({ id: 'p', name: 'LV431630', description: '250A MCCB Feeder' });
  const child = item({ id: 'c', name: 'LV429001', description: 'Shunt trip accessory', subcategory: 'Circuit Breakers > MCCB Accessories', parentItemId: 'p' } as Partial<Item> & { id: string; name: string });
  const grouped = buildVisualBoardModel(board([parent, child]));
  assert.equal(slotOf(grouped, 'p')!.associatedCount, 1);
  assert.equal(slotOf(grouped, 'c'), undefined, 'accessories are grouped under their parent, not placed separately');
});

test('the visual model carries manufacturer data for the inspector and exports without altering any item', () => {
  const items = [item({ id: 'a', name: 'LV431630', description: '250A MCCB Feeder' })];
  const snapshot = JSON.stringify(items);
  const data = { LV431630: { catalogueId: 'c1', partNumber: 'LV431630', manufacturer: 'Schneider Electric', deviceType: null, specifications: [], documents: [],
    physical: { productDimensions: { widthMm: 105, heightMm: 161, depthMm: 86, source: 'manufacturer-etim' as const, reviewStatus: 'pending' as const }, mountingFootprint: { widthModules: null, status: 'not-stated' as const }, clearances: { status: 'not-stated' as const }, packedSize: [] } } };
  const model = buildVisualBoardModel(board(items), undefined, undefined, { manufacturerData: data });
  assert.equal(model.manufacturerData.LV431630.manufacturer, 'Schneider Electric');
  assert.equal(JSON.stringify(items), snapshot, 'dimensions are an overlay, never written into the board items');
  assert.deepEqual(buildVisualBoardModel(board(items)).manufacturerData, {});
});

test('the inspector can look up the placement basis of a placed or unallocated device, and gets nothing for a grouped child', async () => {
  const { placementFor } = await import('@/lib/drawing-placement');
  const items = [item({ id: 'deep', name: 'DEEP', description: 'Feeder deep' }), item({ id: 'ok', name: 'OK', description: 'Feeder ok' })];
  const model = buildVisualBoardModel(board(items, { enclosureDepth: 300 }), undefined, undefined, { componentDimensionsByPartNumber: { DEEP: verified(100, 160, 400), OK: verified(100, 160, 100) } });
  assert.equal(placementFor(model, 'ok')!.dimensions.depthMm, 100);
  assert.equal(placementFor(model, 'deep')!.dimensions.depthMm, 400);
  assert.equal(placementFor(model, 'missing'), null);
  assert.equal(placementFor(null, 'ok'), null);
});

test('the assumed tier height is never used as a measured limit', () => {
  const items = ['a', 'b', 'c'].map(id => item({ id, name: 'T' + id, description: 'Feeder tall' }));
  const dims = Object.fromEntries(items.map(entry => [entry.name, verified(100, 901, 100)]));
  const model = buildVisualBoardModel(board(items, { tierCount: 1 }), undefined, undefined, { componentDimensionsByPartNumber: dims });
  // 901 mm devices take 4 of 6 slots each, so slot rules alone decide what fits.
  assert.deepEqual([model.placement.tiers[0].slots.length, model.placement.unallocatedDevices.length], [1, 2]);
  assert.ok(model.placement.unallocatedDevices.every(entry => entry.cause === 'capacity'));
  assert.ok(model.placement.unresolvedConstraints.some(entry => entry.code === 'USABLE_HEIGHT_NOT_STATED'));
  assert.doesNotMatch(readFileSync(__dirname + '/../../lib/drawing-placement.ts', 'utf8'), /heightFits/);
});

test('passing the overall depth check is not reported as fitting', () => {
  const model = buildVisualBoardModel(board([item({ id: 'a', name: 'A', description: 'Feeder' })], { enclosureDepth: 300 }), undefined, undefined, { componentDimensionsByPartNumber: { A: verified(100, 160, 100) } });
  assert.ok(model.placement.unresolvedConstraints.some(entry => entry.code === 'USABLE_DEPTH_NOT_STATED' && /mounting plate, door and clearances/.test(entry.message)));
});
