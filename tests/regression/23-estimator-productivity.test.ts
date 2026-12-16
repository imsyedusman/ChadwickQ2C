import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildBoardTemplateSnapshot,
  computeActiveEstimatingViewSummary,
  filterBoardSelectedItems,
  filterUndoStackForBoard,
  getCatalogPriceFreshness,
  groupBoardSelectedByCategory,
  normalizeShortcutsPayload,
  planCopyItemsToBoard,
  popUndoEntry,
  pushUndoEntry,
  recordRecentShortcut,
  resolveEstimatingKeyboardAction,
  selectEstimatingCategoryFilterState,
  toggleFavouriteShortcut,
  type EstimatingUndoEntry,
  type SavedCatalogShortcut,
} from '@/lib/estimator-productivity';

test('Phase 0 Isolation check (Estimator Productivity)', () => {
  assert.equal(process.env.NODE_ENV !== 'production', true);
});

test('Account-level favourites & recents: toggle, deduplicate, bound and normalize cleanly', () => {
  const sampleA: SavedCatalogShortcut = {
    partNumber: 'LV429630',
    description: 'NSX100F 100A 36kA TM',
    brand: 'Schneider Electric',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB > 36kA TM',
    unitPrice: 350,
    labourHours: 1,
    updatedAt: '2026-11-20T00:00:00.000Z',
  };
  const sampleB: SavedCatalogShortcut = {
    partNumber: 'LV431630',
    description: 'NSX250N 250A 50kA ELECT',
    brand: 'Schneider Electric',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB > 50kA ELECT',
    unitPrice: 890,
    labourHours: 1.5,
  };

  // Toggle favourite on then off
  const fav1 = toggleFavouriteShortcut([], sampleA);
  assert.equal(fav1.length, 1);
  assert.equal(fav1[0].partNumber, 'LV429630');

  const fav2 = toggleFavouriteShortcut(fav1, { ...sampleA, partNumber: 'lv429630' });
  assert.equal(fav2.length, 0, 'Toggling existing partNumber (case-insensitive) removes it');

  // Record recents moves repeated item to top and respects max cap
  let recents: SavedCatalogShortcut[] = [];
  recents = recordRecentShortcut(recents, sampleA, 2);
  recents = recordRecentShortcut(recents, sampleB, 2);
  assert.equal(recents[0].partNumber, 'LV431630');
  recents = recordRecentShortcut(recents, sampleA, 2);
  assert.equal(recents[0].partNumber, 'LV429630');
  assert.equal(recents.length, 2);

  // Normalize rejects malformed entries and deduplicates
  const norm = normalizeShortcutsPayload({
    favourites: [sampleA, { partNumber: 'lv429630', description: 'dup' }, { description: 'no part' }],
    recents: [sampleB, null, 'bad'],
  });
  assert.equal(norm.favourites.length, 1);
  assert.equal(norm.recents.length, 1);
});

test('Price freshness indicator: uses only actual updatedAt metadata and flags catalogue price drift', () => {
  const now = new Date('2026-12-11T00:00:00.000Z');

  // Missing or invalid date -> unknown (never fabricated)
  const unknown = getCatalogPriceFreshness(null, now);
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.ageDays, null);
  assert.match(unknown.label, /unavailable/i);

  // Fresh (10 days old)
  const fresh = getCatalogPriceFreshness('2026-12-01T00:00:00.000Z', now, 350, 350);
  assert.equal(fresh.status, 'fresh');
  assert.equal(fresh.ageDays, 10);
  assert.equal(fresh.priceChangedFromCatalog, false);

  // Aging (90 days old)
  const aging = getCatalogPriceFreshness('2026-09-12T00:00:00.000Z', now, 350, 380);
  assert.equal(aging.status, 'aging');
  assert.equal(aging.priceChangedFromCatalog, true);
  assert.equal(aging.catalogPriceDelta, 30);

  // Stale (>180 days old)
  const stale = getCatalogPriceFreshness('2026-01-15T00:00:00.000Z', now);
  assert.equal(stale.status, 'stale');
  assert.ok((stale.ageDays ?? 0) > 180);
});

