import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAiConfig, isOpenAiKeyConfigured } from '@/lib/ai-settings-service';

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
  const started = Date.now();

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENAI_API_KEY!.trim()}`,
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: 16,
        messages: [{ role: 'user', content: 'Respond with OK.' }],
      }),
    });

    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return NextResponse.json({
        ok: false,
        configured: true,
        model: config.model,
        latencyMs,
        message: `OpenAI API returned HTTP ${res.status}. Verify key permissions and model availability.`,
      });
    }

    return NextResponse.json({
      ok: true,
      configured: true,
      model: config.model,
      latencyMs,
      message: `Connected to OpenAI (${config.model}) in ${latencyMs}ms.`,
    });
  } catch {
    return NextResponse.json({
      ok: false,
      configured: true,
      model: config.model,
      latencyMs: Date.now() - started,
      message: 'Network error contacting OpenAI API from server.',
    });
  }
}
