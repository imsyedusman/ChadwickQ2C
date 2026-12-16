import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  DEFAULT_WORKSPACE_MODE,
  isValidWorkspaceMode,
  normalizeWorkspaceMode,
} from '@/lib/workspace-preference';
import { buildVisualBoardModel } from '@/lib/visual-board-model';
import { buildDeterministicFallback, parseSpecPatchDeterministically } from '@/lib/ai-assistant';
import { isValidOpenAiModel, ALLOWED_OPENAI_MODELS } from '@/lib/ai-settings-service';
import type { Board } from '@/context/QuoteContext';

const repoRoot = path.resolve(__dirname, '..', '..');

const sampleBoard: Board = {
  id: 'b-nw-1',
  quoteId: 'q-nw-1',
  name: 'MSB-1',
  type: 'Main Switchboard (MSB)',
  description: null,
  internalNotes: null,
  useCustomDescription: false,
  hideAutoDescription: false,
  customDescription: null,
  config: JSON.stringify({
    location: 'Indoor',
    enclosureType: 'Custom',
    material: 'Powder Coated Mild Steel',
    ipRating: 'IP42',
    form: '3b',
    faultRating: '36kA',
    currentRating: '800A',
    tierCount: 4,
    enclosureDepth: '600',
    boardWidth: 4200,
    shippingSections: 1,
    ctMetering: 'Yes',
  }),
  items: [
    {
      id: 'i-1',
      boardId: 'b-nw-1',
      category: 'Basics',
      subcategory: 'Enclosure',
      name: '1B-TIERS-400',
      description: 'Custom Enclosure Tiers',
      quantity: 4,
      unitPrice: 1200,
      labourHours: 2,
      cost: 4800,
      notes: null,
      isSheetmetal: true,
      isSystemManaged: true,
      partNumber: '1B-TIERS-400',
    },
    {
      id: 'i-2',
      boardId: 'b-nw-1',
      category: 'Busbar',
      subcategory: 'Main Busbar',
      name: 'BB-800A',
      description: '800A Main Copper Busbar',
      quantity: 4,
      unitPrice: 540,
      labourHours: 1.8,
      cost: 2160,
      notes: null,
      isSystemManaged: true,
      partNumber: 'BB-800A',
    },
    {
      id: 'i-3',
      boardId: 'b-nw-1',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB',
      name: 'NSX630N',
      description: 'Main Switch 630A MCCB',
      quantity: 1,
      unitPrice: 1850,
      labourHours: 2.5,
      cost: 1850,
      notes: null,
      isSystemManaged: false,
      partNumber: 'NSX630N',
    },
    {
      id: 'i-4',
      boardId: 'b-nw-1',
      category: 'Switchboard',
      subcategory: 'MCCB Accessories',
      name: 'LV432593',
      description: 'NSX400-630 Terminal Shields',
      quantity: 2,
      unitPrice: 85,
      labourHours: 0.2,
      cost: 170,
      notes: null,
      isSystemManaged: true,
      systemRuleType: 'MCCB_ACCESSORIES',
      partNumber: 'LV432593',
    },
  ],
};

test('Phase 0 Isolation check', () => {
  assertIsolatedEnvironment();
});

test('Workspace Preference: defaults to classic and enforces strict classic|new allowlist', () => {
  assert.equal(DEFAULT_WORKSPACE_MODE, 'classic');
  assert.equal(normalizeWorkspaceMode(undefined), 'classic');
  assert.equal(normalizeWorkspaceMode(null), 'classic');
  assert.equal(normalizeWorkspaceMode('unknown'), 'classic');
  assert.equal(normalizeWorkspaceMode('new'), 'new');
  assert.equal(isValidWorkspaceMode('classic'), true);
  assert.equal(isValidWorkspaceMode('new'), true);
  assert.equal(isValidWorkspaceMode('studio'), false);
});

