const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const sauItems = await prisma.catalogItem.findMany({
    where: {
      OR: [
        { partNumber: { startsWith: 'SAU250' } },
        { partNumber: { startsWith: 'SAU400' } }
      ]
    }
  });

  console.log(`Found ${sauItems.length} SAU250/SAU400 items:`);
  sauItems.forEach(i => {
    console.log(`${i.partNumber} | Cat: '${i.category}' | Sub: '${i.subcategory}' | Desc: '${i.description}'`);
  });
}

main().catch(console.error).finally(() => prisma.$disconnect());
