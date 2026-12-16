import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireQuoteEditAccess } from '@/lib/api-auth';
import prisma from '@/lib/prisma';
import {
  runBoardAiAssist,
  type AiActivityEvent,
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

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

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

  const wantsStream =
    Boolean(stream) ||
    (request.headers.get('accept') || '').toLowerCase().includes('text/event-stream');

  const loadAuthorizedBoardContext = async () => {
    // Always fetch fresh authorised quote, commercial settings, and board state from PostgreSQL on each turn
    const [dbQuote, globalSettings, dbBoard, priorMessages] = await Promise.all([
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
      listAiConversationMessages({
        userId,
        quoteId,
        boardId,
        limit: 16,
      }),
    ]);

    if (!dbBoard || !dbQuote) {
      return null;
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
        const parsedIntent = parseCatalogQueryDeterministically(term);
        const matches = await retrieveCatalogProductsFromDb({
          intent: parsedIntent,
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

    const history = priorMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    return { board, quoteContext, catalogLookup, history };
  };

  if (!wantsStream) {
    try {
      const loaded = await loadAuthorizedBoardContext();
      if (!loaded) {
        return NextResponse.json({ error: 'Board not found' }, { status: 404 });
      }

      // Persist user turn
      await appendAiConversationMessage({
        userId,
        quoteId,
        boardId,
        role: 'user',
        content: cleanPrompt,
        status: 'completed',
      });

      const result = await runBoardAiAssist({
        board: loaded.board,
        quoteContext: loaded.quoteContext,
        prompt: cleanPrompt,
        intent: cleanIntent,
        userId,
        quoteId,
        history: loaded.history,
        stream: false,
        signal: request.signal,
        catalogLookup: loaded.catalogLookup,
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
    } catch (error) {
      console.error('AI Assist route error:', error);
      return NextResponse.json({ error: 'Assistant request failed' }, { status: 500 });
    } finally {
      releaseInFlightAiRequest(inFlightKey);
    }
  }

  // Genuine progressive SSE streaming: return the stream response immediately so TTFB is minimal
  // and real DB loading, board analysis, OpenAI token streaming, and catalogue searches flush live.
  const sseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const safeEnqueue = (event: string, payload: unknown) => {
        try {
          controller.enqueue(encodeSseEvent(event, payload));
        } catch {
          // Stream already closed by client
        }
      };

      const emitActivity = (activity: AiActivityEvent) => safeEnqueue('activity', activity);

      try {
        emitActivity({
          id: 'load_board',
          kind: 'board_analysis',
          label: 'Loading live quote & board',
          state: 'running',
          detail: 'Fetching authorised quote settings and board items from Q2C.',
        });

        const loaded = await loadAuthorizedBoardContext();
        if (!loaded) {
          emitActivity({
            id: 'load_board',
            kind: 'board_analysis',
            label: 'Board not found',
            state: 'error',
            detail: 'The requested board could not be loaded for this quotation.',
          });
          safeEnqueue('error', { error: 'Board not found' });
          return;
        }

        emitActivity({
          id: 'load_board',
          kind: 'board_analysis',
          label: `Loaded ${loaded.board.name}`,
          state: 'completed',
          detail: `${loaded.quoteContext.quoteNumber} · ${loaded.board.items.length} item${loaded.board.items.length === 1 ? '' : 's'}`,
        });

        // Persist user turn before invoking the model
        await appendAiConversationMessage({
          userId,
          quoteId,
          boardId,
          role: 'user',
          content: cleanPrompt,
          status: 'completed',
        });

        const result = await runBoardAiAssist({
          board: loaded.board,
          quoteContext: loaded.quoteContext,
          prompt: cleanPrompt,
          intent: cleanIntent,
          userId,
          quoteId,
          history: loaded.history,
          stream: true,
          signal: request.signal,
          catalogLookup: loaded.catalogLookup,
          onActivity: emitActivity,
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
          }).catch(() => {});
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
      'X-Accel-Buffering': 'no',
    },
  });
}
