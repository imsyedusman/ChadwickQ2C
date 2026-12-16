import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildBoardEngineeringContext, type QuoteCommercialContext } from '@/lib/ai-engineering-context';
import { resolveBlocks, responseText, responseView, type BlockData } from '@/lib/ai-blocks';
import { buildDeterministicFallback, runBoardAiAssist, type GroundedCatalogSuggestion } from '@/lib/ai-assistant';
import { buildSuggestions, intentFor } from '@/lib/ai-presentation';
import { DEFAULT_AI_CONFIG } from '@/lib/ai-settings-service';
import type { Board, Item } from '@/context/QuoteContext';

const root = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const quoteContext: QuoteCommercialContext = {
  quoteId: 'q1',
  boardCount: 1,
  optionalBoardCount: 0,
  settings: {
    labourRate: 100, consumablesPct: 0.03, overheadPct: 0.2, engineeringPct: 0.2,
    targetMarginPct: 0.18, gstPct: 0.1, roundingIncrement: 100, minMarginAlertPct: 0.05, copperPricePerKg: 18,
  },
};

const item = (over: Partial<Item>): Item => ({
  id: 'i1', boardId: 'b1', category: 'Switchboard', subcategory: 'Circuit Breakers > MCCB',
  name: 'LV431630', partNumber: 'LV431630', description: 'NSX250F 250A 3P 36kA MCCB',
  quantity: 2, unitPrice: 680, labourHours: 1.5, cost: 1360, notes: null, ...over,
});

const board = (config: Record<string, unknown>, items: Item[] = [item({})]): Board => ({
  id: 'b1', quoteId: 'q1', name: 'MSB-1', type: 'Main Switchboard', order: 0, description: null,
  internalNotes: null, useCustomDescription: false, hideAutoDescription: false, customDescription: null,
  config: JSON.stringify(config), items,
});

const fullConfig = {
  location: 'Indoor', enclosureType: 'Cubic', ipRating: 'IP42', form: '3b', faultRating: '36kA', currentRating: '800A',
};

const context = (b: Board, prompt = '') => buildBoardEngineeringContext({ board: b, quoteContext, prompt });

test('every finding has a unique id and a severity separate from its proof status', () => {
  const { findings } = context(board({ ...fullConfig, location: 'Outdoor' }, [item({ name: '1B-TIERS-400', partNumber: '1B-TIERS-400' })]));
  assert.equal(new Set(findings.map((f) => f.id)).size, findings.length);
  const problems = findings.filter((f) => /conflicts with|Incompatible/.test(f.title));
  assert.equal(problems.length, 2);
  assert.ok(problems.every((f) => f.status === 'confirmed' && f.severity === 'conflict'));
  assert.ok(!findings.some((f) => f.severity === 'pass' && /item conflicts/i.test(f.title)));
});

test('a pass is only reported for a check that ran and succeeded', () => {
  const clean = context(board(fullConfig)).findings.filter((f) => f.severity === 'pass').map((f) => f.id);
  assert.deepEqual(clean, ['pass:board-setup', 'pass:enclosure-items']);
  const unset = context(board({})).findings;
  assert.equal(unset.some((f) => f.severity === 'pass'), false);
});

const blockData = (over: Partial<BlockData> = {}): BlockData => {
  const ctx = context(board({ ...fullConfig, location: 'Outdoor' }));
  return {
    findings: ctx.findings,
    costSummary: ctx.costBreakdown.summary,
    costBreakdown: { groups: [{ key: 'switchgear', label: 'Switchgear', materialCost: 1360, labourHours: 3 }], topItems: [] },
    groundedCatalogSuggestions: [],
    citations: [],
    ...over,
  };
};

test('blocks are validated against application data: unknown types, ids, duplicates and empty blocks are dropped', () => {
  const data = blockData();
  const blocks = resolveBlocks(
    [
      { type: 'html', html: '<script>x</script>' },
      { type: 'metrics', value: 999 },
      { type: 'metrics' },
      { type: 'findings', findingIds: ['not-a-finding'] },
      { type: 'product_comparison' },
    ],
    data
  );
  assert.deepEqual(blocks.map((b) => b.type), ['findings', 'metrics']);
  assert.deepEqual(Object.keys(blocks[1]), ['type']);
  const found = blocks[0] as { findingIds: string[] };
  assert.ok(found.findingIds.length > 0);
  assert.ok(found.findingIds.every((id) => data.findings!.some((f) => f.id === id && f.severity === 'conflict')));
});

test('a short answer carries no blocks', () => {
  assert.deepEqual(resolveBlocks([], blockData({ findings: context(board(fullConfig)).findings })), []);
});

test('fallback blocks follow the request and summaries do not restate them', () => {
  const b = board(fullConfig);
  const cost = buildDeterministicFallback(b, 'Break down the cost', 'cost_breakdown', DEFAULT_AI_CONFIG, quoteContext);
  assert.deepEqual(cost.blocks?.map((x) => x.type), ['metrics', 'cost_breakdown', 'sources']);
  assert.doesNotMatch(cost.summary, /\$|%/);
  const review = buildDeterministicFallback(b, 'Review compatibility', 'compatibility', DEFAULT_AI_CONFIG, quoteContext);
  assert.ok(review.blocks?.some((x) => x.type === 'findings'));
  assert.ok(!review.blocks?.some((x) => x.type === 'metrics'));
  assert.ok(review.blocks && !/OPENAI|API_KEY/i.test(review.disclaimer));
});

