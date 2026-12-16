import { evaluateGuidedBoardState } from './guided-estimator';
import { getSystemItemExplanation } from './system-explanations';
import {
  buildBoardEngineeringContext,
  type AiEngineeringFinding,
  type BoardCostSummary,
  type EngineeringFindingBasis,
  type EngineeringFindingStatus,
  type EstimatingNavigationTarget,
  type QuoteCommercialContext,
} from './ai-engineering-context';
import type { EstimatingCategoryId } from './estimating-sheet-model';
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
import { BLOCK_TYPES, defaultBlocks, isProblem, resolveBlocks, type BoardCostView, type ResponseBlock } from './ai-blocks';
import { isProductRequest } from './ai-presentation';
import { parseCatalogQueryDeterministically } from './catalog-retrieval';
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

export type AiAssistIntent =
  | 'explain'
  | 'missing_items'
  | 'extract_spec'
  | 'compatibility'
  | 'cost_breakdown'
  | 'general';

export type {
  AiEngineeringFinding,
  BoardCostSummary,
  EngineeringFindingBasis,
  EngineeringFindingStatus,
  EstimatingNavigationTarget,
  QuoteCommercialContext,
};

export interface AiExplanationItem {
  title: string;
  detail: string;
  basis: 'q2c_rule' | 'board_data';
}

