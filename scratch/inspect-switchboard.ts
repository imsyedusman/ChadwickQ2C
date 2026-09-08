import prisma from '../lib/prisma';

async function inspectSwitchboardSubcats() {
    const items = await prisma.catalogItem.findMany({
        where: {
            subcategory: { contains: 'Switchboard' }
        },
        select: {
            id: true,
            partNumber: true,
            description: true,
            subcategory: true,
            category: true
        },
        take: 30
    });

    console.log("Sample items with 'Switchboard' in subcategory:");
    items.forEach(i => {
        console.log(`[${i.partNumber}] "${i.subcategory}" | Desc: ${i.description.slice(0, 40)}`);
    });
}

inspectSwitchboardSubcats().catch(console.error).finally(() => prisma.$disconnect());