test('stored replies without blocks never show a success state for a problem', () => {
  const view = responseView({
    findings: [
      { status: 'confirmed', title: 'Outdoor location conflicts with Cubic enclosure', detail: 'd', basis: 'q2c_rule' },
      { status: 'confirmed', title: 'Cubic modular pricing', detail: 'd', basis: 'pricing_calc' },
    ],
    missingItems: [],
    groundedCatalogSuggestions: [],
    citations: [],
  });
  assert.deepEqual(view.findings.map((f) => f.severity), ['conflict', 'info']);
  assert.equal(view.blocks[0].type, 'findings');
});

test('typed questions map to the intent they ask for', () => {
  assert.equal(intentFor('Recommend a 250A 3P 36kA MCCB'), 'general');
  assert.equal(intentFor('What is the total price of this board?'), 'cost_breakdown');
  assert.equal(intentFor('Anything missing or incompatible?'), 'compatibility');
  assert.equal(intentFor('800A, 36kA, IP56, Form 3b, outdoor'), 'extract_spec');
  assert.equal(intentFor('Change this board to IP56'), 'extract_spec');
  assert.equal(intentFor('Why is there a 250A breaker?'), 'general');
  assert.notEqual(intentFor('Update the summary to include labour'), 'extract_spec');
});

async function lookedUp(prompt: string, intent: Parameters<typeof runBoardAiAssist>[0]['intent']) {
  const calls: string[][] = [];
  const previous = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const result = await runBoardAiAssist({
      board: board(fullConfig), quoteContext, prompt, intent,
      catalogLookup: async (terms) => {
        calls.push(terms);
        return [{ id: 'c1', partNumber: 'LV431630', description: 'NSX250F', category: '', subcategory: '', unitPrice: 1, labourHours: 1, reason: '' } satisfies GroundedCatalogSuggestion];
      },
    });
    return { calls, result };
  } finally {
    if (previous !== undefined) process.env.OPENAI_API_KEY = previous;
  }
}

test('the catalogue is only searched for a product request that names a device', async () => {
  assert.equal((await lookedUp('Why does this 800A board have no uplift?', 'general')).calls.length, 0);
  assert.equal((await lookedUp('Break down the cost of the 250A MCCB', 'cost_breakdown')).calls.length, 0);
  assert.equal((await lookedUp('Recommend something 400A', 'general')).calls.length, 0);
  const asked = await lookedUp('Recommend a 250A 3P 36kA MCCB', 'general');
  assert.equal(asked.calls.length, 1);
  assert.equal(asked.result.groundedCatalogSuggestions[0].onBoardQuantity, 2);
  assert.ok(asked.result.blocks?.some((b) => b.type === 'product_comparison'));
  assert.equal(asked.result.preselectionPatch, null);
});

test('model search terms without a device type are ignored and the model cannot author findings', async () => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-key';
  const calls: string[][] = [];
  try {
    const result = await runBoardAiAssist({
      board: board(fullConfig), quoteContext, prompt: 'Recommend a meter', intent: 'general',
      fetchImpl: (async () =>
        new Response(JSON.stringify({
          id: 'r', status: 'completed',
          output_text: JSON.stringify({
            summary: 'Short answer.',
            findings: [{ status: 'confirmed', title: 'Invented', detail: 'x', basis: 'q2c_rule' }],
            blocks: [], preselectionPatch: { currentRating: '250A' }, catalogSearchTerms: ['400A', 'power meter'], disclaimer: 'd',
          }),
          usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch,
      catalogLookup: async (terms) => { calls.push(terms); return []; },
    });
    assert.deepEqual(calls, [['power meter']]);
    assert.ok(!result.findings?.some((f) => f.title === 'Invented'));
    assert.equal(result.preselectionPatch, null);
    assert.deepEqual(result.blocks, []);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  }
});

test('suggestions are few and short', () => {
  for (const [itemCount, missingItemCount] of [[0, 0], [12, 0], [12, 3]]) {
    const list = buildSuggestions({ boardName: 'MSB', itemCount, missingItemCount });
    assert.ok(list.length <= 3);
    assert.ok(list.every((s) => s.label.length <= 18), list.map((s) => s.label).join());
  }
});

test('the user-facing name is ChadGPT and responses render through a fixed registry', () => {
  const drawer = readSrc('components/QuoteBuilder/NewWorkspace/AiAssistantDrawer.tsx');
  const dock = readSrc('components/QuoteBuilder/NewWorkspace/AssistantDock.tsx');
  assert.match(drawer, />ChadGPT</);
  assert.doesNotMatch(drawer + dock, /Estimating Assistant|estimating assistant/);
  assert.doesNotMatch(drawer, /overflow-x-auto/);
  const registry = readSrc('components/QuoteBuilder/NewWorkspace/ResponseBlocks.tsx');
  assert.doesNotMatch(registry, /dangerouslySetInnerHTML|innerHTML|\beval\(|new Function|emerald|amber-/);
});

test("adding a recommended product never lowers the quantity already on the board", () => {
  const shell = readSrc('components/QuoteBuilder/NewWorkspace/NewWorkspaceShell.tsx');
  assert.match(shell, /quantity === undefined\s*\?\s*Number\(existing\?\.quantity \|\| 0\) \+ 1/);
});

test('a copied reply includes the figures its views show', () => {
  const reply = buildDeterministicFallback(board(fullConfig), 'Break down the cost', 'cost_breakdown', DEFAULT_AI_CONFIG, quoteContext);
  const text = responseText(reply, responseView(reply));
  assert.match(text, /Sell ex GST: \$[\d,]+\.\d{2}/);
  assert.match(text, /Effective margin: [\d.]+%/);
});

test('unrecognised stored confirmations are shown as something to check', () => {
  const view = responseView({ findings: [{ status: 'confirmed', title: '2 manual items priced at $0.00', detail: 'd', basis: 'q2c_rule' }] });
  assert.equal(view.findings[0].severity, 'warning');
});
