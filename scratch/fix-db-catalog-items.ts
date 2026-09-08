import prisma from '../lib/prisma';

function fixSubcategory(sub: string, category: string): string {
    if (!sub) return sub;
    let s = sub.trim();
    
    // Remove leading redundant prefix sequences
    s = s.replace(/^(Miscellaneous > )?(Switchboard|Busbar|Basics) > /i, '');
    s = s.replace(/^(Switchboard|Busbar|Basics) > /i, '');

    if (category === 'Switchboard') {
        const L1_TARGETS = ['Circuit Breakers', 'Switches', 'Miscellaneous'];
        let parts = s.split(' > ').map(p => p.trim()).filter(Boolean);

        if (parts.length > 0 && !L1_TARGETS.includes(parts[0])) {
            parts = ['Miscellaneous', ...parts];
        }

        return parts.join(' > ');
    }

    return s;
}

async function repairDatabase() {
    console.log("Starting DB Catalog Subcategory Repair...");
    const items = await prisma.catalogItem.findMany({
        where: {
            OR: [
                { subcategory: { contains: 'Switchboard' } },
                { subcategory: { contains: 'Busbar' } },
                { subcategory: { contains: 'Basics' } }
            ]
        },
        select: {
            id: true,
            subcategory: true,
            category: true
        }
    });

    console.log(`Found ${items.length} items to inspect/repair.`);

    let updatedCount = 0;
    for (const item of items) {
        if (!item.subcategory) continue;
        const fixed = fixSubcategory(item.subcategory, item.category);
        if (fixed !== item.subcategory) {
            await prisma.catalogItem.update({
                where: { id: item.id },
                data: { subcategory: fixed }
            });
            updatedCount++;
            if (updatedCount % 5000 === 0) {
                console.log(`Repaired ${updatedCount} items...`);
            }
        }
    }

    console.log(`Database repair complete! Total items updated: ${updatedCount}`);
}

repairDatabase().catch(console.error).finally(() => prisma.$disconnect());