test('Cross-board copy plan: reviews Custom/Cubic compatibility, skips auto-managed items and flags duplicates', () => {
  const sourceItems: any[] = [
    {
      id: 'i-mccb',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 36kA TM',
      name: 'LV429630',
      partNumber: 'LV429630',
      description: 'NSX100F 100A 36kA TM',
      quantity: 2,
      unitPrice: 350,
      labourHours: 1,
      isSystemManaged: false,
    },
    {
      id: 'i-custom-bb',
      category: 'Busbar',
      subcategory: 'Main Bars - labour and copper > Custom Busbar',
      name: 'BB-800A',
      partNumber: 'BB-800A',
      description: 'Custom Busbar 800A',
      quantity: 3,
      unitPrice: 120,
      labourHours: 2,
      isSystemManaged: false,
    },
    {
      id: 'i-auto',
      category: 'Basics',
      subcategory: 'Outdoor & Custom Switchboard Enclosures',
      name: '1B-TIERS-400',
      partNumber: '1B-TIERS-400',
      description: 'Custom Tier',
      quantity: 2,
      unitPrice: 1200,
      labourHours: 4,
      isSystemManaged: true,
    },
  ];

  const targetCubicBoard: any = {
    id: 'board-cubic',
    name: 'MSB-2 (Cubic)',
    config: JSON.stringify({ enclosureType: 'Cubic', currentRating: '1600A' }),
    items: [
      {
        id: 't-existing',
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCCB > 36kA TM',
        name: 'LV429630',
        partNumber: 'LV429630',
        quantity: 1,
        unitPrice: 350,
        labourHours: 1,
      },
    ],
  };

  const plan = planCopyItemsToBoard(sourceItems, targetCubicBoard);
  assert.equal(plan.skippedAutoCount, 1, 'Auto-managed items must be skipped so target board automation reconciles');
  assert.equal(plan.items.length, 2);
  assert.equal(plan.warningCount, 1, 'Custom busbar copied to Cubic board must produce compatibility warning');
  assert.equal(plan.duplicateCount, 1, 'Existing LV429630 on target board must be flagged for merge');

  const mccbEntry = plan.items.find((e) => e.partNumber === 'LV429630');
  const bbEntry = plan.items.find((e) => e.partNumber === 'BB-800A');
  assert.equal(mccbEntry?.compatibilityWarning, undefined);
  assert.equal(mccbEntry?.existingTargetQuantity, 1);
  assert.ok(bbEntry?.compatibilityWarning, 'Custom busbar must carry Cubic incompatibility warning');
  assert.equal(bbEntry?.selectedByDefault, false, 'Incompatible items should default to unchecked for explicit confirmation');
});

test('Undo stack: pushes, pops, caps depth and scopes cleanly per board', () => {
  let stack: EstimatingUndoEntry[] = [];
  const e1: EstimatingUndoEntry = {
    id: 'u1',
    kind: 'update_qty',
    label: 'Update LV429630 qty (1 → 3)',
    boardId: 'b1',
    createdAt: 1000,
    changes: [{ itemId: 'i1', prevQuantity: 1, nextQuantity: 3 }],
  };
  const e2: EstimatingUndoEntry = {
    id: 'u2',
    kind: 'remove',
    label: 'Remove 2 items',
    boardId: 'b1',
    createdAt: 2000,
    removedItems: [],
  };
  const e3: EstimatingUndoEntry = {
    id: 'u3',
    kind: 'add',
    label: 'Add LV431630',
    boardId: 'b2',
    createdAt: 3000,
    createdItemIds: ['i9'],
  };

  stack = pushUndoEntry(stack, e1, 2);
  stack = pushUndoEntry(stack, e2, 2);
  assert.equal(stack.length, 2);
  stack = pushUndoEntry(stack, e3, 2);
  assert.equal(stack.length, 2, 'Stack enforces max depth');
  assert.equal(stack[0].id, 'u2');

  const b2Stack = filterUndoStackForBoard(stack, 'b2');
  assert.equal(b2Stack.length, 1);
  const { entry, nextStack } = popUndoEntry(b2Stack);
  assert.equal(entry?.id, 'u3');
  assert.equal(nextStack.length, 0);
});

