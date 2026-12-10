import prisma from './prisma';

if (typeof window !== 'undefined') {
  throw new Error('lib/ai-settings-service.ts is server-only and cannot be imported in client components.');
}

export const ALLOWED_OPENAI_MODELS = [
  'gpt-4o-mini',
  'gpt-4o',
  'gpt-4.1-mini',
  'gpt-4.1',
] as const;

export type AllowedOpenAiModel = (typeof ALLOWED_OPENAI_MODELS)[number];

export interface AiFeatureConfig {
  enabled: boolean;
  model: AllowedOpenAiModel;
  enableExplanations: boolean;
  enableMissingItems: boolean;
  enableSldExtraction: boolean;
  enablePreselectionAutofill: boolean;
}

export interface AiUsageSummary {
  totalRequests: number;
  openaiRequests: number;
  fallbackRequests: number;
  totalTokens: number;
  recent: Array<{
    id: string;
    intent: string;
    model: string;
    mode: string;
    tokens: number;
    createdAt: string;
  }>;
}

export const DEFAULT_AI_CONFIG: AiFeatureConfig = {
  enabled: true,
  model: (ALLOWED_OPENAI_MODELS.includes(process.env.OPENAI_MODEL as AllowedOpenAiModel)
    ? (process.env.OPENAI_MODEL as AllowedOpenAiModel)
    : 'gpt-4o-mini'),
  enableExplanations: true,
  enableMissingItems: true,
  enableSldExtraction: true,
  enablePreselectionAutofill: true,
};

// In-memory fallback store if AiSettings / AiUsageLog migration has not been applied yet
let memoryConfig: AiFeatureConfig = { ...DEFAULT_AI_CONFIG };
const memoryUsage: AiUsageSummary['recent'] = [];

export function isOpenAiKeyConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 0);
}

export function isValidOpenAiModel(model: unknown): model is AllowedOpenAiModel {
  return typeof model === 'string' && (ALLOWED_OPENAI_MODELS as readonly string[]).includes(model);
}

export async function getAiConfig(): Promise<AiFeatureConfig> {
  try {
    const rows = await prisma.$queryRaw<
      Array<{
        enabled: boolean;
        model: string;
        enableExplanations: boolean;
        enableMissingItems: boolean;
        enableSldExtraction: boolean;
        enablePreselectionAutofill: boolean;
      }>
    >`
      SELECT "enabled", "model", "enableExplanations", "enableMissingItems", "enableSldExtraction", "enablePreselectionAutofill"
      FROM "AiSettings"
      WHERE "id" = 'global'
      LIMIT 1
    `;
    if (rows[0]) {
      return {
        enabled: Boolean(rows[0].enabled),
        model: isValidOpenAiModel(rows[0].model) ? rows[0].model : DEFAULT_AI_CONFIG.model,
        enableExplanations: Boolean(rows[0].enableExplanations),
        enableMissingItems: Boolean(rows[0].enableMissingItems),
        enableSldExtraction: Boolean(rows[0].enableSldExtraction),
        enablePreselectionAutofill: Boolean(rows[0].enablePreselectionAutofill),
      };
    }
  } catch {
    // Graceful fallback before migration
  }
  return { ...memoryConfig };
}

export async function updateAiConfig(patch: Partial<AiFeatureConfig>): Promise<AiFeatureConfig> {
  const current = await getAiConfig();
  const next: AiFeatureConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    model: isValidOpenAiModel(patch.model) ? patch.model : current.model,
    enableExplanations:
      typeof patch.enableExplanations === 'boolean'
        ? patch.enableExplanations
        : current.enableExplanations,
    enableMissingItems:
      typeof patch.enableMissingItems === 'boolean'
        ? patch.enableMissingItems
        : current.enableMissingItems,
    enableSldExtraction:
      typeof patch.enableSldExtraction === 'boolean'
        ? patch.enableSldExtraction
        : current.enableSldExtraction,
    enablePreselectionAutofill:
      typeof patch.enablePreselectionAutofill === 'boolean'
        ? patch.enablePreselectionAutofill
        : current.enablePreselectionAutofill,
  };

  memoryConfig = next;

  try {
    await prisma.$executeRaw`
      INSERT INTO "AiSettings" ("id", "enabled", "model", "enableExplanations", "enableMissingItems", "enableSldExtraction", "enablePreselectionAutofill", "updatedAt")
      VALUES ('global', ${next.enabled}, ${next.model}, ${next.enableExplanations}, ${next.enableMissingItems}, ${next.enableSldExtraction}, ${next.enablePreselectionAutofill}, NOW())
      ON CONFLICT ("id") DO UPDATE SET
        "enabled" = EXCLUDED."enabled",
        "model" = EXCLUDED."model",
        "enableExplanations" = EXCLUDED."enableExplanations",
        "enableMissingItems" = EXCLUDED."enableMissingItems",
        "enableSldExtraction" = EXCLUDED."enableSldExtraction",
        "enablePreselectionAutofill" = EXCLUDED."enablePreselectionAutofill",
        "updatedAt" = NOW()
    `;
  } catch {
    // Keep in-memory config when table is not migrated yet
  }

  return next;
}

export async function recordAiUsage(entry: {
  userId?: string | null;
  quoteId?: string | null;
  intent: string;
  model: string;
  mode: 'openai' | 'deterministic_fallback';
  tokens: number;
}): Promise<void> {
  const id = `aiu-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  memoryUsage.unshift({
    id,
    intent: entry.intent,
    model: entry.model,
    mode: entry.mode,
    tokens: entry.tokens,
    createdAt: new Date().toISOString(),
  });
  if (memoryUsage.length > 50) memoryUsage.length = 50;

  try {
    await prisma.$executeRaw`
      INSERT INTO "AiUsageLog" ("id", "userId", "quoteId", "intent", "model", "mode", "tokens", "createdAt")
      VALUES (${id}, ${entry.userId || null}, ${entry.quoteId || null}, ${entry.intent}, ${entry.model}, ${entry.mode}, ${entry.tokens}, NOW())
    `;
  } catch {
    // Graceful fallback before migration
  }
}

export async function getAiUsageSummary(): Promise<AiUsageSummary> {
  try {
    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        intent: string;
        model: string;
        mode: string;
        tokens: number;
        createdAt: Date;
      }>
    >`
      SELECT "id", "intent", "model", "mode", "tokens", "createdAt"
      FROM "AiUsageLog"
      ORDER BY "createdAt" DESC
      LIMIT 50
    `;
    const totalRequests = rows.length;
    const openaiRequests = rows.filter((r) => r.mode === 'openai').length;
    const fallbackRequests = totalRequests - openaiRequests;
    const totalTokens = rows.reduce((acc, r) => acc + (Number(r.tokens) || 0), 0);
    return {
      totalRequests,
      openaiRequests,
      fallbackRequests,
      totalTokens,
      recent: rows.slice(0, 15).map((r) => ({
        id: r.id,
        intent: r.intent,
        model: r.model,
        mode: r.mode,
        tokens: Number(r.tokens) || 0,
        createdAt: new Date(r.createdAt).toISOString(),
      })),
    };
  } catch {
    const totalRequests = memoryUsage.length;
    const openaiRequests = memoryUsage.filter((r) => r.mode === 'openai').length;
    return {
      totalRequests,
      openaiRequests,
      fallbackRequests: totalRequests - openaiRequests,
      totalTokens: memoryUsage.reduce((acc, r) => acc + r.tokens, 0),
      recent: memoryUsage.slice(0, 15),
    };
  }
}
