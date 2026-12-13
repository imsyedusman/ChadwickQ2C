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
