import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import {
  ALLOWED_OPENAI_MODELS,
  getAiConfig,
  getAiUsageSummary,
  isOpenAiKeyConfigured,
  isValidOpenAiModel,
  updateAiConfig,
} from '@/lib/ai-settings-service';

export async function GET() {
  const authError = await requireAdmin();
  if (authError) return authError;

  const [config, usage] = await Promise.all([getAiConfig(), getAiUsageSummary()]);
  return NextResponse.json({
    config,
    usage,
    allowedModels: ALLOWED_OPENAI_MODELS,
    hasApiKey: isOpenAiKeyConfigured(),
    keySource: 'environment_variable',
  });
}

export async function PATCH(request: Request) {
  const authError = await requireAdmin();
  if (authError) return authError;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  for (const field of ['model', 'routineModel', 'reasoningModel'] as const) {
    if (body[field] !== undefined && !isValidOpenAiModel(body[field])) {
      return NextResponse.json(
        { error: `Invalid ${field}. Allowed: ${ALLOWED_OPENAI_MODELS.join(', ')}` },
        { status: 400 }
      );
    }
  }

  const updated = await updateAiConfig({
    enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
    model: isValidOpenAiModel(body.model) ? body.model : undefined,
    routineModel: isValidOpenAiModel(body.routineModel) ? body.routineModel : undefined,
    reasoningModel: isValidOpenAiModel(body.reasoningModel) ? body.reasoningModel : undefined,
    enableExplanations:
      typeof body.enableExplanations === 'boolean' ? body.enableExplanations : undefined,
    enableMissingItems:
      typeof body.enableMissingItems === 'boolean' ? body.enableMissingItems : undefined,
    enableSldExtraction:
      typeof body.enableSldExtraction === 'boolean' ? body.enableSldExtraction : undefined,
    enablePreselectionAutofill:
      typeof body.enablePreselectionAutofill === 'boolean'
        ? body.enablePreselectionAutofill
        : undefined,
    dailyRequestLimitPerUser:
      typeof body.dailyRequestLimitPerUser === 'number' ? body.dailyRequestLimitPerUser : undefined,
    dailyTokenLimitPerUser:
      typeof body.dailyTokenLimitPerUser === 'number' ? body.dailyTokenLimitPerUser : undefined,
    maxHistoryTurns:
      typeof body.maxHistoryTurns === 'number' ? body.maxHistoryTurns : undefined,
    requestTimeoutMs:
      typeof body.requestTimeoutMs === 'number' ? body.requestTimeoutMs : undefined,
  });

  return NextResponse.json({
    config: updated,
    hasApiKey: isOpenAiKeyConfigured(),
  });
}