test('Visual Board Model: maps real Q2C items into indicative elevation, SLD, and continuous checks without inventing connections', () => {
  const model = buildVisualBoardModel(sampleBoard);
  assert.equal(model.isIndicative, true);
  assert.equal(model.spec.enclosureType, 'Custom');
  assert.equal(model.spec.currentRating, '800A');
  assert.equal(model.requiresShippingSplit, true);
  assert.equal(model.elevationTiers.length, 4);
  assert.equal(model.busbarDevice?.item.id, 'i-2');
  assert.equal(model.incomerDevice?.item.id, 'i-3');
  // Accessories should not clutter indicative elevation slots
  const allElevationIds = model.elevationTiers.flatMap((t) => t.devices.map((d) => d.item.id));
  assert.ok(!allElevationIds.includes('i-4'), 'MCCB accessories should remain out of tier slots');
  assert.ok(
    model.continuousChecks.some((c) => c.code === 'SHIPPING_SPLIT_WIDTH'),
    'Continuous checks must surface grounded shipping split check for width > 4000mm'
  );
});

test('AI Assistant Fallback: returns structured deterministic explanations & confirmation-gated suggestions', () => {
  const res = buildDeterministicFallback(sampleBoard, 'Check missing items', 'missing_items');
  assert.equal(res.mode, 'deterministic_fallback');
  assert.ok(res.summary.includes('MSB-1'));
  assert.ok(res.explanations.some((e) => e.title.includes('4.5%')));
  for (const item of res.missingItems) {
    assert.equal(item.requiresConfirmation, true);
  }
});

test('New Workspace Security & Scope: auth-gated APIs, server-side OpenAI key, and zero Share Links in New Workspace', () => {
  const prefRoute = fs.readFileSync(
    path.join(repoRoot, 'app', 'api', 'user', 'preferences', 'route.ts'),
    'utf8'
  );
  assert.match(prefRoute, /getServerSession\(authOptions\)/);
  assert.match(prefRoute, /isValidWorkspaceMode/);

  const aiRoute = fs.readFileSync(
    path.join(repoRoot, 'app', 'api', 'ai', 'assist', 'route.ts'),
    'utf8'
  );
  assert.match(aiRoute, /getServerSession\(authOptions\)/);
  assert.match(aiRoute, /requireQuoteEditAccess\(quoteId\)/);

  const shellSrc = fs.readFileSync(
    path.join(repoRoot, 'components', 'QuoteBuilder', 'NewWorkspace', 'NewWorkspaceShell.tsx'),
    'utf8'
  );
  const reviewSrc = fs.readFileSync(
    path.join(repoRoot, 'components', 'QuoteBuilder', 'NewWorkspace', 'ReviewExportView.tsx'),
    'utf8'
  );
  assert.doesNotMatch(shellSrc, /ShareDialog|\/share/);
  assert.doesNotMatch(reviewSrc, /ShareDialog|\/share/);
  // No redundant Chadwick logo inside NewWorkspaceShell (global Navbar renders it)
  assert.doesNotMatch(shellSrc, /chadwick-logo\.svg/);
  // Default stage is estimating with Requirements as default tab
  assert.match(shellSrc, /useState<WorkspaceStage>\('estimating'\)/);
  assert.match(shellSrc, /useState<EstimatingTab>\('requirements'\)/);
});

