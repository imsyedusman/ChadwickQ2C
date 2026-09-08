import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function updateSauCategories() {
  console.log('=== STARTING SAU CHASSIS CATEGORY STANDARDISATION ===');

  const TARGET_SUBCATEGORY = 'Circuit Breakers > MCB > MCB Accessories > MCB Chassis';
  const INCORRECT_SUBCATEGORY = 'Miscellaneous > Switchboard';

  // 1. Identify affected SAU400 items
  const affectedItems = await prisma.catalogItem.findMany({
    where: {
      partNumber: { startsWith: 'SAU400' },
      subcategory: INCORRECT_SUBCATEGORY
    }
  });

  console.log(`Identified ${affectedItems.length} SAU400 items requiring category correction.`);

  if (affectedItems.length === 0) {
    console.log('No miscategorised SAU400 items found. Catalogue is already standard.');
    return;
  }

  // 2. Perform targeted update
  const updatedResult = await prisma.catalogItem.updateMany({
    where: {
      id: { in: affectedItems.map(i => i.id) }
    },
    data: {
      subcategory: TARGET_SUBCATEGORY
    }
  });

  console.log(`Successfully updated ${updatedResult.count} catalogue records to '${TARGET_SUBCATEGORY}'.`);

  // 3. Verify final state
  const remainingMiscCount = await prisma.catalogItem.count({
    where: {
      partNumber: { startsWith: 'SAU400' },
      subcategory: INCORRECT_SUBCATEGORY
    }
  });

  console.log(`Verification: Remaining miscategorised SAU400 items = ${remainingMiscCount}`);
  if (remainingMiscCount === 0) {
    console.log('✅ Catalogue category standardisation complete.');
  } else {
    console.error('❌ Warning: Some items were not updated.');
  }
}

updateSauCategories()
  .catch((e) => {
    console.error('Failed to update SAU categories:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
