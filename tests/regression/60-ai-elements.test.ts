import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  activityDetail,
  activityTitle,
  buildSuggestions,
  createSseParser,
  friendlyAssistantError,
  retryPromptFor,
} from '../../lib/ai-presentation';

const root = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('activity wording never exposes model names, API names, tokens or timings', () => {
  const running = activityTitle({
    id: 'model_streaming',
    kind: 'model_streaming',
    state: 'running',
    label: 'Consulting gpt-6.2-sol',
  });
  const done = activityTitle({
    id: 'model_streaming',
    kind: 'model_streaming',
    state: 'completed',
    label: 'gpt-6.2-sol · Responses API',
  });
  assert.equal(running, 'Preparing response');
  assert.equal(done, 'Prepared response');
  assert.equal(
    activityDetail({
      id: 'model_streaming',
      kind: 'model_streaming',
      state: 'completed',
      label: 'x',
      detail: '900 tokens (800 in / 100 out) · 1200ms',
    }),
    undefined
  );
  assert.equal(
    activityDetail({
      id: 'sld',
      kind: 'attachment_extract',
      state: 'completed',
      label: 'Extracted a.pdf',
      detail: '2 boards · 14 devices · 5321 tokens',
    }),
    '2 boards · 14 devices'
  );
});

test('activity wording follows the real server phase and state', () => {
  const step = (label: string) =>
    activityTitle({ id: 'model_streaming', kind: 'model_streaming', state: 'running', label });
  assert.equal(step('Reasoning (gpt-x)'), 'Analysing requirements');
  assert.equal(step('Streaming response (gpt-x)'), 'Writing response');
  assert.equal(step('Structuring findings (gpt-x)'), 'Structuring findings');
  assert.equal(
    activityTitle({ id: 'model_streaming', kind: 'model_streaming', state: 'error', label: 'Fallback' }),
    'AI response unavailable'
  );
  assert.equal(
    activityTitle({ id: 'catalog_search', kind: 'catalog_search', state: 'running', label: 'x' }),
    'Searching catalogue'
  );
});

test('provider errors are replaced with plain wording, application errors are kept', () => {
  assert.doesNotMatch(
    friendlyAssistantError('OpenAI Responses API HTTP 500: {"error":"boom"}'),
    /OpenAI|Responses|HTTP|boom/
  );
  assert.equal(friendlyAssistantError('Board not found'), 'Board not found');
});

test('SSE parser delivers events progressively across split network chunks', () => {
  const seen: Array<[string, unknown]> = [];
  const parser = createSseParser((event, data) => seen.push([event, data]));
  parser.push('event: delta\ndata: {"delta":"He');
  assert.equal(seen.length, 0);
  parser.push('l"}\n\nevent: delta\r\ndata: {"delta":"lo"}\r\n\r\n');
  assert.deepEqual(seen, [
    ['delta', { delta: 'Hel' }],
    ['delta', { delta: 'lo' }],
  ]);
  parser.push('event: result\ndata: {"ok":true}');
  parser.flush();
  assert.deepEqual(seen.at(-1), ['result', { ok: true }]);
});

test('retry is recovered for persisted prompt turns but not for attachment turns', () => {
  const turns = [
    { role: 'user' as const, text: 'Break down the cost' },
    { role: 'assistant' as const },
    { role: 'user' as const, text: 'Extract', attachmentName: 'a.pdf' },
    { role: 'assistant' as const },
  ];
  assert.equal(retryPromptFor(turns, 1), 'Break down the cost');
  assert.equal(retryPromptFor(turns, 3), undefined);
});

test('suggestions reflect the board and the last response', () => {
  const empty = buildSuggestions({ boardName: 'MSB', itemCount: 0, missingItemCount: 0 });
  const full = buildSuggestions({ boardName: 'MSB', itemCount: 12, missingItemCount: 0 });
  const gaps = buildSuggestions({ boardName: 'MSB', itemCount: 12, missingItemCount: 2 });
  assert.ok(!empty.some((s) => s.intent === 'cost_breakdown'));
  assert.ok(full.some((s) => s.intent === 'cost_breakdown'));
  assert.equal(gaps[0].intent, 'missing_items');
  assert.ok(full.every((s) => s.prompt.includes('MSB')));
});

test('the drawer is composed from official AI Elements parts, not the imitation', () => {
  assert.equal(fs.existsSync(path.join(root, 'components/ui/ai/index.tsx')), false);
  const drawer = readSrc('components/QuoteBuilder/NewWorkspace/AiAssistantDrawer.tsx');
  for (const part of [
    'message-scroller',
    'message',
    'bubble',
    'attachment',
    'trace',
    'spinner',
    'input-group',
    'item',
  ]) {
    assert.ok(drawer.includes(`@/components/ui/${part}'`), `drawer must use ${part}`);
  }
  assert.match(drawer, /<MessageScrollerProvider autoScroll/);
  assert.match(drawer, /<Markdown/);
  assert.doesNotMatch(drawer, /animate-pulse|StreamingPlaceholder/);
  assert.doesNotMatch(drawer, /Responses API|tokens|latencyMs|estimatedCostUsd|m\.model/);
  assert.doesNotMatch(drawer, /Connecting to estimating assistant/);
  assert.match(readSrc('components/markdown.tsx'), /from 'streamdown'/);
});

test('configured model names are stripped from extraction details whatever their naming', () => {
  assert.equal(
    activityDetail({
      id: 'sld_extract',
      kind: 'attachment_extract',
      state: 'running',
      label: 'Inspecting a.pdf',
      detail: 'Extracting switchboard requirements and devices with o4-mini...',
    }),
    'Extracting switchboard requirements and devices'
  );
});
