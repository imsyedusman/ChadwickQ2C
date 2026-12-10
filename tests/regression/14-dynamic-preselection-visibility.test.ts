import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeCategoryRows,
} from '@/lib/estimating-sheet-model';
import type { CatalogProduct } from '@/lib/catalog-selector-utils';

const BASICS_CATALOG: CatalogProduct[] = [
  {
    id: 'cat-1a',
    partNumber: '1A-TIERS',
    description: 'Total No. of Tiers (Cubic)',
    category: 'Basics',
    subcategory: 'Cubic Switchboard Enclosures (includes busbar supports)',
    unitPrice: 1500,
    labourHours: 6,
  },
  {
    id: 'cat-1b',
    partNumber: '1B-TIERS-400',
    description: 'Total No. of Tiers 400 deep (Custom)',
    category: 'Basics',
    subcategory: 'Outdoor & Custom Switchboard Enclosures',
    unitPrice: 1400,
    labourHours: 1,
  },
  {
    id: 'cat-ct',
    partNumber: 'CT-COMPARTMENTS',
    description: 'No. of CT Compartments',
    category: 'Basics',
    subcategory: 'CT Metering',
    unitPrice: 120,
    labourHours: 2.5,
  },
  {
    id: 'cat-misc',
    partNumber: 'MISC-LABELS',
    description: 'Labels - per tier',
    category: 'Basics',
    subcategory: 'Miscellaneous',
    unitPrice: 30,
    labourHours: 0.3,
  },
];

const BUSBAR_CATALOG: CatalogProduct[] = [
  {
    id: 'cat-bb-custom',
    partNumber: 'BB-800A',
    description: 'Busbar 800A 6.3x80',
    category: 'Busbar',
    subcategory: 'Main Bars - labour and copper > Custom Busbar',
    unitPrice: 396,
    labourHours: 4,
    isCopperPriced: true,
    totalCopperWeightKgPerMeter: 18,
  },
  {
    id: 'cat-bb-cubic',
    partNumber: 'BBC-800A-2',
    description: 'Busbar 800A 2x10x20 (Cubic)',
    category: 'Busbar',
    subcategory: 'Main Bars - labour and copper > Cubic Busbars',
    unitPrice: 308,
    labourHours: 6,
    isCopperPriced: true,
    totalCopperWeightKgPerMeter: 14,
  },
  {
    id: 'cat-cleat',
    partNumber: '1B1-CLEAT-SMALL-1',
    description: 'Cleats - Permali (small-one bar/phase)',
    category: 'Busbar',
    subcategory: 'Busbar Supports - Required for Custom Boards Only',
    unitPrice: 65,
    labourHours: 0.3,
  },
  {
    id: 'cat-tee',
    partNumber: 'BB-TEE-250A',
    description: 'C/B Tee-off - 250A',
    category: 'Busbar',
    subcategory: 'Miscellaneous > MCCB Tee Off Bars - labour and copper',
    unitPrice: 66,
    labourHours: 0.5,
  },
];

test('Dynamic Visibility (Basics): Cubic hides unselected Custom enclosures; Custom hides unselected Cubic enclosures', () => {
  const cubicGroups = mergeCategoryRows('basics', BASICS_CATALOG, [], { enclosureType: 'Cubic' });
  const cubicLabels = cubicGroups.map((g) => g.label);
  assert.ok(cubicLabels.includes('Cubic Switchboard Enclosures (includes busbar supports)'));
  assert.equal(cubicLabels.includes('Outdoor & Custom Switchboard Enclosures'), false);
  assert.ok(cubicLabels.includes('CT Metering'), 'Shared CT Metering preserved');
  assert.ok(cubicLabels.includes('Miscellaneous'), 'Shared Miscellaneous preserved');

  const customGroups = mergeCategoryRows('basics', BASICS_CATALOG, [], { enclosureType: 'Custom' });
  const customLabels = customGroups.map((g) => g.label);
  assert.ok(customLabels.includes('Outdoor & Custom Switchboard Enclosures'));
  assert.equal(customLabels.includes('Cubic Switchboard Enclosures (includes busbar supports)'), false);
  assert.ok(customLabels.includes('CT Metering'), 'Shared CT Metering preserved');
});

