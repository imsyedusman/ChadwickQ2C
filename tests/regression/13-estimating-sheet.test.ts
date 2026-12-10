import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ESTIMATING_CATEGORIES,
  classifyBoardItemToExcelCategory,
  doesCatalogProductBelongToCategory,
  mapCheckToExcelCategory,
  mergeCategoryRows,
} from '@/lib/estimating-sheet-model';
import type { CatalogProduct } from '@/lib/catalog-selector-utils';

test('Estimating Sheet: follows exact Excel category order', () => {
  assert.deepEqual(
    ESTIMATING_CATEGORIES.map((c) => c.label),
    [
      'Basics',
      'Circuit Breakers',
      'Special Circuit Breakers',
      'Miscellaneous',
      'Switches',
      'Busbars',
    ]
  );
});

test('Estimating Sheet: prelists unselected items at qty 0 without DB records and merges selected/auto items', () => {
  const prelist: CatalogProduct[] = [
    {
      id: 'c-mccb-1',
      partNumber: 'LV429630',
      description: 'NSX100F 100A 36kA TM',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 36kA TM',
      unitPrice: 350,
      labourHours: 1,
    },
    {
      id: 'c-mccb-2',
      partNumber: 'LV431630',
      description: 'NSX250N 250A 50kA ELECT',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 50kA ELECT',
      unitPrice: 890,
      labourHours: 1.5,
    },
  ];

  const boardItems: any[] = [
    {
      id: 'b-item-1',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 36kA TM',
      name: 'LV429630',
      partNumber: 'LV429630',
      description: 'NSX100F 100A 36kA TM',
      quantity: 2,
      unitPrice: 350,
      labourHours: 1,
    },
  ];

  const groups = mergeCategoryRows('circuit_breakers', prelist, boardItems);
  const allRows = groups.flatMap((g) => g.rows);

  const selectedRow = allRows.find((r) => r.partNumber === 'LV429630');
  const unselectedRow = allRows.find((r) => r.partNumber === 'LV431630');

  assert.equal(selectedRow?.quantity, 2);
  assert.ok(selectedRow?.boardItem, 'Selected row must link to persisted board item');
  assert.equal(unselectedRow?.quantity, 0, 'Unselected prelisted product must render at qty 0');
  assert.equal(unselectedRow?.boardItem, undefined, 'Unselected row must NOT create a board item');
});

test('Estimating Sheet: displays composite assemblies as single selectable products and rolls up managed children', () => {
  const prelist: CatalogProduct[] = [
    {
      id: 'c-comp-1',
      partNumber: 'EM27072DMV53X2SN',
      description: "Dual Meter + 2 sets CT's",
      brand: 'IPD',
      category: 'Switchboard',
      subcategory: 'Miscellaneous > Power Metering',
      unitPrice: 950,
      labourHours: 2,
      components: [{ partNumber: 'TCD3X630150CMX', quantity: 2 }],
    },
  ];

  const boardItems: any[] = [
    {
      id: 'b-parent',
      category: 'Switchboard',
      subcategory: 'Miscellaneous > Power Metering',
      name: 'EM27072DMV53X2SN',
      partNumber: 'EM27072DMV53X2SN',
      description: "Dual Meter + 2 sets CT's",
      quantity: 1,
      unitPrice: 950,
      labourHours: 2,
    },
    {
      id: 'b-child',
      category: 'Switchboard',
      subcategory: 'Miscellaneous > Current Transformers',
      name: 'TCD3X630150CMX',
      partNumber: 'TCD3X630150CMX',
      description: 'CT 630/150',
      quantity: 2,
      unitPrice: 120,
      labourHours: 0.5,
      systemTag: 'COMPOSITE',
      isSystemManaged: true,
    },
  ];

  const groups = mergeCategoryRows('miscellaneous', prelist, boardItems);
  const allRows = groups.flatMap((g) => g.rows);

  assert.equal(allRows.length, 1, 'Composite parent + managed child renders as one selectable product');
  assert.equal(allRows[0].isComposite, true);
  assert.equal(allRows[0].compositeComponents.length, 1);
  assert.equal(allRows[0].compositeComponents[0].partNumber, 'TCD3X630150CMX');
});

test('Estimating Sheet: excludes raw Miscellaneous > Switchboard vendor dump and maps all board items + checks', () => {
  assert.equal(
    doesCatalogProductBelongToCategory(
      {
        id: 'raw-1',
        partNumber: 'RAW-1',
        description: 'Bulk Vendor Item',
        category: 'Switchboard',
        subcategory: 'Miscellaneous > Switchboard',
        unitPrice: 10,
        labourHours: 0,
      },
      'miscellaneous'
    ),
    false
  );

  // Verify classification of auto-generated Basics, Busbar, Switch, Special CB items
  assert.equal(classifyBoardItemToExcelCategory({ id: '1', category: 'Basics', name: '1A-TIERS', quantity: 4, unitPrice: 1500, labourHours: 6 } as any), 'basics');
  assert.equal(classifyBoardItemToExcelCategory({ id: '2', category: 'Basics', name: 'BBC-1800A', quantity: 1, unitPrice: 0, labourHours: 4 } as any), 'busbars');
  assert.equal(classifyBoardItemToExcelCategory({ id: '3', category: 'Busbar', name: 'Busbar Insulation', quantity: 1, unitPrice: 120, labourHours: 0.6 } as any), 'busbars');
  assert.equal(classifyBoardItemToExcelCategory({ id: '4', category: 'Switchboard', subcategory: 'Circuit Breakers > ACB > MTZ2', name: 'MTZ2', quantity: 1, unitPrice: 4000, labourHours: 3 } as any), 'special_circuit_breakers');
  assert.equal(classifyBoardItemToExcelCategory({ id: '5', category: 'Switchboard', subcategory: 'Switches > Isolator > 3P', name: 'ISO-3P', quantity: 1, unitPrice: 200, labourHours: 0.5 } as any), 'switches');

  assert.equal(mapCheckToExcelCategory({ targetCategoryId: 'busbars' }), 'busbars');
  assert.equal(mapCheckToExcelCategory({ targetCategoryId: 'metering' }), 'miscellaneous');
});

test('Estimating Page UI: 25/75 layout, Chadwick blue styling, labour column, sticky header, expand/collapse memory and auto-expand search', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'RequirementsEstimatorView.tsx'),
    'utf8'
  );
  assert.match(src, /lg:col-span-3/);
  assert.match(src, /lg:col-span-9/);
  assert.doesNotMatch(src, /font-mono/);
  assert.doesNotMatch(src, /Schneider/);
  // Chadwick blue active sidebar & primary Review & Export
  assert.match(src, /bg-blue-50 text-blue-700 border-blue-200/);
  assert.match(src, /bg-blue-600 hover:bg-blue-700 text-white/);
  assert.match(src, /Review &amp; Export/);
  // Subtle selected row highlight
  assert.match(src, /bg-blue-50\/40/);
  // Dedicated labour column + per-unit vs total distinction
  assert.match(src, />Labour</);
  assert.match(src, /\/ea/);
  // Sticky table header, expand/collapse all, remembered state, auto-expand on search
  assert.match(src, /sticky top-0/);
  assert.match(src, /Expand all/);
  assert.match(src, /Collapse all/);
  assert.match(src, /q2c_estimating_collapsed_groups_v1/);
  assert.match(src, /const isCollapsed = isSearching \? false :/);
  assert.match(src, /Preselection/);
  assert.match(src, /Estimating checks/);
  assert.match(src, /Add from catalogue/);
  assert.match(src, /Selected \(/);
  assert.match(src, /est-busbar-insulation/);
});
