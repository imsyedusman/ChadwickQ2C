import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeBoardStateFingerprint,
  evaluateProactiveBoardChecks,
  getCachedAiReview,
  withCachedAiReview,
  withCheckAcknowledgement,
  withoutCheckAcknowledgement,
} from '@/lib/proactive-checks';
import type { QuoteCommercialContext } from '@/lib/ai-engineering-context';
import type { Board } from '@/context/QuoteContext';

const QUOTE_CTX: QuoteCommercialContext = {
  quoteId: 'q-proactive-1',
  quoteNumber: 'Q-2026-200',
  projectRef: 'Proactive Checks Test',
  clientCompany: 'Chadwick Test',
  status: 'DRAFT',
  boardCount: 1,
  optionalBoardCount: 0,
  settings: {
    labourRate: 110,
    consumablesPct: 0.03,
    overheadPct: 0.2,
    engineeringPct: 0.2,
    targetMarginPct: 0.18,
    gstPct: 0.1,
    roundingIncrement: 100,
    minMarginAlertPct: 0.05,
    copperPricePerKg: 18,
  },
};

function makeCubicConflictBoard(): Board {
  return {
    id: 'b-pro-1',
    quoteId: 'q-proactive-1',
    name: 'MSB-1',
    type: 'Main Switchboard',
    order: 0,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    descriptionOptions: {},
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Cubic',
      ipRating: 'IP42',
      form: '3b',
      faultRating: '50kA',
      currentRating: '1600A',
      tierCount: 4,
      boardWidth: 3200,
      ctMetering: 'Yes',
      spd: 'No',
    }),
    items: [
      {
        id: 'i-cubic-1',
        boardId: 'b-pro-1',
        category: 'Basics',
        subcategory: 'Cubic Switchboard Enclosures (includes busbar supports)',
        name: '1A-TIERS',
        partNumber: '1A-TIERS',
        description: 'Cubic Modular Tier',
        quantity: 4,
        unitPrice: 1500,
        labourHours: 3,
        cost: 6000,
        notes: null,
        isSheetmetal: true,
        isSystemManaged: true,
      },
      {
        id: 'i-wrong-custom',
        boardId: 'b-pro-1',
        category: 'Basics',
        subcategory: 'Outdoor & Custom Switchboard Enclosures',
        name: '1B-TIERS-400',
        partNumber: '1B-TIERS-400',
        description: 'Custom 1B Enclosure Tier',
        quantity: 1,
        unitPrice: 1200,
        labourHours: 2,
        cost: 1200,
        notes: null,
        isSheetmetal: true,
      },
    ],
  };
}

test('Phase 0 Isolation check (Proactive Estimating Checks)', () => {
  assert.ok(!process.env.DATABASE_URL?.includes('production'));
});

test('Proactive checks consolidate conflicts, omissions, insufficient info and passed checks deterministically', () => {
  const board = makeCubicConflictBoard();
  const report = evaluateProactiveBoardChecks({ board, quoteContext: QUOTE_CTX });

  assert.equal(report.boardId, 'b-pro-1');
  assert.ok(report.counts.confirmedConflicts >= 1, 'Must flag Custom item on Cubic board as confirmed_conflict');
  assert.ok(report.counts.possibleOmissions >= 1, 'Must flag CT metering / switchgear / busbar omissions');
  assert.ok(report.counts.passed >= 1, 'Must include explicit passed checks (e.g. Board Setup complete, margin)');
  assert.ok(report.activeByCategory.basics >= 1, 'Basics category should reflect active attention items');

  const conflict = report.checks.find((c) => c.status === 'confirmed_conflict');
  assert.ok(conflict?.navigation?.itemId === 'i-wrong-custom');
});

