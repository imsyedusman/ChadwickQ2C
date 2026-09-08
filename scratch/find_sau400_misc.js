const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const items = await prisma.catalogItem.findMany({
    where: {
      partNumber: { startsWith: 'SAU400' },
      subcategory: 'Miscellaneous > Switchboard'
    }
  });

  console.log(`Found ${items.length} SAU400 items with subcategory 'Miscellaneous > Switchboard':`);
  items.forEach(i => console.log(` - ${i.id} | ${i.partNumber} | ${i.description}`));
}

main().catch(console.error).finally(() => prisma.$disconnect());
