import prisma from './prisma';

if (typeof window !== 'undefined') {
  throw new Error('lib/ai-settings-service.ts is server-only and cannot be imported in client components.');
}

export const ALLOWED_OPENAI_MODELS = [
  'gpt-6-luna',
  'gpt-6.2-sol',
  'gpt-5.4-mini',
  'gpt-5.4',
  'gpt-4.1-mini',
  'gpt-4.1',
  'gpt-4o-mini',
  'gpt-4o',
] as const;

export type AllowedOpenAiModel = (typeof ALLOWED_OPENAI_MODELS)[number];
export type AiRoutingTier = 'routine' | 'reasoning';

export interface AiFeatureConfig {
  enabled: boolean;
  /** Legacy alias kept in sync with routineModel for backward compatibility */
  model: AllowedOpenAiModel;
  routineModel: AllowedOpenAiModel;
  reasoningModel: AllowedOpenAiModel;
  enableExplanations: boolean;
  enableMissingItems: boolean;
  enableSldExtraction: boolean;
  enablePreselectionAutofill: boolean;
  dailyRequestLimitPerUser: number;
  dailyTokenLimitPerUser: number;
  maxHistoryTurns: number;
  requestTimeoutMs: number;
}

export interface AiUsageLogEntry {
  id: string;
  intent: string;
  model: string;
  mode: string;
  inputTokens: number;
  outputTokens: number;
  tokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  status: string;
  createdAt: string;
}

export interface AiUsageSummary {
  totalRequests: number;
  openaiRequests: number;
  fallbackRequests: number;
  totalTokens: number;
  totalEstimatedCostUsd: number;
  avgLatencyMs: number;
  recent: AiUsageLogEntry[];
}

export interface AiQuotaCheckResult {
  allowed: boolean;
  usedRequests: number;
  usedTokens: number;
  remainingRequests: number;
  remainingTokens: number;
  reason?: string;
}

const DEFAULT_ROUTINE_MODEL: AllowedOpenAiModel = ALLOWED_OPENAI_MODELS.includes(
  process.env.OPENAI_ROUTINE_MODEL as AllowedOpenAiModel
)
  ? (process.env.OPENAI_ROUTINE_MODEL as AllowedOpenAiModel)
  : ALLOWED_OPENAI_MODELS.includes(process.env.OPENAI_MODEL as AllowedOpenAiModel)
  ? (process.env.OPENAI_MODEL as AllowedOpenAiModel)
  : 'gpt-6-luna';

const DEFAULT_REASONING_MODEL: AllowedOpenAiModel = ALLOWED_OPENAI_MODELS.includes(
  process.env.OPENAI_REASONING_MODEL as AllowedOpenAiModel
)
  ? (process.env.OPENAI_REASONING_MODEL as AllowedOpenAiModel)
  : 'gpt-6.2-sol';

export const DEFAULT_AI_CONFIG: AiFeatureConfig = {
  enabled: true,
  model: DEFAULT_ROUTINE_MODEL,
  routineModel: DEFAULT_ROUTINE_MODEL,
  reasoningModel: DEFAULT_REASONING_MODEL,
  enableExplanations: true,
  enableMissingItems: true,
  enableSldExtraction: true,
  enablePreselectionAutofill: true,
  dailyRequestLimitPerUser: 60,
  dailyTokenLimitPerUser: 150000,
  maxHistoryTurns: 8,
  requestTimeoutMs: 30000,
};

