import * as fs from 'node:fs';
import * as auth from 'next-auth/next';
import assert from 'node:assert/strict';
import test from 'node:test';
import { SchneiderClient } from '../../lib/suppliers/schneider-client';
import { SupplierApiError } from '../../lib/suppliers/schneider-response';

const config = { baseUrl: 'https://api.se.com', clientId: 'id', clientSecret: 'secret', supplierId: 's', supplierIdType: 'specific' as const,
  buyerId: 'b', buyerIdType: 'specific' as const, minimumIntervalMs: 0 };
const token = (value = 'token', expires = 3600) => Response.json({ access_token: value, expires_in: expires, token_type: 'Bearer' });
const empty = () => Response.json({ products: [] });

test('a long Retry-After is handed to the caller, who can wait it out', async () => {
  const client = new SchneiderClient({ ...config, maxRetries: 1 }, { sleep: async () => {},
    fetch: async input => String(input).endsWith('/token') ? token() : new Response('', { status: 429, headers: { 'Retry-After': '120' } }) });
  await assert.rejects(client.getProducts(['A']), (error: SupplierApiError) => error.status === 429 && error.retryAfterMs === 120_000);
});

test('every transport attempt is counted, and an expired token is replaced', async () => {
  let time = 0, issued = 0;
  const seen: string[] = [], counted: string[] = [];
  const client = new SchneiderClient(config, { now: () => time, onRequest: operation => counted.push(operation),
    fetch: async (input, init) => {
      if (String(input).endsWith('/token')) return token('token-' + ++issued, 100);
      seen.push((init?.headers as Record<string, string>).Authorization);
      return empty();
    } });
  await client.getProducts(['A']);
  time += 101_000;
  await client.getProducts(['A']);
  assert.deepEqual(seen, ['Bearer token-1', 'Bearer token-2']);
  assert.deepEqual(counted, ['token', 'catalogue', 'token', 'catalogue']);
});

const url = 'http://local/api/admin/catalogue/schneider-sync';
const post = (body: unknown) => new Request(url, { method: 'POST', body: JSON.stringify(body) });

test('synchronisation endpoints require an administrator', async t => {
  const { GET, POST } = await import('../../app/api/admin/catalogue/schneider-sync/route');
  const session = t.mock.method(auth, 'getServerSession', async () => null);
  for (const action of ['start', 'pause', 'resume', 'cancel', 'settings', 'dismiss', 'rollbackJob']) {
    assert.equal((await POST(post({ action }))).status, 401, action);
  }
  assert.equal((await GET()).status, 401);
  session.mock.mockImplementation(async () => ({ user: { id: 'u', role: 'ESTIMATOR', permissions: ['catalog:manage'] } }) as never);
  assert.equal((await POST(post({ action: 'start' }))).status, 403);
  assert.equal((await GET()).status, 403);
  session.mock.mockImplementation(async () => ({ user: { id: 'admin', role: 'ADMIN' } }) as never);
  assert.equal((await POST(post({ action: 'nope' }))).status, 400);
});

test('nothing schedules a synchronisation, and the worker does not end with the browser request', () => {
  const route = fs.readFileSync('app/api/admin/catalogue/schneider-sync/route.ts', 'utf8');
  assert.doesNotMatch(route, /request\.signal/);
  for (const file of ['lib/suppliers/sync-job.ts', 'lib/suppliers/sync-runner.ts']) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /cron|schedule\(|request\.signal/i, file);
  }
  assert.ok(!fs.existsSync('instrumentation.ts'), 'no job starts when the server boots');
});

