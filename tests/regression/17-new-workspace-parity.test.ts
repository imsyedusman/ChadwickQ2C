import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  getWorkspaceBoardTools,
  aggregateBoardComposition,
} from '@/lib/board-tools';
import {
  classifyBoardItemToExcelCategory,
  getEstimatingGroupLabel,
} from '@/lib/estimating-sheet-model';

const repoRoot = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Phase 0 Isolation check (New Workspace Parity)', () => {
  assertIsolatedEnvironment();
});

test('Board Tools with Composition: includes Board Composition only when board has items', () => {
  assert.deepEqual(
    getWorkspaceBoardTools('Custom', 4).map((t) => t.id),
    ['sheetmetal', 'workshop', 'composition']
  );
  assert.deepEqual(
    getWorkspaceBoardTools('Cubic', 4).map((t) => t.id),
    ['cubic', 'workshop', 'composition']
  );
  assert.deepEqual(
    getWorkspaceBoardTools('Custom', 0).map((t) => t.id),
    ['sheetmetal']
  );
  assert.deepEqual(
    getWorkspaceBoardTools('Cubic', 0).map((t) => t.id),
    ['cubic']
  );
});

test('Board Composition aggregation reuses cost categorization, live copper pricing, and excludes Price Adjustments', () => {
  const items: any[] = [
    {
      id: 'i1',
      boardId: 'b1',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 36kA TM',
      name: 'LV429630',
      description: 'NSX100F 100A',
      quantity: 2,
      unitPrice: 350,
      labourHours: 1,
      cost: 700,
    },
    {
      id: 'i2',
      boardId: 'b1',
      category: 'Busbar',
      subcategory: 'Main Busbar',
      name: 'BB-800A',
      description: '800A Main Copper Bar',
      quantity: 2,
      unitPrice: 100,
      labourHours: 1.5,
      cost: 200,
      isCopperPriced: true,
      totalCopperWeightKgPerMeter: 10,
    },
    {
      id: 'i3',
      boardId: 'b1',
      category: 'Busbar',
      subcategory: 'Busbar Supports',
      name: '1B1-CLEAT-SMALL-1',
      description: 'Small Busbar Cleats',
      quantity: 4,
      unitPrice: 25,
      labourHours: 0.25,
      cost: 100,
    },
    {
      id: 'i4',
      boardId: 'b1',
      category: 'Other',
      subcategory: 'Price Adjustment',
      name: 'Commercial discount',
      description: 'Commercial discount',
      quantity: 1,
      unitPrice: -500,
      labourHours: 0,
      cost: -500,
    },
  ];

  const groups = aggregateBoardComposition(items, 20);
  const cb = groups.find((g) => g.label === 'Circuit Breakers');
  const busbar = groups.find((g) => g.label === 'Busbars');
  const basics = groups.find((g) => g.label === 'Basics / Enclosure');
  const other = groups.find((g) => g.label === 'Other');

  assert.ok(cb, 'Circuit Breakers bucket must be populated');
  assert.equal(cb.materialCost, 700);
  assert.equal(cb.labourHours, 2);

  assert.ok(busbar, 'Busbars bucket must be populated');
  assert.equal(busbar.materialCost, 400); // 2m * 10kg/m * $20/kg
  assert.equal(busbar.labourHours, 3);

  assert.ok(basics, 'Cleats must be reclassified under Basics / Enclosure');
  assert.equal(basics.materialCost, 100);
  assert.equal(basics.labourHours, 1);

  assert.equal(other, undefined, 'Price Adjustment items must not pollute composition material/labour buckets');
});

test('Manual items and Price Adjustments map cleanly in estimating sheet model', () => {
  const manualItem: any = {
    id: 'm1',
    category: 'Other',
    subcategory: null,
    name: 'External Surge Kit',
    description: 'External Surge Kit',
    quantity: 1,
    unitPrice: 450,
    labourHours: 1,
  };
  assert.equal(classifyBoardItemToExcelCategory(manualItem), 'miscellaneous');
  assert.equal(
    getEstimatingGroupLabel('miscellaneous', 'Price Adjustment', 'Commercial discount'),
    'Price Adjustments'
  );
});

