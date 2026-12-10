import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { AutomationService } from '@/lib/automation';
import { requireQuoteEditAccess } from '@/lib/api-auth';

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string; boardId: string }> }
) {
    try {
        const { id: quoteId, boardId } = await params;
        const authError = await requireQuoteEditAccess(quoteId);
        if (authError) return authError;

        // 1. Fetch current settings
        const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { quote: true }
        });

        if (!board || !board.quote || board.quoteId !== quoteId) {
            return NextResponse.json({ error: 'Board or Quote not found' }, { status: 404 });
        }

        let settings: any = {};
        try {
            settings = board.quote.settingsSnapshot ? JSON.parse(board.quote.settingsSnapshot) : {};
        } catch (e) {
            console.error('Failed to parse settings', e);
        }

        let restored = false;
        if (settings.mccbOverrides && settings.mccbOverrides[boardId]) {
            // clear the overrides for this board
            delete settings.mccbOverrides[boardId];

            await prisma.quote.update({
                where: { id: board.quote.id },
                data: { settingsSnapshot: JSON.stringify(settings) }
            });

            restored = true;
        }

        // Always run accessory sync so missing standard accessories are reconciled
        await AutomationService.syncBoardAccessories(boardId);

        return NextResponse.json({ success: true, restored });

    } catch (error) {
        console.error('Failed to restore accessories', error);
        return NextResponse.json({ error: 'Failed to restore accessories' }, { status: 500 });
    }
}