test('Dynamic Visibility (Busbars): Cubic shows Cubic Busbars & hides unselected Custom Busbar/Supports; Custom shows Custom Busbar & Supports', () => {
  const cubicGroups = mergeCategoryRows('busbars', BUSBAR_CATALOG, [], { enclosureType: 'Cubic' });
  const cubicLabels = cubicGroups.map((g) => g.label);
  assert.ok(cubicLabels.includes('Cubic Busbars'));
  assert.equal(cubicLabels.includes('Custom Busbar'), false);
  assert.equal(cubicLabels.includes('Busbar Supports'), false, 'Cubic includes supports, so unselected Custom supports hidden');
  assert.ok(cubicLabels.includes('MCCB Tee Off Bars'), 'Shared busbar groups preserved');

  const customGroups = mergeCategoryRows('busbars', BUSBAR_CATALOG, [], { enclosureType: 'Custom' });
  const customLabels = customGroups.map((g) => g.label);
  assert.ok(customLabels.includes('Custom Busbar'));
  assert.ok(customLabels.includes('Busbar Supports'), 'Custom boards show Busbar Supports');
  assert.equal(customLabels.includes('Cubic Busbars'), false);
  assert.ok(customLabels.includes('MCCB Tee Off Bars'), 'Shared busbar groups preserved');
});

test('Switching Enclosure Type: never silently hides existing selected items and flags incompatible selections for review', () => {
  // Board originally Custom with selected 1B-TIERS-400, BB-800A, and 1B1-CLEAT-SMALL-1
  const existingBoardItems: any[] = [
    {
      id: 'b-1b',
      category: 'Basics',
      subcategory: 'Outdoor & Custom Switchboard Enclosures',
      name: '1B-TIERS-400',
      partNumber: '1B-TIERS-400',
      description: 'Total No. of Tiers 400 deep (Custom)',
      quantity: 2,
      unitPrice: 1400,
      labourHours: 1,
    },
    {
      id: 'b-bb',
      category: 'Busbar',
      subcategory: 'Main Bars - labour and copper > Custom Busbar',
      name: 'BB-800A',
      partNumber: 'BB-800A',
      description: 'Busbar 800A 6.3x80',
      quantity: 3,
      unitPrice: 396,
      labourHours: 4,
    },
    {
      id: 'b-cleat',
      category: 'Busbar',
      subcategory: 'Busbar Supports - Required for Custom Boards Only',
      name: '1B1-CLEAT-SMALL-1',
      partNumber: '1B1-CLEAT-SMALL-1',
      description: 'Cleats - Permali (small-one bar/phase)',
      quantity: 6,
      unitPrice: 65,
      labourHours: 0.3,
    },
  ];

  // Now switch preselection to Cubic
  const basicsAfterSwitch = mergeCategoryRows('basics', BASICS_CATALOG, existingBoardItems, {
    enclosureType: 'Cubic',
  });
  const keptCustomEnclosure = basicsAfterSwitch
    .flatMap((g) => g.rows)
    .find((r) => r.partNumber === '1B-TIERS-400');
  assert.ok(keptCustomEnclosure, 'Selected Custom enclosure item must NOT be silently hidden after switch to Cubic');
  assert.equal(keptCustomEnclosure?.quantity, 2);
  assert.ok(keptCustomEnclosure?.incompatibleReason, 'Selected Custom enclosure on Cubic board must be flagged for review');

  const busbarsAfterSwitch = mergeCategoryRows('busbars', BUSBAR_CATALOG, existingBoardItems, {
    enclosureType: 'Cubic',
  });
  const keptCustomBar = busbarsAfterSwitch
    .flatMap((g) => g.rows)
    .find((r) => r.partNumber === 'BB-800A');
  const keptCleat = busbarsAfterSwitch
    .flatMap((g) => g.rows)
    .find((r) => r.partNumber === '1B1-CLEAT-SMALL-1');
  assert.ok(keptCustomBar, 'Selected Custom busbar must NOT be silently hidden after switch to Cubic');
  assert.ok(keptCustomBar?.incompatibleReason, 'Selected Custom busbar on Cubic board must be flagged for review');
  assert.ok(keptCleat, 'Selected Custom busbar supports must NOT be silently hidden after switch to Cubic');
  assert.ok(keptCleat?.incompatibleReason, 'Selected Custom busbar supports on Cubic board must be flagged for review');
});

test('Historical Quotation (no preselection config): shows all groups with zero false incompatibility flags', () => {
  const basicsLegacy = mergeCategoryRows('basics', BASICS_CATALOG, [], null);
  const busbarsLegacy = mergeCategoryRows('busbars', BUSBAR_CATALOG, [], undefined);

  assert.equal(basicsLegacy.length, 4, 'All Basics groups visible when enclosureType is unset');
  assert.equal(busbarsLegacy.length, 4, 'All Busbar groups visible when enclosureType is unset');
  for (const r of [...basicsLegacy.flatMap((g) => g.rows), ...busbarsLegacy.flatMap((g) => g.rows)]) {
    assert.equal(r.incompatibleReason, undefined);
  }
});
