import { evaluateGuidedBoardState } from './guided-estimator';
import { getSystemItemExplanation } from './system-explanations';
import type { Board } from '@/context/QuoteContext';

if (typeof window !== 'undefined') {
  throw new Error('lib/ai-assistant.ts is server-only and cannot be imported in client components.');
}

export type AiAssistIntent = 'explain' | 'missing_items' | 'general';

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

export interface AiAssistResponse {
  mode: 'openai' | 'deterministic_fallback';
  configured: boolean;
  summary: string;
  explanations: AiExplanationItem[];
  missingItems: AiMissingItemSuggestion[];
  disclaimer: string;
}

const RESPONSE_JSON_SCHEMA = {
  name: 'q2c_estimating_assist',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'explanations', 'missingItems', 'disclaimer'],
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
      disclaimer: { type: 'string' },
    },
  },
} as const;

export function buildDeterministicFallback(
  board: Board,
  prompt: string,
  intent: AiAssistIntent
): AiAssistResponse {
  const evaluation = evaluateGuidedBoardState(board, { copperPricePerKg: 18 });
  const config = typeof board.config === 'string'
    ? (() => { try { return JSON.parse(board.config); } catch { return {}; } })()
    : (board.config || {});

  const explanations: AiExplanationItem[] = [];
  const missingItems: AiMissingItemSuggestion[] = [];

  if (config.enclosureType === 'Custom') {
    explanations.push({
      title: 'Custom Sheetmetal Uplift (4.5%)',
      detail: 'Q2C applies a deterministic 4.5% sheetmetal uplift to 1B custom enclosure items. Cubic enclosures use 0% uplift.',
      basis: 'q2c_rule',
    });
  } else if (config.enclosureType === 'Cubic') {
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
      searchTerm: rec.targetCategoryId === 'metering' ? 'Meter' : rec.targetCategoryId === 'busbars' ? 'Busbar' : 'MCCB',
      requiresConfirmation: true,
    });
  }

  const summary = intent === 'missing_items'
    ? `Deterministic Q2C check for ${board.name} found ${missingItems.length} item suggestion(s) and ${evaluation.reviewFlags.length} review flag(s).`
    : `Deterministic Q2C analysis for ${board.name} (${board.items.length} items).${prompt ? ` Context: "${prompt.slice(0, 80)}"` : ''}`;

  return {
    mode: 'deterministic_fallback',
    configured: Boolean(process.env.OPENAI_API_KEY),
    summary,
    explanations,
    missingItems,
    disclaimer: process.env.OPENAI_API_KEY
      ? 'Fallback to deterministic Q2C rules used. Confirm all suggestions against project specifications.'
      : 'OPENAI_API_KEY is not configured on the server; showing deterministic Q2C explanations and rule checks only.',
  };
}

export async function runBoardAiAssist(params: {
  board: Board;
  prompt: string;
  intent: AiAssistIntent;
}): Promise<AiAssistResponse> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const fallback = buildDeterministicFallback(params.board, params.prompt, params.intent);

  if (!apiKey) {
    return fallback;
  }

  const config = typeof params.board.config === 'string'
    ? (() => { try { return JSON.parse(params.board.config); } catch { return {}; } })()
    : (params.board.config || {});

  const compactContext = {
    boardName: params.board.name,
    boardType: params.board.type,
    config: {
      location: config.location,
      enclosureType: config.enclosureType,
      material: config.material,
      ipRating: config.ipRating,
      form: config.form,
      faultRating: config.faultRating,
      currentRating: config.currentRating,
      tierCount: config.tierCount,
      boardWidth: config.boardWidth,
      shippingSections: config.shippingSections,
      ctMetering: config.ctMetering,
      wholeCurrentMetering: config.wholeCurrentMetering,
      spd: config.spd,
    },
    items: (params.board.items || []).slice(0, 80).map((it) => ({
      name: it.name,
      partNumber: it.partNumber,
      category: it.category,
      subcategory: it.subcategory,
      quantity: Number(it.quantity),
      isSystemManaged: Boolean(it.isSystemManaged),
      systemRuleType: it.systemRuleType || null,
    })),
    deterministicFindings: {
      explanations: fallback.explanations,
      missingItems: fallback.missingItems,
    },
  };

  const systemPrompt = [
    'You are the Chadwick Q2C Estimating Assistant for electrical switchboards.',
    'STRICT RULES:',
    '1. NEVER invent product part numbers, SKUs, prices, electrical connections, dimensions, or AS/NZS compliance claims.',
    '2. Ground every explanation strictly in the provided board data and deterministic Q2C findings.',
    '3. For missingItems, only suggest checking real Q2C catalogue categories (Basics, Switchboard, Busbar) using generic search terms (e.g. "Surge", "Power Meter", "MCCB") and set requiresConfirmation to true.',
    '4. Keep responses concise, practical, and easy for an inexperienced estimator to act on.',
  ].join('\n');

  try {
    const model = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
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
              userQuestion: params.prompt,
              boardContext: compactContext,
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      console.warn('[AI Assist] OpenAI API returned non-OK status:', response.status);
      return fallback;
    }

    const data = await response.json();
    const rawContent = data?.choices?.[0]?.message?.content;
    if (typeof rawContent !== 'string') {
      return fallback;
    }

    const parsed = JSON.parse(rawContent);
    return {
      mode: 'openai',
      configured: true,
      summary: String(parsed.summary || fallback.summary),
      explanations: Array.isArray(parsed.explanations) ? parsed.explanations : fallback.explanations,
      missingItems: Array.isArray(parsed.missingItems)
        ? parsed.missingItems.map((m: AiMissingItemSuggestion) => ({
            ...m,
            requiresConfirmation: true,
          }))
        : fallback.missingItems,
      disclaimer: String(
        parsed.disclaimer ||
          'AI suggestions are advisory only and require estimator confirmation. All pricing and rules remain deterministic.'
      ),
    };
  } catch (err) {
    console.warn('[AI Assist] Falling back to deterministic analysis:', err);
    return fallback;
  }
}
