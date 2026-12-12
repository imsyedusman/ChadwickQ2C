/* eslint-disable @typescript-eslint/no-require-imports -- the test loads modules at run time to prove what they pull in */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';

const repoRoot = path.resolve(__dirname, '..', '..');

const SERVER_ONLY_MODULES = new Set([
  '@prisma/client',
  'lib/prisma.ts',
  'lib/ai-assistant.ts',
  'lib/ai-settings-service.ts',
  'lib/ai-knowledge-service.ts',
  'lib/automation.ts',
  'lib/board-item-service.ts',
  'lib/board-service.ts',
  'lib/pricing-service.ts',
  'lib/settings-service.ts',
  'lib/enrichment.ts',
  'lib/quote-service.ts',
  'lib/quote-numbering.ts',
  'lib/project-service.ts',
  'lib/catalog-server.ts',
  'lib/pipedrive.ts',
  'lib/pipedrive-import.ts',
  'lib/pipedrive-sync-utils.ts',
  'lib/api-auth.ts',
  'lib/auth.ts',
  'lib/permissions.ts',
  'lib/db-health.ts',
  'lib/workguru/workguru-client.ts',
  'lib/workguru/preview-service.ts',
]);

function resolveLocalModule(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.') && !spec.startsWith('@/')) return null;
  const base = spec.startsWith('@/')
    ? path.join(repoRoot, spec.slice(2))
    : path.resolve(path.dirname(fromFile), spec);

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return c;
    }
  }
  return null;
}

function extractValueImportSpecifiers(source: string): string[] {
  const specs: string[] = [];
  // Strip block and line comments to avoid false positives
  const cleaned = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '');

  // Match static import / export-from statements that are NOT `import type` / `export type`
  const importRe = /(?:^|[\r\n;])\s*(?:import|export)\s+(?!type\b)[\s\S]*?\bfrom\s*['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = importRe.exec(cleaned)) !== null) {
    specs.push(m[1]);
  }

  // Match side-effect imports: `import 'foo'`
  const sideEffectRe = /(?:^|[\r\n;])\s*import\s*['"]([^'"]+)['"]/g;
  while ((m = sideEffectRe.exec(cleaned)) !== null) {
    specs.push(m[1]);
  }

  // Match CommonJS require('...')
  const reqRe = /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((m = reqRe.exec(cleaned)) !== null) {
    specs.push(m[1]);
  }

  return specs;
}

function findServerLeaks(entryRelPath: string): string[][] {
  const entryAbs = path.resolve(repoRoot, entryRelPath);
  const visited = new Set<string>();
  const queue: Array<{ abs: string; chain: string[] }> = [{ abs: entryAbs, chain: [entryRelPath] }];
  const leaks: string[][] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.abs)) continue;
    visited.add(current.abs);

    const src = fs.readFileSync(current.abs, 'utf8');
    const specs = extractValueImportSpecifiers(src);

    for (const spec of specs) {
      if (SERVER_ONLY_MODULES.has(spec)) {
        leaks.push([...current.chain, spec]);
        continue;
      }

      const nextAbs = resolveLocalModule(current.abs, spec);
      if (!nextAbs) continue;
      const nextRel = path.relative(repoRoot, nextAbs).replace(/\\/g, '/');

      if (SERVER_ONLY_MODULES.has(nextRel)) {
        leaks.push([...current.chain, nextRel]);
        continue;
      }

      if (!visited.has(nextAbs)) {
        queue.push({ abs: nextAbs, chain: [...current.chain, nextRel] });
      }
    }
  }

  return leaks;
}

test('Phase 0 Isolation check', () => {
  assertIsolatedEnvironment();
});

