import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildBoardEngineeringContext,
  detectUnsupportedEngineeringQuestion,
  detectPromptConfigDiscrepancies,
  type QuoteCommercialContext,
} from '@/lib/ai-engineering-context';
import {
  buildDeterministicFallback,
  runBoardAiAssist,
} from '@/lib/ai-assistant';
import { DEFAULT_AI_CONFIG, selectModelForTask } from '@/lib/ai-settings-service';
import type { Board } from '@/context/QuoteContext';

const DEFAULT_QUOTE_CONTEXT: QuoteCommercialContext = {
  quoteId: 'q-ctx-1',
  quoteNumber: 'Q-2026-100',
  projectRef: 'Sydney Hospital MSB Upgrade',
  clientCompany: 'Acme Electrical',
  status: 'DRAFT',
  boardCount: 2,
  optionalBoardCount: 0,
  settings: {
    labourRate: 110,
    consumablesPct: 0.03,
    overheadPct: 0.2,
    engineeringPct: 0.2,
    targetMarginPct: 0.18,
    gstPct: 0.1,
    roundingIncrement: 100,
    minMarginAlertPct: 0.05,
    copperPricePerKg: 18,
  },
};

function makeCustom800Board(): Board {
  return {
    id: 'b-custom-800',
    quoteId: 'q-ctx-1',
    name: 'MSB-1',
    type: 'Main Switchboard',
    order: 0,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Custom',
      ipRating: 'IP42',
      form: '3b',
      faultRating: '36kA',
      currentRating: '800A',
      tierCount: 3,
      boardWidth: 2400,
      ctMetering: 'Yes',
      spd: 'Yes',
    }),
    items: [
      {
        id: 'i-tier',
        boardId: 'b-custom-800',
        category: 'Basics',
        subcategory: 'Outdoor & Custom Switchboard Enclosures',
        name: '1B-TIERS-400',
        partNumber: '1B-TIERS-400',
        description: 'Custom 1B Enclosure Tier 400mm',
        quantity: 3,
        unitPrice: 1200,
        labourHours: 4,
        cost: 3600,
        notes: null,
        isSheetmetal: true,
        isSystemManaged: true,
        systemRuleType: 'ENCLOSURE_TIER',
      },
      {
        id: 'i-mccb',
        boardId: 'b-custom-800',
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCCB > 36kA TM',
        name: 'LV431630',
        partNumber: 'LV431630',
        description: 'NSX250F 250A 3P 36kA MCCB',
        quantity: 2,
        unitPrice: 680,
        labourHours: 1.5,
        cost: 1360,
        notes: null,
      },
      {
        id: 'i-adj',
        boardId: 'b-custom-800',
        category: 'Switchboard',
        subcategory: 'Price Adjustment',
        name: 'PRICE-ADJ-1',
        description: 'Commercial Discount',
        quantity: 1,
        unitPrice: -250,
        labourHours: 0,
        cost: -250,
        notes: null,
      },
    ],
  };
}

function makeCubic1600WithConflictBoard(): Board {
  return {
    id: 'b-cubic-1600',
    quoteId: 'q-ctx-1',
    name: 'MSB-CUBIC',
    type: 'Main Switchboard',
    order: 1,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Cubic',
      ipRating: 'IP42',
      form: '3b',
      faultRating: '50kA',
      currentRating: '1600A',
      tierCount: 4,
      boardWidth: 3200,
      ctMetering: 'No',
      spd: 'No',
    }),
    items: [
      {
        id: 'i-cubic-1',
        boardId: 'b-cubic-1600',
        category: 'Basics',
        subcategory: 'Cubic Switchboard Enclosures (includes busbar supports)',
        name: '1A-TIERS',
        partNumber: '1A-TIERS',
        description: 'Cubic Modular Tier',
        quantity: 4,
        unitPrice: 1500,
        labourHours: 3,
        cost: 6000,
        notes: null,
        isSheetmetal: true,
        isSystemManaged: true,
      },
      {
        id: 'i-wrong-custom',
        boardId: 'b-cubic-1600',
        category: 'Basics',
        subcategory: 'Outdoor & Custom Switchboard Enclosures',
        name: '1B-TIERS-400',
        partNumber: '1B-TIERS-400',
        description: 'Custom 1B Tier left over after switching to Cubic',
        quantity: 1,
        unitPrice: 1200,
        labourHours: 2,
        cost: 1200,
        notes: null,
        isSheetmetal: true,
      },
    ],
  };
}

