import test from 'node:test';
import assert from 'node:assert/strict';
import golden from './fixtures/golden-quotations.json';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  calculateBoardTotals,
  calculateBusbarUnitPrice,
  calculateQuoteTotals,
  PricingSettings,
} from '@/lib/pricing';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';

const approxEqual = (actual: number, expected: number, eps = 1e-6, label = '') => {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label}: expected ${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`
  );
};

test('Phase 0 Isolation: test process blocks production DATABASE_URL', () => {
  assertIsolatedEnvironment();
});

test('Copper Pricing: computeBusbarPrice handles decimal meter lengths accurately', () => {
  const res = computeBusbarPrice({
    copperWeightKgPerMeter: 15,
    isCopperPriced: true,
    length: 2.5,
    copperPricePerKg: 15,
  });
  approxEqual(res.unitPrice, 225, 1e-9, 'unitPrice');
  approxEqual(res.totalPrice, 562.5, 1e-9, 'totalPrice');

  const smallLen = computeBusbarPrice({
    copperWeightKgPerMeter: 8.4,
    isCopperPriced: true,
    length: 0.375,
    copperPricePerKg: 18.5,
  });
  approxEqual(smallLen.unitPrice, 155.4, 1e-9, 'smallLen unitPrice');
  approxEqual(smallLen.totalPrice, 58.275, 1e-9, 'smallLen totalPrice');
});

test('Copper Pricing: calculateBusbarUnitPrice throws when copper-priced item lacks weight', () => {
  assert.throws(
    () =>
      calculateBusbarUnitPrice(
        {
          category: 'Busbar',
          subcategory: 'Main Busbar',
          partNumber: 'BB-800A',
          totalCopperWeightKgPerMeter: null,
          isCopperPriced: true,
          unitPrice: 100,
        },
        { copperPrice: 15 }
      ),
    /Missing copper weight/
  );

  const staticPrice = calculateBusbarUnitPrice(
    {
      category: 'Busbar',
      subcategory: 'Supports',
      partNumber: 'SUP-01',
      totalCopperWeightKgPerMeter: null,
      isCopperPriced: false,
      unitPrice: 42.5,
    },
    { copperPrice: 15 }
  );
  assert.equal(staticPrice.toNumber(), 42.5);
});

test('Golden Master 1: Custom 800A MSB with 4.5% sheetmetal uplift, dynamic copper & Price Adjustment', () => {
  const scenario = golden.scenarios.custom_msb_800a_ct_copper;
  const { boardTotals, grandTotals } = calculateQuoteTotals(
    [scenario.board],
    scenario.settings as PricingSettings
  );

  const b = boardTotals[scenario.board.id];
  const exp = scenario.expectedTotals;

  approxEqual(b.sheetmetalSubtotal, exp.sheetmetalSubtotal, 1e-6, 'sheetmetalSubtotal');
  approxEqual(b.sheetmetalUplift, exp.sheetmetalUplift, 1e-6, 'sheetmetalUplift');
  approxEqual(b.cubicSubtotal, exp.cubicSubtotal, 1e-6, 'cubicSubtotal');
  approxEqual(b.baseMaterialCost, exp.baseMaterialCost, 1e-6, 'baseMaterialCost');
  approxEqual(b.materialCost, exp.materialCost, 1e-6, 'materialCost');
  approxEqual(b.labourHours, exp.labourHours, 1e-6, 'labourHours');
  approxEqual(b.labourCost, exp.labourCost, 1e-6, 'labourCost');
  approxEqual(b.consumablesCost, exp.consumablesCost, 1e-6, 'consumablesCost');
  approxEqual(b.costBase, exp.costBase, 1e-6, 'costBase');
  approxEqual(b.overheadAmount, exp.overheadAmount, 1e-6, 'overheadAmount');
  approxEqual(b.engineeringCost, exp.engineeringCost, 1e-6, 'engineeringCost');
  approxEqual(b.totalCost, exp.totalCost, 1e-6, 'totalCost');
  approxEqual(b.sellPriceRounded, exp.sellPriceRounded, 1e-6, 'sellPriceRounded');
  approxEqual(b.profit, exp.profit, 1e-6, 'profit');
  approxEqual(grandTotals.gst, exp.gst, 1e-6, 'gst');
  approxEqual(grandTotals.finalSellPrice, exp.finalSellPrice, 1e-6, 'finalSellPrice');
});

test('Golden Master 2: Cubic 1600A MSB applies 0% sheetmetal uplift and respects frozen snapshot settings', () => {
  const scenario = golden.scenarios.cubic_msb_1600a_snapshot;
  const { boardTotals, grandTotals } = calculateQuoteTotals(
    [scenario.board],
    scenario.settings as PricingSettings
  );

  const b = boardTotals[scenario.board.id];
  const exp = scenario.expectedTotals;

  approxEqual(b.sheetmetalUplift, 0, 1e-9, 'Cubic uplift must be 0');
  approxEqual(b.cubicSubtotal, exp.cubicSubtotal, 1e-6, 'cubicSubtotal');
  approxEqual(b.materialCost, exp.materialCost, 1e-6, 'materialCost');
  approxEqual(b.labourCost, exp.labourCost, 1e-6, 'labourCost');
  approxEqual(b.totalCost, exp.totalCost, 1e-6, 'totalCost');
  approxEqual(b.sellPriceRounded, exp.sellPriceRounded, 1e-6, 'sellPriceRounded');
  approxEqual(grandTotals.gst, exp.gst, 1e-6, 'gst');
  approxEqual(grandTotals.finalSellPrice, exp.finalSellPrice, 1e-6, 'finalSellPrice');
});

test('Rounding & Margin edge cases: roundingIncrement=0 disables rounding; targetMarginPct>=1 avoids div-by-zero', () => {
  const settings: PricingSettings = {
    ...(golden.defaultSettings as PricingSettings),
    roundingIncrement: 0,
    targetMarginPct: 1, // marginFactor = 0 -> fallback to totalCost
  };

  const totals = calculateBoardTotals(
    [{ name: 'ITEM-1', quantity: 1, unitPrice: 1000, labourHours: 2 }],
    settings,
    false
  );

  approxEqual(totals.sellPrice, totals.totalCost, 1e-6, 'marginFactor<=0 fallback');
  approxEqual(totals.sellPriceRounded, totals.sellPrice, 1e-6, 'roundingIncrement=0');
});

test('Price Adjustment: positive and negative adjustments bypass material, labour, margin, and rounding', () => {
  const baseOnly = calculateBoardTotals(
    [{ name: 'SW-1', quantity: 1, unitPrice: 1000, labourHours: 1 }],
    golden.defaultSettings as PricingSettings,
    false
  );

  const withAdj = calculateBoardTotals(
    [
      { name: 'SW-1', quantity: 1, unitPrice: 1000, labourHours: 1 },
      { name: 'ADJ', subcategory: 'Price Adjustment', quantity: 2, unitPrice: -125, labourHours: 5 },
    ],
    golden.defaultSettings as PricingSettings,
    false
  );

  approxEqual(withAdj.baseMaterialCost, baseOnly.baseMaterialCost, 1e-6, 'baseMaterialCost unchanged');
  approxEqual(withAdj.labourHours, baseOnly.labourHours, 1e-6, 'labourHours unchanged');
  approxEqual(withAdj.totalCost, baseOnly.totalCost, 1e-6, 'totalCost unchanged');
  approxEqual(withAdj.sellPriceRounded, baseOnly.sellPriceRounded - 250, 1e-6, 'sellPriceRounded adjusted directly');
});

test('Multi-board quote aggregation sums board totals and applies GST to grand sellPriceRounded', () => {
  const s1 = golden.scenarios.custom_msb_800a_ct_copper;
  const s2 = golden.scenarios.cubic_msb_1600a_snapshot;
  const { grandTotals } = calculateQuoteTotals(
    [s1.board, s2.board],
    golden.defaultSettings as PricingSettings
  );

  assert.ok(grandTotals.sellPriceRounded > 0);
  approxEqual(grandTotals.gst, grandTotals.sellPriceRounded * 0.1, 1e-6, 'GST 10%');
  approxEqual(
    grandTotals.finalSellPrice,
    grandTotals.sellPriceRounded + grandTotals.gst,
    1e-6,
    'finalSellPrice'
  );
});

test('[DEFECT CHARACTERIZATION] Board.isOptional is currently ignored by calculateQuoteTotals', () => {
  const optionalBoard = {
    ...golden.scenarios.custom_msb_800a_ct_copper.board,
    isOptional: true,
  };
  const { grandTotals } = calculateQuoteTotals(
    [optionalBoard],
    golden.defaultSettings as PricingSettings
  );
  // Current baseline behaviour: optional boards ARE included in grandTotals
  assert.equal(grandTotals.sellPriceRounded, golden.scenarios.custom_msb_800a_ct_copper.expectedTotals.sellPriceRounded);
});
