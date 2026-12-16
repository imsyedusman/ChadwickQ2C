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
  telemetry?: AiResponseTelemetry;
}

const VALID_ESTIMATING_CATEGORIES = new Set<EstimatingCategoryId>([
  'basics',
  'circuit_breakers',
  'special_circuit_breakers',
  'miscellaneous',
  'switches',
  'busbars',
]);

const RESPONSE_JSON_SCHEMA = {
  name: 'q2c_estimating_assist',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'summary',
      'findings',
      'explanations',
      'missingItems',
      'preselectionPatch',
      'catalogSearchTerms',
      'disclaimer',
    ],
    properties: {
      summary: { type: 'string' },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['status', 'title', 'detail', 'basis', 'targetStage', 'targetCategoryId'],
          properties: {
            status: {
              type: 'string',
              enum: ['confirmed', 'possible_omission', 'insufficient_information'],
            },
            title: { type: 'string' },
            detail: { type: 'string' },
            basis: {
              type: 'string',
              enum: ['board_data', 'q2c_rule', 'catalog_record', 'pricing_calc'],
            },
            targetStage: {
              type: ['string', 'null'],
              enum: ['setup', 'estimating', 'review', null],
            },
            targetCategoryId: {
              type: ['string', 'null'],
              enum: [
                'basics',
                'circuit_breakers',
                'special_circuit_breakers',
                'miscellaneous',
                'switches',
                'busbars',
                null,
              ],
            },
          },
        },
      },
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
          required: [
            'title',
            'reason',
            'suggestedCategory',
            'targetCategoryId',
            'searchTerm',
            'requiresConfirmation',
          ],
          properties: {
            title: { type: 'string' },
            reason: { type: 'string' },
            suggestedCategory: { type: 'string', enum: ['Basics', 'Switchboard', 'Busbar'] },
            targetCategoryId: {
              type: ['string', 'null'],
              enum: [
                'basics',
                'circuit_breakers',
                'special_circuit_breakers',
                'miscellaneous',
                'switches',
                'busbars',
                null,
              ],
            },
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

  const confirmedCount = engCtx.findings.filter((f) => f.status === 'confirmed').length;
  const omissionCount = engCtx.findings.filter((f) => f.status === 'possible_omission').length;
  const insuffCount = engCtx.findings.filter((f) => f.status === 'insufficient_information').length;

  const summary =
    intent === 'extract_spec'
      ? preselectionPatch
        ? `Extracted ${Object.keys(preselectionPatch).length} specification field(s) for ${board.name}. Confirm before applying to preselection.`
        : `No standard ratings or enclosure specs detected. Include values like "800A", "36kA", "IP56", "Form 3b", "Outdoor", or "CT metering".`
      : intent === 'cost_breakdown'
      ? `Deterministic cost breakdown for ${board.name}: Sell ex-GST $${engCtx.costBreakdown.summary.sellPriceRounded.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Material $${engCtx.costBreakdown.summary.materialCost.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, Labour ${engCtx.costBreakdown.summary.labourHours.toFixed(1)}h, Effective margin ${(engCtx.costBreakdown.summary.effectiveMarginPct * 100).toFixed(1)}%).`
      : intent === 'missing_items' || intent === 'compatibility'
      ? `Deterministic Q2C check for ${board.name}: ${confirmedCount} confirmed finding(s), ${omissionCount} possible omission(s), ${insuffCount} insufficient-information note(s).`
      : `Deterministic Q2C analysis for ${board.name} (${board.items.length} items): ${confirmedCount} confirmed, ${omissionCount} possible omission(s), ${insuffCount} info gap(s).`;

  return {
    mode: 'deterministic_fallback',
    configured: isOpenAiKeyConfigured(),
    model: config?.model || 'deterministic',
    summary,
    findings: engCtx.findings,
    costSummary: engCtx.costBreakdown.summary,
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
        referenceCode: 'Q2C-PRICING',
        title: 'Q2C Deterministic Pricing & Margin Engine',
        category: 'chadwick_rule',
        note: 'All totals, copper busbar rates, uplifts and adjustments are computed deterministically.',
      },
    ],
    disclaimer: isOpenAiKeyConfigured()
      ? 'Deterministic Q2C review used. Advisory only; does not certify engineering compliance. Confirm all changes before applying.'
      : 'OPENAI_API_KEY is not configured in server environment variables; showing deterministic Q2C rules and calculations only.',
  };
}

