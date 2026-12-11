import assert from 'node:assert/strict';
import test from 'node:test';
import { SchneiderClient } from '../../lib/suppliers/schneider-client';
import { SupplierApiError } from '../../lib/suppliers/schneider-response';
import type { SupplierProductDetail } from '../../lib/suppliers/schneider-response';
import { runPreview } from '../../lib/suppliers/reconciliation';
import type { PreviewSnapshot } from '../../lib/suppliers/reconciliation';
import { parseReferences } from '../../lib/suppliers/references';
import { createPreviewHandler, describeSupplierError, schneiderStatus } from '../../lib/suppliers/preview-service';

const env = {
  SCHNEIDER_API_BASE_URL: 'https://api.se.com', SCHNEIDER_CLIENT_ID: 'client', SCHNEIDER_CLIENT_SECRET: 'very-secret',
  SCHNEIDER_SUPPLIER_ID: 'supplier', SCHNEIDER_SUPPLIER_ID_TYPE: 'specific',
  SCHNEIDER_CUSTOMER_ID: 'buyer name', SCHNEIDER_CUSTOMER_ID_TYPE: 'specific',
};
const config = {
  baseUrl: 'https://api.se.com', clientId: 'client', clientSecret: 'very-secret', supplierId: 's', supplierIdType: 'specific' as const,
  buyerId: 'b', buyerIdType: 'specific' as const, minimumIntervalMs: 0, maxRetries: 0,
};
const detail = (part: string): SupplierProductDetail => ({
  manufacturer: 'Schneider Electric', manufacturerPartNumber: part, supplierReference: null,
  descriptions: [{ locale: 'en-AU', short: 'Supplier text', long: null }], lifecycle: 'UNVERIFIED',
  sourceStatus: { code: null, validFrom: null, expirationDate: null, commercialStatuses: [] },
  etim: [], assets: [], relationships: [], specifications: {},
});
const snapshot: PreviewSnapshot = { aliases: [{ alias: 'Schneider Electric', manufacturerId: 'm' }], rows: [], links: [], coveragePopulation: 0 };
const refs = Array.from({ length: 7 }, (_, index) => 'R' + index);
const client = { getProducts: async (batch: readonly string[]) => batch.map(detail) };
const request = (body: unknown, signal?: AbortSignal) =>
  new Request('http://local/preview', { method: 'POST', body: JSON.stringify(body), signal });
const events = async (response: Response) => (await response.text()).trim().split('\n').map(line => JSON.parse(line));

const handler = (overrides: Partial<Parameters<typeof createPreviewHandler>[0]> = {}) => createPreviewHandler({
  getClient: () => client,
  readSnapshot: async () => ({ manufacturerId: 'm', snapshot }),
  record: async () => {},
  ...overrides,
});

test('references are split, trimmed, de-duplicated and limited to twenty', () => {
  assert.deepEqual(parseReferences(' A-1, B2\n\nA-1\tC3 ; D4 '), { references: ['A-1', 'B2', 'C3', 'D4'], error: null });
  assert.match(parseReferences('  ').error!, /at least one/);
  assert.match(parseReferences(Array.from({ length: 21 }, (_, i) => 'X' + i).join(' ')).error!, /20/);
});

test('configuration status names what is present without revealing any value', () => {
  const ready = schneiderStatus(env);
  assert.equal(ready.configured, true);
  assert.equal(ready.environment, 'Production');
  const missing = schneiderStatus({ ...env, SCHNEIDER_CLIENT_SECRET: ' ' });
  assert.equal(missing.configured, false);
  assert.deepEqual(missing.missing, ['SCHNEIDER_CLIENT_SECRET']);
  for (const value of ['very-secret', 'buyer name']) assert.ok(!JSON.stringify([ready, missing]).includes(value));
});