// Estimated USD per 1M tokens (input / output) for telemetry budgeting
const MODEL_PRICING_PER_MILLION: Record<AllowedOpenAiModel, { input: number; output: number }> = {
  'gpt-6-luna': { input: 0.25, output: 1.0 },
  'gpt-6.2-sol': { input: 2.5, output: 10.0 },
  'gpt-5.4-mini': { input: 0.3, output: 1.2 },
  'gpt-5.4': { input: 2.5, output: 10.0 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4.1': { input: 2.0, output: 8.0 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4o': { input: 2.5, output: 10.0 },
};

export function estimateOpenAiCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const safeIn = Math.max(0, Number(inputTokens) || 0);
  const safeOut = Math.max(0, Number(outputTokens) || 0);
  if (safeIn === 0 && safeOut === 0) return 0;

  const rates =
    MODEL_PRICING_PER_MILLION[model as AllowedOpenAiModel] ||
    MODEL_PRICING_PER_MILLION['gpt-6-luna'];

  const usd = (safeIn / 1_000_000) * rates.input + (safeOut / 1_000_000) * rates.output;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

const COMPLEX_PROMPT_PATTERN =
  /\b(SLD|single\s*line|schedule|extract|coordination|fault\s*level|discrimination|selectivity|compare|missing|audit|verify|compliance|certif|AS\/NZS|busbar\s*sizing|thermal|segregation|compatib|incompatib|arc[\s-]*flash)\b/i;

export function selectModelForTask(params: {
  intent: string;
  prompt: string;
  config: AiFeatureConfig;
  hasAttachment?: boolean;
}): { model: AllowedOpenAiModel; tier: AiRoutingTier } {
  const { intent, prompt, config, hasAttachment } = params;
  const isComplex =
    Boolean(hasAttachment) ||
    intent === 'missing_items' ||
    intent === 'extract_spec' ||
    intent === 'sld_extraction' ||
    intent === 'compatibility' ||
    prompt.trim().length > 400 ||
    COMPLEX_PROMPT_PATTERN.test(prompt);

  if (isComplex) {
    return {
      model: isValidOpenAiModel(config.reasoningModel)
        ? config.reasoningModel
        : DEFAULT_AI_CONFIG.reasoningModel,
      tier: 'reasoning',
    };
  }

  return {
    model: isValidOpenAiModel(config.routineModel)
      ? config.routineModel
      : isValidOpenAiModel(config.model)
      ? config.model
      : DEFAULT_AI_CONFIG.routineModel,
    tier: 'routine',
  };
}

// In-memory fallback store if AiSettings / AiUsageLog migration has not been applied yet
let memoryConfig: AiFeatureConfig = { ...DEFAULT_AI_CONFIG };
const memoryUsage: Array<AiUsageLogEntry & { userId?: string | null }> = [];

export function isOpenAiKeyConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 0);
}

export function isValidOpenAiModel(model: unknown): model is AllowedOpenAiModel {
  return typeof model === 'string' && (ALLOWED_OPENAI_MODELS as readonly string[]).includes(model);
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export async function getAiConfig(): Promise<AiFeatureConfig> {
  try {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT "enabled", "model", "routineModel", "reasoningModel",
             "enableExplanations", "enableMissingItems", "enableSldExtraction", "enablePreselectionAutofill",
             "dailyRequestLimitPerUser", "dailyTokenLimitPerUser", "maxHistoryTurns", "requestTimeoutMs"
      FROM "AiSettings"
      WHERE "id" = 'global'
      LIMIT 1
    `;
    if (rows[0]) {
      const r = rows[0];
      const routineModel = isValidOpenAiModel(r.routineModel)
        ? r.routineModel
        : isValidOpenAiModel(r.model)
        ? r.model
        : DEFAULT_AI_CONFIG.routineModel;
      const reasoningModel = isValidOpenAiModel(r.reasoningModel)
        ? r.reasoningModel
        : DEFAULT_AI_CONFIG.reasoningModel;
      return {
        enabled: Boolean(r.enabled),
        model: routineModel,
        routineModel,
        reasoningModel,
        enableExplanations: Boolean(r.enableExplanations),
        enableMissingItems: Boolean(r.enableMissingItems),
        enableSldExtraction: Boolean(r.enableSldExtraction),
        enablePreselectionAutofill: Boolean(r.enablePreselectionAutofill),
        dailyRequestLimitPerUser: clampInt(r.dailyRequestLimitPerUser, DEFAULT_AI_CONFIG.dailyRequestLimitPerUser, 1, 1000),
        dailyTokenLimitPerUser: clampInt(r.dailyTokenLimitPerUser, DEFAULT_AI_CONFIG.dailyTokenLimitPerUser, 1000, 5000000),
        maxHistoryTurns: clampInt(r.maxHistoryTurns, DEFAULT_AI_CONFIG.maxHistoryTurns, 2, 24),
        requestTimeoutMs: clampInt(r.requestTimeoutMs, DEFAULT_AI_CONFIG.requestTimeoutMs, 5000, 120000),
      };
    }
  } catch {
    // Graceful fallback if new columns aren't migrated yet — try legacy columns
    try {
      const legacyRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT "enabled", "model", "enableExplanations", "enableMissingItems", "enableSldExtraction", "enablePreselectionAutofill"
        FROM "AiSettings"
        WHERE "id" = 'global'
        LIMIT 1
      `;
      if (legacyRows[0]) {
        const r = legacyRows[0];
        const routineModel = isValidOpenAiModel(r.model) ? r.model : DEFAULT_AI_CONFIG.routineModel;
        return {
          ...DEFAULT_AI_CONFIG,
          enabled: Boolean(r.enabled),
          model: routineModel,
          routineModel,
          enableExplanations: Boolean(r.enableExplanations),
          enableMissingItems: Boolean(r.enableMissingItems),
          enableSldExtraction: Boolean(r.enableSldExtraction),
          enablePreselectionAutofill: Boolean(r.enablePreselectionAutofill),
        };
      }
    } catch {
      // Fall through to memory config
    }
  }
  return { ...memoryConfig };
}

