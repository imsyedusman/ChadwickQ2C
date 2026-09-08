import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('=== 1. CATALOG ITEMS FOR SAU25036183 ===');
  const catalogItems = await prisma.catalogItem.findMany({
    where: {
      OR: [
        { partNumber: { contains: 'SAU25036183', mode: 'insensitive' } },
        { description: { contains: 'SAU25036183', mode: 'insensitive' } }
      ]
    }
  });
  console.log('CatalogItems count:', catalogItems.length);
  console.dir(catalogItems, { depth: null });

  console.log('\n=== 2. PAIRING RULES FOR SAU25036183 ===');
  const pairingRules = await prisma.pairingRule.findMany({
    where: {
      OR: [
        { inputPartNumber: { contains: 'SAU25036183', mode: 'insensitive' } },
        { outputPartNumber: { contains: 'SAU25036183', mode: 'insensitive' } }
      ]
    }
  });
  console.log('PairingRules count:', pairingRules.length);
  console.dir(pairingRules, { depth: null });

  console.log('\n=== 3. MCCB TRIP BASE RULES FOR SAU25036183 ===');
  const mccbRules = await prisma.mccbTripBaseRule.findMany({
    where: {
      OR: [
        { tripPartNumber: { contains: 'SAU25036183', mode: 'insensitive' } },
        { basePartNumber: { contains: 'SAU25036183', mode: 'insensitive' } }
      ]
    }
  });
  console.log('MccbTripBaseRules count:', mccbRules.length);
  console.dir(mccbRules, { depth: null });

  console.log('\n=== 4. ALL PAIRING RULES IN DB ===');
  const allPairingRules = await prisma.pairingRule.findMany({});
  console.log('All PairingRules count:', allPairingRules.length);
  console.dir(allPairingRules, { depth: null });

  console.log('\n=== 5. ALL MCCB TRIP BASE RULES IN DB ===');
  const allMccbRules = await prisma.mccbTripBaseRule.findMany({});
  console.log('All MccbTripBaseRules count:', allMccbRules.length);
  console.dir(allMccbRules, { depth: null });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
