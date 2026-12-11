import { evaluateGuidedBoardState } from './guided-estimator';
import { getSystemItemExplanation } from './system-explanations';
import {
  checkUserAiQuota,
  estimateOpenAiCostUsd,
  getAiConfig,
  isOpenAiKeyConfigured,
  recordAiUsage,
  selectModelForTask,
  type AiFeatureConfig,
  type AiRoutingTier,
} from './ai-settings-service';
import { listKnowledgeEntries } from './ai-knowledge-service';
import {
  boundConversationHistory,
  callOpenAiResponses,
  streamOpenAiResponses,
  type ResponsesInputMessage,
} from './openai-responses';
import type { Board } from '@/context/QuoteContext';

if (typeof window !== 'undefined') {
  throw new Error('lib/ai-assistant.ts is server-only and cannot be imported in client components.');
}

export type AiAssistIntent = 'explain' | 'missing_items' | 'extract_spec' | 'general';

export interface AiExplanationItem {
  title: string;
  detail: string;
  basis: 'q2c_rule' | 'board_data';
}

export interface AiMissingItemSuggestion {
  title: string;
  reason: string;
  suggestedCategory: 'Basics' | 'Switchboard' | 'Busbar';
  searchTerm: string;
  requiresConfirmation: boolean;
}

export interface AiPreselectionPatch {
  location?: 'Indoor' | 'Outdoor';
  enclosureType?: 'Custom' | 'Cubic';
  ipRating?: string;
  form?: string;
  faultRating?: string;
  currentRating?: string;
  ctMetering?: 'Yes' | 'No';
  spd?: 'Yes' | 'No';
}

export interface GroundedCatalogSuggestion {
  id: string;
  partNumber: string;
  description: string;
  category: string;
  subcategory: string;
  unitPrice: number;
  labourHours: number;
  reason: string;
}

export interface AiCitation {
  referenceCode: string;
  title: string;
  category: string;
  note: string;
}

export interface AiResponseTelemetry {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  routingTier: AiRoutingTier;
  status: 'completed' | 'fallback' | 'error' | 'cancelled' | 'rate_limited';
}

export interface AiAssistResponse {
  mode: 'openai' | 'deterministic_fallback';
  configured: boolean;
  model: string;
  summary: string;
  explanations: AiExplanationItem[];
  missingItems: AiMissingItemSuggestion[];
  preselectionPatch: AiPreselectionPatch | null;
  groundedCatalogSuggestions: GroundedCatalogSuggestion[];
  citations: AiCitation[];
  disclaimer: string;
  telemetry?: AiResponseTelemetry;
}

const RESPONSE_JSON_SCHEMA = {
  name: 'q2c_estimating_assist',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'explanations', 'missingItems', 'preselectionPatch', 'catalogSearchTerms', 'disclaimer'],
    properties: {
      summary: { type: 'string' },
      explanations: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'detail', 'basis'],
          properties: {
            title: { type: 'string' },
            detail: { type: 'string' },
            basis: { type: 'string', enum: ['q2c_rule', 'board_data'] },
          },
        },
      },
      missingItems: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'reason', 'suggestedCategory', 'searchTerm', 'requiresConfirmation'],
          properties: {
            title: { type: 'string' },
            reason: { type: 'string' },
            suggestedCategory: { type: 'string', enum: ['Basics', 'Switchboard', 'Busbar'] },
            searchTerm: { type: 'string' },
            requiresConfirmation: { type: 'boolean' },
          },
        },
      },
      preselectionPatch: {
        type: ['object', 'null'],
        additionalProperties: false,
        required: [
          'location',
          'enclosureType',
          'ipRating',
          'form',
          'faultRating',
          'currentRating',
          'ctMetering',
          'spd',
        ],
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
      disclaimer: { type: 'string' },
    },
  },
} as const;

