import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireQuoteEditAccess } from '@/lib/api-auth';
import prisma from '@/lib/prisma';
import {
  runBoardAiAssist,
  type AiAssistIntent,
  type GroundedCatalogSuggestion,
  type QuoteCommercialContext,
} from '@/lib/ai-assistant';
import {
  appendAiConversationMessage,
  listAiConversationMessages,
} from '@/lib/ai-conversation-service';
import {
  acquireInFlightAiRequest,
  releaseInFlightAiRequest,
} from '@/lib/openai-responses';
import {
  parseCatalogQueryDeterministically,
  retrieveCatalogProductsFromDb,
} from '@/lib/catalog-retrieval';
import { lifecycleWarning, specSummary } from '@/lib/technical-evidence';
import type { Board } from '@/context/QuoteContext';

const VALID_INTENTS = new Set<AiAssistIntent>([
  'explain',
  'missing_items',
  'extract_spec',
  'compatibility',
  'cost_breakdown',
  'general',
]);

function encodeSseEvent(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { quoteId, boardId, prompt, intent, stream } = (body || {}) as {
    quoteId?: string;
    boardId?: string;
    prompt?: string;
    intent?: AiAssistIntent;
    stream?: boolean;
  };

  if (
    typeof quoteId !== 'string' ||
    !quoteId.trim() ||
    typeof boardId !== 'string' ||
    !boardId.trim()
  ) {
    return NextResponse.json({ error: 'quoteId and boardId are required' }, { status: 400 });
  }

  const accessError = await requireQuoteEditAccess(quoteId);
  if (accessError) return accessError;

  const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 4000) : '';
  if (!cleanPrompt) {
    return NextResponse.json({ error: 'Prompt is required' }, { status: 400 });
  }

  const cleanIntent: AiAssistIntent =
    intent && VALID_INTENTS.has(intent) ? intent : 'general';

  // Prevent concurrent duplicate requests for the same user + quote + board
  const inFlightKey = `${userId}:${quoteId}:${boardId}`;
  if (!acquireInFlightAiRequest(inFlightKey)) {
    return NextResponse.json(
      { error: 'An assistant request for this board is already in progress. Please wait or stop the active request.' },
      { status: 409 }
    );
  }

  try {
    // Always fetch fresh authorised quote, commercial settings, and board state from PostgreSQL on each turn
    const [dbQuote, globalSettings, dbBoard] = await Promise.all([
      prisma.quote.findUnique({
        where: { id: quoteId },
        select: {
          id: true,
          quoteNumber: true,
          projectRef: true,
          clientCompany: true,
          status: true,
          overrideLabourRate: true,
          overrideConsumablesPct: true,
          overrideOverheadPct: true,
          overrideEngineeringPct: true,
          overrideTargetMarginPct: true,
          overrideGstPct: true,
          overrideRoundingIncrement: true,
          overrideCopperPricePerKg: true,
          boards: { select: { id: true, isOptional: true } },
        },
      }),
      prisma.settings.findUnique({ where: { id: 'global' } }),
      prisma.board.findFirst({
        where: { id: boardId, quoteId },
        include: { items: { orderBy: { order: 'asc' } } },
      }),
    ]);

    if (!dbBoard || !dbQuote) {
      releaseInFlightAiRequest(inFlightKey);
      return NextResponse.json({ error: 'Board not found' }, { status: 404 });
    }

    const quoteContext: QuoteCommercialContext = {
      quoteId: dbQuote.id,
      quoteNumber: dbQuote.quoteNumber,
      projectRef: dbQuote.projectRef,
      clientCompany: dbQuote.clientCompany,
      status: dbQuote.status,
      boardCount: dbQuote.boards.length,
      optionalBoardCount: dbQuote.boards.filter((b) => b.isOptional).length,
      settings: {
        labourRate: dbQuote.overrideLabourRate ?? globalSettings?.labourRate ?? 100,
        consumablesPct: dbQuote.overrideConsumablesPct ?? globalSettings?.consumablesPct ?? 0.03,
        overheadPct: dbQuote.overrideOverheadPct ?? globalSettings?.overheadPct ?? 0.2,
        engineeringPct: dbQuote.overrideEngineeringPct ?? globalSettings?.engineeringPct ?? 0.2,
        targetMarginPct: dbQuote.overrideTargetMarginPct ?? globalSettings?.targetMarginPct ?? 0.18,
        gstPct: dbQuote.overrideGstPct ?? globalSettings?.gstPct ?? 0.1,
        roundingIncrement: dbQuote.overrideRoundingIncrement ?? globalSettings?.roundingIncrement ?? 100,
        minMarginAlertPct: globalSettings?.minMarginAlertPct ?? 0.05,
        copperPricePerKg: dbQuote.overrideCopperPricePerKg ?? globalSettings?.copperPricePerKg ?? 18,
      },
    };

    const board: Board = {
      id: dbBoard.id,
      quoteId: dbBoard.quoteId,
      name: dbBoard.name,
      type: dbBoard.type || 'Main Switchboard',
      order: dbBoard.order,
      isOptional: dbBoard.isOptional,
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

    const catalogLookup = async (terms: string[]): Promise<GroundedCatalogSuggestion[]> => {
      const results: GroundedCatalogSuggestion[] = [];
      const seen = new Set<string>();
      for (const term of terms.slice(0, 4)) {
        const intent = parseCatalogQueryDeterministically(term);
        const matches = await retrieveCatalogProductsFromDb({
          intent,
          boardMccbVariant: dbBoard.mccbVariant,
          limit: 3,
        });
        for (const m of matches) {
          if (seen.has(m.id)) continue;
          seen.add(m.id);
          const reasonParts = [
            ...m.matchReasons.slice(0, 3),
            ...m.dependencies.slice(0, 1),
          ];
          results.push({
            id: m.id,
            partNumber: m.partNumber || m.description,
            description: m.description,
            category: m.category || 'Switchboard',
            subcategory: m.subcategory || '',
            unitPrice: Number(m.unitPrice) || 0,
            labourHours: Number(m.labourHours) || 0,
            ...(m.matchStatus ? { matchStatus: m.matchStatus } : {}),
            reason:
              reasonParts.length > 0
                ? reasonParts.join(' · ')
                : `Matched "${term}" in Chadwick catalogue`,
            ...(lifecycleWarning(m.lifecycleNotice) ? { lifecycleWarning: lifecycleWarning(m.lifecycleNotice) } : {}),
            ...(specSummary(m.evidence).length ? { verifiedSpecs: specSummary(m.evidence) } : {}),
          });
        }
      }
      return results.slice(0, 6);
    };

    // Load prior multi-turn conversation history scoped to (userId, quoteId, boardId)
    const priorMessages = await listAiConversationMessages({
      userId,
      quoteId,
      boardId,
      limit: 16,
    });
    const history = priorMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    // Persist user turn
    await appendAiConversationMessage({
      userId,
      quoteId,
      boardId,
      role: 'user',
      content: cleanPrompt,
      status: 'completed',
    });

    const wantsStream =
      Boolean(stream) ||
      (request.headers.get('accept') || '').toLowerCase().includes('text/event-stream');

    if (!wantsStream) {
      try {
        const result = await runBoardAiAssist({
          board,
          quoteContext,
          prompt: cleanPrompt,
          intent: cleanIntent,
          userId,
          quoteId,
          history,
          stream: false,
          signal: request.signal,
          catalogLookup,
        });

        await appendAiConversationMessage({
          userId,
          quoteId,
          boardId,
          role: 'assistant',
          content: result.summary,
          structuredJson: result,
          model: result.model,
          mode: result.mode,
          inputTokens: result.telemetry?.inputTokens ?? 0,
          outputTokens: result.telemetry?.outputTokens ?? 0,
          totalTokens: result.telemetry?.totalTokens ?? 0,
          estimatedCostUsd: result.telemetry?.estimatedCostUsd ?? 0,
          latencyMs: result.telemetry?.latencyMs ?? 0,
          status: result.telemetry?.status ?? 'completed',
        });

        return NextResponse.json(result);
      } finally {
        releaseInFlightAiRequest(inFlightKey);
      }
    }

    // Genuine SSE Streaming response with end-to-end AbortSignal propagation
    const sseStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const safeEnqueue = (event: string, payload: unknown) => {
          try {
            controller.enqueue(encodeSseEvent(event, payload));
          } catch {
            // Stream already closed by client
          }
        };

        try {
          const result = await runBoardAiAssist({
            board,
            quoteContext,
            prompt: cleanPrompt,
            intent: cleanIntent,
            userId,
            quoteId,
            history,
            stream: true,
            signal: request.signal,
            catalogLookup,
            onStatus: (st) => safeEnqueue('status', st),
            onSummaryDelta: (delta) => safeEnqueue('delta', { delta }),
          });

          await appendAiConversationMessage({
            userId,
            quoteId,
            boardId,
            role: 'assistant',
            content: result.summary,
            structuredJson: result,
            model: result.model,
            mode: result.mode,
            inputTokens: result.telemetry?.inputTokens ?? 0,
            outputTokens: result.telemetry?.outputTokens ?? 0,
            totalTokens: result.telemetry?.totalTokens ?? 0,
            estimatedCostUsd: result.telemetry?.estimatedCostUsd ?? 0,
            latencyMs: result.telemetry?.latencyMs ?? 0,
            status: result.telemetry?.status ?? 'completed',
          });

          safeEnqueue('result', result);
        } catch (err: any) {
          if (err?.name === 'AbortError' || request.signal.aborted) {
            await appendAiConversationMessage({
              userId,
              quoteId,
              boardId,
              role: 'assistant',
              content: 'Request stopped.',
              status: 'cancelled',
            });
            safeEnqueue('cancelled', { message: 'Request stopped by estimator.' });
          } else {
            safeEnqueue('error', {
              error: err?.message || 'Assistant request failed.',
            });
          }
        } finally {
          releaseInFlightAiRequest(inFlightKey);
          try {
            controller.close();
          } catch {
            // Already closed
          }
        }
      },
      cancel() {
        releaseInFlightAiRequest(inFlightKey);
      },
    });

    return new Response(sseStream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    releaseInFlightAiRequest(inFlightKey);
    console.error('AI Assist route error:', error);
    return NextResponse.json({ error: 'Assistant request failed' }, { status: 500 });
  }
}