export async function updateAiConfig(patch: Partial<AiFeatureConfig>): Promise<AiFeatureConfig> {
  const current = await getAiConfig();
  const nextRoutine = isValidOpenAiModel(patch.routineModel)
    ? patch.routineModel
    : isValidOpenAiModel(patch.model)
    ? patch.model
    : current.routineModel;
  const nextReasoning = isValidOpenAiModel(patch.reasoningModel)
    ? patch.reasoningModel
    : current.reasoningModel;

  const next: AiFeatureConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    model: nextRoutine,
    routineModel: nextRoutine,
    reasoningModel: nextReasoning,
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
    dailyRequestLimitPerUser:
      patch.dailyRequestLimitPerUser !== undefined
        ? clampInt(patch.dailyRequestLimitPerUser, current.dailyRequestLimitPerUser, 1, 1000)
        : current.dailyRequestLimitPerUser,
    dailyTokenLimitPerUser:
      patch.dailyTokenLimitPerUser !== undefined
        ? clampInt(patch.dailyTokenLimitPerUser, current.dailyTokenLimitPerUser, 1000, 5000000)
        : current.dailyTokenLimitPerUser,
    maxHistoryTurns:
      patch.maxHistoryTurns !== undefined
        ? clampInt(patch.maxHistoryTurns, current.maxHistoryTurns, 2, 24)
        : current.maxHistoryTurns,
    requestTimeoutMs:
      patch.requestTimeoutMs !== undefined
        ? clampInt(patch.requestTimeoutMs, current.requestTimeoutMs, 5000, 120000)
        : current.requestTimeoutMs,
  };

  memoryConfig = next;

  try {
    await prisma.$executeRaw`
      INSERT INTO "AiSettings" (
        "id", "enabled", "model", "routineModel", "reasoningModel",
        "enableExplanations", "enableMissingItems", "enableSldExtraction", "enablePreselectionAutofill",
        "dailyRequestLimitPerUser", "dailyTokenLimitPerUser", "maxHistoryTurns", "requestTimeoutMs", "updatedAt"
      )
      VALUES (
        'global', ${next.enabled}, ${next.model}, ${next.routineModel}, ${next.reasoningModel},
        ${next.enableExplanations}, ${next.enableMissingItems}, ${next.enableSldExtraction}, ${next.enablePreselectionAutofill},
        ${next.dailyRequestLimitPerUser}, ${next.dailyTokenLimitPerUser}, ${next.maxHistoryTurns}, ${next.requestTimeoutMs}, NOW()
      )
      ON CONFLICT ("id") DO UPDATE SET
        "enabled" = EXCLUDED."enabled",
        "model" = EXCLUDED."model",
        "routineModel" = EXCLUDED."routineModel",
        "reasoningModel" = EXCLUDED."reasoningModel",
        "enableExplanations" = EXCLUDED."enableExplanations",
        "enableMissingItems" = EXCLUDED."enableMissingItems",
        "enableSldExtraction" = EXCLUDED."enableSldExtraction",
        "enablePreselectionAutofill" = EXCLUDED."enablePreselectionAutofill",
        "dailyRequestLimitPerUser" = EXCLUDED."dailyRequestLimitPerUser",
        "dailyTokenLimitPerUser" = EXCLUDED."dailyTokenLimitPerUser",
        "maxHistoryTurns" = EXCLUDED."maxHistoryTurns",
        "requestTimeoutMs" = EXCLUDED."requestTimeoutMs",
        "updatedAt" = NOW()
    `;
  } catch {
    // Keep in-memory config when table/columns are not migrated yet
  }

  return next;
}