export interface AiMissingItemSuggestion {
  title: string;
  reason: string;
  suggestedCategory: 'Basics' | 'Switchboard' | 'Busbar';
  targetCategoryId?: EstimatingCategoryId;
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
  /** 'review' when the product does not settle every requirement that was searched for. */
  matchStatus?: 'confirmed' | 'review';
  /** Manufacturer discontinuation warning, with manufacturer-confirmed replacements only. */
  lifecycleWarning?: string;
  /** Specifications confirmed or contradicted by reviewed manufacturer data. */
  verifiedSpecs?: string[];
  /** Quantity of this part already on the board. */
  onBoardQuantity?: number;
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

export interface AiActivityEvent {
  id: string;
  kind: 'board_analysis' | 'model_streaming' | 'catalog_search' | 'attachment_extract';
  label: string;
  state: 'running' | 'completed' | 'error' | 'aborted';
  detail?: string;
  items?: string[];
}

export interface AiAssistResponse {
  mode: 'openai' | 'deterministic_fallback';
  configured: boolean;
  model: string;
  summary: string;
  findings?: AiEngineeringFinding[];
  costSummary?: BoardCostSummary | null;
  explanations: AiExplanationItem[];
  missingItems: AiMissingItemSuggestion[];
  preselectionPatch: AiPreselectionPatch | null;
  groundedCatalogSuggestions: GroundedCatalogSuggestion[];
  citations: AiCitation[];
  disclaimer: string;
  /** Which structured views accompany the summary. Absent on replies stored before this field existed. */
  blocks?: ResponseBlock[];
  costBreakdown?: BoardCostView | null;
  telemetry?: AiResponseTelemetry;
}

const RESPONSE_JSON_SCHEMA = {
  name: 'q2c_estimating_assist',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'summary',
      'blocks',
      'preselectionPatch',
      'catalogSearchTerms',
      'disclaimer',
    ],
    properties: {
      summary: { type: 'string' },
      blocks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['type', 'findingIds'],
          properties: {
            type: { type: 'string', enum: [...BLOCK_TYPES] },
            findingIds: { type: 'array', items: { type: 'string' } },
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
  config?: AiFeatureConfig,
  quoteContext?: QuoteCommercialContext | null,
  precomputedContext?: ReturnType<typeof buildBoardEngineeringContext>
): AiAssistResponse {
  const engCtx = precomputedContext ?? buildBoardEngineeringContext({ board, quoteContext, prompt });
  const evaluation = evaluateGuidedBoardState(board, {
    copperPricePerKg: quoteContext?.settings.copperPricePerKg ?? 18,
  });

  const explanations: AiExplanationItem[] = [];
  const missingItems: AiMissingItemSuggestion[] = [];

  if (engCtx.enclosureType === 'Custom') {
    explanations.push({
      title: 'Custom Sheetmetal Uplift (4.5%)',
      detail: 'Q2C applies a deterministic 4.5% sheetmetal uplift to 1B custom enclosure items. Cubic enclosures use 0% uplift.',
      basis: 'q2c_rule',
    });
  } else if (engCtx.enclosureType === 'Cubic') {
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

  const guidedToEstCat: Record<string, EstimatingCategoryId> = {
    basics: 'basics',
    switchgear: 'circuit_breakers',
    busbars: 'busbars',
    metering: 'miscellaneous',
    other: 'basics',
  };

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
      targetCategoryId: guidedToEstCat[rec.targetCategoryId] || 'circuit_breakers',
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

  const problems = engCtx.findings.filter(isProblem).length;
  const reviewed = problems
    ? `The Q2C checks on ${board.name} found the following to resolve.`
    : `The Q2C checks on ${board.name} found no conflicts or omissions.`;

  const summary =
    intent === 'extract_spec'
      ? preselectionPatch
        ? `Specification read for ${board.name}. Confirm it before it is applied to Board Setup.`
        : `No standard ratings or enclosure specs detected. Include values like "800A", "36kA", "IP56", "Form 3b", "Outdoor", or "CT metering".`
      : intent === 'cost_breakdown'
      ? engCtx.costBreakdown.summary.sellPriceRounded > 0
        ? `Current Q2C pricing for ${board.name}.`
        : `${board.name} has no priced items yet.`
      : intent === 'compatibility' || intent === 'missing_items'
      ? reviewed
      : intent === 'explain'
      ? `The Q2C rules currently applied to ${board.name}.`
      : `I can review ${board.name}, break down its pricing, or look up a product such as "250A 3P 36kA MCCB".`;

  const data = {
    findings: engCtx.findings,
    costSummary: engCtx.costBreakdown.summary,
    costBreakdown: costView(engCtx),
  };
  const citations = citationsFor(defaultBlocks(intent, data), engCtx.findings);

  return {
    mode: 'deterministic_fallback',
    configured: isOpenAiKeyConfigured(),
    model: config?.model || 'deterministic',
    summary,
    ...data,
    explanations,
    missingItems,
    preselectionPatch,
    groundedCatalogSuggestions: [],
    citations,
    blocks: defaultBlocks(intent, { ...data, citations }),
    disclaimer: isOpenAiKeyConfigured()
      ? 'The AI response was unavailable, so this reply uses Q2C rules and calculations only. It does not certify engineering compliance.'
      : 'AI responses are not set up, so this reply uses Q2C rules and calculations only.',
  };
}

function costView(engCtx: ReturnType<typeof buildBoardEngineeringContext>): BoardCostView {
  const { compositionGroups, topCostDrivers } = engCtx.costBreakdown;
  return {
    groups: compositionGroups
      .filter((g) => g.materialCost > 0 || g.labourHours > 0)
      .map(({ key, label, materialCost, labourHours }) => ({ key, label, materialCost, labourHours })),
    topItems: topCostDrivers
      .filter((d) => d.effectiveCost > 0)
      .map((d) => ({ name: d.name, partNumber: d.partNumber, quantity: d.quantity, cost: d.effectiveCost })),
  };
}

/** Only the Q2C sources behind what the reply actually shows. */
function citationsFor(blocks: ResponseBlock[], findings: AiEngineeringFinding[]): AiCitation[] {
  const shown = new Set(blocks.flatMap((b) => (b.type === 'findings' ? b.findingIds : [])));
  const rows = findings.filter((f) => shown.has(f.id));
  const priced = blocks.some((b) => b.type === 'metrics' || b.type === 'cost_breakdown');
  const citations: AiCitation[] = [];
  if (priced || rows.some((f) => f.basis === 'pricing_calc')) {
    citations.push({
      referenceCode: 'Q2C-PRICING',
      title: 'Q2C pricing engine',
      category: 'chadwick_rule',
      note: 'Totals, copper busbar rates, uplifts and adjustments are calculated from the live board and quote settings.',
    });
  }
  if (rows.some((f) => /uplift/i.test(f.title))) {
    citations.push({
      referenceCode: 'CHD-EST-001',
      title: 'Chadwick custom sheetmetal uplift policy',
      category: 'chadwick_rule',
      note: 'Custom 1B enclosures carry 4.5% uplift; Cubic carries 0%.',
    });
  }
  return citations;
}

/**
 * Catalogue lookups run only when a product was asked for, and only for terms that name a device or a part number.
 * A bare rating such as "400A" would match busbars, CTs and accessories alike.
 */
export function catalogueSearchTerms(terms: unknown, prompt: string, intent: AiAssistIntent): string[] {
  if (!isProductRequest(prompt, intent)) return [];
  const names = (term: string) => {
    const parsed = parseCatalogQueryDeterministically(term);
    return Boolean(parsed.productType || parsed.exactPartNumbers.length);
  };
  const usable = (Array.isArray(terms) ? terms : []).filter((t): t is string => typeof t === 'string' && names(t));
  return (usable.length ? usable : names(prompt) ? [prompt] : []).slice(0, 4);
}

async function lookUpProducts(
  terms: string[],
  board: Board,
  catalogLookup: (terms: string[]) => Promise<GroundedCatalogSuggestion[]>,
  onActivity?: (activity: AiActivityEvent) => void
): Promise<GroundedCatalogSuggestion[]> {
  onActivity?.({
    id: 'catalog_search',
    kind: 'catalog_search',
    label: 'Searching Chadwick catalogue',
    state: 'running',
    detail: `Looking up ${terms.join(', ')}`,
    items: terms,
  });
  const found = (await catalogLookup(terms)).map((s) => {
    const onBoard = board.items
      .filter((i) => i.partNumber && i.partNumber.toUpperCase() === s.partNumber.toUpperCase())
      .reduce((sum, i) => sum + Number(i.quantity), 0);
    return onBoard ? { ...s, onBoardQuantity: onBoard } : s;
  });
  onActivity?.({
    id: 'catalog_search',
    kind: 'catalog_search',
    label: 'Searched Chadwick catalogue',
    state: 'completed',
    detail: `${found.length} match${found.length === 1 ? '' : 'es'} returned`,
    items: found.map((s) => s.partNumber),
  });
  return found;
}

/** Adds looked-up products to a reply and rebuilds the views that depend on them. */
function withProducts(response: AiAssistResponse, products: GroundedCatalogSuggestion[]): AiAssistResponse {
  if (!products.length) return response;
  const data = { ...response, groundedCatalogSuggestions: products };
  return { ...data, blocks: resolveBlocks([...(response.blocks ?? []), { type: 'product_comparison' }], data) };
}

export async function runBoardAiAssist(params: {
  board: Board;
  quoteContext?: QuoteCommercialContext | null;
  prompt: string;
  intent: AiAssistIntent;
  userId?: string | null;
  quoteId?: string | null;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  stream?: boolean;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onStatus?: (status: { stage: string; model: string; tier: AiRoutingTier }) => void;
  onActivity?: (activity: AiActivityEvent) => void;
  onSummaryDelta?: (delta: string) => void;
  catalogLookup?: (terms: string[]) => Promise<GroundedCatalogSuggestion[]>;
}): Promise<AiAssistResponse> {
  const started = Date.now();
  params.onActivity?.({
    id: 'board_analysis',
    kind: 'board_analysis',
    label: `Analysing ${params.board.name}`,
    state: 'running',
    detail: `Evaluating ${params.board.items.length} board item${params.board.items.length === 1 ? '' : 's'} and deterministic Q2C pricing.`,
  });

  const aiConfig = await getAiConfig();
  const { model: selectedModel, tier: routingTier } = selectModelForTask({
    intent: params.intent,
    prompt: params.prompt,
    config: aiConfig,
  });

  const engCtx = buildBoardEngineeringContext({
    board: params.board,
    quoteContext: params.quoteContext,
    prompt: params.prompt,
  });

  const fallback = buildDeterministicFallback(
    params.board,
    params.prompt,
    params.intent,
    aiConfig,
    params.quoteContext,
    engCtx
  );
  fallback.model = selectedModel;

  params.onActivity?.({
    id: 'board_analysis',
    kind: 'board_analysis',
    label: `Analysed ${params.board.name}`,
    state: 'completed',
    detail: `${params.board.items.length} item${params.board.items.length === 1 ? '' : 's'} · ${engCtx.findings.length} deterministic check${engCtx.findings.length === 1 ? '' : 's'} · ${engCtx.enclosureType || 'Standard'} enclosure`,
  });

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
    const terms = catalogueSearchTerms([], params.prompt, params.intent);
    const reply =
      terms.length && params.catalogLookup
        ? withProducts(fallback, await lookUpProducts(terms, params.board, params.catalogLookup, params.onActivity))
        : fallback;
    if (reply.groundedCatalogSuggestions.length) {
      reply.summary = `Catalogue matches for ${params.board.name}. Check each before adding it.`;
    }
    params.onSummaryDelta?.(reply.summary);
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
      ...reply,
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
    'You are ChadGPT, the Chadwick Q2C estimating assistant for electrical switchboards.',
    'STRICT RULES:',
    '1. NEVER invent engineering requirements, product part numbers, SKUs, specifications, prices, dimensions, or Australian Standards (AS/NZS) clause references.',
    '2. NEVER claim engineering compliance, certification, or standards verification. If asked to certify compliance or perform unsupported calculations (arc-flash, thermal rise, discrimination, cable sizing), state clearly under insufficient_information that a qualified engineer must verify it.',
    '3. Never report an unconfirmed item as confirmed, and never describe a finding whose severity is conflict or warning as passing.',
    '4. Ground every cost figure strictly in deterministicCostBreakdown — never recalculate or fabricate prices.',
    '5. The app renders structured views beneath your text from its own data. Choose only the views that answer this request in "blocks": "findings" (put the relevant deterministicFindings ids in findingIds), "metrics" (sell price, material, labour, margin), "cost_breakdown" (cost by group and largest items), "product_comparison" (catalogue matches), "sources". Use an empty array for a short factual answer or ordinary conversation. findingIds is empty for every type except "findings".',
    '6. Never repeat in "summary" what a chosen view shows: no restating findings, totals or product lists. Add only the answer, interpretation or next step.',
    '7. Only when the estimator asks for a product, put device search terms (device type plus ratings) in catalogSearchTerms so the server retrieves verified Chadwick catalogue records. Otherwise leave it empty.',
    '8. Always require explicit estimator confirmation before applying any quotation change. Use concise Australian English.',
    '9. Emit the "summary" field first as brief Markdown: lead with the answer, short paragraphs or bullets, headings only for long answers.',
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
        liveQuoteContext: params.quoteContext
          ? {
              quoteNumber: params.quoteContext.quoteNumber,
              projectRef: params.quoteContext.projectRef,
              clientCompany: params.quoteContext.clientCompany,
              status: params.quoteContext.status,
              boardCount: params.quoteContext.boardCount,
              optionalBoardCount: params.quoteContext.optionalBoardCount,
              commercialSettings: params.quoteContext.settings,
            }
          : null,
        liveBoardSnapshot: {
          name: params.board.name,
          type: params.board.type,
          isOptional: Boolean(params.board.isOptional),
          isHistoricalQuotation: engCtx.isHistoricalQuotation,
          config: boardCfg,
          dependencies: engCtx.dependencies,
          itemCount: params.board.items.length,
          items: params.board.items.slice(0, 60).map((it) => ({
            name: it.name,
            partNumber: it.partNumber,
            category: it.category,
            subcategory: it.subcategory,
            quantity: Number(it.quantity),
            unitPrice: Number(it.unitPrice),
            labourHours: Number(it.labourHours),
            isSystemManaged: Boolean(it.isSystemManaged),
            systemRuleType: it.systemRuleType || null,
          })),
        },
        deterministicCostBreakdown: {
          summary: engCtx.costBreakdown.summary,
          compositionGroups: engCtx.costBreakdown.compositionGroups,
          topCostDrivers: engCtx.costBreakdown.topCostDrivers,
        },
        deterministicFindings: engCtx.findings.map((f) => ({
          id: f.id,
          severity: f.severity,
          status: f.status,
          title: f.title,
          detail: f.detail,
          basis: f.basis,
          navigation: f.navigation ? { stage: f.navigation.stage, categoryId: f.navigation.categoryId } : null,
        })),
      }),
    },
  ];

  const tierLabel = routingTier === 'reasoning' ? 'Complex reasoning' : 'Routine';
  params.onStatus?.({ stage: 'calling_openai', model: selectedModel, tier: routingTier });
  params.onActivity?.({
    id: 'model_streaming',
    kind: 'model_streaming',
    label: `Consulting ${selectedModel}`,
    state: 'running',
    detail: `${tierLabel} · Connecting to OpenAI Responses API...`,
  });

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
      onLifecycleEvent: (ev: { type: string }) => {
        if (ev.type === 'reasoning') {
          params.onActivity?.({
            id: 'model_streaming',
            kind: 'model_streaming',
            label: `Reasoning (${selectedModel})`,
            state: 'running',
            detail: `${tierLabel} · Analysing board specification and engineering rules...`,
          });
        } else if (ev.type === 'writing_output') {
          params.onActivity?.({
            id: 'model_streaming',
            kind: 'model_streaming',
            label: `Streaming response (${selectedModel})`,
            state: 'running',
            detail: `${tierLabel} · Streaming the response...`,
          });
        }
      },
      onSectionChange: (section: string) => {
        if (section === 'blocks') {
          params.onActivity?.({
            id: 'model_streaming',
            kind: 'model_streaming',
            label: `Structuring findings (${selectedModel})`,
            state: 'running',
            detail: `${tierLabel} · Finalising structured findings and recommendations...`,
          });
        } else if (section === 'catalogSearchTerms') {
          params.onActivity?.({
            id: 'model_streaming',
            kind: 'model_streaming',
            label: `Preparing catalogue queries (${selectedModel})`,
            state: 'running',
            detail: `${tierLabel} · Identifying Chadwick catalogue search terms...`,
          });
        }
      },
    };

    const apiResult = params.stream
      ? await streamOpenAiResponses(responsesOptions)
      : await callOpenAiResponses(responsesOptions);

    if (!apiResult.outputText) {
      throw new Error('Empty response output_text from OpenAI Responses API');
    }

    params.onActivity?.({
      id: 'model_streaming',
      kind: 'model_streaming',
      label: `${selectedModel} · Responses API`,
      state: 'completed',
      detail: `${apiResult.usage.totalTokens} tokens (${apiResult.usage.inputTokens} in / ${apiResult.usage.outputTokens} out) · ${apiResult.latencyMs}ms`,
    });

    const parsed = JSON.parse(apiResult.outputText);
    // A rating mentioned in a question is not an instruction to change Board Setup.
    const patch =
      aiConfig.enablePreselectionAutofill && params.intent === 'extract_spec'
        ? sanitizePreselectionPatch(parsed.preselectionPatch)
        : null;

    const terms = catalogueSearchTerms(parsed.catalogSearchTerms, params.prompt, params.intent);
    const groundedCatalogSuggestions =
      params.catalogLookup && terms.length > 0
        ? await lookUpProducts(terms, params.board, params.catalogLookup, params.onActivity)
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

    const data = {
      findings: engCtx.findings,
      costSummary: engCtx.costBreakdown.summary,
      costBreakdown: costView(engCtx),
      groundedCatalogSuggestions,
    };
    const requested = [
      ...(Array.isArray(parsed.blocks) ? parsed.blocks : []),
      ...(groundedCatalogSuggestions.length ? [{ type: 'product_comparison' }] : []),
    ];
    const citations = citationsFor(resolveBlocks(requested, data), engCtx.findings);
    const blocks = resolveBlocks(requested, { ...data, citations });

    return {
      mode: 'openai',
      configured: true,
      model: selectedModel,
      summary: String(parsed.summary || fallback.summary),
      ...data,
      explanations: fallback.explanations,
      missingItems: fallback.missingItems,
      preselectionPatch: patch,
      citations,
      blocks,
      disclaimer: String(
        parsed.disclaimer ||
          'Advisory only. Requires estimator confirmation before applying changes and never certifies engineering compliance.'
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
      params.onActivity?.({
        id: 'model_streaming',
        kind: 'model_streaming',
        label: `Stopped (${selectedModel})`,
        state: 'aborted',
        detail: 'Cancelled by estimator before completion.',
      });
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

    params.onActivity?.({
      id: 'model_streaming',
      kind: 'model_streaming',
      label: `Fallback to deterministic Q2C`,
      state: 'error',
      detail: err?.message ? String(err.message).slice(0, 160) : 'OpenAI request failed; returning deterministic Q2C analysis.',
    });
    params.onSummaryDelta?.(fallback.summary);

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
