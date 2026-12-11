import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { AutomationService } from '@/lib/automation';
import { syncBoardItems } from '@/lib/board-item-service';
import { isAutoManaged } from '@/lib/system-definitions';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

/**
 * Copies confirmed selected manual components from a source board into `targetBoardId`,
 * merging quantities for existing matching part numbers when `mergeExisting` is true,
 * and runs board automation & syncBoardItems reconciliation afterwards.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; boardId: string }> }
) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const { id: quoteId, boardId: targetBoardId } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const { sourceBoardId, itemIds, mergeExisting = true } = body as {
    sourceBoardId?: string;
    itemIds?: string[];
    mergeExisting?: boolean;
  };

  if (!sourceBoardId || !Array.isArray(itemIds) || itemIds.length === 0) {
    return NextResponse.json(
      { error: 'sourceBoardId and non-empty itemIds are required' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (sourceBoardId === targetBoardId) {
    return NextResponse.json(
      { error: 'Source and target boards must be different' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const [sourceBoard, targetBoard] = await Promise.all([
      prisma.board.findUnique({
        where: { id: sourceBoardId },
        include: { items: true },
      }),
      prisma.board.findUnique({
        where: { id: targetBoardId },
        include: { items: true },
      }),
    ]);

    if (!sourceBoard || !targetBoard) {
      return NextResponse.json({ error: 'Source or target board not found' }, { status: 404, headers: NO_STORE_HEADERS });
    }
    if (targetBoard.quoteId !== quoteId) {
      return NextResponse.json({ error: 'Target board does not belong to this quote' }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const wantedIds = new Set(itemIds);
    const itemsToCopy = sourceBoard.items.filter((it) => {
      if (!wantedIds.has(it.id)) return false;
      const part = (it.partNumber || it.name || '').trim();
      if (it.isSystemManaged || isAutoManaged(part)) return false;
      return Number(it.quantity) > 0;
    });

    if (itemsToCopy.length === 0) {
      return NextResponse.json(
        { error: 'No eligible manual items selected to copy' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    let createdCount = 0;
    let mergedCount = 0;

    await prisma.$transaction(async (tx) => {
      const targetByPart = new Map<string, (typeof targetBoard.items)[number]>();
      for (const tItem of targetBoard.items) {
        if (tItem.isSystemManaged) continue;
        const key = (tItem.partNumber || tItem.name || '').trim().toUpperCase();
        if (key && !targetByPart.has(key)) targetByPart.set(key, tItem);
      }

      const maxOrder = await tx.item.aggregate({
        where: { boardId: targetBoardId },
        _max: { order: true },
      });
      let nextOrder = (maxOrder._max.order ?? 0) + 1;

      for (const src of itemsToCopy) {
        const key = (src.partNumber || src.name || '').trim().toUpperCase();
        const existingTarget = mergeExisting && key ? targetByPart.get(key) : undefined;
        const qty = Number(src.quantity);

        if (existingTarget) {
          const newQty = Number(existingTarget.quantity) + qty;
          await tx.item.update({
            where: { id: existingTarget.id },
            data: {
              quantity: newQty,
              cost: newQty * Number(existingTarget.unitPrice || 0),
            },
          });
          mergedCount++;
        } else {
          await tx.item.create({
            data: {
              boardId: targetBoardId,
              category: src.category,
              subcategory: src.subcategory,
              name: src.name,
              description: src.description,
              quantity: qty,
              unitPrice: src.unitPrice,
              labourHours: src.labourHours,
              cost: qty * Number(src.unitPrice || 0),
              notes: src.notes,
              isDefault: false,
              isSheetmetal: src.isSheetmetal,
              isSystemManaged: false,
              partNumber: src.partNumber,
              productFrame: src.productFrame,
              mccbVariant: src.mccbVariant,
              order: nextOrder++,
            },
          });
          createdCount++;
        }
      }
    });

    // Reconcile target board dependencies, composites, and busbar insulation
    try {
      let parsedCfg: any = {};
      if (targetBoard.config) {
        parsedCfg = typeof targetBoard.config === 'string' ? JSON.parse(targetBoard.config) : targetBoard.config;
      }
      await syncBoardItems(targetBoardId, parsedCfg, { forceTiers: false });
      await AutomationService.runBoardAutomationReconciliation(targetBoardId);
    } catch (syncErr) {
      console.error('[CopyItems] Post-copy reconciliation warning:', syncErr);
    }

    return NextResponse.json(
      { success: true, copiedCount: createdCount + mergedCount, createdCount, mergedCount },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[CopyItems] Failed to copy items:', err);
    return NextResponse.json({ error: 'Failed to copy items between boards' }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
