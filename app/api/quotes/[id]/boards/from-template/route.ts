import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { prepareBoardCloneData } from '@/lib/board-service';
import type { BoardTemplateItemSnapshot } from '@/lib/estimator-productivity';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

interface BoardTemplateRow {
  id: string;
  name: string;
  boardType: string | null;
  config: string | null;
  mccbVariant: string | null;
  itemsJson: unknown;
}

/**
 * Creates a new board inside `quoteId` from a saved reusable BoardTemplate,
 * reusing `prepareBoardCloneData` and the exact transactional item cloning logic
 * from `/api/quotes/[id]/boards/[boardId]/duplicate`.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const { id: quoteId } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const { templateId, name } = body as { templateId?: string; name?: string };
  if (!templateId) {
    return NextResponse.json({ error: 'templateId is required' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const [quote, templateRows] = await Promise.all([
      prisma.quote.findUnique({ where: { id: quoteId }, select: { id: true } }),
      prisma.$queryRaw<BoardTemplateRow[]>`
        SELECT "id", "name", "boardType", "config", "mccbVariant", "itemsJson"
        FROM "BoardTemplate"
        WHERE "id" = ${templateId}
        LIMIT 1
      `,
    ]);

    const template = templateRows[0];
    if (!quote) {
      return NextResponse.json({ error: 'Quote not found' }, { status: 404, headers: NO_STORE_HEADERS });
    }
    if (!template) {
      return NextResponse.json({ error: 'Board template not found' }, { status: 404, headers: NO_STORE_HEADERS });
    }

    const boardName = String(name || template.name).trim().slice(0, 120) || template.name;
    const rawItems = Array.isArray(template.itemsJson)
      ? (template.itemsJson as unknown as BoardTemplateItemSnapshot[])
      : [];

    const newBoard = await prisma.$transaction(async (tx) => {
      const maxOrder = await tx.board.aggregate({
        where: { quoteId },
        _max: { order: true },
      });
      const nextOrder = (maxOrder._max.order ?? 0) + 1;

      const cloneData = prepareBoardCloneData(
        {
          type: template.boardType,
          config: template.config,
          mccbVariant: template.mccbVariant,
          isOptional: false,
          description: null,
          internalNotes: null,
          useCustomDescription: false,
          hideAutoDescription: false,
          customDescription: null,
          descriptionOptions: {},
        },
        {
          name: boardName,
          order: nextOrder,
          quoteId,
        }
      );

      const createdBoard = await tx.board.create({ data: cloneData });

      if (rawItems.length > 0) {
        await tx.item.createMany({
          data: rawItems.map((item, idx) => ({
            boardId: createdBoard.id,
            category: item.category || 'Switchboard',
            subcategory: item.subcategory ?? null,
            name: item.name || item.partNumber || 'Item',
            description: item.description ?? null,
            quantity: Number(item.quantity ?? 1),
            unitPrice: Number(item.unitPrice ?? 0),
            labourHours: Number(item.labourHours ?? 0),
            cost: Number(item.cost ?? 0),
            notes: item.notes ?? null,
            isDefault: Boolean(item.isDefault),
            isSheetmetal: Boolean(item.isSheetmetal),
            isSystemManaged: Boolean(item.isSystemManaged),
            systemTag: item.systemTag ?? null,
            partNumber: item.partNumber ?? null,
            productFrame: item.productFrame ?? null,
            mccbVariant: item.mccbVariant ?? null,
            systemRuleType: item.systemRuleType ?? null,
            manualQuantity: Number(item.manualQuantity ?? 0),
            requiredQty: Number(item.requiredQty ?? 0),
            autoAdded: Boolean(item.autoAdded),
            isIncluded: item.isIncluded !== undefined ? Boolean(item.isIncluded) : true,
            mergeable: item.mergeable !== undefined ? Boolean(item.mergeable) : true,
            order: Number(item.order ?? idx),
          })),
        });
      }

      return createdBoard;
    });

    return NextResponse.json({ success: true, board: newBoard }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[BoardTemplates] Failed to create board from template:', err);
    return NextResponse.json(
      { error: 'Failed to create board from template' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
