import { NextResponse } from 'next/server';
import path from 'node:path';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireQuoteEditAccess } from '@/lib/api-auth';
import prisma from '@/lib/prisma';
import {
  checkUserAiQuota,
  getAiConfig,
  recordAiUsage,
} from '@/lib/ai-settings-service';
import { listKnowledgeEntries } from '@/lib/ai-knowledge-service';
import {
  acquireInFlightAiRequest,
  releaseInFlightAiRequest,
} from '@/lib/openai-responses';
import { appendAiConversationMessage } from '@/lib/ai-conversation-service';
import {
  SLD_ALLOWED_MIME_TYPES,
  SLD_MAX_UPLOAD_BYTES,
  validateUploadFileHeader,
} from '@/lib/sld-requirements-model';
import { extractSldRequirements } from '@/lib/sld-extractor';
import type { AiActivityEvent } from '@/lib/ai-assistant';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function encodeSseEvent(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart form data' }, { status: 400 });
  }

  const quoteId = String(formData.get('quoteId') || '').trim();
  const boardId = String(formData.get('boardId') || '').trim();
  const notes = String(formData.get('notes') || '').trim().slice(0, 2000);
  const skipCache = String(formData.get('skipCache') || '') === 'true';
  const file = formData.get('file');

  if (!quoteId || !boardId) {
    return NextResponse.json({ error: 'quoteId and boardId are required' }, { status: 400 });
  }

  const accessError = await requireQuoteEditAccess(quoteId);
  if (accessError) return accessError;

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'A PDF, image, or text SLD file is required' }, { status: 400 });
  }

  if (file.size === 0 || file.size > SLD_MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: 'File must be between 1 byte and 10 MB' }, { status: 400 });
  }

  const safeName = path.basename(file.name || 'sld-upload').replace(/[^\w.\- ()]/g, '_');
  const mime = file.type || 'application/octet-stream';
  if (!SLD_ALLOWED_MIME_TYPES.has(mime)) {
    return NextResponse.json(
      { error: 'Unsupported file type. Upload a PDF, PNG, JPEG, WebP, or plain text file.' },
      { status: 400 }
    );
  }
  const buffer = Buffer.from(await file.arrayBuffer());

  // Security validation: inspect actual file magic bytes against declared MIME type
  const headerCheck = validateUploadFileHeader(buffer, mime);
  if (!headerCheck.valid) {
    return NextResponse.json(
      { error: headerCheck.reason || 'Invalid or unsupported file format.' },
      { status: 400 }
    );
  }

  const inFlightKey = `sld:${userId}:${quoteId}:${boardId}`;
  if (!acquireInFlightAiRequest(inFlightKey)) {
    return NextResponse.json(
      { error: 'An SLD extraction for this board is already in progress. Please wait or stop the active request.' },
      { status: 409 }
    );
  }

  const wantsStream = (request.headers.get('accept') || '').toLowerCase().includes('text/event-stream');

  const runExtractionPipeline = async (onActivity?: (activity: AiActivityEvent) => void) => {
    onActivity?.({
      id: 'sld_validate',
      kind: 'attachment_extract',
      label: `Validated ${safeName}`,
      state: 'completed',
      detail: `${(file.size / 1024).toFixed(1)} KB · ${mime}`,
    });

    const [dbBoard, aiConfig, kbEntries] = await Promise.all([
      prisma.board.findFirst({
        where: { id: boardId, quoteId },
        select: { id: true, name: true, mccbVariant: true },
      }),
      getAiConfig(),
      listKnowledgeEntries(true),
    ]);

    if (!dbBoard) {
      return { status: 404 as const, error: 'Board not found' };
    }

    const quota = await checkUserAiQuota(userId, aiConfig);
    if (!quota.allowed) {
      return {
        status: 429 as const,
        payload: {
          mode: 'deterministic_fallback',
          configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
          model: aiConfig.reasoningModel,
          filename: safeName,
          summary: quota.reason || 'Daily AI usage limit reached.',
          preselectionPatch: null,
          groundedCatalogSuggestions: [],
          engineeringConcerns: [],
          citations: [],
          disclaimer: quota.reason || 'Daily AI usage limit reached.',
        },
      };
    }

    const result = await extractSldRequirements({
      quoteId,
      boardId: dbBoard.id,
      targetBoardName: dbBoard.name,
      boardMccbVariant: dbBoard.mccbVariant,
      filename: safeName,
      mimeType: mime,
      buffer,
      notes,
      config: aiConfig,
      apiKey: process.env.OPENAI_API_KEY,
      signal: request.signal,
      skipCache,
      onActivity,
    });

    await recordAiUsage({
      userId,
      quoteId,
      boardId: dbBoard.id,
      intent: 'extract_sld_file',
      model: result.model,
      mode: result.mode,
      inputTokens: result.telemetry.inputTokens,
      outputTokens: result.telemetry.outputTokens,
      tokens: result.telemetry.totalTokens,
      estimatedCostUsd: result.telemetry.estimatedCostUsd,
      latencyMs: result.telemetry.latencyMs,
      status: result.telemetry.status === 'cached' ? 'completed' : result.telemetry.status,
    });

    const citations = kbEntries.slice(0, 3).map((k) => ({
      referenceCode: k.referenceCode,
      title: k.title,
      category: k.category,
      note: k.summary,
    }));

    const payload = {
      mode: result.mode,
      configured: result.configured,
      model: result.model,
      cached: result.cached,
      filename: safeName,
      summary: result.extraction.summary,
      extraction: result.extraction,
      preselectionPatch: result.preselectionPatch,
      groundedCatalogSuggestions: result.groundedCatalogSuggestions,
      engineeringConcerns: result.engineeringConcerns,
      citations,
      disclaimer: result.disclaimer,
      telemetry: result.telemetry,
    };

    await appendAiConversationMessage({
      userId,
      quoteId,
      boardId: dbBoard.id,
      role: 'user',
      content: notes || `Extract SLD requirements from ${safeName}`,
      status: 'completed',
    });

    await appendAiConversationMessage({
      userId,
      quoteId,
      boardId: dbBoard.id,
      role: 'assistant',
      content: result.extraction.summary,
      structuredJson: payload,
      model: result.model,
      mode: result.mode,
      inputTokens: result.telemetry.inputTokens,
      outputTokens: result.telemetry.outputTokens,
      totalTokens: result.telemetry.totalTokens,
      estimatedCostUsd: result.telemetry.estimatedCostUsd,
      latencyMs: result.telemetry.latencyMs,
      status: result.telemetry.status === 'cached' ? 'completed' : result.telemetry.status,
    });

    return { status: 200 as const, payload };
  };

  if (!wantsStream) {
    try {
      const outcome = await runExtractionPipeline();
      if ('error' in outcome) {
        return NextResponse.json({ error: outcome.error }, { status: outcome.status });
      }
      return NextResponse.json(outcome.payload, { status: outcome.status });
    } catch (err: unknown) {
      if ((err as Error)?.name === 'AbortError' || request.signal.aborted) {
        return NextResponse.json({ error: 'SLD extraction cancelled.' }, { status: 499 });
      }
      console.error('SLD extraction error:', err);
      return NextResponse.json(
        { error: (err as Error)?.message || 'SLD extraction failed.' },
        { status: 500 }
      );
    } finally {
      releaseInFlightAiRequest(inFlightKey);
    }
  }

  const sseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const safeEnqueue = (event: string, data: unknown) => {
        try {
          controller.enqueue(encodeSseEvent(event, data));
        } catch {
          // Stream closed by client
        }
      };

      try {
        const outcome = await runExtractionPipeline((act) => safeEnqueue('activity', act));
        if ('error' in outcome) {
          safeEnqueue('error', { error: outcome.error });
          return;
        }
        if (outcome.status === 429) {
          safeEnqueue('error', { error: outcome.payload.summary || 'Daily AI usage limit reached.' });
          return;
        }
        safeEnqueue('result', outcome.payload);
      } catch (err: unknown) {
        if ((err as Error)?.name === 'AbortError' || request.signal.aborted) {
          safeEnqueue('cancelled', { message: 'SLD extraction cancelled by estimator.' });
        } else {
          safeEnqueue('error', {
            error: (err as Error)?.message || 'SLD extraction failed.',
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