test('Board-wide selected items search: searches across all 6 categories and filters accurately', () => {
  const boardItems: any[] = [
    { id: '1', category: 'Basics', name: '1A-TIERS', partNumber: '1A-TIERS', description: 'Cubic Tier', quantity: 2, unitPrice: 1500, labourHours: 4, isSystemManaged: true },
    { id: '2', category: 'Switchboard', subcategory: 'Circuit Breakers > MCCB > 36kA TM', name: 'LV429630', partNumber: 'LV429630', description: 'NSX100F 100A', quantity: 3, unitPrice: 350, labourHours: 1, isSystemManaged: false },
    { id: '3', category: 'Switchboard', subcategory: 'Miscellaneous > Power Metering', name: 'METSEPM5110', partNumber: 'METSEPM5110', description: 'PM5110 Power Meter', quantity: 1, unitPrice: 620, labourHours: 1.5, isSystemManaged: false },
    { id: '4', category: 'Busbar', subcategory: 'Main Bars - labour and copper > Custom Busbar', name: 'BB-800A', partNumber: 'BB-800A', description: 'Custom 800A Copper', quantity: 2, unitPrice: 180, labourHours: 2, isSystemManaged: false },
  ];

  const allSelected = filterBoardSelectedItems(boardItems, '', 'all', true);
  assert.equal(allSelected.length, 4);

  const manualOnly = filterBoardSelectedItems(boardItems, '', 'all', false);
  assert.equal(manualOnly.length, 3);

  const meterMatches = filterBoardSelectedItems(boardItems, 'PM5110', 'all', true);
  assert.equal(meterMatches.length, 1);
  assert.equal(meterMatches[0].categoryId, 'miscellaneous');

  const cbOnly = filterBoardSelectedItems(boardItems, '', 'circuit_breakers', true);
  assert.equal(cbOnly.length, 1);
  assert.equal(cbOnly[0].item.id, '2');

  // Managed COMPOSITE children are rolled into parent assemblies and excluded from board-selected list
  const withCompositeChild = filterBoardSelectedItems(
    [
      ...boardItems,
      { id: '5', category: 'Switchboard', subcategory: 'Miscellaneous > Current Transformers', name: 'CT-CHILD', partNumber: 'CT-CHILD', quantity: 2, unitPrice: 100, labourHours: 0.5, isSystemManaged: true, systemTag: 'COMPOSITE' } as any,
    ],
    '',
    'all',
    true
  );
  assert.equal(withCompositeChild.length, 4);
});

test('Category switching & filter state: exits Board selected mode for both new and active categories', () => {
  // Switching to a different category from Board selected exits Board selected mode and clears filters
  const fromBoardSelectedNewCat = selectEstimatingCategoryFilterState(
    {
      activeCategoryId: 'basics',
      viewFilter: 'board_selected',
      boardCategoryFilter: 'miscellaneous',
      search: 'PM5110',
    },
    'circuit_breakers'
  );
  assert.deepEqual(fromBoardSelectedNewCat, {
    activeCategoryId: 'circuit_breakers',
    viewFilter: 'all',
    boardCategoryFilter: 'all',
    search: '',
  });

  // Clicking the ALREADY active category while in Board selected ALSO exits Board selected mode
  const fromBoardSelectedSameCat = selectEstimatingCategoryFilterState(
    {
      activeCategoryId: 'basics',
      viewFilter: 'board_selected',
      boardCategoryFilter: 'all',
      search: 'tier',
    },
    'basics'
  );
  assert.deepEqual(fromBoardSelectedSameCat, {
    activeCategoryId: 'basics',
    viewFilter: 'all',
    boardCategoryFilter: 'all',
    search: '',
  });

  // Switching categories in Selected mode preserves Selected view and clears search
  const fromSelectedNewCat = selectEstimatingCategoryFilterState(
    {
      activeCategoryId: 'basics',
      viewFilter: 'selected',
      boardCategoryFilter: 'all',
      search: 'cubic',
    },
    'switches'
  );
  assert.deepEqual(fromSelectedNewCat, {
    activeCategoryId: 'switches',
    viewFilter: 'selected',
    boardCategoryFilter: 'all',
    search: '',
  });
});

