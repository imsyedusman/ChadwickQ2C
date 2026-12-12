import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { canEditQuote } from '@/lib/permissions';
import { isFormulaPriced } from '@/lib/system-definitions';
import { planRefresh } from '@/lib/catalog-refresh';
import { calculateQuoteTotalsServerSide } from '@/lib/pricing-service';

const lockedStatuses = ['SENT', 'APPROVED', 'REJECTED'];
const totalsView = ({ materialCost, labourHours, labourCost, totalCost, sellPrice, sellPriceRounded }: Record<string, number>) =>
    ({ materialCost, labourHours, labourCost, totalCost, sellPrice, sellPriceRounded });

/**
 * Refresh Catalogue Prices in two steps. `preview` changes nothing and returns the line changes with their
 * effect on board and quote totals through the standard pricing engine. `apply` must echo the preview digest,
 * is rejected if anything moved since, and writes every line in one transaction.
 */
export async function POST(request: Request, { params }: { params: Promise<{ boardId: string }> }) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

        const { boardId } = await params;
        const body = await request.json().catch(() => null) as { mode?: string; digest?: string } | null;
        if (body?.mode !== 'preview' && body?.mode !== 'apply') {
            return NextResponse.json({ error: 'Choose preview or apply.', code: 'PREVIEW_REQUIRED' }, { status: 400 });
        }

        const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { quote: { include: { boards: { include: { items: true } } } }, items: true },
        });
        if (!board) return NextResponse.json({ error: 'Board not found' }, { status: 404 });
        if (!(await canEditQuote(board.quote.createdBy))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        if (board.quote.status && lockedStatuses.includes(board.quote.status)) {
            return NextResponse.json({ error: `Cannot refresh items. Quote is ${board.quote.status}.` }, { status: 403 });
        }

        const globalSettings = await prisma.settings.findUnique({ where: { id: 'global' } });
        const copperPrice = board.quote.overrideCopperPricePerKg ?? globalSettings?.copperPricePerKg ?? 15.0;

        const catalogue = await prisma.catalogItem.findMany({ where: { partNumber: { in: board.items.map(item => item.name) } } });
        const plan = planRefresh({
            items: board.items.map(item => ({
                id: item.id, name: item.name, description: item.description, subcategory: item.subcategory,
                unitPrice: item.unitPrice, labourHours: item.labourHours, quantity: Number(item.quantity),
            })),
            catalogue, copperPrice, isFormulaPriced,
        });

        if (body.mode === 'preview') {
            const changes = new Map(plan.lines.map(line => [line.itemId, line]));
            const boardsWith = (modify: boolean) => board.quote.boards.map(candidate => candidate.id !== board.id ? candidate : {
                ...candidate,
                items: candidate.items.map(item => {
                    const line = modify ? changes.get(item.id) : undefined;
                    return line ? { ...item, unitPrice: line.newUnitPrice, labourHours: line.newLabourHours } : item;
                }),
            });
            const [before, after] = await Promise.all([false, true].map(modify =>
                calculateQuoteTotalsServerSide({ ...board.quote, boards: boardsWith(modify) })));
            return NextResponse.json({
                digest: plan.digest, lines: plan.lines, metadataCount: plan.metadata.length,
                impact: {
                    board: { before: totalsView({ ...before.boardTotals[board.id] }), after: totalsView({ ...after.boardTotals[board.id] }) },
                    quote: { before: totalsView({ ...before.grandTotals }), after: totalsView({ ...after.grandTotals }) },
                },
            });
        }

        if (body.digest !== plan.digest) {
            return NextResponse.json({ error: 'The board changed after the preview. Review it again.', code: 'STALE_PREVIEW' }, { status: 409 });
        }
        const itemQuantity = new Map(board.items.map(item => [item.id, Number(item.quantity)]));
        await prisma.$transaction([
            ...plan.lines.map(line => prisma.item.update({
                where: { id: line.itemId },
                data: {
                    unitPrice: line.newUnitPrice, labourHours: line.newLabourHours,
                    cost: line.newUnitPrice * itemQuantity.get(line.itemId)!,
                    description: line.newDescription, subcategory: line.newSubcategory,
                },
            })),
            ...plan.metadata.map(entry => prisma.item.update({
                where: { id: entry.itemId }, data: { description: entry.description, subcategory: entry.subcategory },
            })),
        ]);
        const held = plan.lines.filter(line => line.held).length;
        return NextResponse.json({
            success: true,
            message: `Refreshed ${plan.lines.length - held} items. Synced metadata for ${plan.metadata.length} formula items.` +
                (held ? ` ${held} kept their price because the catalogue has no price.` : ''),
            updatedCount: plan.lines.length, metaUpdatesCount: plan.metadata.length,
        });
    } catch (error) {
        console.error('Refresh Catalog Error:', error);
        return NextResponse.json({ error: 'Failed to refresh items' }, { status: 500 });
    }
}
