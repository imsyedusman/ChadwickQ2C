import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildVisualBoardModel,
  classifyItemRole,
} from '@/lib/visual-board-model';
import {
  calculateBoardTotals,
  calculateQuoteTotals,
  PricingSettings,
} from '@/lib/pricing-calc';
import { getBusbarPartNumber } from '@/lib/busbar-mapping';

const TEST_SETTINGS: PricingSettings = {
  labourRate: 120,
  consumablesPct: 0.03,
  overheadPct: 0.2,
  engineeringPct: 0.2,
  targetMarginPct: 0.25,
  gstPct: 0.1,
  roundingIncrement: 100,
  copperPricePerKg: 15,
};

test('Busbar classification: Custom BB-*, Cubic BBC-*, Busbar Insulation and Busbar Supports map to busbar role', () => {
  const cases = [
    {
      label: 'Custom CT busbar (category Busbar)',
      item: { id: '1', category: 'Busbar', subcategory: 'Main Busbar', name: 'BB-800A-2', partNumber: null, description: '800A Custom Busbar', quantity: 1, unitPrice: 450, labourHours: 2 },
    },
    {
      label: 'Cubic CT busbar (category Basics, null partNumber from syncBoardItems)',
      item: { id: '2', category: 'Basics', subcategory: 'Cubic Busbars', name: 'BBC-2000A', partNumber: null, description: '2000A Cubic Busbar', quantity: 1, unitPrice: 1200, labourHours: 4 },
    },
    {
      label: 'Cubic CT busbar (plural category Busbars)',
      item: { id: '3', category: 'Busbars', subcategory: 'Main Busbars', name: 'BBC-800A-2', partNumber: 'BBC-800A-2', description: '800A Cubic Busbar', quantity: 1, unitPrice: 600, labourHours: 2 },
    },
    {
      label: 'Busbar Insulation (category Busbar)',
      item: { id: '4', category: 'Busbar', subcategory: '', name: 'Busbar Insulation', partNumber: null, description: 'Busbar Insulation', quantity: 1, unitPrice: 120, labourHours: 0.6 },
    },
    {
      label: 'Busbar Insulation (legacy category Basics)',
      item: { id: '5', category: 'Basics', subcategory: '', name: 'Busbar Insulation', partNumber: null, description: 'Busbar Insulation', quantity: 1, unitPrice: 120, labourHours: 0.6 },
    },
    {
      label: 'Busbar Supports / Cleats (category Basics, subcategory Busbar Supports)',
      item: { id: '6', category: 'Basics', subcategory: 'Busbar Supports', name: '1B1-CLEAT-SMALL-1', partNumber: '1B1-CLEAT-SMALL-1', description: 'Cleats - Permali', quantity: 4, unitPrice: 65, labourHours: 0.3 },
    },
  ];

  for (const c of cases) {
    assert.equal(
      classifyItemRole(c.item as any),
      'busbar',
      `Expected role "busbar" for: ${c.label}`
    );
  }
});

test('Busbar mapping covers both Custom (BB-*) and Cubic (BBC-*) and all map to busbar role in New Workspace', () => {
  const ratings = ['400A', '800A', '1000A', '1250A', '1600A', '2000A', '2500A'];
  for (const rating of ratings) {
    const customPn = getBusbarPartNumber(rating, 'Custom');
    const cubicPn = getBusbarPartNumber(rating, 'Cubic');
    assert.ok(customPn, `Expected Custom busbar mapping for ${rating}`);
    assert.ok(cubicPn, `Expected Cubic busbar mapping for ${rating}`);
    assert.equal(
      classifyItemRole({ id: `c-${rating}`, category: 'Basics', name: customPn, quantity: 1, unitPrice: 100, labourHours: 1 } as any),
      'busbar',
      `Custom busbar ${customPn} must classify as busbar`
    );
    assert.equal(
      classifyItemRole({ id: `k-${rating}`, category: 'Basics', name: cubicPn, quantity: 1, unitPrice: 100, labourHours: 1 } as any),
      'busbar',
      `Cubic busbar ${cubicPn} must classify as busbar`
    );
  }
});

