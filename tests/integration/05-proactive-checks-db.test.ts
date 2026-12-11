import test from 'node:test';
import assert from 'node:assert/strict';

// Safety guard: MUST run only against an explicit disposable test database
const testDbUrl = process.env.TEST_DATABASE_URL || '';
if (!testDbUrl || !testDbUrl.includes('q2c_test')) {
  throw new Error(
    `Refusing to run DB integration tests without disposable TEST_DATABASE_URL containing "q2c_test". Got: "${testDbUrl}"`
  );
}
process.env.DATABASE_URL = testDbUrl;

import prisma from '@/lib/prisma';
import {
  computeBoardStateFingerprint,
  evaluateProactiveBoardChecks,
  getCachedAiReview,
  withCachedAiReview,
  withCheckAcknowledgement,
} from '@/lib/proactive-checks';
import type { Board } from '@/context/QuoteContext';

test('DB Integration (Proactive Checks): persists per-board acknowledgements and AI review cache, and invalidates on item edit', async () => {
  const quote = await prisma.quote.create({
    data: {
      quoteNumber: `Q-PRO-${Date.now()}`,
      projectRef: 'Proactive Persistence Test',
      status: 'DRAFT',
    },
  });

  const dbBoard = await prisma.board.create({
    data: {
      quoteId: quote.id,
      name: 'MSB-PRO',
      type: 'Main Switchboard',
      config: JSON.stringify({
        location: 'Indoor',
        enclosureType: 'Cubic',
        ipRating: 'IP42',
        form: '3b',
        faultRating: '50kA',
        currentRating: '1600A',
        tierCount: 4,
      }),
      descriptionOptions: {
        estimatingReviewStates: { basics: { status: 'reviewed', fingerprint: 'keep-me' } },
      },
      items: {
        create: [
          {
            category: 'Basics',
            subcategory: 'Outdoor & Custom Switchboard Enclosures',
            name: '1B-TIERS-400',
            partNumber: '1B-TIERS-400',
            description: 'Custom 1B Enclosure Tier',
            quantity: 1,
            unitPrice: 1200,
            labourHours: 2,
            cost: 1200,
            isSheetmetal: true,
          },
        ],
      },
    },
    include: { items: true },
  });

  const toClientBoard = (b: typeof dbBoard): Board => ({
    id: b.id,
    quoteId: b.quoteId,
    name: b.name,
    type: b.type || 'Main Switchboard',
    order: b.order,
    isOptional: b.isOptional,
    description: b.description,
    internalNotes: b.internalNotes,
    useCustomDescription: b.useCustomDescription,
    hideAutoDescription: b.hideAutoDescription,
    customDescription: b.customDescription,
    descriptionOptions: b.descriptionOptions,
    reviewedCategories: b.reviewedCategories,
    config: b.config,
    items: b.items.map((it) => ({
      id: it.id,
      boardId: it.boardId,
      category: it.category,
      subcategory: it.subcategory,
      name: it.name,
      description: it.description,
      quantity: Number(it.quantity),
      unitPrice: Number(it.unitPrice),
      labourHours: Number(it.labourHours),
      cost: Number(it.cost),
      notes: it.notes,
      isSheetmetal: it.isSheetmetal,
      isSystemManaged: it.isSystemManaged,
      partNumber: it.partNumber,
    })),
  });

  const initialBoard = toClientBoard(dbBoard);
  const initialReport = evaluateProactiveBoardChecks({ board: initialBoard });
  const conflict = initialReport.checks.find((c) => c.status === 'confirmed_conflict');
  assert.ok(conflict, 'Should detect Custom item on Cubic board');

  // Persist acknowledgement + AI cache into Board.descriptionOptions
  const optsWithAck = withCheckAcknowledgement(
    initialBoard,
    conflict.id,
    conflict.fingerprint,
    'Approved hybrid section'
  );
  const optsWithBoth = withCachedAiReview(
    { descriptionOptions: optsWithAck },
    {
      fingerprint: initialReport.boardFingerprint,
      generatedAt: new Date().toISOString(),
      model: 'gpt-6.2-sol',
      summary: 'Persisted AI review summary',
      findings: [],
      disclaimer: 'Advisory only.',
    }
  );

  await prisma.board.update({
    where: { id: dbBoard.id },
    data: { descriptionOptions: optsWithBoth as any },
  });

  // Reload from DB and verify acknowledgement + cache + preserved estimatingReviewStates
  const reloaded = await prisma.board.findUniqueOrThrow({
    where: { id: dbBoard.id },
    include: { items: true },
  });
  const reloadedClient = toClientBoard(reloaded);
  assert.ok(
    (reloaded.descriptionOptions as any)?.estimatingReviewStates?.basics,
    'Existing category review states must be preserved'
  );

  const reloadedReport = evaluateProactiveBoardChecks({ board: reloadedClient });
  assert.equal(reloadedReport.counts.acknowledged, 1);
  assert.equal(reloadedReport.counts.confirmedConflicts, 0);

  const cacheHit = getCachedAiReview(reloadedClient, reloadedReport.boardFingerprint);
  assert.ok(cacheHit.cache);
  assert.equal(cacheHit.isStale, false);

  // Edit item quantity in DB -> reload -> both acknowledgement and AI cache automatically invalidate
  await prisma.item.update({
    where: { id: reloaded.items[0].id },
    data: { quantity: 2, cost: 2400 },
  });
  const afterEdit = await prisma.board.findUniqueOrThrow({
    where: { id: dbBoard.id },
    include: { items: true },
  });
  const afterEditClient = toClientBoard(afterEdit);
  const afterEditReport = evaluateProactiveBoardChecks({ board: afterEditClient });
  assert.equal(afterEditReport.counts.acknowledged, 0, 'Acknowledgement must invalidate after DB item quantity change');
  assert.equal(afterEditReport.counts.confirmedConflicts, 1);

  const staleCache = getCachedAiReview(
    afterEditClient,
    computeBoardStateFingerprint(afterEditClient)
  );
  assert.equal(staleCache.isStale, true, 'AI review cache must become stale after DB item quantity change');

  await prisma.quote.delete({ where: { id: quote.id } });
});