function normalizeAiFindings(
  rawFindings: unknown,
  deterministicFindings: AiEngineeringFinding[]
): AiEngineeringFinding[] {
  const out: AiEngineeringFinding[] = [];
  const seenTitles = new Set<string>();

  // Always preserve critical deterministic guard findings (unsupported compliance, config discrepancies, enclosure conflicts)
  for (const df of deterministicFindings) {
    const isCriticalGuard =
      /not supported|discrepancy|incompatible|historical quotation/i.test(df.title);
    if (isCriticalGuard) {
      out.push(df);
      seenTitles.add(df.title.toLowerCase());
    }
  }

  if (Array.isArray(rawFindings)) {
    for (const item of rawFindings) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const detail = typeof rec.detail === 'string' ? rec.detail.trim() : '';
      if (!title || !detail) continue;
      if (seenTitles.has(title.toLowerCase())) continue;

      const status: EngineeringFindingStatus =
        rec.status === 'confirmed' ||
        rec.status === 'possible_omission' ||
        rec.status === 'insufficient_information'
          ? rec.status
          : 'insufficient_information';

      const basis: EngineeringFindingBasis =
        rec.basis === 'board_data' ||
        rec.basis === 'q2c_rule' ||
        rec.basis === 'catalog_record' ||
        rec.basis === 'pricing_calc'
          ? rec.basis
          : 'board_data';

      const targetStage =
        rec.targetStage === 'setup' ||
        rec.targetStage === 'estimating' ||
        rec.targetStage === 'review'
          ? rec.targetStage
          : null;

      const targetCategoryId =
        typeof rec.targetCategoryId === 'string' &&
        VALID_ESTIMATING_CATEGORIES.has(rec.targetCategoryId as EstimatingCategoryId)
          ? (rec.targetCategoryId as EstimatingCategoryId)
          : undefined;

      const navigation: EstimatingNavigationTarget | null = targetStage
        ? {
            stage: targetStage,
            categoryId: targetStage === 'estimating' ? targetCategoryId : undefined,
            label:
              targetStage === 'setup'
                ? 'Open Board Setup'
                : targetStage === 'review'
                ? 'Open Review & Export'
                : targetCategoryId
                ? `Open ${targetCategoryId.replace(/_/g, ' ')}`
                : 'Open Estimating Sheet',
          }
        : null;

      seenTitles.add(title.toLowerCase());
      out.push({ status, title, detail, basis, navigation });
    }
  }

  return out.length > 0 ? out : deterministicFindings;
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

  const [aiConfig, kbEntries] = await Promise.all([getAiConfig(), listKnowledgeEntries(true)]);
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
  fallback.citations = kbEntries.slice(0, 4).map((k) => ({
    referenceCode: k.referenceCode,
    title: k.title,
    category: k.category,
    note: k.summary,
  }));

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
    if (params.intent === 'extract_spec' && params.catalogLookup) {
      const terms = params.prompt.match(/\b(NSX\d+|PM\d+|ATS|SPD|Surge|Meter|400A|630A|250A)\b/gi) || [];
      if (terms.length > 0) {
        const uniqueTerms = Array.from(new Set(terms)).slice(0, 4);
        params.onActivity?.({
          id: 'catalog_search',
          kind: 'catalog_search',
          label: 'Searching Chadwick catalogue',
          state: 'running',
          detail: `Looking up ${uniqueTerms.join(', ')}`,
          items: uniqueTerms,
        });
        fallback.groundedCatalogSuggestions = await params.catalogLookup(uniqueTerms);
        params.onActivity?.({
          id: 'catalog_search',
          kind: 'catalog_search',
          label: 'Searched Chadwick catalogue',
          state: 'completed',
          detail: `${fallback.groundedCatalogSuggestions.length} verified match${fallback.groundedCatalogSuggestions.length === 1 ? '' : 'es'} for ${uniqueTerms.join(', ')}`,
          items: fallback.groundedCatalogSuggestions.map((s) => s.partNumber),
        });
      }
    }
    params.onSummaryDelta?.(fallback.summary);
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
    'You are the Chadwick Q2C Contextual Estimating & Engineering Assistant for electrical switchboards.',
    'STRICT RULES:',
    '1. NEVER invent engineering requirements, product part numbers, SKUs, specifications, prices, dimensions, or Australian Standards (AS/NZS) clause references.',
    '2. NEVER claim engineering compliance, certification, or standards verification. If asked to certify compliance or perform unsupported calculations (arc-flash, thermal rise, discrimination, cable sizing), state clearly under insufficient_information that a qualified engineer must verify it.',
    '3. Clearly distinguish findings into status="confirmed" (directly proven by board data, Q2C rules, or deterministic pricing), status="possible_omission" (potentially missing items or checks to review), and status="insufficient_information" (missing board setup fields, historical quotation without preselection, or unsupported engineering questions).',
    '4. Ground every cost figure strictly in deterministicCostBreakdown — never recalculate or fabricate prices.',
    '5. Populate targetStage and targetCategoryId on findings and missingItems so estimators can jump straight to the relevant section.',
    '6. Put device search terms in catalogSearchTerms so the server retrieves verified Chadwick catalogue records.',
    '7. Always require explicit estimator confirmation before applying any quotation change. Use concise Australian English.',
    '8. Emit the "summary" field first in the JSON object using clear, concise Markdown (short paragraphs or bullet points) so estimators can read it progressively as it streams.',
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
            detail: `${tierLabel} · Streaming summary and structured checks...`,
          });
        }
      },
      onSectionChange: (section: string) => {
        if (section === 'findings' || section === 'explanations' || section === 'missingItems') {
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

    let groundedCatalogSuggestions: GroundedCatalogSuggestion[] = [];
    if (params.catalogLookup && effectiveLookupTerms.length > 0) {
      params.onActivity?.({
        id: 'catalog_search',
        kind: 'catalog_search',
        label: 'Searching Chadwick catalogue',
        state: 'running',
        detail: `Querying deterministic catalogue for ${effectiveLookupTerms.join(', ')}`,
        items: effectiveLookupTerms,
      });
      groundedCatalogSuggestions = await params.catalogLookup(effectiveLookupTerms);
      params.onActivity?.({
        id: 'catalog_search',
        kind: 'catalog_search',
        label: 'Searched Chadwick catalogue',
        state: 'completed',
        detail: `${groundedCatalogSuggestions.length} verified match${groundedCatalogSuggestions.length === 1 ? '' : 'es'} returned`,
        items: groundedCatalogSuggestions.map((s) => `${s.partNumber} — ${s.description}`),
      });
    }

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

    const normalizedFindings = normalizeAiFindings(parsed.findings, engCtx.findings);

    return {
      mode: 'openai',
      configured: true,
      model: selectedModel,
      summary: String(parsed.summary || fallback.summary),
      findings: normalizedFindings,
      costSummary: engCtx.costBreakdown.summary,
      explanations: Array.isArray(parsed.explanations) ? parsed.explanations : fallback.explanations,
      missingItems: Array.isArray(parsed.missingItems)
        ? parsed.missingItems.map((m: AiMissingItemSuggestion & { targetCategoryId?: string | null }) => ({
            title: m.title,
            reason: m.reason,
            suggestedCategory: m.suggestedCategory,
            targetCategoryId:
              m.targetCategoryId &&
              VALID_ESTIMATING_CATEGORIES.has(m.targetCategoryId as EstimatingCategoryId)
                ? (m.targetCategoryId as EstimatingCategoryId)
                : undefined,
            searchTerm: m.searchTerm,
            requiresConfirmation: true,
          }))
        : fallback.missingItems,
      preselectionPatch: patch,
      groundedCatalogSuggestions,
      citations: fallback.citations,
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