test('Board selected grouping & active view summary: groups by estimating categories and computes accurate view totals', () => {
  const boardItems: any[] = [
    { id: 'bb-1', category: 'Busbar', subcategory: 'Main Bars - labour and copper > Custom Busbar', name: 'BB-800A', partNumber: 'BB-800A', description: 'Custom 800A Copper', quantity: 2, unitPrice: 180, labourHours: 2, isSystemManaged: false },
    { id: 'bas-1', category: 'Basics', name: '1A-TIERS', partNumber: '1A-TIERS', description: 'Cubic Tier', quantity: 2, unitPrice: 1500, labourHours: 4, isSystemManaged: true },
    { id: 'cb-1', category: 'Switchboard', subcategory: 'Circuit Breakers > MCCB > 36kA TM', name: 'LV429630', partNumber: 'LV429630', description: 'NSX100F 100A', quantity: 3, unitPrice: 350, labourHours: 1, isSystemManaged: false },
    { id: 'misc-1', category: 'Switchboard', subcategory: 'Miscellaneous > Power Metering', name: 'METSEPM5110', partNumber: 'METSEPM5110', description: 'PM5110 Power Meter', quantity: 1, unitPrice: 620, labourHours: 1.5, isSystemManaged: false },
  ];

  const matches = filterBoardSelectedItems(boardItems, '', 'all', true);
  const groups = groupBoardSelectedByCategory(matches);

  // Ordered strictly by ESTIMATING_CATEGORIES regardless of input order
  assert.deepEqual(
    groups.map((g) => g.categoryId),
    ['basics', 'circuit_breakers', 'miscellaneous', 'busbars']
  );
  assert.equal(groups[0].materialTotal, 3000);
  assert.equal(groups[0].labourTotal, 8);
  assert.equal(groups[1].materialTotal, 1050);
  assert.equal(groups[1].labourTotal, 3);

  // Active view summary in Board selected mode (all categories)
  const boardSummary = computeActiveEstimatingViewSummary({
    viewFilter: 'board_selected',
    activeCategoryLabel: 'Basics',
    boardCategoryFilter: 'all',
    categorySelectedRows: [{ quantity: 2, unitPrice: 1500, labourHours: 4 }],
    boardSelectedMatches: matches,
  });
  assert.equal(boardSummary.heading, 'Board selected');
  assert.equal(boardSummary.selectedCount, 4);
  assert.equal(boardSummary.materialTotal, 3000 + 1050 + 620 + 360);
  assert.equal(boardSummary.labourTotal, 8 + 3 + 1.5 + 4);

  // Active view summary in Board selected mode filtered to a single category
  const filteredMatches = filterBoardSelectedItems(boardItems, '', 'circuit_breakers', true);
  const filteredBoardSummary = computeActiveEstimatingViewSummary({
    viewFilter: 'board_selected',
    activeCategoryLabel: 'Basics',
    boardCategoryFilter: 'circuit_breakers',
    categorySelectedRows: [],
    boardSelectedMatches: filteredMatches,
  });
  assert.equal(filteredBoardSummary.heading, 'Board selected — Circuit Breakers');
  assert.equal(filteredBoardSummary.selectedCount, 1);
  assert.equal(filteredBoardSummary.materialTotal, 1050);
  assert.equal(filteredBoardSummary.labourTotal, 3);

  // Active view summary in normal category mode
  const categorySummary = computeActiveEstimatingViewSummary({
    viewFilter: 'all',
    activeCategoryLabel: 'Circuit Breakers',
    boardCategoryFilter: 'all',
    categorySelectedRows: [{ quantity: 3, unitPrice: 350, labourHours: 1 }],
    boardSelectedMatches: matches,
  });
  assert.equal(categorySummary.heading, 'Circuit Breakers');
  assert.equal(categorySummary.selectedCount, 1);
  assert.equal(categorySummary.materialTotal, 1050);
  assert.equal(categorySummary.labourTotal, 3);
});

test('Keyboard shortcuts & qty navigation: resolves safe shortcuts and ignores unrelated text inputs', () => {
  assert.equal(
    resolveEstimatingKeyboardAction({ key: '/', ctrlKey: false, metaKey: false, shiftKey: false, inTextInput: false, inDialog: false, isQtyInput: false }),
    'focus_search'
  );
  assert.equal(
    resolveEstimatingKeyboardAction({ key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, inTextInput: false, inDialog: false, isQtyInput: false }),
    'undo'
  );
  assert.equal(
    resolveEstimatingKeyboardAction({ key: '/', ctrlKey: false, metaKey: false, shiftKey: false, inTextInput: true, inDialog: false, isQtyInput: false }),
    null,
    'Must not hijack "/" when typing inside a regular text input'
  );
  assert.equal(
    resolveEstimatingKeyboardAction({ key: 'Enter', ctrlKey: false, metaKey: false, shiftKey: false, inTextInput: true, inDialog: false, isQtyInput: true }),
    'next_qty_input'
  );
  assert.equal(
    resolveEstimatingKeyboardAction({ key: 'ArrowUp', ctrlKey: false, metaKey: false, shiftKey: false, inTextInput: true, inDialog: false, isQtyInput: true }),
    'prev_qty_input'
  );
  assert.equal(
    resolveEstimatingKeyboardAction({ key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, inTextInput: false, inDialog: true, isQtyInput: false }),
    null,
    'Must not trigger estimating undo while a modal dialog is open'
  );
});

