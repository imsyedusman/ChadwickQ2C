import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireQuoteEditAccess } from '@/lib/api-auth';

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id: quoteId } = await params;
        const authError = await requireQuoteEditAccess(quoteId);
        if (authError) return authError;

        const body = await request.json();
        const { boardIds } = body as { boardIds?: unknown };

        if (
            !Array.isArray(boardIds) ||
            boardIds.length === 0 ||
            !boardIds.every((id) => typeof id === 'string' && id.trim().length > 0)
        ) {
            return NextResponse.json(
                { error: 'boardIds must be a non-empty array of board IDs' },
                { status: 400 }
            );
        }

        const uniqueIds = Array.from(new Set(boardIds));
        if (uniqueIds.length !== boardIds.length) {
            return NextResponse.json(
                { error: 'boardIds must not contain duplicates' },
                { status: 400 }
            );
        }

        const existingBoards = await prisma.board.findMany({
            where: { quoteId },
            select: { id: true, order: true },
            orderBy: { order: 'asc' },
        });

        const existingIdSet = new Set(existingBoards.map((b) => b.id));
        if (uniqueIds.some((id) => !existingIdSet.has(id))) {
            return NextResponse.json(
                { error: 'One or more boards do not belong to this quote' },
                { status: 400 }
            );
        }

        // Preserve any unspecified boards at the end in their existing relative order
        const remainingIds = existingBoards
            .map((b) => b.id)
            .filter((id) => !uniqueIds.includes(id));
        const finalOrder = [...uniqueIds, ...remainingIds];

        await prisma.$transaction(
            finalOrder.map((boardId, index) =>
                prisma.board.update({
                    where: { id: boardId },
                    data: { order: index },
                })
            )
        );

        const updatedBoards = await prisma.board.findMany({
            where: { quoteId },
            orderBy: { order: 'asc' },
            select: { id: true, name: true, order: true, isOptional: true },
        });

        return NextResponse.json({ success: true, boards: updatedBoards });
    } catch (error) {
        console.error('Failed to reorder boards', error);
        return NextResponse.json({ error: 'Failed to reorder boards' }, { status: 500 });
    }
}
