import prisma from '../lib/prisma';

function fixSubcategory(sub: string): string {
    if (!sub) return sub;
    let s = sub.trim();
    
    // Remove leading redundant prefix sequences
    s = s.replace(/^(Miscellaneous > )?Switchboard > /i, '');
    s = s.replace(/^Switchboard > /i, '');

    const L1_TARGETS = ['Circuit Breakers', 'Switches', 'Miscellaneous'];
    let parts = s.split(' > ').map(p => p.trim()).filter(Boolean);

    if (parts.length > 0 && !L1_TARGETS.includes(parts[0])) {
        // Only prepend Miscellaneous if it doesn't already start with an L1 target
        parts = ['Miscellaneous', ...parts];
    }

    return parts.join(' > ');
}

async function testFix() {
    const subcats = await prisma.catalogItem.findMany({
        select: { subcategory: true },
        distinct: ['subcategory'],
        orderBy: { subcategory: 'asc' }
    });

    console.log("Transformation Test for current subcategories:\n");
    let changedCount = 0;
    for (const item of subcats) {
        const orig = item.subcategory || '';
        const fixed = fixSubcategory(orig);
        if (orig !== fixed) {
            changedCount++;
            console.log(`BEFORE: "${orig}"\nAFTER:  "${fixed}"\n`);
        }
    }
    console.log(`Total distinct subcategories that will be fixed: ${changedCount} / ${subcats.length}`);
}

testFix().catch(console.error).finally(() => prisma.$disconnect());
