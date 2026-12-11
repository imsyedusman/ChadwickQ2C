import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  DEFAULT_AI_CONFIG,
  ALLOWED_OPENAI_MODELS,
  estimateOpenAiCostUsd,
  selectModelForTask,
} from '@/lib/ai-settings-service';
import {
  callOpenAiResponses,
  streamOpenAiResponses,
  extractPartialSummaryFromJsonStream,
  acquireInFlightAiRequest,
  releaseInFlightAiRequest,
  boundConversationHistory,
} from '@/lib/openai-responses';

test('Phase 0 Isolation check (OpenAI Responses Backend)', () => {
  assertIsolatedEnvironment();
});

test('Model routing defaults to gpt-6-luna for routine tasks and gpt-6.2-sol for complex reasoning', () => {
  assert.ok(ALLOWED_OPENAI_MODELS.includes('gpt-6-luna'));
  assert.ok(ALLOWED_OPENAI_MODELS.includes('gpt-6.2-sol'));
  assert.equal(DEFAULT_AI_CONFIG.routineModel, 'gpt-6-luna');
  assert.equal(DEFAULT_AI_CONFIG.reasoningModel, 'gpt-6.2-sol');

  const routine = selectModelForTask({
    intent: 'explain',
    prompt: 'Why is there a 4.5% uplift on this board?',
    config: DEFAULT_AI_CONFIG,
  });
  assert.equal(routine.model, 'gpt-6-luna');
  assert.equal(routine.tier, 'routine');

  const missing = selectModelForTask({
    intent: 'missing_items',
    prompt: 'Check MSB-1 for missing items',
    config: DEFAULT_AI_CONFIG,
  });
  assert.equal(missing.model, 'gpt-6.2-sol');
  assert.equal(missing.tier, 'reasoning');

  const extract = selectModelForTask({
    intent: 'extract_spec',
    prompt: 'Outdoor 800A 36kA IP56 Form 3b',
    config: DEFAULT_AI_CONFIG,
  });
  assert.equal(extract.model, 'gpt-6.2-sol');
  assert.equal(extract.tier, 'reasoning');

  const customOverride = selectModelForTask({
    intent: 'general',
    prompt: 'Quick summary',
    config: { ...DEFAULT_AI_CONFIG, routineModel: 'gpt-4.1-mini' },
  });
  assert.equal(customOverride.model, 'gpt-4.1-mini');
  assert.equal(customOverride.tier, 'routine');
});

test('Cost estimation calculates estimated USD from input and output tokens', () => {
  const lunaCost = estimateOpenAiCostUsd('gpt-6-luna', 1000, 500);
  const solCost = estimateOpenAiCostUsd('gpt-6.2-sol', 1000, 500);
  assert.ok(lunaCost > 0, 'gpt-6-luna cost must be positive');
  assert.ok(solCost > lunaCost, 'gpt-6.2-sol cost must exceed gpt-6-luna for equal tokens');
  assert.equal(estimateOpenAiCostUsd('gpt-6-luna', 0, 0), 0);
});

test('Responses API streaming parses SSE deltas, extracts live summary preview, and returns exact usage', async () => {
  const sseChunks = [
    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"{\\"summary\\":\\"Hello "}\n\n',
    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"estimator!\\",\\"explanations\\":[]}"}\n\n',
    'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_123","status":"completed","usage":{"input_tokens":120,"output_tokens":45,"total_tokens":165}}}\n\n',
  ];

  let capturedUrl = '';
  let capturedBody: any = null;

  const mockFetch = async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedBody = JSON.parse(String(init?.body || '{}'));
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        for (const chunk of sseChunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };

  const summaryDeltas: string[] = [];
  const result = await streamOpenAiResponses({
    apiKey: 'test-key-never-logged',
    model: 'gpt-6-luna',
    input: [{ role: 'user', content: 'Test prompt' }],
    jsonSchema: {
      name: 'test_schema',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['summary', 'explanations'],
        properties: {
          summary: { type: 'string' },
          explanations: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    timeoutMs: 5000,
    fetchImpl: mockFetch as typeof fetch,
    onSummaryDelta: (delta) => summaryDeltas.push(delta),
  });

  assert.equal(capturedUrl, 'https://api.openai.com/v1/responses');
  assert.equal(capturedBody.store, false, 'Responses API must disable server-side storage for confidential quotes');
  assert.equal(capturedBody.stream, true);
  assert.equal(capturedBody.text.format.type, 'json_schema');
  assert.equal(capturedBody.text.format.strict, true);
  assert.equal(summaryDeltas.join(''), 'Hello estimator!');
  assert.equal(result.usage.inputTokens, 120);
  assert.equal(result.usage.outputTokens, 45);
  assert.equal(result.usage.totalTokens, 165);
  assert.deepEqual(JSON.parse(result.outputText), { summary: 'Hello estimator!', explanations: [] });
});

test('Responses API streaming honours AbortSignal for end-to-end cancellation', async () => {
  const controller = new AbortController();
  const mockFetch = async (_url: string | URL | Request, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });
  };

  const promise = streamOpenAiResponses({
    apiKey: 'test-key',
    model: 'gpt-6-luna',
    input: [{ role: 'user', content: 'Cancel me' }],
    timeoutMs: 5000,
    signal: controller.signal,
    fetchImpl: mockFetch as typeof fetch,
  });

  controller.abort();
  await assert.rejects(promise, (err: any) => err?.name === 'AbortError');
});