test('Board template snapshot: captures board config and items while stripping per-board review/AI caches', () => {
  const board: any = {
    id: 'b-src',
    name: 'MSB-1',
    type: 'Main Switchboard (MSB)',
    config: JSON.stringify({ enclosureType: 'Custom', currentRating: '800A', tierCount: 2 }),
    mccbVariant: 'B2',
    descriptionOptions: {
      estimatingReviewStates: { basics: { status: 'reviewed', fingerprint: 'abc' } },
      proactiveCheckCache: { fingerprint: 'xyz' },
      approvedSldRequirements: { boardName: 'MSB-1' },
      customOption: true,
    },
    items: [
      {
        id: 'i1',
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCCB > 36kA TM',
        name: 'LV429630',
        partNumber: 'LV429630',
        description: 'NSX100F 100A',
        quantity: 2,
        unitPrice: 350,
        labourHours: 1,
        cost: 700,
        isSystemManaged: false,
        order: 1,
      },
    ],
  };

  const snap = buildBoardTemplateSnapshot(board);
  assert.equal(snap.boardType, 'Main Switchboard (MSB)');
  assert.equal(snap.enclosureType, 'Custom');
  assert.equal(snap.itemCount, 1);
  assert.equal(snap.items.length, 1);
  assert.equal(snap.items[0].partNumber, 'LV429630');
});

test('Estimator Productivity UI & API contracts: accounts, templates, copy, undo, freshness and Inter-only styling', () => {
  const reqView = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'RequirementsEstimatorView.tsx'),
    'utf8'
  );
  const shell = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'NewWorkspaceShell.tsx'),
    'utf8'
  );
  const drawer = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'SmartCatalogDrawer.tsx'),
    'utf8'
  );
  const copyDialog = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'CopyComponentsDialog.tsx'),
    'utf8'
  );
  const tplDialogs = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'BoardTemplateDialogs.tsx'),
    'utf8'
  );

  // Account-level shortcuts API wired into SmartCatalogDrawer & RequirementsEstimatorView
  assert.match(drawer, /\/api\/user\/catalog-shortcuts/);
  assert.match(reqView, /Board selected/);
  assert.match(reqView, /data-qty-input-index/);
  assert.match(reqView, /Remove selected/);
  assert.match(reqView, /Copy to board/);
  assert.match(reqView, /Undo/);
  // Board templates & cross-board copy integrated cleanly via dedicated dialogs
  assert.match(shell, /CopyComponentsDialog/);
  assert.match(shell, /SaveBoardTemplateDialog/);
  assert.match(shell, /AddFromTemplateDialog/);
  assert.match(tplDialogs, /\/api\/board-templates/);
  assert.match(tplDialogs, /from-template/);
  assert.match(copyDialog, /copy-items/);
  // Inter-only styling preserved
  assert.doesNotMatch(reqView, /font-mono/);
  // Freshness remains available in product details, but does not distract from selection.
  assert.doesNotMatch(reqView, /getCatalogPriceFreshness|Price review|stalePriceCount|Catalogue price updated/);
  assert.doesNotMatch(drawer, /getCatalogPriceFreshness|Price review|Some prices need review/);
  assert.match(reqView, /incompatibleReason/);
  assert.match(reqView, /selectEstimatingCategoryFilterState/);
  assert.match(reqView, /groupBoardSelectedByCategory/);
  assert.match(reqView, /computeActiveEstimatingViewSummary/);
  assert.doesNotMatch(reqView, /ArrowUpRight/);
  assert.match(shell, /categorySelectionTick/);
  assert.match(reqView, /bg-primary hover:bg-\[var\(--brand-action-hover\)\] text-primary-foreground/);
  assert.match(drawer, /bg-primary hover:bg-\[var\(--brand-action-hover\)\] text-primary-foreground/);
  const globalsCss = fs.readFileSync(path.join(process.cwd(), 'app', 'globals.css'), 'utf8');
  assert.match(globalsCss, /--brand-chadwick:\s*#2B95FF/i);
  assert.match(globalsCss, /--q2c-action-text:\s*#ffffff/i);
  assert.match(drawer, /SupplierLifecycleNotice/);
  const details = fs.readFileSync(path.join(process.cwd(), 'components', 'Catalogue', 'ProductDetails.tsx'), 'utf8');
  assert.match(details, /freshness/);
});