export function parseSpecPatchDeterministically(text: string): AiPreselectionPatch | null {
  if (!text.trim()) return null;
  const patch: AiPreselectionPatch = {};
  if (/\boutdoor\b/i.test(text)) {
    patch.location = 'Outdoor';
    patch.enclosureType = 'Custom';
  } else if (/\bindoor\b/i.test(text)) {
    patch.location = 'Indoor';
  }
  if (/\bcubic\b/i.test(text) && patch.location !== 'Outdoor') {
    patch.enclosureType = 'Cubic';
  } else if (/\bcustom\b/i.test(text)) {
    patch.enclosureType = 'Custom';
  }
  const ampMatch = text.match(/\b(63|100|160|250|400|630|800|1000|1250|1600|2000|2500|3200)\s*A\b/i);
  if (ampMatch) patch.currentRating = `${ampMatch[1]}A`;
  const kaMatch = text.match(/\b(10|25|36|50|70)\s*kA\b/i);
  if (kaMatch) patch.faultRating = `${kaMatch[1]}kA`;
  const ipMatch = text.match(/\bIP(42|43|44|54|55|56|65|66)\b/i);
  if (ipMatch) patch.ipRating = `IP${ipMatch[1]}`;
  const formMatch = text.match(/\bForm\s*(1|2bi|2b|3bih|3b|4aih|4a|4b)\b/i);
  if (formMatch) patch.form = formMatch[1].toLowerCase();
  if (/\bCT\s*meter/i.test(text)) patch.ctMetering = 'Yes';
  if (/\b(SPD|surge\s*protect|surge\s*arrest)/i.test(text)) patch.spd = 'Yes';

  return Object.keys(patch).length > 0 ? patch : null;
}

function sanitizePreselectionPatch(raw: Record<string, unknown> | null | undefined): AiPreselectionPatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: AiPreselectionPatch = {};
  if (raw.location === 'Indoor' || raw.location === 'Outdoor') out.location = raw.location;
  if (raw.enclosureType === 'Custom' || raw.enclosureType === 'Cubic') out.enclosureType = raw.enclosureType;
  if (out.location === 'Outdoor' && out.enclosureType === 'Cubic') out.enclosureType = 'Custom';
  if (typeof raw.ipRating === 'string' && /^IP\d{2}$/i.test(raw.ipRating)) out.ipRating = raw.ipRating.toUpperCase();
  if (typeof raw.form === 'string' && raw.form.trim()) out.form = raw.form.replace(/^Form\s*/i, '').trim();
  if (typeof raw.faultRating === 'string' && /^\d+kA$/i.test(raw.faultRating)) out.faultRating = raw.faultRating;
  if (typeof raw.currentRating === 'string' && /^\d+A$/i.test(raw.currentRating)) out.currentRating = raw.currentRating;
  if (raw.ctMetering === 'Yes' || raw.ctMetering === 'No') out.ctMetering = raw.ctMetering;
  if (raw.spd === 'Yes' || raw.spd === 'No') out.spd = raw.spd;
  return Object.keys(out).length > 0 ? out : null;
}

