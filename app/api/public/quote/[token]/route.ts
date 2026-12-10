import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { calculateQuoteTotalsServerSide } from '@/lib/pricing-service';

export async function GET(
    request: Request,
    { params }: { params: Promise<{ token: string }> }
) {
    try {
        const { token } = await params;

        const shareLink = await (prisma as any).shareLink.findUnique({
            where: { token, active: true },
            include: {
                quote: {
                    include: {
                        boards: {
                            include: { items: true },
                            orderBy: { order: 'asc' }
                        }
                    }
                }
            }
        });

        if (!shareLink || !shareLink.quote) {
            return NextResponse.json({ error: 'Link invalid or expired' }, { status: 404 });
        }

        if (shareLink.expiresAt && new Date() > shareLink.expiresAt) {
            return NextResponse.json({ error: 'Link expired' }, { status: 410 });
        }

        const quote = shareLink.quote;

        // Apply full server-side enrichment and effective settings (Overrides > Snapshot > Global)
        const { grandTotals, boardTotals } = await calculateQuoteTotalsServerSide(quote);

        // Sanitize quote and totals for public view (strip internal costs, margins, and notes)
        const publicBoardTotals = Object.fromEntries(
            Object.entries(boardTotals).map(([boardId, bt]) => [
                boardId,
                { sellPriceRounded: bt.sellPriceRounded },
            ])
        );

        return NextResponse.json({
            quote: {
                quoteNumber: quote.quoteNumber,
                revision: quote.revision,
                clientName: quote.clientName,
                clientCompany: quote.clientCompany,
                projectRef: quote.projectRef,
                description: quote.description,
                updatedAt: quote.updatedAt,
            },
            boardTotals: publicBoardTotals,
            grandTotals: {
                sellPriceRounded: grandTotals.sellPriceRounded,
                gst: grandTotals.gst,
                finalSellPrice: grandTotals.finalSellPrice,
            }
        });

    } catch (error) {
        console.error('Failed to fetch shared quote:', error);
        return NextResponse.json({ error: 'Failed' }, { status: 500 });
    }
}
