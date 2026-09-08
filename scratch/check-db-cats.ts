import prisma from '../lib/prisma';

async function checkCatalog() {
    const subcats = await prisma.catalogItem.findMany({
        select: {
            subcategory: true,
            category: true,
            brand: true
        },
        distinct: ['subcategory'],
        orderBy: { subcategory: 'asc' }
    });

    console.log(`Found ${subcats.length} distinct subcategories:`);
    subcats.slice(0, 50).forEach(s => {
        console.log(`[${s.category}] ${s.subcategory} (Brand: ${s.brand})`);
    });

    const countByCategory = await prisma.catalogItem.groupBy({
        by: ['category'],
        _count: { id: true }
    });
    console.log('\nItem Count by Category:', countByCategory);

    const miscSwitchboardCount = await prisma.catalogItem.count({
        where: {
            subcategory: { contains: 'Switchboard' }
        }
    });
    console.log('\nItems containing "Switchboard" in subcategory:', miscSwitchboardCount);
}

checkCatalog().catch(console.error).finally(() => prisma.$disconnect());
