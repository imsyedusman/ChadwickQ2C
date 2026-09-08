const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log('=====================================================');
  console.log('EXAMINING ALL CATEGORIES WHERE SAU25036183 APPEARS');
  console.log('=====================================================\n');

  // 1. Direct query in CatalogItem table for exact part or descriptions
  const catalogRows = await prisma.catalogItem.findMany({
    where: {
      OR: [
        { partNumber: 'SAU25036183' },
        { partNumber: 'SAU25036183DF' },
        { description: { contains: 'SAU25036183' } }
      ]
    }
  });

  console.log('1. CatalogItem DB Records:');
  catalogRows.forEach(r => {
    console.log(`   ID: ${r.id}`);
    console.log(`   PartNumber: ${r.partNumber}`);
    console.log(`   Description: ${r.description}`);
    console.log(`   Category: ${r.category}`);
    console.log(`   Subcategory: ${r.subcategory}`);
    console.log(`   mccbRole: ${r.mccbRole}, mccbVariant: ${r.mccbVariant}`);
    console.log('----------------------------------------------------');
  });

  // 2. Check if SAU25036183 or SAU40036183 appear in other subcategories or legacy data
  const allSau36 = await prisma.catalogItem.findMany({
    where: {
      OR: [
        { partNumber: { contains: '36183' } },
        { description: { contains: '36P' } }
      ]
    }
  });

  console.log(`\n2. All items containing '36183': (${allSau36.length} found)`);
  allSau36.forEach(r => {
    console.log(`   Part: ${r.partNumber} | Subcategory: ${r.subcategory} | Desc: ${r.description}`);
  });

  // 3. Check rule tables again
  const pairingRules = await prisma.pairingRule.findMany({
    where: {
      OR: [
        { inputPartNumber: 'SAU25036183' },
        { outputPartNumber: 'SAU25036183' },
        { inputPartNumber: 'SAU40036183' },
        { outputPartNumber: 'SAU40036183' }
      ]
    }
  });

  const tripBaseRules = await prisma.mccbTripBaseRule.findMany({
    where: {
      OR: [
        { tripPartNumber: 'SAU25036183' },
        { basePartNumber: 'SAU25036183' },
        { tripPartNumber: 'SAU40036183' },
        { basePartNumber: 'SAU40036183' }
      ]
    }
  });

  console.log('\n3. Pairing Rules matching SAU25036183 / SAU40036183:');
  console.log(pairingRules);

  console.log('\n4. MccbTripBaseRules matching SAU25036183 / SAU40036183:');
  console.log(tripBaseRules);
}

main().catch(console.error).finally(() => prisma.$disconnect());