test('New Workspace Parity UI, Inter-only styling, contextual menus, and excluded legacy surfaces', () => {
  const shellSrc = readSrc('components/QuoteBuilder/NewWorkspace/NewWorkspaceShell.tsx');
  const estimatorSrc = readSrc('components/QuoteBuilder/NewWorkspace/RequirementsEstimatorView.tsx');
  const toolsSrc = readSrc('components/QuoteBuilder/NewWorkspace/BoardToolsView.tsx');
  const adjSrc = readSrc('components/QuoteBuilder/NewWorkspace/CommercialPriceAdjustments.tsx');
  const reviewSrc = readSrc('components/QuoteBuilder/NewWorkspace/ReviewExportView.tsx');

  // 1. Manual item creation from Estimating
  assert.match(estimatorSrc, /ManualItemForm/);
  assert.match(estimatorSrc, /Manual item/);

  // 2. Price adjustments within Commercial Settings
  assert.match(shellSrc, /CommercialPriceAdjustments/);
  assert.match(adjSrc, /Price Adjustment/);
  assert.match(adjSrc, /Add price adjustment/);

  // 3. Refresh Catalogue Prices and Restore Accessories in contextual board actions menu
  assert.match(shellSrc, /Board actions/);
  // The refresh now previews its financial impact in a shared dialog that owns the endpoint call.
  assert.match(shellSrc, /<RefreshPricesDialog/);
  assert.match(fs.readFileSync('components/QuoteBuilder/RefreshPricesDialog.tsx', 'utf8'), /\/api\/boards\/\$\{boardId\}\/refresh-catalog/);
  assert.match(shellSrc, /\/restore-accessories/);
  assert.match(shellSrc, /Refresh catalogue prices/);
  assert.match(shellSrc, /Restore accessories/);

  // 4. Board Composition under Board Tools
  assert.match(shellSrc, /getWorkspaceBoardTools/);
  assert.match(toolsSrc, /Board Composition/);
  assert.match(toolsSrc, /aggregateBoardComposition/);

  // 5. Pipedrive deal search and linking within Quote Details
  assert.match(shellSrc, /PipedriveSearchableDropdown/);
  assert.match(shellSrc, /type="deal"/);
  assert.match(shellSrc, /pipedrive_deal_id/);

  // 6. Optional board toggle and board reordering
  assert.match(shellSrc, /handleToggleOptionalBoard/);
  assert.match(shellSrc, /handleMoveBoard/);
  assert.match(shellSrc, /reorderBoards/);
  assert.match(shellSrc, /Move board left/);
  assert.match(shellSrc, /Move board right/);
  assert.match(reviewSrc, /board\.isOptional/);

  // Exclusions & typography rules
  for (const [name, src] of [
    ['NewWorkspaceShell', shellSrc],
    ['RequirementsEstimatorView', estimatorSrc],
    ['BoardToolsView', toolsSrc],
    ['CommercialPriceAdjustments', adjSrc],
    ['ReviewExportView', reviewSrc],
  ]) {
    assert.doesNotMatch(src, /font-mono/, `${name} must use Inter exclusively (no font-mono)`);
    assert.doesNotMatch(src, /ShareDialog|\/share/, `${name} must not reintroduce Share Links`);
    assert.doesNotMatch(src, /BoardComparisonModal/, `${name} must not reintroduce Board Comparison`);
    assert.doesNotMatch(src, /GuidedBoardContent/, `${name} must not reintroduce Guided view`);
    assert.doesNotMatch(src, /window\.confirm|alert\(/, `${name} must not use native browser dialogs`);
  }
});

test('Parity API routes enforce quote edit permissions and input validation', () => {
  const reorderRoute = readSrc('app/api/quotes/[id]/boards/reorder/route.ts');
  const restoreRoute = readSrc('app/api/quotes/[id]/boards/[boardId]/restore-accessories/route.ts');
  const boardRoute = readSrc('app/api/quotes/[id]/boards/[boardId]/route.ts');
  const quoteRoute = readSrc('app/api/quotes/[id]/route.ts');

  assert.match(reorderRoute, /requireQuoteEditAccess\(quoteId\)/);
  assert.match(reorderRoute, /prisma\.\$transaction/);
  assert.match(restoreRoute, /requireQuoteEditAccess\(quoteId\)/);
  assert.match(restoreRoute, /board\.quoteId !== quoteId/);
  assert.match(boardRoute, /typeof isOptional === 'boolean'/);
  assert.match(boardRoute, /Number\.isInteger\(order\)/);
  assert.match(quoteRoute, /upsertPipedriveDealAsProject/);
});