test('Admin AI Settings & SLD Extraction: RBAC-protected admin APIs, model allowlist, and Outdoor->Custom rule', () => {
  const adminAiRoute = fs.readFileSync(
    path.join(repoRoot, 'app', 'api', 'admin', 'ai', 'route.ts'),
    'utf8'
  );
  const adminAiTestRoute = fs.readFileSync(
    path.join(repoRoot, 'app', 'api', 'admin', 'ai', 'test', 'route.ts'),
    'utf8'
  );
  assert.match(adminAiRoute, /requireAdmin\(\)/);
  assert.match(adminAiTestRoute, /requireAdmin\(\)/);
  assert.equal(isValidOpenAiModel(ALLOWED_OPENAI_MODELS[0]), true);
  assert.equal(isValidOpenAiModel('unapproved-model'), false);

  const patch = parseSpecPatchDeterministically(
    'Outdoor Cubic 800A 36kA IP56 Form 3b MSB with CT metering and SPD'
  );
  assert.ok(patch);
  assert.equal(patch!.location, 'Outdoor');
  assert.equal(patch!.enclosureType, 'Custom'); // Outdoor forces Custom
  assert.equal(patch!.currentRating, '800A');
  assert.equal(patch!.faultRating, '36kA');
  assert.equal(patch!.ipRating, 'IP56');
  assert.equal(patch!.form, '3b');
  assert.equal(patch!.ctMetering, 'Yes');
  assert.equal(patch!.spd, 'Yes');
});

test('Indicative Drawings & shadcn AI Primitives: SVG/PDF export, physical busbars, and non-overlapping title block', () => {
  const drawingsSrc = fs.readFileSync(
    path.join(repoRoot, 'components', 'QuoteBuilder', 'NewWorkspace', 'BoardDrawingsView.tsx'),
    'utf8'
  );
  assert.match(drawingsSrc, /Download SVG/);
  assert.match(drawingsSrc, /Download PDF/);
  assert.match(drawingsSrc, /INDICATIVE ESTIMATE DRAWING/);
  assert.match(drawingsSrc, /Not engineering approved/);
  assert.match(drawingsSrc, /3Ph\+N COPPER BUSBAR/);
  assert.match(drawingsSrc, /titleBlockY/);

  const aiDrawerSrc = fs.readFileSync(
    path.join(repoRoot, 'components', 'QuoteBuilder', 'NewWorkspace', 'AiAssistantDrawer.tsx'),
    'utf8'
  );
  assert.match(aiDrawerSrc, /@\/components\/ui\/message-scroller/);
  assert.match(aiDrawerSrc, /Apply to Board Setup/);
  assert.match(aiDrawerSrc, /\/api\/ai\/extract-sld/);
});

test('Catalogue Mutation Fix, Knowledge Base, SLD Upload Auth, and Board Actions in New Workspace', () => {
  const itemsRouteSrc = fs.readFileSync(
    path.join(repoRoot, 'app', 'api', 'quotes', '[id]', 'items', 'route.ts'),
    'utf8'
  );
  assert.match(itemsRouteSrc, /runBoardAutomationReconciliation\(boardId\)/);

  const quoteCtxSrc = fs.readFileSync(
    path.join(repoRoot, 'context', 'QuoteContext.tsx'),
    'utf8'
  );
  assert.match(quoteCtxSrc, /throw new Error\(errBody\.error/);

  const kbRouteSrc = fs.readFileSync(
    path.join(repoRoot, 'app', 'api', 'admin', 'ai', 'knowledge', 'route.ts'),
    'utf8'
  );
  assert.match(kbRouteSrc, /requireAdmin\(\)/);

  const sldRouteSrc = fs.readFileSync(
    path.join(repoRoot, 'app', 'api', 'ai', 'extract-sld', 'route.ts'),
    'utf8'
  );
  assert.match(sldRouteSrc, /requireQuoteEditAccess\(quoteId\)/);
  assert.match(sldRouteSrc, /ALLOWED_MIME_TYPES/);

  const shellSrc = fs.readFileSync(
    path.join(repoRoot, 'components', 'QuoteBuilder', 'NewWorkspace', 'NewWorkspaceShell.tsx'),
    'utf8'
  );
  assert.doesNotMatch(shellSrc, /BoardComparisonModal/);
  assert.match(shellSrc, /handleDuplicateBoard/);
  assert.match(shellSrc, /handleDeleteBoard/);
  assert.match(shellSrc, /handleRenameBoard/);
  assert.match(shellSrc, /chadwick:navbar-visibility/);
});
