import test from 'node:test';
import assert from 'node:assert/strict';
import golden from './fixtures/golden-quotations.json';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import { consolidateItems } from '@/lib/items/consolidation';
import { generateCanonicalBOM, QuoteBOM } from '@/lib/bom-engine';
import { generateCSV } from '@/lib/bom-exporters/csv';
import { resolveWorkshopActivity, WORKSHOP_ACTIVITIES } from '@/lib/items/workshop-categorization';
import { aggregateBoardItems } from '@/lib/board-comparison';

test('Phase 0 Isolation check', () => {
  assertIsolatedEnvironment();
});

test('BOM Consolidation: merges identical (partNumber, unitPrice), separates non-mergeable, flags price mismatch', () => {
  const items: any[] = [
    {
      id: '1', boardId: 'b1', category: 'Switchboard', subcategory: 'MCCB',
      name: 'LV429630', partNumber: 'LV429630', description: 'NSX100F',
      quantity: 2, unitPrice: 300, labourHours: 1, cost: 600, notes: null, mergeable: true,
    },
    {
      id: '2', boardId: 'b1', category: 'Switchboard', subcategory: 'MCCB',
      name: 'LV429630', partNumber: 'LV429630', description: 'NSX100F',
      quantity: 3, unitPrice: 300, labourHours: 1, cost: 900, notes: null, mergeable: true,
    },
    {
      id: '3', boardId: 'b1', category: 'Switchboard', subcategory: 'MCCB',
      name: 'LV429630', partNumber: 'LV429630', description: 'NSX100F (override price)',
      quantity: 1, unitPrice: 350, labourHours: 1, cost: 350, notes: null, mergeable: true,
    },
    {
      id: '4', boardId: 'b1', category: 'Basics', subcategory: 'Enclosure',
      name: '1B-TIERS-400', partNumber: '1B-TIERS-400', description: 'Tier',
      quantity: 2, unitPrice: 1200, labourHours: 4, cost: 2400, notes: null, mergeable: false,
    },
  ];

  const result = consolidateItems(items);
  assert.equal(result.length, 3);
  // Canonical sort puts Basics before Switchboard
  assert.equal(result[0].partNumber, '1B-TIERS-400');

  const merged300 = result.find((r) => r.partNumber === 'LV429630' && r.unitPrice === 300);
  const override350 = result.find((r) => r.partNumber === 'LV429630' && r.unitPrice === 350);

  assert.ok(merged300);
  assert.equal(merged300.quantity, 5);
  assert.equal(merged300.cost, 1500);
  assert.equal(merged300.labourHours, 1);
  assert.equal(merged300.isConsolidated, true);
  assert.equal(merged300.pricingWarning, true);

  assert.ok(override350);
  assert.equal(override350.quantity, 1);
  assert.equal(override350.pricingWarning, true);
});

test('Canonical BOM & CSV Exporters: excludes Price Adjustment, renames Switchboard->Switchgear, ERP vs Human modes', () => {
  const scenario = golden.scenarios.custom_msb_800a_ct_copper;
  const brandLookup = {
    '1B-TIERS-400': 'Chadwick',
    'BB-800A': 'Chadwick Copper',
    'LV432876': 'Schneider Electric',
  };

  const canonical = generateCanonicalBOM(
    scenario.board.items as any,
    brandLookup,
    scenario.board.name,
    'Custom'
  );

  // Price Adjustment must be excluded from BOM
  assert.equal(canonical.items.length, 3);
  assert.equal(canonical.items.some((i) => i.partNumber === 'COMMERCIAL-DISC'), false);
  assert.equal(canonical.totals.totalLabourHours, 19.5);

  const quoteBom: QuoteBOM = {
    quoteNumber: 'Q26-0240',
    boards: [canonical],
    grandTotals: {
      totalMaterialCost: scenario.expectedTotals.materialCost,
      totalLabourHours: scenario.expectedTotals.labourHours,
      totalLabourCost: scenario.expectedTotals.labourCost,
      totalSellingPrice: scenario.expectedTotals.finalSellPrice,
    },
    timestamp: '2026-12-10T00:00:00.000Z',
  };

  const erpCsv = generateCSV(quoteBom, { mode: 'erp' });
  assert.ok(erpCsv.includes('Switchgear'), 'CSV must rename Switchboard -> Switchgear');
  assert.equal(erpCsv.includes('SUMMARY'), false, 'ERP CSV must not include SUMMARY');

  const humanCsv = generateCSV(quoteBom, { mode: 'human' });
  assert.ok(humanCsv.includes('SUMMARY'), 'Human CSV must include SUMMARY');
  assert.ok(humanCsv.includes('Total Selling Price'));
});

test('Workshop Categorization: maps explicit parts and cleats to deterministic WorkGuru activities', () => {
  assert.equal(
    resolveWorkshopActivity({ category: 'Basics', partNumber: '1B-TIERS-400', name: '1B-TIERS-400' }),
    WORKSHOP_ACTIVITIES.FRAME_ASSEMBLING
  );
  assert.equal(
    resolveWorkshopActivity({ category: 'Busbar', subcategory: 'Busbar Supports', partNumber: '1B1-CLEAT-SMALL-1', name: '1B1-CLEAT-SMALL-1' }),
    WORKSHOP_ACTIVITIES.BUSBAR_ASSEMBLING
  );
  assert.equal(
    resolveWorkshopActivity({ category: 'Basics', partNumber: 'MISC-LABELS', name: 'MISC-LABELS' }),
    WORKSHOP_ACTIVITIES.FIXING_LABELS
  );
  assert.equal(
    resolveWorkshopActivity({ category: 'Basics', partNumber: 'MISC-TEST-TIERS', name: 'MISC-TEST-TIERS' }),
    WORKSHOP_ACTIVITIES.INSPECTION_TESTING
  );
});

test('Board Comparison: aggregateBoardItems groups by PartNumber + UnitPrice using stored cost', () => {
  const items: any[] = [
    { partNumber: 'LV432876', name: 'LV432876', description: 'MCCB', category: 'Switchboard', quantity: 2, unitPrice: 2140, cost: 4280, labourHours: 2.5 },
    { partNumber: 'LV432876', name: 'LV432876', description: 'MCCB', category: 'Switchboard', quantity: 1, unitPrice: 2140, cost: 2140, labourHours: 2.5 },
  ];

  const agg = aggregateBoardItems(items);
  assert.equal(agg.size, 1);
  const entry = agg.get('LV432876::2140.0000');
  assert.ok(entry);
  assert.equal(entry.quantity, 3);
  assert.equal(entry.totalCost, 6420);
  assert.equal(entry.totalLabourHours, 7.5);
});
