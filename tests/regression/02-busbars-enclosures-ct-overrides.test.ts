import test from 'node:test';
import assert from 'node:assert/strict';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  getCurrentBand,
  getBusbarPartNumber,
  getLabourPartNumber,
  getCtTypeFromRating,
} from '@/lib/busbar-mapping';
import { addCtItems, BoardConfig } from '@/lib/board-item-service';
import {
  isAutoManaged,
  isFormulaPriced,
  isPermanentManualCategory,
} from '@/lib/system-definitions';
import { resolveCostCategory, isCleatItem, COST_CATEGORIES } from '@/lib/items/categorization';

test('Phase 0 Isolation check', () => {
  assertIsolatedEnvironment();
});

test('Busbar Mapping: getCurrentBand covers all 9 bands and returns null above 3200A', () => {
  const cases: Array<[string, string | null]> = [
    ['250A', '400A'],
    ['400A', '400A'],
    ['630A', '630A'],
    ['800A', '800A'],
    ['1000A', '1000A'],
    ['1250A', '1250A'],
    ['1600A', '1600A'],
    ['2000A', '2000A'],
    ['2500A', '2500A'],
    ['3200A', '3200A'],
    ['4000A', null],
    ['', null],
  ];
  for (const [input, expected] of cases) {
    assert.equal(getCurrentBand(input), expected, `band for ${input}`);
  }
});

test('Busbar Mapping: Custom and Cubic part numbers preserve historical SKU mappings', () => {
  assert.equal(getBusbarPartNumber('800A', 'Custom'), 'BB-800A');
  assert.equal(getBusbarPartNumber('3200A', 'Custom'), 'BB-3000A'); // Intentional historical SKU
  assert.equal(getBusbarPartNumber('400A', 'Cubic'), 'BBC-400A-2');
  assert.equal(getBusbarPartNumber('630A', 'Cubic'), 'BBC-800A-2');
  assert.equal(getBusbarPartNumber('800A', 'Cubic'), 'BBC-800A-2');
  assert.equal(getBusbarPartNumber('1000A', 'Cubic'), 'BBC-1100A');
  assert.equal(getBusbarPartNumber('1250A', 'Cubic'), 'BBC-1350A');
  assert.equal(getBusbarPartNumber('1600A', 'Cubic'), 'BBC-1600A');
  assert.equal(getBusbarPartNumber('2000A', 'Cubic'), 'BBC-1800A');
  assert.equal(getBusbarPartNumber('2500A', 'Cubic'), 'BBC-2250A');
  assert.equal(getBusbarPartNumber('3200A', 'Cubic'), 'BBC-2800A');
  assert.equal(getBusbarPartNumber('4000A', 'Custom'), null);
});

test('CT Labour & Coil Type Mapping: preserves 1000A -> CT-1200A and S/T/W/U thresholds', () => {
  assert.equal(getLabourPartNumber('400A'), 'CT-400A');
  assert.equal(getLabourPartNumber('1000A'), 'CT-1200A'); // Intentional historical mapping gap
  assert.equal(getLabourPartNumber('1250A'), 'CT-1200A');
  assert.equal(getLabourPartNumber('3200A'), 'CT-3200A');

  assert.equal(getCtTypeFromRating('200A'), 'S');
  assert.equal(getCtTypeFromRating('400A'), 'T');
  assert.equal(getCtTypeFromRating('800A'), 'T');
  assert.equal(getCtTypeFromRating('1250A'), 'W');
  assert.equal(getCtTypeFromRating('1600A'), 'W');
  assert.equal(getCtTypeFromRating('2000A'), 'U');
});

test('CT Automation (addCtItems): Active mode with multi-assembly, meterPanel=Yes, and deletedSkus override', () => {
  const added = new Map<string, number>();
  const baseBusbars = new Map<string, number>();
  const config: BoardConfig = {
    ctMetering: 'Yes',
    meterPanel: 'Yes',
    enclosureType: 'Custom',
    ctAssemblies: [
      { rating: '400A', quantity: 2 },
      { rating: '1600A', quantity: 1 },
    ],
  };

  addCtItems(
    (part, qty) => added.set(part, (added.get(part) || 0) + qty),
    0,
    true,
    config,
    [],
    ['BB-400A'], // User override: deleted BB-400A must not be re-added
    baseBusbars
  );

  assert.equal(added.get('CT-COMPARTMENTS'), 3);
  assert.equal(added.get('CT-PANEL'), 3);
  assert.equal(added.get('CT-TEST-BLOCK'), 3);
  assert.equal(added.get('CT-WIRING'), 3);
  assert.equal(added.get('CT-T-TYPE'), 2);
  assert.equal(added.get('CT-W-TYPE'), 1);
  assert.equal(added.get('CT-400A'), 2);
  assert.equal(added.get('CT-1600A'), 1);
  assert.equal(baseBusbars.has('BB-400A'), false, 'deletedSkus override must suppress BB-400A');
  assert.equal(baseBusbars.get('BB-1600A'), 1);
});

test('CT Automation (addCtItems): Spare mode omits CT coil types and respects meterPanel=No', () => {
  const added = new Map<string, number>();
  const baseBusbars = new Map<string, number>();
  const config: BoardConfig = {
    ctMetering: 'No',
    meterPanel: 'No',
    enclosureType: 'Cubic',
    ctRating: '800A',
  };

  addCtItems(
    (part, qty) => added.set(part, (added.get(part) || 0) + qty),
    2,
    false,
    config,
    [],
    [],
    baseBusbars
  );

  assert.equal(added.get('CT-COMPARTMENTS'), 2);
  assert.equal(added.has('CT-PANEL'), false);
  assert.equal(added.has('CT-T-TYPE'), false, 'Spare CT must not include CT coils');
  assert.equal(added.get('CT-800A'), 2);
  assert.equal(baseBusbars.get('BBC-800A-2'), 2);
});

test('System Definitions & Cleats: Auto-managed, Formula-priced, and Permanent Manual Categories', () => {
  assert.equal(isAutoManaged('1B-TIERS-400'), true);
  assert.equal(isAutoManaged('CT-COMPARTMENTS'), true);
  assert.equal(isAutoManaged('LV432876'), false);

  assert.equal(isFormulaPriced('1B-BASE'), true);
  assert.equal(isFormulaPriced('Busbar Insulation'), true);
  assert.equal(isFormulaPriced('1B-TIERS-400'), false);

  assert.equal(isPermanentManualCategory('Busbar', 'Busbar Supports'), true);
  assert.equal(isPermanentManualCategory('Switchboard', 'Circuit Breakers'), false);

  // Cleats reclassify to Basics / Enclosure for cost categorization
  const cleat = { category: 'Busbar', subcategory: 'Busbar Supports', name: '1B1-CLEAT-SMALL-1' };
  assert.equal(isCleatItem(cleat), true);
  assert.equal(resolveCostCategory(cleat), COST_CATEGORIES.BASICS);
});
