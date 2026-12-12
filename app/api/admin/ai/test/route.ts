import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAiConfig, isOpenAiKeyConfigured } from '@/lib/ai-settings-service';
import { callOpenAiResponses } from '@/lib/openai-responses';

export async function POST() {
  const authError = await requireAdmin();
  if (authError) return authError;

  if (!isOpenAiKeyConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        message: 'OPENAI_API_KEY is not set in server environment variables.',
      },
      { status: 200 }
    );
  }

  const config = await getAiConfig();
  const apiKey = process.env.OPENAI_API_KEY!.trim();
  const modelsToTest = Array.from(new Set([config.routineModel, config.reasoningModel]));
  const checks: Array<{
    model: string;
    ok: boolean;
    latencyMs: number;
    totalTokens: number;
    error?: string;
  }> = [];

  for (const model of modelsToTest) {
    const started = Date.now();
    try {
      const result = await callOpenAiResponses({
        apiKey,
        model,
        maxOutputTokens: 32,
        timeoutMs: 15000,
        input: [{ role: 'user', content: 'Respond with OK.' }],
      });
      checks.push({
        model,
        ok: true,
        latencyMs: result.latencyMs,
        totalTokens: result.usage.totalTokens,
      });
    } catch (err: unknown) {
      checks.push({
        model,
        ok: false,
        latencyMs: Date.now() - started,
        totalTokens: 0,
        error: (err as Error)?.message || 'Connection failed',
      });
    }
  }

  const allOk = checks.every((c) => c.ok);
  const summaryParts = checks.map((c) =>
    c.ok ? `${c.model} (${c.latencyMs}ms, ${c.totalTokens} tok)` : `${c.model} FAILED`
  );

  return NextResponse.json({
    ok: allOk,
    configured: true,
    api: 'responses',
    checks,
    message: allOk
      ? `Connected via OpenAI Responses API: ${summaryParts.join(' · ')}.`
      : `OpenAI Responses API check had errors: ${summaryParts.join(' · ')}.`,
  });
}
