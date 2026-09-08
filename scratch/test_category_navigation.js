const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

function normalizeSubcategory(subcategory, category) {
  if (!subcategory) return ['Other'];
  let parts = subcategory.split(' > ').map(s => s.trim()).filter(Boolean);
  if (category === 'Switchboard') {
    if (parts[0] === 'Switchgear') parts.shift();
    if (parts.length === 0) return ['Miscellaneous', 'Others'];
    parts = parts.map(p => p === 'Power Meters' ? 'Power Metering' : p);
    parts = parts.map(p => p === 'Control' ? 'General Control' : p);
    const L1_TARGETS = ['Circuit Breakers', 'Switches', 'Miscellaneous'];
    if (!L1_TARGETS.includes(parts[0])) {
      parts = ['Miscellaneous', ...parts];
    }
    if (parts[0] === 'Circuit Breakers') {
      const cbAccessoryMappings = {
        'ACB Accessories': ['ACB', 'ACB Accessories'],
        'ATS Accessories': ['ATS', 'ATS Accessories'],
        'MCB Accessories': ['MCB', 'MCB Accessories']
      };
      const l2 = parts[1];
      if (cbAccessoryMappings[l2]) {
        parts.splice(1, 1, ...cbAccessoryMappings[l2]);
      }
    }
  }
  return parts;
}

async function checkNavigation() {
  console.log('=== WHERE SAU ITEMS APPEAR IN THE TREE ===');
  const sauParts = ['SAU25036183', 'SAU40036183', 'SAU25036183DF'];

  for (const p of sauParts) {
    const items = await prisma.catalogItem.findMany({
      where: { partNumber: p }
    });

    items.forEach(item => {
      const normParts = normalizeSubcategory(item.subcategory, item.category);
      console.log(`Part: ${p}`);
      console.log(`  Raw subcategory: '${item.subcategory}'`);
      console.log(`  Normalized path: '${normParts.join(' > ')}'`);
    });
  }
}

checkNavigation().catch(console.error).finally(() => prisma.$disconnect());
