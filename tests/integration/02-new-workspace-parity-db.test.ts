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
import { AutomationService } from '@/lib/automation';
import { calculateQuoteTotalsServerSide } from '@/lib/pricing-service';
import { generateNextQuoteNumber } from '@/lib/quote-numbering';

test('DB Integration (Parity): Manual items and Price Adjustments persist and calculate accurately', async () => {
  await prisma.settings.upsert({
    where: { id: 'global' },
    update: {},
    create: { id: 'global', copperPricePerKg: 15.0 },
  });

  const quoteNumber = await generateNextQuoteNumber();
  const quote = await prisma.quote.create({
    data: {
      quoteNumber,
      clientName: 'Parity Test Client',
      projectRef: 'Parity Isolated Test',
      status: 'DRAFT',
    },
  });

  const board = await prisma.board.create({
    data: {
      quoteId: quote.id,
      name: 'MSB-PARITY',
      type: 'MSB',
      order: 0,
      config: JSON.stringify({
        location: 'Indoor',
        ipRating: 'IP42',
        form: 'Form 3b',
        faultRating: '25kA',
        currentRating: '800A',
        enclosureType: 'Custom',
        enclosureDepth: '600',
        tierCount: 2,
      }),
    },
  });

  // 1. Add manual item (category: Other)
  await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Other',
      subcategory: null,
      name: 'CUSTOM-SURGE-KIT',
      description: 'External Surge Protection Kit',
      quantity: 2,
      unitPrice: 500,
      labourHours: 1.5,
      cost: 1000,
    },
  });

  const quoteBeforeAdj = await prisma.quote.findUnique({
    where: { id: quote.id },
    include: { boards: { include: { items: true } } },
  });
  const totalsBefore = await calculateQuoteTotalsServerSide(quoteBeforeAdj);

  // 2. Add negative Price Adjustment (category: Other, subcategory: Price Adjustment)
  await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Other',
      subcategory: 'Price Adjustment',
      name: 'Commercial discount',
      description: 'Commercial discount',
      quantity: 1,
      unitPrice: -350,
      labourHours: 0,
      cost: -350,
    },
  });

  const quoteAfterAdj = await prisma.quote.findUnique({
    where: { id: quote.id },
    include: { boards: { include: { items: true } } },
  });
  const totalsAfter = await calculateQuoteTotalsServerSide(quoteAfterAdj);

  assert.equal(
    totalsAfter.boardTotals[board.id].baseMaterialCost,
    totalsBefore.boardTotals[board.id].baseMaterialCost,
    'Price Adjustment must not alter baseMaterialCost'
  );
  assert.equal(
    totalsAfter.boardTotals[board.id].labourHours,
    totalsBefore.boardTotals[board.id].labourHours,
    'Price Adjustment must not alter labourHours'
  );
  assert.equal(
    totalsAfter.boardTotals[board.id].sellPriceRounded,
    totalsBefore.boardTotals[board.id].sellPriceRounded - 350,
    'Price Adjustment must directly adjust sellPriceRounded by exact amount'
  );
});

