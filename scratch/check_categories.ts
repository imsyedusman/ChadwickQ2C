import { PrismaClient } from '@prisma/client';
import { normalizeSubcategory, formatSubcategoryLabel } from '../lib/category-utils';

const prisma = new PrismaClient();

async function main() {
  console.log('=== SEARCHING ALL CATALOG ITEMS FOR SAU25036183 ===');
  const items = await prisma.catalogItem.findMany({
    where: {
      OR: [
        { partNumber: 'SAU25036183' },
        { partNumber: { startsWith: 'SAU25036183' } },
        { description: { contains: 'SAU25036183' } }
      ]
    }
  });

  console.log('Found records:', items.length);
  items.forEach(item => {
    console.log({
      id: item.id,
      brand: item.brand,
      category: item.category,
      subcategory: item.subcategory,
      partNumber: item.partNumber,
      description: item.description,
      normalizedSub: normalizeSubcategory(item.subcategory, item.category),
      formattedSub: formatSubcategoryLabel(item.subcategory, item.category)
    });
  });

  console.log('\n=== CHECKING ALL SAU CHASSIS ITEMS IN DB ===');
  const sauItems = await prisma.catalogItem.findMany({
    where: {
      partNumber: { startsWith: 'SAU' }
    }
  });
  console.log('Total SAU items:', sauItems.length);
  const categoriesMap = new Map<string, string[]>();
  sauItems.forEach(i => {
    const list = categoriesMap.get(i.partNumber || 'null') || [];
    list.push(`${i.category} > ${i.subcategory} [brand: ${i.brand}]`);
    categoriesMap.set(i.partNumber || 'null', list);
  });

  for (const [part, cats] of categoriesMap.entries()) {
    console.log(`${part} -> ${cats.length} occurrences:`, cats);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
