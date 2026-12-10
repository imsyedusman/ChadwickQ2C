import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { formatQuoteNumber } from '@/lib/utils';
import { calculateQuoteTotalsServerSide } from '@/lib/pricing-service';

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const query = searchParams.get('q')?.trim() || '';
        const limit = parseInt(searchParams.get('limit') || '30', 10);

        const whereClause: any = {};

        if (query) {
            whereClause.OR = [
                { quoteNumber: { contains: query, mode: 'insensitive' } },
                { clientCompany: { contains: query, mode: 'insensitive' } },
                { clientName: { contains: query, mode: 'insensitive' } },
                { projectRef: { contains: query, mode: 'insensitive' } },
                { description: { contains: query, mode: 'insensitive' } },
            ];
        }

        const quotes = await prisma.quote.findMany({
            where: whereClause,
            include: {
                client: true,
                contact: true,
                project: true,
                creator: true,
                _count: {
                    select: { boards: true }
                }
            },
            orderBy: { updatedAt: 'desc' },
            take: limit
        });

        // Map quote summaries
        const summaries = quotes.map(quote => ({
            id: quote.id,
            quoteNumber: quote.quoteNumber,
            revision: quote.revision,
            formattedQuoteNumber: formatQuoteNumber(quote.quoteNumber, quote.revision),
            clientCompany: quote.clientCompany || quote.client?.name || 'Unknown Company',
            clientName: quote.clientName || quote.contact?.name || 'Unknown Contact',
            projectRef: quote.projectRef || quote.project?.projectName || 'Untitled Project',
            boardCount: quote._count.boards,
            status: quote.status,
            estimator: quote.creator?.name || 'Unassigned',
            updatedAt: quote.updatedAt.toISOString(),
            createdAt: quote.createdAt.toISOString()
        }));

        return NextResponse.json({
            success: true,
            quotes: summaries
        });
    } catch (error) {
        console.error('[API /api/workguru/quotes] Error:', error);
        return NextResponse.json(
            { error: 'Failed to fetch quotes for WorkGuru selection' },
            { status: 500 }
        );
    }
}