test('Client Bundle Isolation: All three quote views, QuoteContext, and all QuoteBuilder client components have ZERO transitive server/Prisma imports', () => {
  const quoteBuilderDir = path.join(repoRoot, 'components', 'QuoteBuilder');
  const quoteBuilderFiles = fs
    .readdirSync(quoteBuilderDir)
    .filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
    .map((f) => `components/QuoteBuilder/${f}`);

  const newWorkspaceDir = path.join(quoteBuilderDir, 'NewWorkspace');
  const newWorkspaceFiles = fs.existsSync(newWorkspaceDir)
    ? fs
        .readdirSync(newWorkspaceDir)
        .filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
        .map((f) => `components/QuoteBuilder/NewWorkspace/${f}`)
    : [];

  const clientEntries = Array.from(
    new Set([
      'app/quote/[id]/page.tsx',
      'context/QuoteContext.tsx',
      'lib/guided-estimator.ts',
      'lib/system-explanations.ts',
      'lib/automation-rules.ts',
      'lib/pricing-calc.ts',
      'lib/visual-board-model.ts',
      'lib/workspace-preference.ts',
      ...quoteBuilderFiles,
      ...newWorkspaceFiles,
    ])
  );

  const allLeaks: string[] = [];
  for (const entry of clientEntries) {
    const leaks = findServerLeaks(entry);
    for (const chain of leaks) {
      allLeaks.push(chain.join(' -> '));
    }
  }

  assert.deepEqual(
    allLeaks,
    [],
    `Server-only/Prisma modules leaked into client bundles:\n  - ${allLeaks.join('\n  - ')}`
  );
});

test('Server-Only Guards: Core server modules explicitly reject browser execution at runtime', () => {
  const guardedServerFiles = [
    'lib/prisma.ts',
    'lib/ai-assistant.ts',
    'lib/ai-settings-service.ts',
    'lib/ai-knowledge-service.ts',
    'lib/automation.ts',
    'lib/board-item-service.ts',
    'lib/board-service.ts',
  ];

  const prevWindow = (globalThis as Record<string, unknown>).window;
  try {
    (globalThis as Record<string, unknown>).window = {};
    for (const rel of guardedServerFiles) {
      const abs = path.join(repoRoot, rel);
      const src = fs.readFileSync(abs, 'utf8');
      assert.match(
        src,
        /typeof window !== ['"]undefined['"]/,
        `${rel} must include a browser runtime guard`
      );

      const resolved = require.resolve(abs);
      delete require.cache[resolved];
      assert.throws(
        () => require(resolved),
        /cannot be imported in browser|server-only/i,
        `${rel} must throw when imported in a browser runtime`
      );
    }
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

test('Browser Runtime Execution: Browser-safe guided, explanation, and pricing utilities execute cleanly when window is defined', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  try {
    (globalThis as Record<string, unknown>).window = {};

    const guided = require(path.join(repoRoot, 'lib', 'guided-estimator.ts'));
    const explanations = require(path.join(repoRoot, 'lib', 'system-explanations.ts'));
    const pricingCalc = require(path.join(repoRoot, 'lib', 'pricing-calc.ts'));

    const sampleBoard = {
      id: 'b-browser-test',
      name: 'MSB-1',
      type: 'Main Switchboard',
      order: 0,
      config: { type: 'Main Switchboard', enclosureType: 'Custom', currentRating: '630A' },
      items: [
        {
          id: 'i-1',
          category: 'Switchboard',
          subcategory: 'Main Switch',
          name: 'NSX630N',
          description: '630A MCCB',
          quantity: 1,
          unitPrice: 1200,
          labourHours: 2,
          cost: 1200,
          isDefault: false,
          isSystemManaged: false,
        },
        {
          id: 'i-2',
          category: 'Switchboard',
          subcategory: 'Accessories',
          name: '1B-BASE',
          description: 'Cubic Base',
          quantity: 1,
          unitPrice: 250,
          labourHours: 0.5,
          cost: 250,
          isDefault: false,
          isSystemManaged: true,
          systemTag: 'TIER_BASE',
        },
      ],
    };

    const state = guided.evaluateGuidedBoardState(sampleBoard, {});
    assert.ok(state.categories.length > 0, 'Guided categories should evaluate in browser runtime');

    const exp = explanations.getSystemItemExplanation(sampleBoard.items[1], sampleBoard.items);
    assert.ok(exp && typeof exp.reason === 'string', 'System explanation should evaluate in browser runtime');

    const totals = pricingCalc.calculateQuoteTotals([sampleBoard], {
      labourRate: 100,
      consumablesPct: 0.03,
      overheadPct: 0.2,
      engineeringPct: 0.2,
      targetMarginPct: 0.29,
      gstPct: 0.1,
      roundingIncrement: 100,
      copperPricePerKg: 18,
    });
    assert.ok(totals.grandTotals.finalSellPrice > 0, 'Quote totals should calculate in browser runtime');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});
