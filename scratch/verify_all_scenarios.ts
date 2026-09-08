import { PrismaClient } from '@prisma/client';
import { AutomationService } from '../lib/automation.ts';

const prisma = new PrismaClient();

async function runVerification() {
  console.log('===============================================================');
  console.log('COMPREHENSIVE AUTOMATED VERIFICATION SUITE');
  console.log('===============================================================\n');

  let passedAll = true;

  // Helper to create clean test quote & board
  async function createTestBoard(name: string, mccbVariant = 'SAU') {
    const quote = await prisma.quote.create({
      data: {
        quoteNumber: `VERIFY-${Date.now()}-${Math.floor(Math.random()*1000)}`,
        status: 'DRAFT',
        settingsSnapshot: '{}'
      }
    });
    const board = await prisma.board.create({
      data: {
        quoteId: quote.id,
        name,
        type: 'MSB',
        mccbVariant
      }
    });
    return { quote, board };
  }

  // Helper to simulate deleting an auto-item as the API route does
  async function deleteAutoItemViaApi(quoteId: string, boardId: string, itemId: string, partNumber: string, parentItemId: string | null = null) {
    const quote = await prisma.quote.findUnique({ where: { id: quoteId } });
    let settings: any = {};
    try {
      settings = quote?.settingsSnapshot ? JSON.parse(quote.settingsSnapshot) : {};
    } catch (e) { }

    if (!settings.mccbOverrides) settings.mccbOverrides = {};
    if (!settings.mccbOverrides[boardId]) settings.mccbOverrides[boardId] = {};

    if (parentItemId) {
      if (!settings.mccbOverrides[boardId].deletedAccessories) {
        settings.mccbOverrides[boardId].deletedAccessories = {};
      }
      const current = settings.mccbOverrides[boardId].deletedAccessories[parentItemId] || [];
      if (!current.includes(partNumber)) {
        settings.mccbOverrides[boardId].deletedAccessories[parentItemId] = [...current, partNumber];
      }
    } else {
      if (!settings.mccbOverrides[boardId].deletedSkus) {
        settings.mccbOverrides[boardId].deletedSkus = [];
      }
      if (!settings.mccbOverrides[boardId].deletedSkus.includes(partNumber)) {
        settings.mccbOverrides[boardId].deletedSkus.push(partNumber);
      }
    }

    await prisma.quote.update({
      where: { id: quoteId },
      data: { settingsSnapshot: JSON.stringify(settings) }
    });

    await prisma.item.delete({ where: { id: itemId } });
  }

  async function deleteParentItem(itemId: string) {
    await prisma.item.delete({ where: { id: itemId } });
  }

  // =========================================================================
  // TEST SCENARIO A: Direct SAU25036183 Addition & Deletion Persistence
  // =========================================================================
  console.log('--- TEST SCENARIO A: Direct SAU25036183 Addition & Deletion ---');
  const envA = await createTestBoard('Scenario A Board');
  try {
    await prisma.item.create({
      data: {
        boardId: envA.board.id,
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis',
        name: 'SAU25036183',
        partNumber: 'SAU25036183',
        quantity: 1,
        unitPrice: 176.18,
        cost: 176.18,
        description: 'A9 SAU Chassis 3PH 250A 18mm 36P TBF',
        isSystemManaged: false
      }
    });

    await AutomationService.runBoardAutomationReconciliation(envA.board.id);

    let itemsA = await prisma.item.findMany({ where: { boardId: envA.board.id } });
    const enb36_A = itemsA.find(i => i.partNumber === 'ENB36');

    if (!enb36_A) {
      console.error('❌ FAIL Scenario A: Expected ENB36 auto-added item, but none found.');
      passedAll = false;
    } else if (enb36_A.quantity.toNumber() !== 1) {
      console.error(`❌ FAIL Scenario A: Expected ENB36 qty 1, got ${enb36_A.quantity.toNumber()}`);
      passedAll = false;
    } else {
      console.log('✅ Scenario A.1: SAU25036183 correctly auto-added 1 x ENB36.');
    }

    if (enb36_A) {
      console.log('Deleting auto-added ENB36 via API simulation...');
      await deleteAutoItemViaApi(envA.quote.id, envA.board.id, enb36_A.id, 'ENB36');

      await AutomationService.runBoardAutomationReconciliation(envA.board.id);

      itemsA = await prisma.item.findMany({ where: { boardId: envA.board.id } });
      const enb36_after = itemsA.find(i => i.partNumber === 'ENB36');

      if (enb36_after) {
        console.error('❌ FAIL Scenario A: ENB36 was regenerated after user deletion!');
        passedAll = false;
      } else {
        console.log('✅ Scenario A.2: User-deleted ENB36 stayed deleted across reconciliation!');
      }
    }
  } finally {
    await prisma.quote.delete({ where: { id: envA.quote.id } });
  }

  // =========================================================================
  // TEST SCENARIO B: SAU40036183 Addition & Deduplication Verification
  // =========================================================================
  console.log('\n--- TEST SCENARIO B: SAU40036183 Addition & Deduplication ---');
  const envB = await createTestBoard('Scenario B Board');
  try {
    const parentItemB = await prisma.item.create({
      data: {
        boardId: envB.board.id,
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis',
        name: 'SAU40036183',
        partNumber: 'SAU40036183',
        quantity: 1,
        unitPrice: 250,
        cost: 250,
        description: 'A9 SAU Chassis 3PH 400A 18mm 36P TBF',
        isSystemManaged: false
      }
    });

    await AutomationService.runBoardAutomationReconciliation(envB.board.id);

    let itemsB = await prisma.item.findMany({ where: { boardId: envB.board.id } });
    const baseItemB = itemsB.find(i => i.partNumber === 'SAU25036183');
    const enb36_B = itemsB.filter(i => i.partNumber === 'ENB36');
    const totalEnbQty = enb36_B.reduce((sum, i) => sum + i.quantity.toNumber(), 0);

    if (!baseItemB) {
      console.error('❌ FAIL Scenario B: Base item SAU25036183 was not auto-added.');
      passedAll = false;
    } else {
      console.log('✅ Scenario B.1: SAU40036183 correctly auto-added base chassis SAU25036183.');
    }

    if (totalEnbQty !== 1) {
      console.error(`❌ FAIL Scenario B: Expected ENB36 total qty 1, got ${totalEnbQty} (Previous bug generated 2).`);
      passedAll = false;
    } else {
      console.log('✅ Scenario B.2: ENB36 total quantity is exactly 1 (No duplicate counting!).');
    }

    if (baseItemB) {
      console.log('Deleting auto-added base SAU25036183...');
      await deleteAutoItemViaApi(envB.quote.id, envB.board.id, baseItemB.id, 'SAU25036183', parentItemB.id);

      await AutomationService.runBoardAutomationReconciliation(envB.board.id);

      itemsB = await prisma.item.findMany({ where: { boardId: envB.board.id } });
      const baseAfter = itemsB.find(i => i.partNumber === 'SAU25036183');

      if (baseAfter) {
        console.error('❌ FAIL Scenario B: Auto-added base SAU25036183 was regenerated after deletion.');
        passedAll = false;
      } else {
        console.log('✅ Scenario B.3: User-deleted base SAU25036183 stayed deleted!');
      }
    }
  } finally {
    await prisma.quote.delete({ where: { id: envB.quote.id } });
  }

  // =========================================================================
  // TEST SCENARIO C: Parent Deletion & Cleanup Verification
  // =========================================================================
  console.log('\n--- TEST SCENARIO C: Parent Item Deletion Cleanup ---');
  const envC = await createTestBoard('Scenario C Board');
  try {
    const parentC = await prisma.item.create({
      data: {
        boardId: envC.board.id,
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis',
        name: 'SAU40036183',
        partNumber: 'SAU40036183',
        quantity: 1,
        unitPrice: 250,
        cost: 250,
        description: 'A9 SAU Chassis 3PH 400A 18mm 36P TBF',
        isSystemManaged: false
      }
    });

    await AutomationService.runBoardAutomationReconciliation(envC.board.id);
    let itemsC = await prisma.item.findMany({ where: { boardId: envC.board.id } });
    console.log(`Before parent deletion: ${itemsC.length} items on board.`);

    console.log(`Deleting parent item ${parentC.id}...`);
    await deleteParentItem(parentC.id);

    await AutomationService.runBoardAutomationReconciliation(envC.board.id);
    itemsC = await prisma.item.findMany({ where: { boardId: envC.board.id } });

    if (itemsC.length !== 0) {
      console.error(`❌ FAIL Scenario C: Expected 0 items after parent deletion, found ${itemsC.length}:`, itemsC.map(i => i.partNumber));
      passedAll = false;
    } else {
      console.log('✅ Scenario C: Parent deletion cleanly removed all system-managed children. No orphans remain.');
    }
  } finally {
    await prisma.quote.delete({ where: { id: envC.quote.id } });
  }

  // =========================================================================
  // TEST SCENARIO D: Full Lifecycle Save/Recalculate/Reload Persistence
  // =========================================================================
  console.log('\n--- TEST SCENARIO D: Full Lifecycle Persistence ---');
  const envD = await createTestBoard('Scenario D Board');
  try {
    await prisma.item.create({
      data: {
        boardId: envD.board.id,
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis',
        name: 'SAU25012183',
        partNumber: 'SAU25012183',
        quantity: 1,
        unitPrice: 150,
        cost: 150,
        description: 'A9 SAU Chassis 3PH 250A 18mm 12P TBF',
        isSystemManaged: false
      }
    });

    await AutomationService.runBoardAutomationReconciliation(envD.board.id);
    let itemsD = await prisma.item.findMany({ where: { boardId: envD.board.id } });
    const linkD = itemsD.find(i => i.partNumber === 'ENB12');

    if (!linkD) {
      console.error('❌ FAIL Scenario D: ENB12 not generated.');
      passedAll = false;
    } else {
      console.log('Deleting ENB12 link...');
      await deleteAutoItemViaApi(envD.quote.id, envD.board.id, linkD.id, 'ENB12');

      for (let i = 1; i <= 3; i++) {
        await AutomationService.runBoardAutomationReconciliation(envD.board.id);
      }

      itemsD = await prisma.item.findMany({ where: { boardId: envD.board.id } });
      const linkAfter = itemsD.find(i => i.partNumber === 'ENB12');

      if (linkAfter) {
        console.error('❌ FAIL Scenario D: ENB12 was regenerated after repeated reconciliation passes.');
        passedAll = false;
      } else {
        console.log('✅ Scenario D: Deleted ENB12 remained deleted after 3 consecutive reconciliation passes!');
      }
    }
  } finally {
    await prisma.quote.delete({ where: { id: envD.quote.id } });
  }

  // =========================================================================
  // TEST SCENARIO E: Regression Testing across SAU Family & Other Rules
  // =========================================================================
  console.log('\n--- TEST SCENARIO E: Regression Testing Across SAU Family & Unrelated Rules ---');
  const envE = await createTestBoard('Scenario E Board');
  try {
    console.log('Testing 18mm 48P pair (SAU40048183)...');
    await prisma.item.create({
      data: {
        boardId: envE.board.id,
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis',
        name: 'SAU40048183',
        partNumber: 'SAU40048183',
        quantity: 1,
        unitPrice: 300,
        cost: 300,
        description: 'A9 SAU Chassis 3PH 400A 18mm 48P TBF',
        isSystemManaged: false
      }
    });

    console.log('Testing 27mm pair (SAU40012273)...');
    await prisma.item.create({
      data: {
        boardId: envE.board.id,
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis',
        name: 'SAU40012273',
        partNumber: 'SAU40012273',
        quantity: 1,
        unitPrice: 280,
        cost: 280,
        description: 'A9 SAU Chassis 3PH 400A 27mm 12P TBF',
        isSystemManaged: false
      }
    });

    await AutomationService.runBoardAutomationReconciliation(envE.board.id);

    const itemsE = await prisma.item.findMany({ where: { boardId: envE.board.id } });
    console.table(itemsE.map(i => ({
      name: i.name,
      partNumber: i.partNumber,
      qty: i.quantity.toNumber(),
      isSystemManaged: i.isSystemManaged,
      systemTag: i.systemTag
    })));

    const enb48 = itemsE.find(i => i.partNumber === 'ENB48');
    const enb12 = itemsE.find(i => i.partNumber === 'ENB12');

    if (!enb48 || enb48.quantity.toNumber() !== 1) {
      console.error(`❌ FAIL Scenario E: Expected ENB48 qty 1, got ${enb48 ? enb48.quantity.toNumber() : 0}`);
      passedAll = false;
    } else {
      console.log('✅ Scenario E.1: SAU40048183 generated exactly 1 x ENB48 link.');
    }

    if (!enb12 || enb12.quantity.toNumber() !== 1) {
      console.error(`❌ FAIL Scenario E: Expected ENB12 qty 1 for 27mm chassis, got ${enb12 ? enb12.quantity.toNumber() : 0}`);
      passedAll = false;
    } else {
      console.log('✅ Scenario E.2: SAU40012273 (27mm chassis) generated exactly 1 x ENB12 link.');
    }

  } finally {
    await prisma.quote.delete({ where: { id: envE.quote.id } });
  }

  console.log('\n===============================================================');
  if (passedAll) {
    console.log('🎉 ALL TEST SCENARIOS PASSED PERFECTLY!');
  } else {
    console.error('❌ SOME VERIFICATION TESTS FAILED.');
    process.exit(1);
  }
}

runVerification().catch((e) => {
  console.error('Verification script crashed:', e);
  process.exit(1);
}).finally(() => prisma.$disconnect());