export async function checkUserAiQuota(
  userId: string | null | undefined,
  config: AiFeatureConfig
): Promise<AiQuotaCheckResult> {
  if (!userId) {
    return {
      allowed: true,
      usedRequests: 0,
      usedTokens: 0,
      remainingRequests: config.dailyRequestLimitPerUser,
      remainingTokens: config.dailyTokenLimitPerUser,
    };
  }

  let usedRequests = 0;
  let usedTokens = 0;

  try {
    const rows = await prisma.$queryRaw<Array<{ req_count: bigint | number; token_sum: bigint | number }>>`
      SELECT COUNT(*) AS req_count, COALESCE(SUM("tokens"), 0) AS token_sum
      FROM "AiUsageLog"
      WHERE "userId" = ${userId}
        AND "mode" = 'openai'
        AND "createdAt" >= NOW() - INTERVAL '24 hours'
    `;
    if (rows[0]) {
      usedRequests = Number(rows[0].req_count) || 0;
      usedTokens = Number(rows[0].token_sum) || 0;
    }
  } catch {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const recent = memoryUsage.filter(
      (u) => u.userId === userId && u.mode === 'openai' && new Date(u.createdAt).getTime() >= cutoff
    );
    usedRequests = recent.length;
    usedTokens = recent.reduce((acc, u) => acc + u.tokens, 0);
  }

  const remainingRequests = Math.max(0, config.dailyRequestLimitPerUser - usedRequests);
  const remainingTokens = Math.max(0, config.dailyTokenLimitPerUser - usedTokens);

  if (usedRequests >= config.dailyRequestLimitPerUser) {
    return {
      allowed: false,
      usedRequests,
      usedTokens,
      remainingRequests: 0,
      remainingTokens,
      reason: `Daily AI request limit reached (${config.dailyRequestLimitPerUser}/24h). Contact an administrator to adjust limits.`,
    };
  }

  if (usedTokens >= config.dailyTokenLimitPerUser) {
    return {
      allowed: false,
      usedRequests,
      usedTokens,
      remainingRequests,
      remainingTokens: 0,
      reason: `Daily AI token limit reached (${config.dailyTokenLimitPerUser.toLocaleString()} tokens/24h).`,
    };
  }

  return {
    allowed: true,
    usedRequests,
    usedTokens,
    remainingRequests,
    remainingTokens,
  };
}