test('Acknowledgements require reason, clear active attention, and invalidate automatically when board data changes', () => {
  const board = makeCubicConflictBoard();
  const initial = evaluateProactiveBoardChecks({ board, quoteContext: QUOTE_CTX });
  const conflict = initial.checks.find((c) => c.status === 'confirmed_conflict');
  assert.ok(conflict);

  // Acknowledge with reason
  const updatedOptions = withCheckAcknowledgement(
    board,
    conflict.id,
    conflict.fingerprint,
    'Client requested hybrid custom extension section'
  );
  const ackedBoard: Board = { ...board, descriptionOptions: updatedOptions };
  const afterAck = evaluateProactiveBoardChecks({ board: ackedBoard, quoteContext: QUOTE_CTX });

  const ackedCheck = afterAck.checks.find((c) => c.id === conflict.id);
  assert.equal(ackedCheck?.acknowledged, true);
  assert.equal(
    ackedCheck?.acknowledgement?.reason,
    'Client requested hybrid custom extension section'
  );
  assert.equal(afterAck.counts.confirmedConflicts, initial.counts.confirmedConflicts - 1);
  assert.equal(afterAck.counts.acknowledged, 1);

  // Mutate item quantity -> fingerprint changes -> acknowledgement invalidates automatically
  const mutatedBoard: Board = {
    ...ackedBoard,
    items: ackedBoard.items.map((it) =>
      it.id === 'i-wrong-custom' ? { ...it, quantity: 2 } : it
    ),
  };
  const afterMutation = evaluateProactiveBoardChecks({
    board: mutatedBoard,
    quoteContext: QUOTE_CTX,
  });
  const invalidatedCheck = afterMutation.checks.find((c) => c.id === conflict.id);
  assert.equal(
    invalidatedCheck?.acknowledged,
    false,
    'Acknowledgement must invalidate automatically when relevant item quantity changes'
  );
  assert.equal(afterMutation.counts.confirmedConflicts, initial.counts.confirmedConflicts);

  // Undo acknowledgement cleanly
  const clearedOptions = withoutCheckAcknowledgement(ackedBoard, conflict.id);
  const afterUndo = evaluateProactiveBoardChecks({
    board: { ...ackedBoard, descriptionOptions: clearedOptions },
    quoteContext: QUOTE_CTX,
  });
  assert.equal(afterUndo.counts.acknowledged, 0);
});

test('Board state fingerprint changes on preselection, item, quantity or commercial setting edits and invalidates AI cache', () => {
  const board = makeCubicConflictBoard();
  const fp1 = computeBoardStateFingerprint(board, QUOTE_CTX.settings);
  const fpSame = computeBoardStateFingerprint(board, QUOTE_CTX.settings);
  assert.equal(fp1, fpSame);

  // Commercial setting change (labourRate)
  const fpLabour = computeBoardStateFingerprint(board, {
    ...QUOTE_CTX.settings,
    labourRate: 125,
  });
  assert.notEqual(fp1, fpLabour);

  // Store AI review cache against fp1
  const cachedOptions = withCachedAiReview(board, {
    fingerprint: fp1,
    generatedAt: new Date().toISOString(),
    model: 'gpt-6.2-sol',
    summary: 'Cached AI engineering review',
    findings: [],
    disclaimer: 'Advisory only.',
  });
  const cachedBoard: Board = { ...board, descriptionOptions: cachedOptions };

  const freshHit = getCachedAiReview(cachedBoard, fp1);
  assert.ok(freshHit.cache);
  assert.equal(freshHit.isStale, false);

  const staleHit = getCachedAiReview(cachedBoard, fpLabour);
  assert.ok(staleHit.cache);
  assert.equal(staleHit.isStale, true, 'AI cache must become stale when commercial settings change');
});

test('Historical quotation produces zero false enclosure conflicts and flags insufficient_information', () => {
  const historicalBoard: Board = {
    id: 'b-hist-pro',
    quoteId: 'q-proactive-1',
    name: 'OLD-MSB',
    type: 'Main Switchboard',
    order: 0,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    descriptionOptions: {},
    config: null,
    items: [
      {
        id: 'i-h1',
        boardId: 'b-hist-pro',
        category: 'Basics',
        subcategory: 'Outdoor & Custom Switchboard Enclosures',
        name: '1B-TIERS-400',
        partNumber: '1B-TIERS-400',
        description: 'Custom 1B Tier',
        quantity: 2,
        unitPrice: 1200,
        labourHours: 4,
        cost: 2400,
        notes: null,
        isSheetmetal: true,
      },
    ],
  };

  const report = evaluateProactiveBoardChecks({ board: historicalBoard, quoteContext: QUOTE_CTX });
  assert.equal(report.counts.confirmedConflicts, 0);
  assert.ok(report.counts.insufficientInfo >= 1);
});

test('Proactive Checks UI contracts enforce debounce, stale-response guard, acknowledgements, Inter-only styling and no auto-mutation', () => {
  const drawerSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'ProactiveChecksDrawer.tsx'),
    'utf8'
  );
  assert.match(drawerSrc, /Confirmed Conflict/);
  assert.match(drawerSrc, /Possible Omission/);
  assert.match(drawerSrc, /Insufficient Info/);
  assert.match(drawerSrc, /Passed/);
  assert.match(drawerSrc, /Acknowledge/);
  assert.match(drawerSrc, /Outdated — board changed/);
  assert.match(drawerSrc, /AbortController/);
  assert.match(drawerSrc, /aiReqSeqRef/);
  assert.match(drawerSrc, /Never modifies quotation data automatically/);
  assert.doesNotMatch(drawerSrc, /font-mono/);

  const shellSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'NewWorkspaceShell.tsx'),
    'utf8'
  );
  assert.match(shellSrc, /evaluateProactiveBoardChecks/);
  assert.match(shellSrc, /setTimeout\(/);
  assert.match(shellSrc, /<ProactiveChecksDrawer/);
});