test('Phase 0 Isolation check (Contextual Engineering Assist)', () => {
  assert.ok(!process.env.DATABASE_URL?.includes('production'));
});

test('Custom 800A board: deterministic cost breakdown, 4.5% sheetmetal uplift, price adjustment and possible omissions', () => {
  const board = makeCustom800Board();
  const ctx = buildBoardEngineeringContext({
    board,
    quoteContext: DEFAULT_QUOTE_CONTEXT,
    prompt: 'Break down the cost and check for missing items on this board',
  });

  assert.equal(ctx.isHistoricalQuotation, false);
  assert.equal(ctx.enclosureType, 'Custom');
  assert.ok(ctx.costBreakdown.totals.sheetmetalUplift > 0, 'Custom board must include 4.5% sheetmetal uplift');
  assert.equal(ctx.costBreakdown.totals.priceAdjustment, -250);
  assert.ok(ctx.costBreakdown.totals.sellPriceRounded > 0);
  assert.ok(ctx.costBreakdown.topCostDrivers.length > 0);

  // Confirmed findings include sheetmetal uplift and price adjustment
  const confirmed = ctx.findings.filter((f) => f.status === 'confirmed');
  assert.ok(confirmed.some((f) => /4\.5%/.test(f.title + f.detail)));
  assert.ok(confirmed.some((f) => /Price Adjustment/i.test(f.title)));

  // Possible omissions include missing busbar (800A board has no busbar item) and SPD / CT omissions
  const omissions = ctx.findings.filter((f) => f.status === 'possible_omission');
  assert.ok(omissions.length > 0, 'Should flag possible omissions such as missing busbar or CT/SPD items');
  assert.ok(omissions.some((f) => f.navigation?.stage === 'estimating' && Boolean(f.navigation.categoryId)));
});

test('Cubic 1600A board: flags confirmed Custom/Cubic enclosure incompatibility with item navigation and 0% uplift', () => {
  const board = makeCubic1600WithConflictBoard();
  const ctx = buildBoardEngineeringContext({
    board,
    quoteContext: DEFAULT_QUOTE_CONTEXT,
    prompt: 'Check compatibility on this Cubic board',
  });

  assert.equal(ctx.enclosureType, 'Cubic');
  assert.equal(ctx.costBreakdown.totals.sheetmetalUplift, 0);

  const conflict = ctx.findings.find(
    (f) => f.status === 'confirmed' && /incompatible|custom/i.test(f.title + f.detail)
  );
  assert.ok(conflict, 'Must flag Custom 1B item on a Cubic board as a confirmed compatibility issue');
  assert.equal(conflict?.navigation?.stage, 'estimating');
  assert.equal(conflict?.navigation?.itemId, 'i-wrong-custom');
});

test('Incomplete board configuration classifies missing fields under insufficient_information with Setup navigation', () => {
  const incompleteBoard: Board = {
    id: 'b-incomplete',
    quoteId: 'q-ctx-1',
    name: 'DB-1',
    type: 'Distribution Board',
    order: 0,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    config: JSON.stringify({ enclosureType: 'Custom' }),
    items: [],
  };

  const ctx = buildBoardEngineeringContext({
    board: incompleteBoard,
    quoteContext: DEFAULT_QUOTE_CONTEXT,
    prompt: 'Is this board ready to price?',
  });

  const insuff = ctx.findings.filter((f) => f.status === 'insufficient_information');
  assert.ok(insuff.length > 0, 'Must flag incomplete preselection fields as insufficient_information');
  assert.ok(insuff.some((f) => /current rating|fault rating|IP/i.test(f.detail)));
  assert.ok(insuff.some((f) => f.navigation?.stage === 'setup'));
});

