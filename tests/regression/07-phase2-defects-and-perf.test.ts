import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';

const repoRoot = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Phase 0 Isolation check', () => {
  assertIsolatedEnvironment();
});

test('Phase 2 Defect: SlimCostingRail computes gross margin (profit / sellPriceRounded), not markup', () => {
  const src = readSrc('components/QuoteBuilder/SlimCostingRail.tsx');
  assert.match(src, /profit\s*\/\s*sellPriceRounded/, 'SlimCostingRail must compute profit / sellPriceRounded');
  assert.doesNotMatch(src, /profit\s*\/\s*totalCost/, 'SlimCostingRail must not compute markup on cost');
});

test('Phase 2 Defect: BoardComposition computes dynamic copper busbar cost via computeBusbarPrice', () => {
  const src = readSrc('components/QuoteBuilder/BoardComposition.tsx');
  assert.match(src, /computeBusbarPrice/, 'BoardComposition must use computeBusbarPrice for copper-priced items');
});

test('Phase 2 Defect: boards/[boardId]/items/route.ts avoids Prisma.Decimal string concatenation', () => {
  const src = readSrc('app/api/quotes/[id]/boards/[boardId]/items/route.ts');
  assert.doesNotMatch(
    src,
    /existingItem\.quantity\s*\+\s*\(/,
    'Must convert Decimal existingItem.quantity with Number() before adding'
  );
});

test('Phase 2 Defect: items/[itemId]/route.ts allows setting labourHours to 0', () => {
  const src = readSrc('app/api/quotes/[id]/items/[itemId]/route.ts');
  assert.doesNotMatch(src, /labourHours:\s*labourHours\s*\|\|\s*undefined/, 'Must not drop labourHours=0');
});

test('Phase 2 Defect: revision, duplicate, and board duplicate clone all Item dependency/override fields', () => {
  const files = [
    'app/api/quotes/[id]/revision/route.ts',
    'app/api/quotes/[id]/duplicate/route.ts',
    'app/api/quotes/[id]/boards/[boardId]/duplicate/route.ts',
  ];
  const requiredFields = ['manualQuantity', 'requiredQty', 'dependencySources', 'autoAdded', 'isIncluded', 'mergeable'];
  for (const rel of files) {
    const src = readSrc(rel);
    for (const field of requiredFields) {
      assert.match(src, new RegExp(`\\b${field}\\b`), `${rel} must clone ${field}`);
    }
  }
});

test('Phase 2 Defect: Production modules use @/lib/prisma singleton instead of new PrismaClient()', () => {
  const files = [
    'lib/automation.ts',
    'app/api/templates/route.ts',
    'app/api/templates/[id]/route.ts',
    'lib/db-health.ts',
  ];
  for (const rel of files) {
    const src = readSrc(rel);
    assert.doesNotMatch(src, /new PrismaClient\(/, `${rel} must use @/lib/prisma singleton`);
  }
});

test('Phase 2 Defect: Admin audit and permissions routes match Prisma schema', () => {
  const auditSrc = readSrc('app/api/admin/audit/route.ts');
  assert.doesNotMatch(auditSrc, /orderBy:\s*\{\s*createdAt:/, 'AuditLog uses timestamp, not createdAt');
  assert.doesNotMatch(auditSrc, /include:\s*\{\s*user:/, 'AuditLog has no user relation');

  const permSrc = readSrc('app/api/admin/permissions/route.ts');
  assert.doesNotMatch(permSrc, /include:\s*\{\s*permissions:\s*true/, 'Role uses rolePermissions, not permissions');
});

test('Phase 2 Defect: Server-side DOCX export returns binary DOCX without calling browser-only DocxGenerator', () => {
  const src = readSrc('app/api/quotes/[id]/export/route.ts');
  assert.doesNotMatch(src, /ExportService\.generateQuoteDocument/, 'Server export must not call client-only DocxGenerator');
  assert.match(src, /application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/);
});

test('Phase 2 Defect: Public share route uses calculateQuoteTotalsServerSide for full enrichment', () => {
  const src = readSrc('app/api/public/quote/[token]/route.ts');
  assert.match(src, /calculateQuoteTotalsServerSide/, 'Public share route must use calculateQuoteTotalsServerSide');
});

test('Phase 2 Perf: GET /api/quotes avoids N+1 enrichment/settings queries and GET /api/quotes/[id] avoids double enrichItems', () => {
  const quotesRoute = readSrc('app/api/quotes/route.ts');
  assert.doesNotMatch(quotesRoute, /await\s+\(prisma as any\)\.quote\.count\(\)/, 'Remove unused baseline quote.count()');
  assert.match(quotesRoute, /enrichItems/, 'GET /api/quotes should batch enrichItems across quotes');

  const quoteIdRoute = readSrc('app/api/quotes/[id]/route.ts');
  const enrichMatches = quoteIdRoute.match(/enrichItems\(/g) || [];
  assert.ok(enrichMatches.length <= 1, 'GET /api/quotes/[id] must not call enrichItems twice');
});