test('DB Integration (Parity): Optional board toggle, board reordering, and Pipedrive project linking', async () => {
  const quoteNumber = await generateNextQuoteNumber();
  const project = await prisma.project.create({
    data: {
      projectName: 'Pipedrive Linked Hospital MSB',
      pipedrive_deal_id: 987654,
      pipedriveOwnerName: 'Alex Estimator',
      pipedriveDealStatus: 'open',
      projectStatus: 'Tender',
      source: 'pipedrive',
    },
  });

  const quote = await prisma.quote.create({
    data: {
      quoteNumber,
      clientName: 'Hospital Client',
      projectRef: project.projectName,
      projectId: project.id,
      status: 'DRAFT',
    },
  });

  const boardA = await prisma.board.create({
    data: { quoteId: quote.id, name: 'MSB-A', type: 'MSB', order: 0, isOptional: false },
  });
  const boardB = await prisma.board.create({
    data: { quoteId: quote.id, name: 'DB-B', type: 'DB', order: 1, isOptional: false },
  });

  // Toggle optional flag on DB-B
  const updatedOptional = await prisma.board.update({
    where: { id: boardB.id },
    data: { isOptional: true },
  });
  assert.equal(updatedOptional.isOptional, true);

  // Reorder boards atomically: [boardB, boardA]
  await prisma.$transaction([
    prisma.board.update({ where: { id: boardB.id }, data: { order: 0 } }),
    prisma.board.update({ where: { id: boardA.id }, data: { order: 1 } }),
  ]);

  const orderedBoards = await prisma.board.findMany({
    where: { quoteId: quote.id },
    orderBy: { order: 'asc' },
  });
  assert.deepEqual(
    orderedBoards.map((b) => b.name),
    ['DB-B', 'MSB-A']
  );

  // Verify Pipedrive deal link on quote
  const loadedQuote = await prisma.quote.findUnique({
    where: { id: quote.id },
    include: { project: true },
  });
  assert.equal(loadedQuote?.project?.pipedrive_deal_id, 987654);
  assert.equal(loadedQuote?.project?.pipedriveOwnerName, 'Alex Estimator');

  // Unlink deal
  await prisma.quote.update({
    where: { id: quote.id },
    data: { projectId: null },
  });
  const unlinked = await prisma.quote.findUnique({ where: { id: quote.id } });
  assert.equal(unlinked?.projectId, null);
});

test('DB Integration (Parity): Restore accessories clears board MCCB overrides and reconciles accessories', async () => {
  await prisma.catalogItem.upsert({
    where: { partNumber_brand: { partNumber: 'LV429338T', brand: 'Schneider Electric' } },
    update: {},
    create: {
      partNumber: 'LV429338T',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'MCCB Accessories',
      description: 'Rotary Handle',
      unitPrice: 120,
      labourHours: 0.5,
    },
  });
  await prisma.catalogItem.upsert({
    where: { partNumber_brand: { partNumber: 'LV429517', brand: 'Schneider Electric' } },
    update: {},
    create: {
      partNumber: 'LV429517',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'MCCB Accessories',
      description: 'Terminal Shield',
      unitPrice: 45,
      labourHours: 0.25,
    },
  });

  const quoteNumber = await generateNextQuoteNumber();
  const quote = await prisma.quote.create({
    data: {
      quoteNumber,
      clientName: 'Accessories Test',
      projectRef: 'Restore Accessories Check',
      status: 'DRAFT',
    },
  });

  const board = await prisma.board.create({
    data: { quoteId: quote.id, name: 'MSB-ACC', type: 'MSB', order: 0 },
  });

  // Add NSX100 breaker
  await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Switchboard',
      subcategory: 'Circuit Breakers',
      name: 'LV429630',
      partNumber: 'LV429630',
      description: 'NSX100F 100A',
      quantity: 1,
      unitPrice: 350,
      labourHours: 1,
      cost: 350,
      productFrame: 'NSX100-250',
    },
  });

  // Disable rotary handle via mccbOverrides in quote.settingsSnapshot (matching mccb-overrides route)
  await prisma.quote.update({
    where: { id: quote.id },
    data: {
      settingsSnapshot: JSON.stringify({
        mccbOverrides: {
          [board.id]: { disableRotaryHandleFrames: ['NSX100-250'] },
        },
      }),
    },
  });

  await AutomationService.syncBoardAccessories(board.id);
  const itemsDisabled = await prisma.item.findMany({ where: { boardId: board.id } });
  assert.equal(
    itemsDisabled.some((i) => i.name === 'LV429338T'),
    false,
    'Rotary handle must be excluded when mccbOverrides disables it'
  );

  // Clear override and re-sync (same operation as restore-accessories route)
  await prisma.quote.update({
    where: { id: quote.id },
    data: { settingsSnapshot: JSON.stringify({ mccbOverrides: {} }) },
  });
  await AutomationService.syncBoardAccessories(board.id);

  const itemsRestored = await prisma.item.findMany({ where: { boardId: board.id } });
  assert.equal(
    itemsRestored.some((i) => i.name === 'LV429338T'),
    true,
    'Rotary handle must be restored after clearing mccbOverrides and syncing accessories'
  );
});
