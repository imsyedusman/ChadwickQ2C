import { PrismaClient } from '@prisma/client';
import { AutomationService } from '../lib/automation';
import { handleAddBoardItem, handleDeleteBoardItem } from '../lib/board-item-service';
import { formatSubcategoryLabel, normalizeSubcategory } from '../lib/category-utils';

const prisma = new PrismaClient();

async function runInvestigation() {
  console.log('====================================================');
  console.log('INVESTIGATION SCRIPT: SAU25036183 ANALYSIS');
  console.log('====================================================\n');

  // 1. Catalog Search and Category Mapping
  console.log('--- STEP 1: CATALOG RECORDS & CATEGORY MAPPING ---');
  const catalogMatches = await prisma.catalogItem.findMany({
    where: {
      OR: [
        { partNumber: { contains: 'SAU25036183', mode: 'insensitive' } },
        { description: { contains: 'SAU25036183', mode: 'insensitive' } }
      ]
    }
  });

  console.log(`Found ${catalogMatches.length} catalog items matching 'SAU25036183':`);
  for (const ci of catalogMatches) {
    const normalizedParts = normalizeSubcategory(ci.subcategory, ci.category);
    const formattedSub = formatSubcategoryLabel(ci.subcategory, ci.category);
    console.log({
      id: ci.id,
      partNumber: ci.partNumber,
      description: ci.description,
      category: ci.category,
      subcategory_raw: ci.subcategory,
      subcategory_normalized: normalizedParts,
      subcategory_formatted: formattedSub,
      mccbRole: ci.mccbRole,
      mccbVariant: ci.mccbVariant,
    });
  }

  // 2. Check SgSheetView / sheet-data definition
  console.log('\n--- STEP 2: SHEET DATA / SG-CBS DEFINITIONS ---');
  const { SG_CBS_LAYOUT } = await import('../components/QuoteBuilder/sheet-data/sg-cbs');
  const sheetMatches: any[] = [];
  SG_CBS_LAYOUT.sections.forEach((sec, sIdx) => {
    sec.rows.forEach((r: any, rIdx) => {
      if (r.type === 'single' && r.partNumber?.includes('SAU25036183')) {
        sheetMatches.push({ section: sec.heading, rowType: 'single', partNumber: r.partNumber });
      } else if (r.type === 'sideBySide') {
        if (r.partNumberA?.includes('SAU25036183')) {
          sheetMatches.push({ section: sec.heading, rowType: 'sideBySide', slot: 'A', partNumber: r.partNumberA, pair: r.partNumberB });
        }
        if (r.partNumberB?.includes('SAU25036183')) {
          sheetMatches.push({ section: sec.heading, rowType: 'sideBySide', slot: 'B', partNumber: r.partNumberB, pair: r.partNumberA });
        }
      }
    });
  });
  console.log('Occurrences in SG_CBS_LAYOUT:', sheetMatches);

  // 3. Test Board Creation & Item Addition
  console.log('\n--- STEP 3: REPRODUCING ITEM ADDITION ON CLEAN BOARD ---');
  const testQuote = await prisma.quote.create({
    data: {
      quoteNumber: `INVESTIGATE-${Date.now()}`,
      status: 'DRAFT'
    }
  });

  const testBoard = await prisma.board.create({
    data: {
      quoteId: testQuote.id,
      name: 'SAU Investigation Board',
      type: 'MSB',
      mccbVariant: 'SAU'
    }
  });

  console.log(`Created test quote ${testQuote.id} and board ${testBoard.id}`);

  // Test adding SAU25036183 via board-item-service / handleAddBoardItem
  console.log('\n---> Adding SAU25036183 (qty 1) to board...');
  const catItem = catalogMatches.find(c => c.partNumber === 'SAU25036183') || catalogMatches[0];
  
  await handleAddBoardItem({
    boardId: testBoard.id,
    item: {
      id: catItem.id,
      brand: catItem.brand || 'Schneider Electric',
      category: catItem.category || 'Switchboard',
      subcategory: catItem.subcategory || 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis',
      partNumber: 'SAU25036183',
      description: catItem.description,
      unitPrice: catItem.unitPrice,
      labourHours: catItem.labourHours
    },
    quantity: 1
  });

  // Query items on board after addition
  let boardItems = await prisma.item.findMany({ where: { boardId: testBoard.id } });
  console.log(`Board items count after handleAddBoardItem: ${boardItems.length}`);
  console.table(boardItems.map(i => ({
    id: i.id,
    name: i.name,
    partNumber: i.partNumber,
    category: i.category,
    subcategory: i.subcategory,
    qty: i.quantity.toNumber(),
    isSystemManaged: i.isSystemManaged,
    autoAdded: i.autoAdded,
    systemTag: (i as any).systemTag,
    systemRuleType: (i as any).systemRuleType
  })));

  // Run full reconciliation
  console.log('\n---> Running AutomationService.runBoardAutomationReconciliation...');
  await AutomationService.runBoardAutomationReconciliation(testBoard.id);

  boardItems = await prisma.item.findMany({ where: { boardId: testBoard.id } });
  console.log(`Board items count after runBoardAutomationReconciliation: ${boardItems.length}`);
  console.table(boardItems.map(i => ({
    id: i.id,
    name: i.name,
    partNumber: i.partNumber,
    category: i.category,
    subcategory: i.subcategory,
    qty: i.quantity.toNumber(),
    isSystemManaged: i.isSystemManaged,
    autoAdded: i.autoAdded,
    systemTag: (i as any).systemTag,
    systemRuleType: (i as any).systemRuleType
  })));

  // 4. Test Deletion of Auto-added items
  console.log('\n--- STEP 4: TESTING DELETION OF AUTO-ADDED ITEMS ---');
  const autoItems = boardItems.filter(i => i.isSystemManaged || i.autoAdded);
  console.log(`Auto-added / System-managed items found: ${autoItems.length}`);

  for (const autoItem of autoItems) {
    console.log(`\nAttempting to delete auto item: ${autoItem.partNumber} (${autoItem.id})...`);
    try {
      // Test direct handleDeleteBoardItem
      await handleDeleteBoardItem(autoItem.id);
      console.log(`handleDeleteBoardItem deleted item ${autoItem.id} from DB.`);
    } catch (e: any) {
      console.error(`handleDeleteBoardItem failed: ${e.message}`);
    }

    // Now check if reconciliation re-creates it!
    console.log('Re-running AutomationService.runBoardAutomationReconciliation (simulating page reload / save / recalc)...');
    await AutomationService.runBoardAutomationReconciliation(testBoard.id);

    const checkItems = await prisma.item.findMany({ where: { boardId: testBoard.id } });
    console.log(`Board items count after reconciliation: ${checkItems.length}`);
    const recreated = checkItems.find(i => i.partNumber === autoItem.partNumber);
    if (recreated) {
      console.log(`⚠️ ITEM WAS REGENERATED! ${autoItem.partNumber} exists again with id ${recreated.id}!`);
    } else {
      console.log(`Item ${autoItem.partNumber} stayed deleted.`);
    }
  }

  // 5. Test adding SAU40036183 (Trip / Pair) scenario
  console.log('\n--- STEP 5: TESTING SAU40036183 ADDITION SCENARIO ---');
  const testBoard2 = await prisma.board.create({
    data: {
      quoteId: testQuote.id,
      name: 'SAU400 Board Test',
      type: 'MSB',
      mccbVariant: 'SAU'
    }
  });

  console.log('\n---> Adding SAU40036183 (qty 1) to board 2...');
  await handleAddBoardItem({
    boardId: testBoard2.id,
    item: {
      id: 'sau400-dummy-id',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis',
      partNumber: 'SAU40036183',
      description: 'A9 SAU Chassis 3PH 400A 18mm 36P TBF',
      unitPrice: 250,
      labourHours: 1
    },
    quantity: 1
  });

  await AutomationService.runBoardAutomationReconciliation(testBoard2.id);

  let board2Items = await prisma.item.findMany({ where: { boardId: testBoard2.id } });
  console.log(`Board 2 items after adding SAU40036183 and reconciliation (${board2Items.length} items):`);
  console.table(board2Items.map(i => ({
    id: i.id,
    name: i.name,
    partNumber: i.partNumber,
    category: i.category,
    subcategory: i.subcategory,
    qty: i.quantity.toNumber(),
    isSystemManaged: i.isSystemManaged,
    autoAdded: i.autoAdded,
    systemTag: (i as any).systemTag
  })));

  // Cleanup test data
  console.log('\nCleaning up test quotes...');
  await prisma.quote.delete({ where: { id: testQuote.id } });
  console.log('Cleanup finished.');
}

runInvestigation().catch(console.error).finally(() => prisma.$disconnect());