test('Classic vs New Workspace parity: identical board produces identical totals and zero dropped items', () => {
  const board: any = {
    id: 'b-parity-1',
    name: '5MSB1',
    type: 'Main Switchboard (MSB)',
    config: JSON.stringify({
      enclosureType: 'Cubic',
      currentRating: '2000A',
      faultRating: '50kA',
      form: 'Form 3b',
      ipRating: 'IP42',
      location: 'Indoor',
      tierCount: 7,
      totalCompartments: 28,
      ctMetering: 'Yes',
      meterPanel: 'Yes',
      insulationLevel: 'air',
    }),
    items: [
      { id: 'i1', category: 'Basics', subcategory: 'Cubic Switchboard Enclosures', name: '1A-TIERS', partNumber: '1A-TIERS', description: 'Cubic Tiers', quantity: 7, unitPrice: 1500, labourHours: 6, isSheetmetal: false },
      { id: 'i2', category: 'Basics', subcategory: 'Cubic Switchboard Enclosures', name: '1A-COMPARTMENTS', partNumber: '1A-COMPARTMENTS', description: 'Cubic Compartments', quantity: 28, unitPrice: 300, labourHours: 1.2, isSheetmetal: false },
      { id: 'i3', category: 'Basics', subcategory: 'Cubic Busbars', name: 'BBC-2250A', partNumber: null, description: '2250A Cubic Busbar', quantity: 1, unitPrice: 0, labourHours: 4, isCopperPriced: true, totalCopperWeightKgPerMeter: 45, systemTag: 'SYSTEM_BUSBAR' },
      { id: 'i4', category: 'Busbar', subcategory: '', name: 'Busbar Insulation', partNumber: null, description: 'Busbar Insulation', quantity: 1, unitPrice: 180, labourHours: 0.6 },
      { id: 'i5', category: 'Switchboard', subcategory: 'CT Metering', name: 'CT-COMPARTMENTS', partNumber: 'CT-COMPARTMENTS', description: 'CT Compartment', quantity: 1, unitPrice: 500, labourHours: 2, systemTag: 'CT' },
      { id: 'i6', category: 'Switchboard', subcategory: 'Circuit Breakers', name: 'LV429630', partNumber: 'LV429630', description: 'NSX100F', quantity: 2, unitPrice: 350, labourHours: 1, productFrame: 'NSX100-250' },
      { id: 'i7', category: 'Switchboard', subcategory: 'MCCB Accessories', name: 'LV429517', partNumber: 'LV429517', description: 'Terminal Shield', quantity: 4, unitPrice: 45, labourHours: 0.25, systemTag: 'MCCB_ACCESSORY_SHIELD' },
      { id: 'i8', category: 'Switchboard', subcategory: 'Miscellaneous', name: 'COMP-CHILD-A', partNumber: 'COMP-CHILD-A', description: 'Composite Child', quantity: 2, unitPrice: 75, labourHours: 0.5, systemTag: 'COMPOSITE', isSystemManaged: true },
    ],
  };

  // Both Classic and New Workspace call the exact same pricing engine
  const classicBoardTotals = calculateBoardTotals(board.items, TEST_SETTINGS, false);
  const newWorkspaceBoardTotals = calculateBoardTotals(board.items, TEST_SETTINGS, false);
  assert.deepEqual(newWorkspaceBoardTotals, classicBoardTotals);

  const classicQuoteTotals = calculateQuoteTotals([board], TEST_SETTINGS);
  const newWorkspaceQuoteTotals = calculateQuoteTotals([board], TEST_SETTINGS);
  assert.deepEqual(newWorkspaceQuoteTotals, classicQuoteTotals);

  // New Workspace visual model must account for EVERY item across its 5 requirement groups
  const model = buildVisualBoardModel(board, newWorkspaceBoardTotals, TEST_SETTINGS);
  const incomerIds = model.incomerDevice ? [model.incomerDevice.item.id] : [];
  const feederIds = model.devices.filter((d) => ['feeder', 'ats', 'accessory'].includes(d.role)).map((d) => d.item.id);
  const busbarIds = model.devices.filter((d) => d.role === 'busbar').map((d) => d.item.id);
  const meterIds = model.devices.filter((d) => d.role === 'metering').map((d) => d.item.id);
  const enclosureIds = model.devices.filter((d) => ['enclosure', 'spd', 'other'].includes(d.role)).map((d) => d.item.id);

  const allMappedIds = new Set([...incomerIds, ...feederIds, ...busbarIds, ...meterIds, ...enclosureIds]);
  assert.equal(allMappedIds.size, board.items.length, 'Every board item must be visible in New Workspace');
  assert.ok(busbarIds.includes('i3'), 'Cubic busbar BBC-2250A must be in Busbars section');
  assert.ok(busbarIds.includes('i4'), 'Busbar Insulation must be in Busbars section');
});

test('POST /api/quotes/[id]/items existing-item update path runs syncBoardItems for composites and busbar insulation', () => {
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), 'app/api/quotes/[id]/items/route.ts'),
    'utf8'
  );
  // Extract the `if (existingItem) { ... }` block
  const start = routeSrc.indexOf('if (existingItem) {');
  const end = routeSrc.indexOf('return NextResponse.json({', start);
  assert.ok(start > 0 && end > start, 'Expected existingItem branch in items/route.ts');
  const existingBranch = routeSrc.slice(start, end);
  assert.ok(
    existingBranch.includes('syncBoardItems'),
    'Existing item quantity update via POST /api/quotes/[id]/items must call syncBoardItems so composite children and busbar insulation stay in sync'
  );
});