test('Historical quotation without preselection config produces zero false incompatibility flags', () => {
  const historicalBoard: Board = {
    id: 'b-hist',
    quoteId: 'q-ctx-1',
    name: 'LEGACY-MSB',
    type: 'Main Switchboard',
    order: 0,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    config: null,
    items: [
      {
        id: 'i-hist-1',
        boardId: 'b-hist',
        category: 'Basics',
        subcategory: 'Outdoor & Custom Switchboard Enclosures',
        name: '1B-TIERS-400',
        partNumber: '1B-TIERS-400',
        description: 'Custom 1B Enclosure Tier',
        quantity: 2,
        unitPrice: 1200,
        labourHours: 4,
        cost: 2400,
        notes: null,
        isSheetmetal: true,
      },
    ],
  };

  const ctx = buildBoardEngineeringContext({
    board: historicalBoard,
    quoteContext: DEFAULT_QUOTE_CONTEXT,
    prompt: 'Review this historical board',
  });

  assert.equal(ctx.isHistoricalQuotation, true);
  assert.equal(
    ctx.findings.some((f) => /incompatible/i.test(f.title)),
    false,
    'Historical quotations without preselection must never raise false incompatibility flags'
  );
  assert.ok(
    ctx.findings.some((f) => f.status === 'insufficient_information' && /historical|preselection/i.test(f.title + f.detail))
  );
});

test('Incorrect user assumptions against live board config are caught deterministically', () => {
  const board = makeCustom800Board();
  const discrepancies = detectPromptConfigDiscrepancies(
    'Why does this Cubic 1600A 50kA board have sheetmetal uplift?',
    {
      enclosureType: 'Custom',
      currentRating: '800A',
      faultRating: '36kA',
      location: 'Indoor',
    }
  );

  assert.ok(discrepancies.length >= 2, 'Should catch enclosureType and currentRating/faultRating mismatches');
  assert.ok(discrepancies.some((d) => /Custom/i.test(d.detail) && /Cubic/i.test(d.detail)));
  assert.ok(discrepancies.some((d) => /800A/i.test(d.detail) && /1600A/i.test(d.detail)));

  const ctx = buildBoardEngineeringContext({
    board,
    quoteContext: DEFAULT_QUOTE_CONTEXT,
    prompt: 'Why does this Cubic 1600A board have uplift?',
  });
  assert.ok(ctx.findings.some((f) => f.status === 'confirmed' && /discrepancy|mismatch|configured as/i.test(f.title + f.detail)));
});

test('Unsupported engineering / compliance certification questions return insufficient_information and route to reasoning model', () => {
  const unsupported = detectUnsupportedEngineeringQuestion(
    'Please certify AS/NZS 61439 compliance and calculate arc-flash incident energy for this switchboard.'
  );
  assert.ok(unsupported, 'Must detect unsupported compliance/certification/calculation request');
  assert.equal(unsupported?.status, 'insufficient_information');
  assert.match(unsupported?.detail || '', /cannot certify|does not verify|qualified engineer/i);

  const routing = selectModelForTask({
    intent: 'general',
    prompt: 'Check compatibility and AS/NZS 61439 compliance for this board',
    config: DEFAULT_AI_CONFIG,
  });
  assert.equal(routing.tier, 'reasoning');
  assert.equal(routing.model, 'gpt-6.2-sol');
});

