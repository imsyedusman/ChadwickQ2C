import { NextResponse } from 'next/server';
import path from 'node:path';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireQuoteEditAccess } from '@/lib/api-auth';
import prisma from '@/lib/prisma';
import {
  checkUserAiQuota,
  estimateOpenAiCostUsd,
  getAiConfig,
  isOpenAiKeyConfigured,
  recordAiUsage,
} from '@/lib/ai-settings-service';
import { listKnowledgeEntries } from '@/lib/ai-knowledge-service';
import { callOpenAiResponses, type ResponsesInputMessage } from '@/lib/openai-responses';
import { appendAiConversationMessage } from '@/lib/ai-conversation-service';
import {
  parseSpecPatchDeterministically,
  type AiPreselectionPatch,
  type GroundedCatalogSuggestion,
} from '@/lib/ai-assistant';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
]);

const SLD_EXTRACTION_SCHEMA = {
  name: 'q2c_sld_extraction',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'preselectionPatch', 'catalogSearchTerms', 'engineeringConcerns', 'citations', 'disclaimer'],
    properties: {
      summary: { type: 'string' },
      preselectionPatch: {
        type: ['object', 'null'],
        additionalProperties: false,
        required: ['location', 'enclosureType', 'ipRating', 'form', 'faultRating', 'currentRating', 'ctMetering', 'spd'],
        properties: {
          location: { type: ['string', 'null'], enum: ['Indoor', 'Outdoor', null] },
          enclosureType: { type: ['string', 'null'], enum: ['Custom', 'Cubic', null] },
          ipRating: { type: ['string', 'null'] },
          form: { type: ['string', 'null'] },
          faultRating: { type: ['string', 'null'] },
          currentRating: { type: ['string', 'null'] },
          ctMetering: { type: ['string', 'null'], enum: ['Yes', 'No', null] },
          spd: { type: ['string', 'null'], enum: ['Yes', 'No', null] },
        },
      },
      catalogSearchTerms: {
        type: 'array',
        items: { type: 'string' },
      },
      engineeringConcerns: {
        type: 'array',
        items: { type: 'string' },
      },
      citations: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['referenceCode', 'title', 'note'],
          properties: {
            referenceCode: { type: 'string' },
            title: { type: 'string' },
            note: { type: 'string' },
          },
        },
      },
      disclaimer: { type: 'string' },
    },
  },
} as const;

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!session?.user) {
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
  const file = formData.get('file');

  if (!quoteId || !boardId) {
    return NextResponse.json({ error: 'quoteId and boardId are required' }, { status: 400 });
  }

  const accessError = await requireQuoteEditAccess(quoteId);
  if (accessError) return accessError;

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'A PDF, image, or text SLD file is required' }, { status: 400 });
  }

  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: 'File must be between 1 byte and 10 MB' }, { status: 400 });
  }

  const safeName = path.basename(file.name || 'sld-upload');
  const mime = file.type || 'application/octet-stream';
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    return NextResponse.json(
      { error: 'Unsupported file type. Upload a PDF, PNG, JPEG, WebP, or plain text file.' },
      { status: 400 }
    );
  }

  const [aiConfig, kbEntries] = await Promise.all([getAiConfig(), listKnowledgeEntries(true)]);
  const buffer = Buffer.from(await file.arrayBuffer());

  const groundTerms = async (terms: string[]): Promise<GroundedCatalogSuggestion[]> => {
    const out: GroundedCatalogSuggestion[] = [];
    const seen = new Set<string>();
    for (const term of terms.slice(0, 6)) {
      const rows = await prisma.catalogItem.findMany({
        where: {
          OR: [
            { partNumber: { contains: term, mode: 'insensitive' } },
            { description: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 2,
      });
      for (const r of rows) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        out.push({
          id: r.id,
          partNumber: r.partNumber || r.description,
          description: r.description,
          category: r.category || 'Switchboard',
          subcategory: r.subcategory || '',
          unitPrice: Number(r.unitPrice) || 0,
          labourHours: Number(r.labourHours) || 0,
          reason: `Catalogue match for "${term}" from ${safeName}`,
        });
      }
    }
    return out;
  };

  if (!aiConfig.enabled || !aiConfig.enableSldExtraction || !isOpenAiKeyConfigured()) {
    const fallbackText = mime === 'text/plain' ? buffer.toString('utf8') : notes;
    const patch = parseSpecPatchDeterministically(fallbackText);
    await recordAiUsage({
      userId,
      quoteId,
      intent: 'extract_sld_file',
      model: aiConfig.model,
      mode: 'deterministic_fallback',
      tokens: 0,
    });
    return NextResponse.json({
      mode: 'deterministic_fallback',
      configured: isOpenAiKeyConfigured(),
      filename: safeName,
      summary: isOpenAiKeyConfigured()
        ? 'SLD extraction is currently disabled in Admin AI Settings.'
        : `Received ${safeName}. Set OPENAI_API_KEY in server environment variables to enable live PDF and image SLD extraction.`,
      preselectionPatch: patch,
      groundedCatalogSuggestions: [],
      engineeringConcerns: [],
      citations: kbEntries.slice(0, 2).map((k) => ({
        referenceCode: k.referenceCode,
        title: k.title,
        note: k.summary,
      })),
      disclaimer:
        'AI extraction is advisory only and never verifies compliance. All changes require estimator confirmation.',
    });
  }

  const quota = await checkUserAiQuota(userId, aiConfig);
  if (!quota.allowed) {
    return NextResponse.json(
      {
        mode: 'deterministic_fallback',
        configured: true,
        model: aiConfig.reasoningModel,
        filename: safeName,
        summary: quota.reason || 'Daily AI usage limit reached.',
        preselectionPatch: null,
        groundedCatalogSuggestions: [],
        engineeringConcerns: [],
        citations: [],
        disclaimer: quota.reason || 'Daily AI usage limit reached.',
      },
      { status: 429 }
    );
  }

  const base64 = buffer.toString('base64');
  const userContent: Array<
    | { type: 'input_text'; text: string }
    | { type: 'input_image'; image_url: string }
    | { type: 'input_file'; filename: string; file_data: string }
  > = [
    {
      type: 'input_text',
      text: JSON.stringify({
        task: 'Extract switchboard specification values and device search keywords from the uploaded SLD/specification file.',
        filename: safeName,
        notes,
        approvedKnowledgeBase: kbEntries.map((k) => ({
          referenceCode: k.referenceCode,
          title: k.title,
          category: k.category,
          summary: k.summary,
        })),
      }),
    },
  ];

  if (mime.startsWith('image/')) {
    userContent.push({
      type: 'input_image',
      image_url: `data:${mime};base64,${base64}`,
    });
  } else if (mime === 'application/pdf') {
    userContent.push({
      type: 'input_file',
      filename: safeName,
      file_data: `data:application/pdf;base64,${base64}`,
    });
  } else {
    userContent.push({
      type: 'input_text',
      text: buffer.toString('utf8').slice(0, 6000),
    });
  }

  const selectedModel = aiConfig.reasoningModel;
  const inputMessages: ResponsesInputMessage[] = [
    {
      role: 'developer',
      content:
        'You extract switchboard specifications and component keywords from uploaded SLDs and specs for Chadwick Q2C. Never invent part numbers, prices, or compliance verification claims. Only cite referenceCode entries from approvedKnowledgeBase. Every proposed change requires estimator confirmation.',
    },
    { role: 'user', content: userContent },
  ];

  if (userId) {
    await appendAiConversationMessage({
      userId,
      quoteId,
      boardId,
      role: 'user',
      content: notes || `Extract specification from ${safeName}`,
      attachmentName: safeName,
      status: 'completed',
    });
  }

  try {
    const apiResult = await callOpenAiResponses({
      apiKey: process.env.OPENAI_API_KEY!.trim(),
      model: selectedModel,
      input: inputMessages,
      jsonSchema: {
        name: SLD_EXTRACTION_SCHEMA.name,
        strict: SLD_EXTRACTION_SCHEMA.strict,
        schema: SLD_EXTRACTION_SCHEMA.schema as Record<string, unknown>,
      },
      timeoutMs: Math.max(aiConfig.requestTimeoutMs, 30000),
      signal: request.signal,
    });

    const parsed = apiResult.outputText ? JSON.parse(apiResult.outputText) : {};

    const cleanPatch: AiPreselectionPatch | null = (() => {
      const p = parsed.preselectionPatch;
      if (!p || typeof p !== 'object') return null;
      const out: AiPreselectionPatch = {};
      if (p.location === 'Indoor' || p.location === 'Outdoor') out.location = p.location;
      if (p.enclosureType === 'Custom' || p.enclosureType === 'Cubic') out.enclosureType = p.enclosureType;
      if (out.location === 'Outdoor' && out.enclosureType === 'Cubic') out.enclosureType = 'Custom';
      if (typeof p.ipRating === 'string' && /^IP\d{2}$/i.test(p.ipRating)) out.ipRating = p.ipRating.toUpperCase();
      if (typeof p.form === 'string' && p.form.trim()) out.form = p.form.replace(/^Form\s*/i, '').trim();
      if (typeof p.faultRating === 'string' && /^\d+kA$/i.test(p.faultRating)) out.faultRating = p.faultRating;
      if (typeof p.currentRating === 'string' && /^\d+A$/i.test(p.currentRating)) out.currentRating = p.currentRating;
      if (p.ctMetering === 'Yes' || p.ctMetering === 'No') out.ctMetering = p.ctMetering;
      if (p.spd === 'Yes' || p.spd === 'No') out.spd = p.spd;
      return Object.keys(out).length > 0 ? out : null;
    })();

    const terms: string[] = Array.isArray(parsed.catalogSearchTerms)
      ? parsed.catalogSearchTerms.filter((t: unknown) => typeof t === 'string' && t.trim().length > 1)
      : [];

    const groundedCatalogSuggestions = await groundTerms(terms);
    const estimatedCostUsd = estimateOpenAiCostUsd(
      selectedModel,
      apiResult.usage.inputTokens,
      apiResult.usage.outputTokens
    );

    await recordAiUsage({
      userId,
      quoteId,
      boardId,
      intent: 'extract_sld_file',
      model: selectedModel,
      mode: 'openai',
      inputTokens: apiResult.usage.inputTokens,
      outputTokens: apiResult.usage.outputTokens,
      tokens: apiResult.usage.totalTokens,
      estimatedCostUsd,
      latencyMs: apiResult.latencyMs,
      status: 'completed',
    });

    const responsePayload = {
      mode: 'openai' as const,
      configured: true,
      model: selectedModel,
      filename: safeName,
      summary: String(parsed.summary || `Extracted schedule from ${safeName}.`),
      preselectionPatch: aiConfig.enablePreselectionAutofill ? cleanPatch : null,
      groundedCatalogSuggestions,
      engineeringConcerns: Array.isArray(parsed.engineeringConcerns) ? parsed.engineeringConcerns : [],
      citations: Array.isArray(parsed.citations) ? parsed.citations : [],
      disclaimer: String(
        parsed.disclaimer ||
          'AI extraction is advisory only and never verifies AS/NZS compliance. Confirm all items before applying.'
      ),
      telemetry: {
        inputTokens: apiResult.usage.inputTokens,
        outputTokens: apiResult.usage.outputTokens,
        totalTokens: apiResult.usage.totalTokens,
        estimatedCostUsd,
        latencyMs: apiResult.latencyMs,
        routingTier: 'reasoning' as const,
        status: 'completed' as const,
      },
    };

    if (userId) {
      await appendAiConversationMessage({
        userId,
        quoteId,
        boardId,
        role: 'assistant',
        content: responsePayload.summary,
        structuredJson: {
          ...responsePayload,
          explanations: responsePayload.engineeringConcerns.map((c: string) => ({
            title: 'Engineering Note',
            detail: c,
            basis: 'board_data',
          })),
          missingItems: [],
        },
        model: selectedModel,
        mode: 'openai',
        inputTokens: apiResult.usage.inputTokens,
        outputTokens: apiResult.usage.outputTokens,
        totalTokens: apiResult.usage.totalTokens,
        estimatedCostUsd,
        latencyMs: apiResult.latencyMs,
        status: 'completed',
      });
    }

    return NextResponse.json(responsePayload);
  } catch (err: any) {
    if (err?.name === 'AbortError' || request.signal.aborted) {
      await recordAiUsage({
        userId,
        quoteId,
        boardId,
        intent: 'extract_sld_file',
        model: selectedModel,
        mode: 'deterministic_fallback',
        tokens: 0,
        status: 'cancelled',
      });
      return NextResponse.json({ error: 'SLD extraction stopped.' }, { status: 499 });
    }
    await recordAiUsage({
      userId,
      quoteId,
      boardId,
      intent: 'extract_sld_file',
      model: selectedModel,
      mode: 'deterministic_fallback',
      tokens: 0,
      status: 'error',
    });
    return NextResponse.json(
      {
        mode: 'deterministic_fallback',
        configured: true,
        model: selectedModel,
        filename: safeName,
        summary: `OpenAI could not process ${safeName}. Verify the configured reasoning model supports PDF/image inputs in Admin AI Settings.`,
        preselectionPatch: null,
        groundedCatalogSuggestions: [],
        engineeringConcerns: [],
        citations: [],
        disclaimer: 'AI extraction is advisory only and never verifies compliance.',
      },
      { status: 200 }
    );
  }
}
