import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireQuoteEditAccess } from '@/lib/api-auth';
import prisma from '@/lib/prisma';
import { runBoardAiAssist, type AiAssistIntent } from '@/lib/ai-assistant';
import type { Board } from '@/context/QuoteContext';

const VALID_INTENTS = new Set<AiAssistIntent>(['explain', 'missing_items', 'general']);

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { quoteId, boardId, prompt, intent } = (body || {}) as {
    quoteId?: string;
    boardId?: string;
    prompt?: string;
    intent?: AiAssistIntent;
  };

  if (typeof quoteId !== 'string' || !quoteId.trim() || typeof boardId !== 'string' || !boardId.trim()) {
    return NextResponse.json({ error: 'quoteId and boardId are required' }, { status: 400 });
  }

  const accessError = await requireQuoteEditAccess(quoteId);
  if (accessError) return accessError;

  const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 1000) : '';
  const cleanIntent: AiAssistIntent = intent && VALID_INTENTS.has(intent) ? intent : 'general';

  const dbBoard = await prisma.board.findFirst({
    where: { id: boardId, quoteId },
    include: { items: { orderBy: { order: 'asc' } } },
  });

  if (!dbBoard) {
    return NextResponse.json({ error: 'Board not found' }, { status: 404 });
  }

  const board: Board = {
    id: dbBoard.id,
    quoteId: dbBoard.quoteId,
    name: dbBoard.name,
    type: dbBoard.type || 'Main Switchboard',
    description: dbBoard.description,
    internalNotes: dbBoard.internalNotes,
    useCustomDescription: dbBoard.useCustomDescription,
    hideAutoDescription: dbBoard.hideAutoDescription,
    customDescription: dbBoard.customDescription,
    descriptionOptions: dbBoard.descriptionOptions,
    reviewedCategories: dbBoard.reviewedCategories,
    config: dbBoard.config,
    items: dbBoard.items.map((it) => ({
      id: it.id,
      boardId: it.boardId,
      category: it.category,
      subcategory: it.subcategory,
      name: it.name,
      description: it.description,
      quantity: Number(it.quantity),
      unitPrice: Number(it.unitPrice),
      labourHours: Number(it.labourHours),
      cost: Number(it.cost),
      notes: it.notes,
      isDefault: it.isDefault,
      isSheetmetal: it.isSheetmetal,
      isSystemManaged: it.isSystemManaged,
      productFrame: it.productFrame,
      systemTag: it.systemTag,
      partNumber: it.partNumber,
      systemRuleType: it.systemRuleType,
    })),
  };

  const result = await runBoardAiAssist({
    board,
    prompt: cleanPrompt,
    intent: cleanIntent,
  });

  return NextResponse.json(result);
}
