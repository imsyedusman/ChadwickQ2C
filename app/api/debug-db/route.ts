import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/api-auth';

export async function GET() {
    const authError = await requireAdmin();
    if (authError) return authError;
    try {
        const counts = {
            catalogItem: await prisma.catalogItem.count(),
            item: await prisma.item.count(),
            quote: await prisma.quote.count(),
            board: await prisma.board.count(),
            project: await prisma.project.count(),
        };

        const categories = await prisma.catalogItem.groupBy({
            by: ['category'],
            _count: { id: true }
        });

        const samples = await prisma.catalogItem.findMany({
            take: 10
        });

        const distinctBrands = await prisma.catalogItem.findMany({
            select: { brand: true },
            distinct: ['brand']
        });

        return NextResponse.json({
            counts,
            categories,
            distinctBrands,
            samples
        });
    } catch (error: unknown) {
        return NextResponse.json({ error: (error as Error).message }, { status: 500 });
    }
}
