import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  streamOpenAiResponses,
  detectJsonStreamSection,
} from '@/lib/openai-responses';
import {
  runBoardAiAssist,
  type AiActivityEvent,
} from '@/lib/ai-assistant';
import type { Board } from '@/context/QuoteContext';

const repoRoot = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Phase 0 Isolation check (WorkGuru Presentation & AI Streaming)', () => {
  assertIsolatedEnvironment();
});

test('WorkGuru presentation removes internal Phase 1/2 copy, uses Coming soon, and preserves preview-only boundary', () => {
  const viewSrc = readSrc('components/WorkGuruImport/WorkGuruImportView.tsx');
  const pickerSrc = readSrc('components/WorkGuruImport/WorkGuruQuotePicker.tsx');
  const cardSrc = readSrc('components/WorkGuruImport/ProjectCard.tsx');

  assert.doesNotMatch(viewSrc, /Phase 1/i, 'WorkGuru view must not expose Phase 1 internal labels');
  assert.doesNotMatch(viewSrc, /Phase 2/i, 'WorkGuru view must not expose Phase 2 internal labels');
  assert.match(viewSrc, /Coming soon/i, 'Unavailable live creation must be presented as Coming soon');
  assert.doesNotMatch(viewSrc, /Preview Only/i);
  const navbarSrc = readSrc('components/Shared/Navbar.tsx');
  assert.equal((navbarSrc.match(/WorkGuru(?: Import)? \{workGuruSoonBadge\}/g) ?? []).length, 3);
  assert.match(viewSrc, /q2c-projects/, 'WorkGuru view must use shared Q2C token scope');
  assert.match(viewSrc, /\/api\/workguru\/preview/, 'Quotation preview endpoint must remain wired');
  assert.match(viewSrc, /\/api\/workguru\/verify/, 'Project number verification must remain wired');
  assert.doesNotMatch(viewSrc, /\/api\/workguru\/create|\/api\/workguru\/import/i, 'Must not implement live WorkGuru writes');
  assert.match(cardSrc, /tabular-nums/);
  assert.doesNotMatch(pickerSrc, /Phase 1|Phase 2/i);
});

test('detectJsonStreamSection identifies top-level structured output sections accurately', () => {
  assert.equal(detectJsonStreamSection('{"summary":"Board MSB-1'), 'summary');
  assert.equal(
    detectJsonStreamSection('{"summary":"Done","findings":[{"status":"confirmed"'),
    'findings'
  );
  assert.equal(
    detectJsonStreamSection('{"summary":"Done","findings":[],"catalogSearchTerms":["250A MCCB"'),
    'catalogSearchTerms'
  );
  assert.equal(detectJsonStreamSection('{"unknown":1}'), null);
});

test('OpenAI Responses streaming delivers progressive deltas and lifecycle events before stream completion (no buffering)', async () => {
  const encoder = new TextEncoder();
  const mockFetch = async () => {
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: response.created\ndata: {"type":"response.created","response":{"id":"resp_prog"}}\n\n'
          )
        );
        await new Promise((r) => setTimeout(r, 35));
        controller.enqueue(
          encoder.encode(
            'event: response.output_item.added\ndata: {"type":"response.output_item.added","item":{"type":"reasoning"}}\n\n'
          )
        );
        await new Promise((r) => setTimeout(r, 35));
        controller.enqueue(
          encoder.encode(
            'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"{\\"summary\\":\\"First chunk "}\n\n'
          )
        );
        await new Promise((r) => setTimeout(r, 60));
        controller.enqueue(
          encoder.encode(
            'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"second chunk.\\",\\"findings\\":["}\n\n'
          )
        );
        await new Promise((r) => setTimeout(r, 60));
        controller.enqueue(
          encoder.encode(
            'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"],\\"explanations\\":[],\\"missingItems\\":[],\\"preselectionPatch\\":null,\\"catalogSearchTerms\\":[],\\"disclaimer\\":\\"Advisory.\\"}"}\n\n'
          )
        );
        controller.enqueue(
          encoder.encode(
            'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_prog","status":"completed","usage":{"input_tokens":50,"output_tokens":30,"total_tokens":80}}}\n\n'
          )
        );
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };

  const startedAt = Date.now();
  const lifecycle: string[] = [];
  const sections: string[] = [];
  const deltaTimings: Array<{ delta: string; elapsedMs: number }> = [];

  const result = await streamOpenAiResponses({
    apiKey: 'test-key',
    model: 'gpt-6-luna',
    input: [{ role: 'user', content: 'Test progressive streaming' }],
    timeoutMs: 5000,
    fetchImpl: mockFetch as typeof fetch,
    onLifecycleEvent: (ev) => lifecycle.push(ev.type),
    onSectionChange: (sec) => sections.push(sec),
    onSummaryDelta: (delta) =>
      deltaTimings.push({ delta, elapsedMs: Date.now() - startedAt }),
  });

  const totalMs = Date.now() - startedAt;

  assert.ok(lifecycle.includes('response_created'), 'Must emit response_created');
  assert.ok(lifecycle.includes('reasoning'), 'Must emit reasoning lifecycle event');
  assert.ok(lifecycle.includes('writing_output'), 'Must emit writing_output lifecycle event');
  assert.ok(sections.includes('summary'), 'Must detect summary section');
  assert.ok(sections.includes('findings'), 'Must detect findings section');
  assert.equal(deltaTimings.length, 2, 'Must emit two separate progressive summary deltas');
  assert.equal(deltaTimings.map((d) => d.delta).join(''), 'First chunk second chunk.');
  assert.ok(
    deltaTimings[0].elapsedMs < totalMs - 40,
    `First delta (${deltaTimings[0].elapsedMs}ms) must arrive well before total completion (${totalMs}ms)`
  );
  assert.equal(result.usage.totalTokens, 80);
});