test('every synchronisation action is audited and reads as words in History', () => {
  const route = fs.readFileSync('app/api/admin/catalogue/schneider-sync/route.ts', 'utf8');
  const history = fs.readFileSync('components/Catalogue/HistoryView.tsx', 'utf8');
  for (const action of ['START', 'PAUSE', 'RESUME', 'CANCEL', 'SETTINGS', 'DISMISS', 'ROLLBACK_JOB']) {
    assert.match(history, new RegExp(`SUPPLIER_SYNC_${action}: '`), action);
  }
  assert.match(route, /'SUPPLIER_SYNC_SETTINGS'/);
  // A `supplier` key makes History describe an entry as a reference preview.
  assert.doesNotMatch(route, /logAction\([^;]*supplier:/);
});

test('sync summaries and progress accurately represent listing, interrupted, unchanged and completed runs', async () => {
  const { summariseSyncJob, syncProgress, syncJobStatusLabel } = await import('../../lib/suppliers/sync-summary');
  const base = {
    full: false, status: 'COMPLETED' as const, phase: 'PRODUCTS', interrupted: false,
    total: 0, processed: 0, updated: 0, priced: 0, costsApplied: 0, failed: 0, discovered: 0, removed: 0, skipped: 0, listed: true,
  };

  assert.equal(syncJobStatusLabel({ ...base, status: 'RUNNING', interrupted: true }), 'Interrupted');
  assert.equal(
    summariseSyncJob({ ...base, full: true, status: 'RUNNING', interrupted: true, total: 9, processed: 3, updated: 3 }),
    'Full sync interrupted, 3 of 9 products checked, 3 with details saved.',
  );
  assert.equal(
    summariseSyncJob({ ...base, status: 'FAILED', phase: 'LISTING', listed: false }),
    'Incremental sync stopped before checking products.',
  );
  assert.equal(
    summariseSyncJob({ ...base, full: true, status: 'RUNNING', phase: 'LISTING' }),
    'Full sync running, retrieving Schneider’s product list.',
  );
  assert.equal(
    summariseSyncJob({ ...base, status: 'COMPLETED', total: 0, processed: 0, skipped: 8 }),
    'Incremental sync completed, 8 unchanged, none needed rechecking.',
  );
  assert.equal(
    summariseSyncJob({ ...base, full: true, status: 'COMPLETED', total: 10, processed: 10, updated: 6, priced: 10, costsApplied: 2, failed: 1, discovered: 3, removed: 1, listed: true }),
    'Full sync completed, 10 of 10 products checked, 6 with details saved, 10 prices recorded, 2 costs updated automatically, 1 failed, 3 new at Schneider, 1 no longer listed.',
  );
  assert.equal(
    summariseSyncJob({ ...base, full: true, status: 'COMPLETED', total: 10, processed: 10, updated: 10, listed: false }),
    'Full sync completed, 10 of 10 products checked, 10 with details saved, new and removed products not checked.',
  );

  assert.deepEqual(syncProgress({ total: 0, processed: 0, status: 'FAILED' }), { value: 0, max: 1, percent: 0 });
  assert.deepEqual(syncProgress({ total: 0, processed: 0, status: 'COMPLETED' }), { value: 1, max: 1, percent: 100 });
  assert.deepEqual(syncProgress({ total: 8, processed: 3, status: 'RUNNING' }), { value: 3, max: 8, percent: 38 });
});

test('sync and history views use shadcn dialogs instead of native window.confirm and have no mojibake', () => {
  for (const file of [
    'components/Catalogue/SyncNowView.tsx',
    'components/Catalogue/SyncJobHistory.tsx',
    'components/Catalogue/HistoryView.tsx',
    'components/Catalogue/SupplierSyncView.tsx',
  ]) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(content, /window\.confirm\(/, `${file} must not use native window.confirm`);
    assert.doesNotMatch(content, /Rolling back\?|Applying\?/, `${file} must not contain mojibake`);
  }
});

test('cooldown helpers convert accurately between milliseconds and seconds', async () => {
  const { msToSeconds, secondsToMs } = await import('../../lib/suppliers/sync-summary');
  assert.equal(msToSeconds(250), 0.25);
  assert.equal(msToSeconds(0), 0);
  assert.equal(msToSeconds(30_000), 30);
  assert.equal(secondsToMs(0.25), 250);
  assert.equal(secondsToMs(1.5), 1500);
  assert.equal(secondsToMs(30), 30_000);
});

test('normal sync UI hides environment variable names, avoids duplicate history and defaults advanced collapsed', () => {
  const syncNow = fs.readFileSync('components/Catalogue/SyncNowView.tsx', 'utf8');
  const targeted = fs.readFileSync('components/Catalogue/SupplierSyncView.tsx', 'utf8');
  assert.doesNotMatch(syncNow, /SCHNEIDER_[A-Z_]+/, 'SyncNowView must not expose env var names');
  assert.doesNotMatch(syncNow, /\.missing\.join\(/, 'SyncNowView must not list raw missing env var names');
  assert.doesNotMatch(targeted, /\.missing\.join\(/, 'SupplierSyncView must not list raw missing env var names');
  assert.doesNotMatch(syncNow, /<SyncJobHistory\b/, 'SyncNowView must not duplicate SyncJobHistory from History tab');
  assert.match(syncNow, /useState\(false\)/, 'Advanced settings default to collapsed');
});