export async function recordAiUsage(entry: {
  userId?: string | null;
  quoteId?: string | null;
  boardId?: string | null;
  intent: string;
  model: string;
  mode: 'openai' | 'deterministic_fallback';
  tokens: number;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number;
  latencyMs?: number;
  status?: 'completed' | 'error' | 'cancelled' | 'fallback' | 'rate_limited';
}): Promise<void> {
  const id = `aiu-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const inputTokens = Math.max(0, Number(entry.inputTokens) || 0);
  const outputTokens = Math.max(0, Number(entry.outputTokens) || 0);
  const totalTokens = Math.max(0, Number(entry.tokens) || inputTokens + outputTokens);
  const estimatedCostUsd =
    entry.estimatedCostUsd !== undefined
      ? entry.estimatedCostUsd
      : entry.mode === 'openai'
      ? estimateOpenAiCostUsd(entry.model, inputTokens, outputTokens)
      : 0;
  const latencyMs = Math.max(0, Math.round(Number(entry.latencyMs) || 0));
  const status = entry.status || (entry.mode === 'openai' ? 'completed' : 'fallback');

  memoryUsage.unshift({
    id,
    userId: entry.userId || null,
    intent: entry.intent,
    model: entry.model,
    mode: entry.mode,
    inputTokens,
    outputTokens,
    tokens: totalTokens,
    estimatedCostUsd,
    latencyMs,
    status,
    createdAt: new Date().toISOString(),
  });
  if (memoryUsage.length > 100) memoryUsage.length = 100;

  try {
    await prisma.$executeRaw`
      INSERT INTO "AiUsageLog" (
        "id", "userId", "quoteId", "boardId", "intent", "model", "mode",
        "inputTokens", "outputTokens", "tokens", "estimatedCostUsd", "latencyMs", "status", "createdAt"
      )
      VALUES (
        ${id}, ${entry.userId || null}, ${entry.quoteId || null}, ${entry.boardId || null},
        ${entry.intent}, ${entry.model}, ${entry.mode},
        ${inputTokens}, ${outputTokens}, ${totalTokens}, ${estimatedCostUsd}, ${latencyMs}, ${status}, NOW()
      )
    `;
  } catch {
    // Fallback to legacy column set before migration
    try {
      await prisma.$executeRaw`
        INSERT INTO "AiUsageLog" ("id", "userId", "quoteId", "intent", "model", "mode", "tokens", "createdAt")
        VALUES (${id}, ${entry.userId || null}, ${entry.quoteId || null}, ${entry.intent}, ${entry.model}, ${entry.mode}, ${totalTokens}, NOW())
      `;
    } catch {
      // Ignore before migration
    }
  }
}

export async function getAiUsageSummary(): Promise<AiUsageSummary> {
  try {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT "id", "intent", "model", "mode", "inputTokens", "outputTokens", "tokens",
             "estimatedCostUsd", "latencyMs", "status", "createdAt"
      FROM "AiUsageLog"
      ORDER BY "createdAt" DESC
      LIMIT 100
    `;
    const mapped: AiUsageLogEntry[] = rows.map((r) => ({
      id: String(r.id),
      intent: String(r.intent),
      model: String(r.model),
      mode: String(r.mode),
      inputTokens: Number(r.inputTokens) || 0,
      outputTokens: Number(r.outputTokens) || 0,
      tokens: Number(r.tokens) || 0,
      estimatedCostUsd: Number(r.estimatedCostUsd) || 0,
      latencyMs: Number(r.latencyMs) || 0,
      status: String(r.status || 'completed'),
      createdAt: new Date(r.createdAt as string | Date).toISOString(),
    }));
    const totalRequests = mapped.length;
    const openaiRequests = mapped.filter((r) => r.mode === 'openai').length;
    const totalTokens = mapped.reduce((acc, r) => acc + r.tokens, 0);
    const totalEstimatedCostUsd =
      Math.round(mapped.reduce((acc, r) => acc + r.estimatedCostUsd, 0) * 1_000_000) / 1_000_000;
    const latencies = mapped.filter((r) => r.latencyMs > 0).map((r) => r.latencyMs);
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : 0;

    return {
      totalRequests,
      openaiRequests,
      fallbackRequests: totalRequests - openaiRequests,
      totalTokens,
      totalEstimatedCostUsd,
      avgLatencyMs,
      recent: mapped.slice(0, 20),
    };
  } catch {
    const totalRequests = memoryUsage.length;
    const openaiRequests = memoryUsage.filter((r) => r.mode === 'openai').length;
    const totalEstimatedCostUsd =
      Math.round(memoryUsage.reduce((acc, r) => acc + r.estimatedCostUsd, 0) * 1_000_000) /
      1_000_000;
    const latencies = memoryUsage.filter((r) => r.latencyMs > 0).map((r) => r.latencyMs);
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : 0;
    return {
      totalRequests,
      openaiRequests,
      fallbackRequests: totalRequests - openaiRequests,
      totalTokens: memoryUsage.reduce((acc, r) => acc + r.tokens, 0),
      totalEstimatedCostUsd,
      avgLatencyMs,
      recent: memoryUsage.slice(0, 20),
    };
  }
}
