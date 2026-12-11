import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';

// Safety guard: MUST run only against an explicit disposable test database
const testDbUrl = process.env.TEST_DATABASE_URL || '';
if (!testDbUrl || !testDbUrl.includes('q2c_test')) {
  throw new Error(
    `Refusing to run DB integration tests without disposable TEST_DATABASE_URL containing "q2c_test". Got: "${testDbUrl}"`
  );
}
process.env.DATABASE_URL = testDbUrl;

import prisma from '@/lib/prisma';
import { prepareBoardCloneData } from '@/lib/board-service';
import {
  buildBoardTemplateSnapshot,
  normalizeShortcutsPayload,
  planCopyItemsToBoard,
  recordRecentShortcut,
  toggleFavouriteShortcut,
  type BoardTemplateItemSnapshot,
} from '@/lib/estimator-productivity';

test('DB Integration (Estimator Productivity): persists account-scoped favourites/recents, board templates and cross-board copy', async () => {
  const userA = `user-a-${Date.now()}`;
  const userB = `user-b-${Date.now()}`;

  // 1. Account-level favourites & recents strictly isolated per userId
  const favA = toggleFavouriteShortcut([], {
    partNumber: 'LV429630',
    description: 'NSX100F 100A 36kA TM',
    brand: 'Schneider Electric',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB > 36kA TM',
    unitPrice: 350,
    labourHours: 1,
  });
  const recA = recordRecentShortcut([], {
    partNumber: 'LV431630',
    description: 'NSX250N 250A 50kA ELECT',
    brand: 'Schneider Electric',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB > 50kA ELECT',
    unitPrice: 890,
    labourHours: 1.5,
  });

  await prisma.$executeRaw`
    INSERT INTO "UserCatalogPreference" ("userId", "favourites", "recents", "updatedAt")
    VALUES (${userA}, ${JSON.stringify(favA)}::jsonb, ${JSON.stringify(recA)}::jsonb, NOW())
  `;

  const rowsA = await prisma.$queryRaw<Array<{ favourites: unknown; recents: unknown }>>`
    SELECT "favourites", "recents" FROM "UserCatalogPreference" WHERE "userId" = ${userA}
  `;
  const rowsB = await prisma.$queryRaw<Array<{ favourites: unknown; recents: unknown }>>`
    SELECT "favourites", "recents" FROM "UserCatalogPreference" WHERE "userId" = ${userB}
  `;
  const normA = normalizeShortcutsPayload(rowsA[0]);
  assert.equal(normA.favourites.length, 1);
  assert.equal(normA.favourites[0].partNumber, 'LV429630');
  assert.equal(normA.recents.length, 1);
  assert.equal(rowsB.length, 0, 'User B must not see User A shortcuts');

  // 2. Board Template save & instantiate via prepareBoardCloneData
  const quote = await prisma.quote.create({
    data: {
      quoteNumber: `Q-PROD-${Date.now()}`,
      projectRef: 'Estimator Productivity Integration',
      status: 'DRAFT',
    },
  });

  const srcBoard = await prisma.board.create({
    data: {
      quoteId: quote.id,
      name: 'MSB-1 (Custom)',
      type: 'Main Switchboard (MSB)',
      config: JSON.stringify({ enclosureType: 'Custom', currentRating: '800A', tierCount: 2 }),
      items: {
        create: [
          {
            category: 'Switchboard',
            subcategory: 'Circuit Breakers > MCCB > 36kA TM',
            name: 'LV429630',
            partNumber: 'LV429630',
            description: 'NSX100F 100A 36kA TM',
            quantity: 2,
            unitPrice: 350,
            labourHours: 1,
            cost: 700,
          },
          {
            category: 'Busbar',
            subcategory: 'Main Bars - labour and copper > Custom Busbar',
            name: 'BB-800A',
            partNumber: 'BB-800A',
            description: 'Custom Busbar 800A',
            quantity: 3,
            unitPrice: 120,
            labourHours: 2,
            cost: 360,
          },
        ],
      },
    },
    include: { items: true },
  });

  const snap = buildBoardTemplateSnapshot(srcBoard as any);
  const tplId = crypto.randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "BoardTemplate" (
      "id", "name", "description", "boardType", "enclosureType",
      "config", "mccbVariant", "itemsJson", "itemCount", "createdBy",
      "createdAt", "updatedAt"
    )
    VALUES (
      ${tplId}, 'Standard 800A Custom MSB', 'Test template', ${snap.boardType}, ${snap.enclosureType},
      ${snap.config}, ${snap.mccbVariant}, ${JSON.stringify(snap.items)}::jsonb, ${snap.itemCount}, ${userA},
      NOW(), NOW()
    )
  `;

  const loadedTpl = (
    await prisma.$queryRaw<Array<{ id: string; boardType: string | null; config: string | null; mccbVariant: string | null; itemsJson: unknown }>>`
      SELECT "id", "boardType", "config", "mccbVariant", "itemsJson" FROM "BoardTemplate" WHERE "id" = ${tplId}
    `
  )[0];
  assert.ok(loadedTpl, 'BoardTemplate must persist in PostgreSQL');

  const tplItems = loadedTpl.itemsJson as BoardTemplateItemSnapshot[];
  const createdFromTpl = await prisma.board.create({
    data: prepareBoardCloneData(
      {
        type: loadedTpl.boardType,
        config: loadedTpl.config,
        mccbVariant: loadedTpl.mccbVariant,
        isOptional: false,
        descriptionOptions: {},
      },
      { name: 'MSB-2 (From Template)', order: 2, quoteId: quote.id }
    ),
  });
  await prisma.item.createMany({
    data: tplItems.map((it) => ({
      boardId: createdFromTpl.id,
      category: it.category,
      subcategory: it.subcategory,
      name: it.name,
      description: it.description,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      labourHours: it.labourHours,
      cost: it.cost,
      partNumber: it.partNumber,
      order: it.order,
    })),
  });

  const hydratedTplBoard = await prisma.board.findUnique({
    where: { id: createdFromTpl.id },
    include: { items: true },
  });
  assert.equal(hydratedTplBoard?.items.length, 2, 'Board created from template clones all items');

  // 3. Cross-board copy compatibility check against a Cubic target board
  const cubicBoard = await prisma.board.create({
    data: {
      quoteId: quote.id,
      name: 'MSB-3 (Cubic)',
      type: 'Main Switchboard (MSB)',
      config: JSON.stringify({ enclosureType: 'Cubic', currentRating: '1600A', tierCount: 4 }),
    },
    include: { items: true },
  });

  const copyPlan = planCopyItemsToBoard(srcBoard.items as any, cubicBoard as any);
  assert.equal(copyPlan.compatibleCount, 1);
  assert.equal(copyPlan.warningCount, 1, 'Custom busbar copied to Cubic board must be flagged');
});
