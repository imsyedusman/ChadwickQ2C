import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ESTIMATING_CATEGORIES,
  WORKBOOK_GROUP_ORDER,
  classifyBoardItemToExcelCategory,
  computeCategoryFingerprint,
  computeWorkflowStageStatuses,
  doesCatalogProductBelongToCategory,
  getEstimatingGroupLabel,
  mapCheckToExcelCategory,
  mergeCategoryRows,
  resolveCategoryReviewState,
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

test('Category Review States: never auto-completes from item presence, persists and invalidates on selection change', () => {
  const board: any = {
    config: JSON.stringify({ enclosureType: 'Custom', currentRating: '800A', faultRating: '36kA', tierCount: 2 }),
    items: [
      { id: 'i1', category: 'Switchboard', subcategory: 'Circuit Breakers > MCCB > 36kA TM', name: 'LV429630', partNumber: 'LV429630', quantity: 2, unitPrice: 350, labourHours: 1 },
    ],
    descriptionOptions: {},
  };

  // Having items alone MUST NOT mark a section reviewed
  assert.equal(resolveCategoryReviewState('circuit_breakers', board, 0), 'not_reviewed');

  // Explicit reviewed state persists while fingerprint matches
  const fp = computeCategoryFingerprint('circuit_breakers', board);
  board.descriptionOptions = {
    estimatingReviewStates: {
      circuit_breakers: { status: 'reviewed', fingerprint: fp },
      switches: { status: 'not_required', fingerprint: computeCategoryFingerprint('switches', board) },
    },
  };
  assert.equal(resolveCategoryReviewState('circuit_breakers', board, 0), 'reviewed');
  assert.equal(resolveCategoryReviewState('switches', board, 0), 'not_required');

  // Open check takes precedence -> needs_attention
  assert.equal(resolveCategoryReviewState('circuit_breakers', board, 1), 'needs_attention');

  // Changing item quantity invalidates persisted reviewed state automatically
  const mutatedBoard = {
    ...board,
    items: [{ ...board.items[0], quantity: 3 }],
  };
  assert.equal(resolveCategoryReviewState('circuit_breakers', mutatedBoard, 0), 'not_reviewed');

  // Stage status: estimating is only complete when all 6 categories are reviewed or not_required
  const stageBefore = computeWorkflowStageStatuses(
    board,
    { spec: { enclosureType: 'Custom', currentRating: '800A', faultRating: '36kA', tierCount: 2 } as any, continuousChecks: [] },
    'DRAFT'
  );
  assert.equal(stageBefore.setup, 'complete');
  assert.equal(stageBefore.estimating, 'pending');
  assert.equal(stageBefore.reviewedCategoryCount, 2);

  // Mark all 6 reviewed/not_required -> estimating becomes complete
  const allReviewed: Record<string, any> = {};
  for (const cat of ESTIMATING_CATEGORIES) {
    allReviewed[cat.id] = { status: 'reviewed', fingerprint: computeCategoryFingerprint(cat.id, board) };
  }
  const completedBoard = { ...board, descriptionOptions: { estimatingReviewStates: allReviewed } };
  const stageDone = computeWorkflowStageStatuses(
    completedBoard,
    { spec: { enclosureType: 'Custom', currentRating: '800A', faultRating: '36kA', tierCount: 2 } as any, continuousChecks: [] },
    'DRAFT'
  );
  assert.equal(stageDone.estimating, 'complete');
  assert.equal(stageDone.reviewedCategoryCount, 6);
});