test('errors carry a code, status and plain explanation', () => {
  const error = describeSupplierError(new SupplierApiError('BUYER_UNAUTHORIZED', 401));
  assert.deepEqual([error.code, error.status], ['BUYER_UNAUTHORIZED', 401]);
  assert.match(error.message, /buyer/i);
  assert.equal(describeSupplierError(new Error('postgres://secret@host')).code, 'PREVIEW_FAILED');
  assert.ok(!describeSupplierError(new Error('postgres://secret@host')).message.includes('secret'));
});

test('the connection test requests a fresh token and nothing else', async () => {
  const paths: string[] = [];
  const schneider = new SchneiderClient(config, { fetch: async input => {
    paths.push(new URL(String(input)).pathname);
    return Response.json({ access_token: 'token', token_type: 'Bearer', expires_in: 3600 });
  } });
  await schneider.testConnection();
  await schneider.testConnection();
  assert.deepEqual(paths, ['/token', '/token']);
});

test('preview progress is reported after every batch', async () => {
  const progress: number[][] = [];
  await runPreview(refs, client, async () => snapshot, { manufacturerId: 'm', onProgress: (done, total) => progress.push([done, total]) });
  assert.deepEqual(progress, [[1, 2], [2, 2]]);
});

test('the preview route streams progress then the result, and records counts only', async () => {
  const recorded: object[] = [];
  const response = await handler({ record: async summary => { recorded.push(summary); } })(request({ references: refs }), 'admin');
  assert.equal(response.status, 200);
  const stream = await events(response);
  assert.deepEqual(stream.map(event => event.type), ['progress', 'progress', 'progress', 'result']);
  assert.equal(stream.at(-1).preview.entries.length, 7);
  assert.doesNotMatch(JSON.stringify(recorded), /Supplier text|R0/);
});

test('invalid scope and missing configuration are rejected before any supplier call', async () => {
  assert.equal((await handler()(request({ references: [] }), 'admin')).status, 400);
  assert.equal((await handler()(request({ references: 'R1' }), 'admin')).status, 400);
  const unconfigured = await handler({ getClient: () => { throw new SupplierApiError('INVALID_CONFIG'); } })(request({ references: ['R1'] }), 'admin');
  assert.equal(unconfigured.status, 503);
  assert.equal((await unconfigured.json()).code, 'INVALID_CONFIG');
});

test('only one preview runs at a time, and cancelling releases it', async () => {
  let aborted = false;
  const run = handler({ getClient: () => ({
    getProducts: (_: readonly string[], signal?: AbortSignal) => new Promise<SupplierProductDetail[]>((_resolve, reject) => {
      signal?.addEventListener('abort', () => { aborted = true; reject(new SupplierApiError('CANCELLED')); });
    }),
  }) });
  const first = await run(request({ references: ['R1'] }), 'admin');
  assert.equal((await run(request({ references: ['R2'] }), 'admin')).status, 409);
  await first.body!.cancel();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(aborted, true);
  const next = await run(request({ references: ['R3'] }), 'admin');
  assert.equal(next.status, 200);
  await next.body!.cancel();
});

test('a failure after streaming starts is reported without internal detail', async () => {
  let reads = 0;
  const response = await handler({ readSnapshot: async () => {
    if (reads++ > 0) throw new Error('connect ECONNREFUSED postgres://secret');
    return { manufacturerId: 'm', snapshot };
  } })(request({ references: ['R1'] }), 'admin');
  const last = (await events(response)).at(-1);
  assert.equal(last.type, 'error');
  assert.doesNotMatch(JSON.stringify(last), /secret|ECONNREFUSED/);
});

test('the browser reads events even when chunks split a line', async () => {
  const { readEvents } = await import('../../lib/suppliers/read-events');
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({ start(output) {
    for (const chunk of ['{"type":"progr', 'ess"}\n{"type":"result"}', '\n']) output.enqueue(encoder.encode(chunk));
    output.close();
  } });
  const seen: string[] = [];
  await readEvents(stream, event => seen.push((event as { type: string }).type));
  assert.deepEqual(seen, ['progress', 'result']);
});