export function buildDeterministicFallback(
  board: Board,
  prompt: string,
  intent: AiAssistIntent,
  config?: AiFeatureConfig
): AiAssistResponse {
  const evaluation = evaluateGuidedBoardState(board, { copperPricePerKg: 18 });
  const boardCfg =
    typeof board.config === 'string'
      ? (() => {
          try {
            return JSON.parse(board.config);
          } catch {
            return {};
          }
        })()
      : board.config || {};

  const explanations: AiExplanationItem[] = [];
  const missingItems: AiMissingItemSuggestion[] = [];

  if (boardCfg.enclosureType === 'Custom') {
    explanations.push({
      title: 'Custom Sheetmetal Uplift (4.5%)',
      detail: 'Q2C applies a deterministic 4.5% sheetmetal uplift to 1B custom enclosure items. Cubic enclosures use 0% uplift.',
      basis: 'q2c_rule',
    });
  } else if (boardCfg.enclosureType === 'Cubic') {
    explanations.push({
      title: 'Cubic Modular Pricing (0% Uplift)',
      detail: 'Cubic enclosures do not receive the 4.5% custom sheetmetal uplift.',
      basis: 'q2c_rule',
    });
  }

  const autoItems = (board.items || []).filter((it) => it.isSystemManaged || it.systemRuleType);
  for (const item of autoItems.slice(0, 4)) {
    const exp = getSystemItemExplanation(item, board.items);
    if (exp) {
      explanations.push({
        title: `${item.name} (${item.partNumber || 'Auto'})`,
        detail: `${exp.reason}${exp.calculation ? ` — ${exp.calculation}` : ''}`,
        basis: 'q2c_rule',
      });
    }
  }

  for (const flag of evaluation.reviewFlags) {
    if (flag.code === 'UNREVIEWED_CATEGORIES') continue;
    explanations.push({
      title: flag.title,
      detail: flag.detail,
      basis: 'q2c_rule',
    });
  }

  for (const rec of evaluation.recommendations) {
    const catMap: Record<string, 'Basics' | 'Switchboard' | 'Busbar'> = {
      basics: 'Basics',
      switchgear: 'Switchboard',
      busbars: 'Busbar',
      metering: 'Switchboard',
      other: 'Switchboard',
    };
    missingItems.push({
      title: rec.title,
      reason: rec.detail,
      suggestedCategory: catMap[rec.targetCategoryId] || 'Switchboard',
      searchTerm:
        rec.targetCategoryId === 'metering'
          ? 'Meter'
          : rec.targetCategoryId === 'busbars'
          ? 'Busbar'
          : 'MCCB',
      requiresConfirmation: true,
    });
  }

  const preselectionPatch =
    intent === 'extract_spec' ? parseSpecPatchDeterministically(prompt) : null;

  const summary =
    intent === 'extract_spec'
      ? preselectionPatch
        ? `Extracted ${Object.keys(preselectionPatch).length} specification field(s) for ${board.name}. Confirm before applying to preselection.`
        : `No standard ratings or enclosure specs detected. Include values like "800A", "36kA", "IP56", "Form 3b", "Outdoor", or "CT metering".`
      : intent === 'missing_items'
      ? `Deterministic Q2C check for ${board.name} found ${missingItems.length} item suggestion(s) and ${evaluation.reviewFlags.length} review flag(s).`
      : `Deterministic Q2C analysis for ${board.name} (${board.items.length} items).`;

  return {
    mode: 'deterministic_fallback',
    configured: isOpenAiKeyConfigured(),
    model: config?.model || 'deterministic',
    summary,
    explanations,
    missingItems,
    preselectionPatch,
    groundedCatalogSuggestions: [],
    citations: [
      {
        referenceCode: 'CHD-EST-001',
        title: 'Chadwick Custom Sheetmetal Uplift Policy',
        category: 'chadwick_rule',
        note: 'Custom 1B enclosures carry 4.5% uplift; Cubic carries 0%.',
      },
      {
        referenceCode: 'AS/NZS 61439',
        title: 'AS/NZS 61439 Low-Voltage Switchgear Assemblies (Licensed Reference)',
        category: 'australian_standard',
        note: 'Reference only; AI does not verify compliance.',
      },
    ],
    disclaimer: isOpenAiKeyConfigured()
      ? 'Deterministic Q2C review used. AI never verifies compliance; confirm all items against project specs.'
      : 'OPENAI_API_KEY is not configured in server environment variables; showing deterministic Q2C rules and parsing only.',
  };
}