test('Unified New Workspace Layout & UI: persistent vertical stepper, status icons, Chadwick blue, labour column, sticky header', () => {
  const shellSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'NewWorkspaceShell.tsx'),
    'utf8'
  );
  const viewSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'RequirementsEstimatorView.tsx'),
    'utf8'
  );

  // Unified 25/75 layout across all 3 stages in NewWorkspaceShell
  assert.match(shellSrc, /@min-\[64rem\]:col-span-3/);
  assert.match(shellSrc, /@min-\[64rem\]:col-span-9/);
  assert.match(shellSrc, /aria-label="Quotation workflow"/);
  assert.doesNotMatch(shellSrc, /aria-label="Quotation stages"/); // Moved out of header
  // Chadwick blue active navigation & primary CTAs
  assert.match(shellSrc, /bg-navigation-selected-bg text-primary-emphasis border-primary-border/);
  assert.match(shellSrc, /bg-primary hover:bg-primary-hover text-primary-foreground/);
  assert.match(shellSrc, /Review &amp; Export/);
  // Clear status icons + labelled selected counts
  assert.match(shellSrc, /aria-label="Needs attention"/);
  assert.match(shellSrc, /aria-label="Reviewed"/);
  assert.match(shellSrc, /aria-label="Not required"/);
  assert.match(shellSrc, /aria-label="Not reviewed"/);
  assert.match(shellSrc, /aria-label=\{`\$\{selCount\} selected`\}/);
  assert.match(shellSrc, /Estimating checks/);

  // Estimating sheet refinements
  assert.doesNotMatch(viewSrc, /font-mono/);
  assert.doesNotMatch(viewSrc, /Schneider/);
  assert.match(viewSrc, /bg-primary-tint/);
  assert.match(viewSrc, />Labour</);
  assert.match(viewSrc, /\/ea/);
  assert.match(viewSrc, /sticky top-0/);
  assert.match(viewSrc, /Expand all/);
  assert.match(viewSrc, /Collapse all/);
  assert.match(viewSrc, /q2c_estimating_expanded_groups_v1/);
  assert.match(viewSrc, /isEstimatingGroupExpanded\(/);
  assert.match(viewSrc, /Mark reviewed/);
  assert.match(viewSrc, /Not required/);
  assert.match(viewSrc, /Add from catalogue/);
  assert.match(viewSrc, /est-busbar-insulation/);
});

test('Workbook Reconciliation: Misc/Busbar group order and MCB Isolator category mapping match Current Tender Tool v2', () => {
  // Misc sheet exact order: General Control follows Surge Protection, Temperature Control is last
  assert.deepEqual([...WORKBOOK_GROUP_ORDER.miscellaneous], [
    'Power Metering',
    'Fuses',
    'Wiring',
    'Current Transformers',
    'Surge Protection',
    'General Control',
    'Power Cable',
    'Fault Current Limiters',
    'Contactors',
    'Temperature Control',
  ]);
  assert.equal(
    getEstimatingGroupLabel('miscellaneous', 'Miscellaneous > General Control > Temperature'),
    'Temperature Control'
  );
  assert.equal(
    getEstimatingGroupLabel('miscellaneous', 'Miscellaneous > General Control > Extras'),
    'General Control'
  );

  // Busbars sheet exact order: Custom/Cubic Main Bars first, Busbar Insulation after Chassis Tee Offs Labour
  assert.deepEqual([...WORKBOOK_GROUP_ORDER.busbars], [
    'Custom Busbar',
    'Cubic Busbars',
    'Busbar Supports',
    'MCCB Tee Off Bars',
    'CT Chamber Labour',
    'ACB & Isolators Labour',
    'Chassis Tee Offs Labour',
    'Busbar Insulation',
    'Miscellaneous',
  ]);

  // Circuit Breakers > MCB > Isolator 1P / 3P must stay in circuit_breakers (consistent with prelist)
  const mcbIso1P: any = {
    id: 'mcb-iso-1p',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCB > Isolator 1P',
    name: 'A9S65163',
    partNumber: 'A9S65163',
    quantity: 1,
    unitPrice: 25,
    labourHours: 0.2,
  };
  const mcbIso3P: any = {
    ...mcbIso1P,
    id: 'mcb-iso-3p',
    subcategory: 'Circuit Breakers > MCB > Isolator 3P',
  };
  assert.equal(classifyBoardItemToExcelCategory(mcbIso1P), 'circuit_breakers');
  assert.equal(classifyBoardItemToExcelCategory(mcbIso3P), 'circuit_breakers');
  assert.equal(doesCatalogProductBelongToCategory(mcbIso1P, 'circuit_breakers'), true);
  assert.equal(doesCatalogProductBelongToCategory(mcbIso3P, 'circuit_breakers'), true);
});
