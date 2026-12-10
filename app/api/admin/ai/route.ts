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

  if (body.model !== undefined && !isValidOpenAiModel(body.model)) {
    return NextResponse.json(
      { error: `Invalid model. Allowed: ${ALLOWED_OPENAI_MODELS.join(', ')}` },
      { status: 400 }
    );
  }

  const updated = await updateAiConfig({
    enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
    model: isValidOpenAiModel(body.model) ? body.model : undefined,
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
  });

  return NextResponse.json({
    config: updated,
    hasApiKey: isOpenAiKeyConfigured(),
  });
}