export async function runBoardAiAssist(params: {
  board: Board;
  prompt: string;
  intent: AiAssistIntent;
  userId?: string | null;
  quoteId?: string | null;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  stream?: boolean;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onStatus?: (status: { stage: string; model: string; tier: AiRoutingTier }) => void;
  onSummaryDelta?: (delta: string) => void;
  catalogLookup?: (terms: string[]) => Promise<GroundedCatalogSuggestion[]>;
}): Promise<AiAssistResponse> {
  const started = Date.now();
  const [aiConfig, kbEntries] = await Promise.all([getAiConfig(), listKnowledgeEntries(true)]);
  const { model: selectedModel, tier: routingTier } = selectModelForTask({
    intent: params.intent,
    prompt: params.prompt,
    config: aiConfig,
  });

  const fallback = buildDeterministicFallback(params.board, params.prompt, params.intent, aiConfig);
  fallback.model = selectedModel;
  fallback.citations = kbEntries.slice(0, 4).map((k) => ({
    referenceCode: k.referenceCode,
    title: k.title,
    category: k.category,
    note: k.summary,
  }));

  const featureBlocked =
    !aiConfig.enabled ||
    (params.intent === 'explain' && !aiConfig.enableExplanations) ||
    (params.intent === 'missing_items' && !aiConfig.enableMissingItems) ||
    (params.intent === 'extract_spec' && !aiConfig.enableSldExtraction);

  if (featureBlocked) {
    const latencyMs = Date.now() - started;
    const blockedRes: AiAssistResponse = {
      ...fallback,
      disclaimer: 'This AI capability is currently disabled in Admin → AI Settings. Showing deterministic Q2C rules only.',
      telemetry: {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        latencyMs,
        routingTier,
        status: 'fallback',
      },
    };
    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      boardId: params.board.id,
      intent: params.intent,
      model: selectedModel,
      mode: 'deterministic_fallback',
      tokens: 0,
      latencyMs,
      status: 'fallback',
    });
    return blockedRes;
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    if (params.intent === 'extract_spec' && params.catalogLookup) {
      const terms = params.prompt.match(/\b(NSX\d+|PM\d+|ATS|SPD|Surge|Meter|400A|630A|250A)\b/gi) || [];
      if (terms.length > 0) {
        fallback.groundedCatalogSuggestions = await params.catalogLookup(Array.from(new Set(terms)).slice(0, 4));
      }
    }
    const latencyMs = Date.now() - started;
    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      boardId: params.board.id,
      intent: params.intent,
      model: selectedModel,
      mode: 'deterministic_fallback',
      tokens: 0,
      latencyMs,
      status: 'fallback',
    });
    return {
      ...fallback,
      telemetry: {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        latencyMs,
        routingTier,
        status: 'fallback',
      },
    };
  }

  // Enforce configurable per-user 24h usage limits
  const quota = await checkUserAiQuota(params.userId, aiConfig);
  if (!quota.allowed) {
    const latencyMs = Date.now() - started;
    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      boardId: params.board.id,
      intent: params.intent,
      model: selectedModel,
      mode: 'deterministic_fallback',
      tokens: 0,
      latencyMs,
      status: 'rate_limited',
    });
    return {
      ...fallback,
      disclaimer: quota.reason || 'Daily AI usage limit reached. Showing deterministic Q2C rules only.',
      telemetry: {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        latencyMs,
        routingTier,
        status: 'rate_limited',
      },
    };
  }

  const boardCfg =
    typeof params.board.config === 'string'
      ? (() => {
          try {
            return JSON.parse(params.board.config);
          } catch {
            return {};
          }
        })()
      : params.board.config || {};

  const developerPrompt = [
    'You are the Chadwick Q2C Estimating Assistant for electrical switchboards.',
    'STRICT RULES:',
    '1. NEVER invent product part numbers, SKUs, prices, electrical connections, dimensions, or AS/NZS compliance claims.',
    '2. Ground every explanation strictly in the live board snapshot and deterministic Q2C findings provided in the latest turn.',
    '3. For extract_spec intent, populate preselectionPatch ONLY with values explicitly stated in the user specification/SLD text, and put generic device keywords in catalogSearchTerms so the server can match real Chadwick catalogue items.',
    '4. Always require explicit user confirmation before any change is applied. Use concise Australian English.',
  ].join('\n');

  const boundedHistory = boundConversationHistory(
    params.history || [],
    aiConfig.maxHistoryTurns,
    1200
  );

  const inputMessages: ResponsesInputMessage[] = [
    { role: 'developer', content: developerPrompt },
    ...boundedHistory.map((h) => ({ role: h.role, content: h.content })),
    {
      role: 'user',
      content: JSON.stringify({
        intent: params.intent,
        userInput: params.prompt,
        liveBoardSnapshot: {
          name: params.board.name,
          type: params.board.type,
          config: boardCfg,
          itemCount: params.board.items.length,
          items: params.board.items.slice(0, 60).map((it) => ({
            name: it.name,
            partNumber: it.partNumber,
            category: it.category,
            subcategory: it.subcategory,
            quantity: Number(it.quantity),
            isSystemManaged: Boolean(it.isSystemManaged),
          })),
        },
        deterministicFindings: {
          explanations: fallback.explanations,
          missingItems: fallback.missingItems,
        },
      }),
    },
  ];

  params.onStatus?.({ stage: 'calling_openai', model: selectedModel, tier: routingTier });

  try {
    const responsesOptions = {
      apiKey,
      model: selectedModel,
      input: inputMessages,
      jsonSchema: {
        name: RESPONSE_JSON_SCHEMA.name,
        strict: RESPONSE_JSON_SCHEMA.strict,
        schema: RESPONSE_JSON_SCHEMA.schema as Record<string, unknown>,
      },
      timeoutMs: aiConfig.requestTimeoutMs,
      signal: params.signal,
      fetchImpl: params.fetchImpl,
      onSummaryDelta: params.onSummaryDelta,
    };

    const apiResult = params.stream
      ? await streamOpenAiResponses(responsesOptions)
      : await callOpenAiResponses(responsesOptions);

    if (!apiResult.outputText) {
      throw new Error('Empty response output_text from OpenAI Responses API');
    }

    const parsed = JSON.parse(apiResult.outputText);
    const patch = aiConfig.enablePreselectionAutofill
      ? sanitizePreselectionPatch(parsed.preselectionPatch)
      : null;

    const searchTerms: string[] = Array.isArray(parsed.catalogSearchTerms)
      ? parsed.catalogSearchTerms
          .filter((t: unknown) => typeof t === 'string' && t.trim().length > 1)
          .slice(0, 5)
      : [];

    const effectiveLookupTerms =
      searchTerms.length > 0
        ? searchTerms
        : /\b(\d+A|\d+kA|MCCB|MCB|ACB|ATS|RCBO|Isolator|Meter|Busbar|Contactor|SPD|Trip\s*Unit)\b/i.test(
            params.prompt
          )
        ? [params.prompt]
        : [];

    const groundedCatalogSuggestions =
      params.catalogLookup && effectiveLookupTerms.length > 0
        ? await params.catalogLookup(effectiveLookupTerms)
        : [];

    const estimatedCostUsd = estimateOpenAiCostUsd(
      selectedModel,
      apiResult.usage.inputTokens,
      apiResult.usage.outputTokens
    );

    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      boardId: params.board.id,
      intent: params.intent,
      model: selectedModel,
      mode: 'openai',
      inputTokens: apiResult.usage.inputTokens,
      outputTokens: apiResult.usage.outputTokens,
      tokens: apiResult.usage.totalTokens,
      estimatedCostUsd,
      latencyMs: apiResult.latencyMs,
      status: 'completed',
    });

    return {
      mode: 'openai',
      configured: true,
      model: selectedModel,
      summary: String(parsed.summary || fallback.summary),
      explanations: Array.isArray(parsed.explanations) ? parsed.explanations : fallback.explanations,
      missingItems: Array.isArray(parsed.missingItems)
        ? parsed.missingItems.map((m: AiMissingItemSuggestion) => ({
            ...m,
            requiresConfirmation: true,
          }))
        : fallback.missingItems,
      preselectionPatch: patch,
      groundedCatalogSuggestions,
      citations: fallback.citations,
      disclaimer: String(
        parsed.disclaimer ||
          'AI suggestions require estimator confirmation and never verify AS/NZS compliance.'
      ),
      telemetry: {
        inputTokens: apiResult.usage.inputTokens,
        outputTokens: apiResult.usage.outputTokens,
        totalTokens: apiResult.usage.totalTokens,
        estimatedCostUsd,
        latencyMs: apiResult.latencyMs,
        routingTier,
        status: 'completed',
      },
    };
  } catch (err: any) {
    const latencyMs = Date.now() - started;
    if (err?.name === 'AbortError' || params.signal?.aborted) {
      await recordAiUsage({
        userId: params.userId,
        quoteId: params.quoteId,
        boardId: params.board.id,
        intent: params.intent,
        model: selectedModel,
        mode: 'deterministic_fallback',
        tokens: 0,
        latencyMs,
        status: 'cancelled',
      });
      throw err;
    }

    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      boardId: params.board.id,
      intent: params.intent,
      model: selectedModel,
      mode: 'deterministic_fallback',
      tokens: 0,
      latencyMs,
      status: 'error',
    });
    return {
      ...fallback,
      telemetry: {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        latencyMs,
        routingTier,
        status: 'error',
      },
    };
  }
}