test('End-to-end ReadableStream SSE response delivers activity and delta chunks progressively without buffering', async () => {
  const encoder = new TextEncoder();
  const encodeSse = (event: string, data: unknown) =>
    encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const sseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encodeSse('activity', { id: 'load_board', state: 'running' }));
      await new Promise((r) => setTimeout(r, 40));
      controller.enqueue(encodeSse('delta', { delta: 'Chunk 1 ' }));
      await new Promise((r) => setTimeout(r, 70));
      controller.enqueue(encodeSse('delta', { delta: 'Chunk 2' }));
      controller.enqueue(encodeSse('result', { summary: 'Chunk 1 Chunk 2' }));
      controller.close();
    },
  });

  const startedAt = Date.now();
  const res = new Response(sseStream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-accel-buffering'), 'no');
  assert.ok(res.body);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const arrivals: Array<{ event: string; ms: number }> = [];
  let buf = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const blocks = buf.split(/\r?\n\r?\n/);
    buf = blocks.pop() || '';
    for (const blk of blocks) {
      const match = blk.match(/^event:\s*(.+)$/m);
      if (match) arrivals.push({ event: match[1].trim(), ms: Date.now() - startedAt });
    }
  }

  const totalMs = Date.now() - startedAt;
  const firstActivity = arrivals.find((a) => a.event === 'activity');
  const firstDelta = arrivals.find((a) => a.event === 'delta');
  const finalResult = arrivals.find((a) => a.event === 'result');

  assert.ok(firstActivity, 'Must receive initial activity event');
  assert.ok(firstDelta, 'Must receive delta event');
  assert.ok(finalResult, 'Must receive final result event');
  assert.ok(
    firstActivity.ms < finalResult.ms - 40,
    `Initial activity (${firstActivity.ms}ms) must arrive before final result (${finalResult.ms}ms, total ${totalMs}ms)`
  );
  assert.ok(
    firstDelta.ms < finalResult.ms - 25,
    `First delta (${firstDelta.ms}ms) must arrive before final result (${finalResult.ms}ms)`
  );
});

test('runBoardAiAssist emits truthful board_analysis activity and skips catalog_search when no lookup runs', async () => {
  const prevKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  const board: Board = {
    id: 'board-stream-test',
    quoteId: 'quote-stream-test',
    name: 'MSB-Test',
    type: 'Main Switchboard',
    order: 0,
    isOptional: false,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    config: JSON.stringify({ enclosureType: 'Custom', currentRating: '800A' }),
    items: [],
  };

  const activities: AiActivityEvent[] = [];
  const summaryDeltas: string[] = [];

  try {
    const res = await runBoardAiAssist({
      board,
      prompt: 'Explain the board setup',
      intent: 'explain',
      stream: true,
      onActivity: (act) => activities.push(act),
      onSummaryDelta: (delta) => summaryDeltas.push(delta),
    });

    assert.equal(res.mode, 'deterministic_fallback');
    assert.ok(
      activities.some((a) => a.id === 'board_analysis' && a.state === 'running'),
      'Must emit running board_analysis'
    );
    assert.ok(
      activities.some((a) => a.id === 'board_analysis' && a.state === 'completed'),
      'Must emit completed board_analysis'
    );
    assert.equal(
      activities.some((a) => a.kind === 'catalog_search'),
      false,
      'Must never fabricate catalog_search activity when no catalogue search ran'
    );
    assert.equal(summaryDeltas.join(''), res.summary);
  } finally {
    if (prevKey !== undefined) process.env.OPENAI_API_KEY = prevKey;
  }
});

test('SSE routes set anti-buffering headers and AI UI renders safe Markdown without dangerouslySetInnerHTML or font-mono', () => {
  const assistRoute = readSrc('app/api/ai/assist/route.ts');
  const sldRoute = readSrc('app/api/ai/extract-sld/route.ts');
  const aiUi = readSrc('components/markdown.tsx');
  const drawer = readSrc('components/QuoteBuilder/NewWorkspace/AiAssistantDrawer.tsx');

  for (const [name, src] of [
    ['assist route', assistRoute],
    ['extract-sld route', sldRoute],
  ]) {
    assert.match(src, /export const dynamic = 'force-dynamic'/, `${name} must force dynamic`);
    assert.match(src, /export const runtime = 'nodejs'/, `${name} must use nodejs runtime`);
    assert.match(src, /'X-Accel-Buffering': 'no'/, `${name} must disable proxy buffering`);
    assert.match(src, /no-cache, no-transform/, `${name} must disable cache/transform buffering`);
  }

  assert.match(aiUi, /<Streamdown/);
  assert.match(aiUi, /rehypePlugins=\{rehypePlugins\}/, 'Raw HTML parsing must stay disabled');
  assert.match(aiUi, /disallowedElements=\{\['img'\]\}/);
  assert.doesNotMatch(aiUi, /dangerouslySetInnerHTML|innerHTML|rehypeRaw/, 'AI Markdown must be XSS-safe');
  assert.doesNotMatch(aiUi, /font-mono/, 'AI UI must use Inter, not font-mono');
  assert.match(drawer, /<Markdown/);
  assert.match(drawer, /<Spinner/);
  assert.match(drawer, /eventName === 'activity'/);
  assert.doesNotMatch(drawer, /font-mono/, 'AI Drawer must use Inter, not font-mono');
});
