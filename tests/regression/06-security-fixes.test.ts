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

test('Security: proxy.ts enforces ADMIN on /api/admin/** and allows /api/public/** without login', () => {
  const src = readSrc('proxy.ts');
  assert.match(src, /\/api\/admin/, 'proxy.ts must guard /api/admin routes');
  assert.match(src, /status:\s*403/, 'proxy.ts must return 403 for unauthorized /api/admin requests');
  assert.match(src, /api\/public/, 'proxy.ts must allow /api/public routes for external share links');
});

test('Security: PUT /api/quotes/[id] uses strict allowlist instead of denylist', () => {
  const src = readSrc('app/api/quotes/[id]/route.ts');
  assert.match(src, /ALLOWED_QUOTE_UPDATE_FIELDS/, 'PUT /api/quotes/[id] must use an explicit field allowlist');
  assert.doesNotMatch(
    src,
    /!\[.*'settingsSnapshot'.*\]\.includes\(key\)/,
    'PUT /api/quotes/[id] must not use open denylist mass assignment'
  );
});

test('Security: pages/api/mcp.ts fails closed when MCP_API_KEY is unset and uses timingSafeEqual', () => {
  const src = readSrc('pages/api/mcp.ts');
  assert.match(src, /timingSafeEqual/, 'MCP auth must use crypto.timingSafeEqual');
  assert.match(src, /if\s*\(\s*!apiKey/, 'MCP auth must fail closed when MCP_API_KEY is missing');
});

test('Security: PUT /api/settings requires ADMIN and strips pipedriveToken from response', () => {
  const src = readSrc('app/api/settings/route.ts');
  assert.match(src, /role\s*!==\s*['"]ADMIN['"]/, 'PUT /api/settings must require ADMIN role');
  assert.match(
    src,
    /pipedriveToken:\s*undefined/,
    'PUT /api/settings must strip pipedriveToken from JSON response'
  );
});

test('Security: GET /api/public/quote/[token] strips internal cost, profit, and margin fields', () => {
  const src = readSrc('app/api/public/quote/[token]/route.ts');
  assert.doesNotMatch(
    src,
    /return NextResponse\.json\(\s*\{[\s\S]*\bboardTotals\s*,[\s\S]*\bgrandTotals\b/,
    'Public share endpoint must not return raw boardTotals/grandTotals containing internal costs/profit'
  );
  assert.match(src, /sellPriceRounded/, 'Public share endpoint must return client-safe sellPriceRounded');
});

test('Security: GET /api/templates/download enforces .docx extension and path prefix check', () => {
  const src = readSrc('app/api/templates/download/route.ts');
  assert.match(src, /\.docx/i, 'Template download must enforce .docx allowlist');
  assert.match(src, /resolve\(/, 'Template download must verify resolved path prefix');
});

test('Security: All /api/admin/** and /api/debug-db routes enforce ADMIN RBAC', () => {
  const adminRoutes = [
    'app/api/admin/backup/quotes/route.ts',
    'app/api/admin/backup/catalog/route.ts',
    'app/api/admin/pipedrive-import/route.ts',
    'app/api/admin/pipedrive/settings/route.ts',
    'app/api/admin/pipedrive/sync/route.ts',
    'app/api/debug-db/route.ts',
  ];

  for (const rel of adminRoutes) {
    const src = readSrc(rel);
    assert.match(
      src,
      /requireAdmin|role\s*!==\s*['"]ADMIN['"]/,
      `${rel} must enforce ADMIN role check`
    );
  }
});

test('Security: Bulk quote/project deletes, bulk-update, board/item routes enforce RBAC and ownership', () => {
  const bulkQuotes = readSrc('app/api/quotes/route.ts');
  assert.match(bulkQuotes, /hasPermission\(['"]quotes:delete['"]\)/, 'DELETE /api/quotes must check quotes:delete permission');

  const bulkProjects = readSrc('app/api/projects/route.ts');
  assert.match(bulkProjects, /hasPermission\(['"]quotes:delete['"]\)/, 'DELETE /api/projects must check quotes:delete permission');

  const bulkUpdate = readSrc('app/api/quotes/bulk-update/route.ts');
  assert.match(bulkUpdate, /canEditQuote/, 'PATCH /api/quotes/bulk-update must check canEditQuote');
  assert.doesNotMatch(bulkUpdate, /'notes'|'total'/, 'bulk-update must not reference nonexistent Quote fields');

  const itemRoutes = [
    'app/api/quotes/[id]/items/route.ts',
    'app/api/quotes/[id]/items/[itemId]/route.ts',
    'app/api/quotes/[id]/boards/[boardId]/route.ts',
    'app/api/quotes/[id]/boards/[boardId]/items/route.ts',
    'app/api/boards/[boardId]/refresh-catalog/route.ts',
  ];

  for (const rel of itemRoutes) {
    const src = readSrc(rel);
    assert.match(src, /canEditQuote|requireQuoteEditAccess/, `${rel} must enforce quote edit authorization`);
  }

  const boardRoute = readSrc('app/api/quotes/[id]/boards/[boardId]/route.ts');
  assert.doesNotMatch(boardRoute, /\(params as any\)\.id/, 'board route must await params instead of (params as any).id');
});