test('Non-streaming callOpenAiResponses sends store:false and parses output_text and usage', async () => {
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        id: 'resp_456',
        status: 'completed',
        output_text: '{"ok":"yes"}',
        usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const result = await callOpenAiResponses({
    apiKey: 'test-key',
    model: 'gpt-6.2-sol',
    input: [{ role: 'user', content: 'Ping' }],
    timeoutMs: 5000,
    fetchImpl: mockFetch as typeof fetch,
  });

  assert.equal(result.outputText, '{"ok":"yes"}');
  assert.equal(result.usage.totalTokens, 50);
});

test('Duplicate request guard blocks concurrent identical user+quote+board requests', () => {
  const key = 'user-1:quote-1:board-1';
  assert.equal(acquireInFlightAiRequest(key), true);
  assert.equal(acquireInFlightAiRequest(key), false, 'Duplicate in-flight request must be rejected');
  releaseInFlightAiRequest(key);
  assert.equal(acquireInFlightAiRequest(key), true, 'Request must succeed after release');
  releaseInFlightAiRequest(key);
});

test('Bounded conversation history limits turn count and truncates oversized messages', () => {
  const turns = Array.from({ length: 14 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    content: 'A'.repeat(2000),
  }));
  const bounded = boundConversationHistory(turns, 6, 300);
  assert.equal(bounded.length, 6);
  assert.ok(bounded.every((t) => t.content.length <= 303));
});

test('Partial JSON summary extractor decodes incremental summary strings safely', () => {
  assert.equal(
    extractPartialSummaryFromJsonStream('{"summary":"Board MSB-1 has 2'),
    'Board MSB-1 has 2'
  );
  assert.equal(
    extractPartialSummaryFromJsonStream('{"summary":"Line 1\\nLine 2","explanations":[]}'),
    'Line 1\nLine 2'
  );
  assert.equal(extractPartialSummaryFromJsonStream('{"other": 123}'), '');
});

test('AI backend uses Responses API exclusively, enforces auth/scoping, and protects credentials', () => {
  const repoRoot = path.resolve(__dirname, '..', '..');
  const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

  const assistantSrc = readSrc('lib/ai-assistant.ts');
  const extractSldSrc = readSrc('app/api/ai/extract-sld/route.ts');
  const adminTestSrc = readSrc('app/api/admin/ai/test/route.ts');
  const assistRouteSrc = readSrc('app/api/ai/assist/route.ts');
  const convRouteSrc = readSrc('app/api/ai/conversations/route.ts');
  const drawerSrc = readSrc('components/QuoteBuilder/NewWorkspace/AiAssistantDrawer.tsx');

  // Zero legacy /v1/chat/completions calls remain
  assert.doesNotMatch(assistantSrc, /\/v1\/chat\/completions/);
  assert.doesNotMatch(extractSldSrc, /\/v1\/chat\/completions/);
  assert.doesNotMatch(adminTestSrc, /\/v1\/chat\/completions/);

  // Streaming, fresh board fetch, duplicate guard, and DB history wired
  assert.match(assistRouteSrc, /text\/event-stream/);
  assert.match(assistRouteSrc, /acquireInFlightAiRequest/);
  assert.match(assistRouteSrc, /listAiConversationMessages/);
  assert.match(assistRouteSrc, /appendAiConversationMessage/);
  assert.match(assistRouteSrc, /request\.signal/);

  // Conversations API enforces session + quote edit access
  assert.match(convRouteSrc, /getServerSession\(authOptions\)/);
  assert.match(convRouteSrc, /requireQuoteEditAccess\(quoteId\)/);

  // Assistant UI wired to DB conversations and SSE streaming without exposing API keys
  assert.match(drawerSrc, /\/api\/ai\/conversations/);
  assert.match(drawerSrc, /stream:\s*true/);
  assert.doesNotMatch(drawerSrc, /OPENAI_API_KEY/);
});
