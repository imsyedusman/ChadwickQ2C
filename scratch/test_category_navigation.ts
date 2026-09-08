import { PrismaClient } from '@prisma/client';
import { normalizeSubcategory, formatSubcategoryLabel } from '../lib/category-utils';

const prisma = new PrismaClient();

async function checkNavigation() {
  console.log('=== SIMULATING ITEM SELECTION CATEGORY TREE ===');
  
  // Fetch all subcategories for Switchboard
  const treeWhere: any = {
    subcategory: { not: null },
    OR: [
      { brand: 'Schneider Electric' },
      { brand: { not: null, notIn: ['Schneider Electric'] } }
    ]
  };

  const subcats = await prisma.catalogItem.findMany({
    where: treeWhere,
    select: { subcategory: true },
    distinct: ['subcategory']
  });

  const subcatStrings = subcats.map(s => s.subcategory).filter(Boolean) as string[];

  // Group subcategories into L1, L2, L3 using normalizeSubcategory
  const l1Map = new Map<string, Map<string, Set<string>>>();

  subcatStrings.forEach(rawSub => {
    const parts = normalizeSubcategory(rawSub, 'Switchboard');
    const l1 = parts[0] || 'Other';
    const l2 = parts[1] || 'General';
    const l3 = parts[2] || '';

    if (!l1Map.has(l1)) l1Map.set(l1, new Map());
    const l2Map = l1Map.get(l1)!;
    if (!l2Map.has(l2)) l2Map.set(l2, new Set());
    if (l3) l2Map.get(l2)!.add(l3);
  });

  console.log('L1 Categories in Switchboard:');
  for (const [l1, l2Map] of l1Map.entries()) {
    console.log(`- ${l1}`);
    for (const [l2, l3Set] of l2Map.entries()) {
      console.log(`   └─ ${l2} (${l3Set.size} L3 subcategories)`);
    }
  }

  // Now find where SAU25036183, SAU40036183, SAU25036183DF appear
  console.log('\n=== WHERE SAU ITEMS APPEAR IN THE TREE ===');
  const sauParts = ['SAU25036183', 'SAU40036183', 'SAU25036183DF'];

  for (const p of sauParts) {
    const items = await prisma.catalogItem.findMany({
      where: { partNumber: p }
    });

    items.forEach(item => {
      const normParts = normalizeSubcategory(item.subcategory, item.category);
      console.log(`Part: ${p}`);
      console.log(`  DB subcategory: '${item.subcategory}'`);
      console.log(`  Normalized path: '${normParts.join(' > ')}'`);
      console.log(`  Formatted label: '${formatSubcategoryLabel(item.subcategory, item.category)}'`);
    });
  }
}

checkNavigation().catch(console.error).finally(() => prisma.$disconnect());
