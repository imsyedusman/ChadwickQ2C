import { evaluateGuidedBoardState } from './guided-estimator';
import { getSystemItemExplanation } from './system-explanations';
import {
  getAiConfig,
  isOpenAiKeyConfigured,
  recordAiUsage,
  type AiFeatureConfig,
} from './ai-settings-service';
import { listKnowledgeEntries } from './ai-knowledge-service';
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
  catalogLookup?: (terms: string[]) => Promise<GroundedCatalogSuggestion[]>;
}): Promise<AiAssistResponse> {
  const [aiConfig, kbEntries] = await Promise.all([getAiConfig(), listKnowledgeEntries(true)]);
  const fallback = buildDeterministicFallback(params.board, params.prompt, params.intent, aiConfig);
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
    const blockedRes: AiAssistResponse = {
      ...fallback,
      disclaimer: 'This AI capability is currently disabled in Admin → AI Settings. Showing deterministic Q2C rules only.',
    };
    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      intent: params.intent,
      model: aiConfig.model,
      mode: 'deterministic_fallback',
      tokens: 0,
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
    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      intent: params.intent,
      model: aiConfig.model,
      mode: 'deterministic_fallback',
      tokens: 0,
    });
    return fallback;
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

  const systemPrompt = [
    'You are the Chadwick Q2C Estimating Assistant for electrical switchboards.',
    'STRICT RULES:',
    '1. NEVER invent product part numbers, SKUs, prices, electrical connections, dimensions, or AS/NZS compliance claims.',
    '2. Ground every explanation strictly in the supplied board data and deterministic Q2C findings.',
    '3. For extract_spec intent, populate preselectionPatch ONLY with values explicitly stated in the user specification/SLD text, and put generic device keywords in catalogSearchTerms so the server can match real Chadwick catalogue items.',
    '4. Always require explicit user confirmation before any change is applied.',
  ].join('\n');

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(20000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: aiConfig.model,
        temperature: 0.15,
        response_format: {
          type: 'json_schema',
          json_schema: RESPONSE_JSON_SCHEMA,
        },
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: JSON.stringify({
              intent: params.intent,
              userInput: params.prompt,
              board: {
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
        ],
      }),
    });

    if (!response.ok) {
      await recordAiUsage({
        userId: params.userId,
        quoteId: params.quoteId,
        intent: params.intent,
        model: aiConfig.model,
        mode: 'deterministic_fallback',
        tokens: 0,
      });
      return fallback;
    }

    const data = await response.json();
    const totalTokens = Number(data?.usage?.total_tokens) || 0;
    const rawContent = data?.choices?.[0]?.message?.content;
    if (typeof rawContent !== 'string') {
      return fallback;
    }

    const parsed = JSON.parse(rawContent);
    const patch = aiConfig.enablePreselectionAutofill
      ? sanitizePreselectionPatch(parsed.preselectionPatch)
      : null;

    const searchTerms: string[] = Array.isArray(parsed.catalogSearchTerms)
      ? parsed.catalogSearchTerms.filter((t: unknown) => typeof t === 'string' && t.trim().length > 1).slice(0, 5)
      : [];

    const groundedCatalogSuggestions =
      params.catalogLookup && searchTerms.length > 0
        ? await params.catalogLookup(searchTerms)
        : [];

    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      intent: params.intent,
      model: aiConfig.model,
      mode: 'openai',
      tokens: totalTokens,
    });

    return {
      mode: 'openai',
      configured: true,
      model: aiConfig.model,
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
    };
  } catch {
    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      intent: params.intent,
      model: aiConfig.model,
      mode: 'deterministic_fallback',
      tokens: 0,
    });
    return fallback;
  }
}