test('Deterministic fallback and mocked OpenAI Responses API preserve findings, costSummary, catalogue recommendations and confirmation guard', async () => {
  const board = makeCustom800Board();

  const fallback = buildDeterministicFallback(board, 'Check cost and missing items', 'missing_items', DEFAULT_AI_CONFIG, DEFAULT_QUOTE_CONTEXT);
  assert.ok(Array.isArray(fallback.findings) && fallback.findings.length > 0);
  assert.ok(fallback.costSummary && fallback.costSummary.sellPriceRounded > 0);
  assert.ok(fallback.missingItems.every((m) => m.requiresConfirmation === true));

  const prevKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-key';
  let capturedPayload: any = null;
  try {
    const res = await runBoardAiAssist({
      board,
      quoteContext: DEFAULT_QUOTE_CONTEXT,
      prompt: 'Check compatibility, cost breakdown and recommend a 250A 3P 36kA MCCB',
      intent: 'compatibility',
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        capturedPayload = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            id: 'resp_eng_1',
            status: 'completed',
            output_text: JSON.stringify({
              summary: 'MSB-1 is a Custom 800A board with 4.5% sheetmetal uplift and a -$250 price adjustment.',
              findings: [
                {
                  status: 'confirmed',
                  title: 'Custom 4.5% sheetmetal uplift active',
                  detail: 'Applied to 1B-TIERS-400 per Chadwick Custom enclosure pricing rule.',
                  basis: 'q2c_rule',
                  targetStage: 'estimating',
                  targetCategoryId: 'basics',
                },
                {
                  status: 'possible_omission',
                  title: 'Main busbar not selected',
                  detail: 'Board is rated 800A with no Busbar items currently selected.',
                  basis: 'board_data',
                  targetStage: 'estimating',
                  targetCategoryId: 'busbars',
                },
              ],
              explanations: [],
              missingItems: [
                {
                  title: '800A Main Busbar',
                  reason: '800A board has no busbar item selected.',
                  suggestedCategory: 'Busbar',
                  targetCategoryId: 'busbars',
                  searchTerm: '800A busbar',
                  requiresConfirmation: false, // server must force true
                },
              ],
              preselectionPatch: null,
              catalogSearchTerms: ['250A 3P 36kA MCCB'],
              disclaimer: 'Advisory only. Confirm before applying changes. Does not certify compliance.',
            }),
            usage: { input_tokens: 610, output_tokens: 180, total_tokens: 790 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
      catalogLookup: async () => [
        {
          id: 'cat-1',
          partNumber: 'LV431630',
          description: 'NSX250F 250A 3P 36kA MCCB',
          category: 'Switchboard',
          subcategory: 'Circuit Breakers > MCCB > 36kA TM',
          unitPrice: 680,
          labourHours: 1.5,
          reason: '250A rating · 3P · 36kA',
        },
      ],
    });

    assert.equal(capturedPayload.model, 'gpt-6.2-sol');
    assert.equal(res.mode, 'openai');
    assert.ok(res.findings && res.findings.length >= 2);
    assert.equal(res.findings[0].status, 'confirmed');
    // Findings come from the deterministic checks only, never from model-authored rows.
    assert.ok(!res.findings.some((f) => f.title === 'Main busbar not selected'));
    assert.ok(res.findings.some((f) => f.severity === 'warning' && f.navigation?.categoryId === 'busbars'));
    assert.equal(res.missingItems[0].requiresConfirmation, true, 'Server must always enforce explicit confirmation');
    assert.equal(res.groundedCatalogSuggestions.length, 1);
    assert.equal(res.groundedCatalogSuggestions[0].partNumber, 'LV431630');
    assert.ok(res.costSummary && res.costSummary.sellPriceRounded > 0);
  } finally {
    if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevKey;
  }
});

test('Contextual assist API and UI contracts enforce fresh quote context, finding status distinction, navigation and Inter-only styling', () => {
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), 'app', 'api', 'ai', 'assist', 'route.ts'),
    'utf8'
  );
  assert.match(routeSrc, /quoteContext/);
  assert.match(routeSrc, /overrideLabourRate/);
  assert.match(routeSrc, /compatibility/);
  assert.match(routeSrc, /cost_breakdown/);

  const drawerSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'AiAssistantDrawer.tsx'),
    'utf8'
  );
  const blocksSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'ResponseBlocks.tsx'),
    'utf8'
  );
  // Severity is stated in words, not by colour alone.
  assert.match(blocksSrc, /Conflicts/);
  assert.match(blocksSrc, /To check/);
  assert.match(blocksSrc, /Missing information/);
  assert.match(blocksSrc, /Sell, ex GST/);
  assert.match(drawerSrc, /onNavigateToTarget/);
  assert.doesNotMatch(drawerSrc, /font-mono/);

  const shellSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'NewWorkspaceShell.tsx'),
    'utf8'
  );
  assert.match(shellSrc, /handleAiNavigateToTarget/);
  assert.match(shellSrc, /onNavigateToTarget: handleAiNavigateToTarget/);
});
