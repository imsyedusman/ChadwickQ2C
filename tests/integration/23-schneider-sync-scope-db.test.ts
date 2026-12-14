import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { ownDatabase } from './helpers/own-database';
import { approve, catalogue, everything, job, settings, supplier, sync } from './helpers/sync-fixtures';
import { controlSync, rollbackJob, runSync, startSync, syncStatus, syncBatches } from '../../lib/suppliers/sync-job';
import { bulkRequests, createLimiter, requestsToday } from '../../lib/suppliers/schneider-limiter';
import { SupplierApiError } from '../../lib/suppliers/schneider-response';

const open = async (db: PrismaClient) => (await db.supplierSyncReview.findMany({ where: { status: 'OPEN' }, orderBy: [{ kind: 'asc' }, { reference: 'asc' }] }))
  .map(item => `${item.kind}:${item.reference}`);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test('a full sync lists the whole scope, finds new products and queues products that left it', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 4);
  await settings(db);
  const fake = supplier({}, [], { scope: ['SY-00', 'SY-01', 'SY-02', 'SY-NEW-1', 'SY-NEW-2', 'SY-NEW-1'] });
  const done = await sync(db, fake);
  assert.deepEqual([done.status, done.full, done.total, done.processed, done.discovered, done.removed], ['COMPLETED', true, 3, 3, 2, 1]);
  assert.deepEqual(fake.calls.flat(), ['SY-00', 'SY-01', 'SY-02'], 'details are not fetched for new or removed references');
  assert.deepEqual(await open(db), ['NEW_PRODUCT:SY-NEW-1', 'NEW_PRODUCT:SY-NEW-2', 'REMOVED:SY-03']);
  assert.equal((await db.manufacturerProduct.count({ where: { lifecycle: { not: 'UNVERIFIED' } } })), 0, 'nothing is retired automatically');
  assert.equal(await db.catalogItem.count(), 4, 'discovery creates no products');
  assert.ok(done.checkpointAt);
});

test('an incremental sync asks only for changes since the checkpoint and retries what failed', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 5);
  await settings(db, { batchSize: 1 });
  const first = await sync(db, supplier({}, [new SupplierApiError('INVALID_RESPONSE')]));
  assert.deepEqual([first.status, first.failed], ['COMPLETED', 1]);

  const fake = supplier({}, [], { changes: [
    { reference: 'SY-02', change: 'UPDATE' }, { reference: 'SY-02', change: 'UPDATE' }, { reference: 'SY-03', change: 'DELETE' },
    { reference: 'SY-ADDED', change: 'NEW' }, { reference: 'SY-ELSEWHERE', change: 'UPDATE' },
  ] });
  const next = await sync(db, fake);
  assert.deepEqual(fake.since, [day(-1)], 'the window overlaps by a day because boundaries are undocumented');
  assert.equal(fake.scopes.length, 0);
  assert.deepEqual(fake.calls.flat(), ['SY-00', 'SY-02'], 'the failed reference and the changed one');
  assert.deepEqual([next.full, next.total, next.skipped, next.discovered, next.removed], [false, 2, 2, 1, 1]);
  assert.deepEqual(await open(db), ['NEW_PRODUCT:SY-ADDED', 'REMOVED:SY-03']);
});

test('the checkpoint moves only when a sync completes', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 3);
  await settings(db);
  const stopped = await sync(db, supplier({}, [new SupplierApiError('BUYER_UNAUTHORIZED', 401)]));
  assert.deepEqual([stopped.status, stopped.checkpointAt], ['FAILED', null]);
  await controlSync(db, 'admin', stopped.id, 'cancel');
  const retried = supplier();
  assert.equal((await sync(db, retried)).full, true, 'with no checkpoint the next sync is full again');
  assert.equal(retried.scopes.length, 1);

  const broken = await sync(db, supplier({}, [], { changesFailure: new SupplierApiError('INVALID_RESPONSE') }));
  assert.deepEqual([broken.status, broken.reasonCode, broken.checkpointAt], ['FAILED', 'CHANGES_UNAVAILABLE', null]);
});

test('an unreadable product list leaves the catalogue sync working and says so', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 2);
  await settings(db);
  const done = await sync(db, supplier({}, [], { scopeFailure: new SupplierApiError('INVALID_RESPONSE') }));
  assert.deepEqual([done.status, done.processed, done.listed, done.removed, done.checkpointAt], ['COMPLETED', 2, false, 0, null]);
});

test('without retention the list is counted and nothing from it is stored', async t => {
  approve('SCHNEIDER_BULK_SYNC_APPROVED');
  const db = await ownDatabase(t);
  await catalogue(db, 2);
  await settings(db);
  const done = await sync(db, supplier({}, [], { scope: ['SY-00', 'SY-NEW'] }));
  assert.deepEqual([done.discovered, done.removed, done.checkpointAt], [1, 1, null]);
  assert.equal(await db.supplierSyncReview.count(), 0);
});

test('resuming after the list was retrieved does not list again, and two workers never share a job', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 6);
  await settings(db);
  const first = supplier();
  const started = await startSync(db, 'admin', { full: false });
  first.duringCall(async () => { await controlSync(db, 'admin', started.id, 'pause'); });
  await runSync(first.deps(db), started.id);
  await controlSync(db, 'admin', started.id, 'resume');

  const second = supplier(), third = supplier();
  await Promise.all([runSync(second.deps(db), started.id), runSync(third.deps(db), started.id)]);
  assert.equal(second.scopes.length + third.scopes.length, 0);
  assert.deepEqual([...second.calls.flat(), ...third.calls.flat()].sort(), ['SY-03', 'SY-04', 'SY-05']);
  assert.equal((await job(db, started.id)).processed, 6);
});

test('cancelling while a request is in flight writes nothing afterwards', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 3);
  await settings(db);
  const fake = supplier();
  const started = await startSync(db, 'admin', { full: false });
  fake.duringCall(async () => { await controlSync(db, 'admin', started.id, 'cancel'); });
  await runSync(fake.deps(db), started.id);
  const current = await job(db, started.id);
  assert.deepEqual([current.status, current.processed, current.leaseOwner], ['CANCELLED', 0, null]);
  assert.deepEqual(await Promise.all([db.manufacturerProduct.count(), db.supplierPriceObservation.count()]), [0, 0]);
});

test('targeted checks and the sync spend one daily allowance, and a sync leaves room for checks', async t => {
  const db = await ownDatabase(t);
  await settings(db, { requestBudget: 50 });
  const limiter = createLimiter({ db, sleep: async () => {} });
  const counted = { requests: 0 };
  await bulkRequests(counted, async () => { for (let i = 0; i < 45; i++) await limiter.acquire('catalogue'); });
  await assert.rejects(bulkRequests(counted, () => limiter.acquire('catalogue')), (error: SupplierApiError) => error.code === 'BUDGET_EXHAUSTED');
  for (let i = 0; i < 5; i++) await limiter.acquire('net-price');
  await assert.rejects(limiter.acquire('net-price'), (error: SupplierApiError) => error.code === 'BUDGET_EXHAUSTED');
  assert.deepEqual([counted.requests, await requestsToday(db)], [45, 50]);
});

test('review items settled through other workflows close themselves', async t => {
  everything();
  const db = await ownDatabase(t);
  const rows = await catalogue(db, 6);
  await settings(db);
  await db.catalogItem.update({ where: { id: rows[0].id }, data: { description: 'Chadwick wording' } });
  await sync(db, supplier({ 'SY-01': { relationships: [{ kind: 'replacement', targetReference: 'SY-NEW', quantity: 1 }] }, 'SY-02': { price: 130 } },
    [], { scope: ['SY-00', 'SY-01', 'SY-02', 'SY-03', 'SY-04', 'SY-LISTED'] }));
  assert.deepEqual(await open(db), ['NEW_PRODUCT:SY-LISTED', 'NEW_PRODUCT:SY-NEW', 'TEXT:SY-00', 'LIFECYCLE:SY-01', 'PRICE:SY-02', 'REMOVED:SY-05']);

  // An import adds the new products; a text decision, a lifecycle review and a cost edit are made elsewhere.
  for (const partNumber of ['SY-NEW', 'SY-LISTED']) await db.catalogItem.create({ data: { brand: 'Schneider Electric', partNumber, description: 'Imported' } });
  const textProduct = await db.manufacturerProduct.findUniqueOrThrow({ where: { catalogueId: rows[0].id } });
  await db.catalogueProductTextPolicy.create({ data: { productId: textProduct.id, field: 'DESCRIPTION', mode: 'OVERRIDE', overrideValue: 'Chadwick wording', reason: 'Kept', actorId: 'admin' } });
  await db.manufacturerProduct.update({ where: { catalogueId: rows[1].id }, data: { lifecycle: 'DISCONTINUED' } });
  await db.catalogItem.update({ where: { id: rows[2].id }, data: { unitPrice: 130 } });
  await db.catalogItem.delete({ where: { id: rows[5].id } });

  assert.deepEqual((await syncStatus(db)).reviews, []);
  assert.deepEqual(await open(db), []);
});

test('the queue is filtered on the server, and history pages the batches of one run', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 4);
  await settings(db, { batchSize: 1 });
  const done = await sync(db, supplier({}, [], { scope: ['SY-00', 'SY-01', 'SY-02', 'SY-03', 'SY-NEW'] }));
  assert.deepEqual((await syncStatus(db, { kind: 'PRICE' })).reviews, []);
  assert.equal((await syncStatus(db, { kind: 'NEW_PRODUCT' })).reviews.length, 1);

  const page = await syncBatches(db, done.id, { take: 3 });
  assert.equal(page.batches.length, 3);
  assert.deepEqual(page.batches[0].references.length, 1);
  assert.equal((await syncBatches(db, done.id, { take: 3, after: page.next! })).batches.length, 1);

  await rollbackJob(db, 'admin', done.id);
  assert.equal((await job(db, done.id)).checkpointAt, null, 'rolled back products are synchronised again');
  assert.equal(await db.supplierSyncRun.count({ where: { jobId: null } }), 0, 'reversals stay grouped with their run');
});

test('actionable exceptions come before new products, which are not counted as exceptions', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 1);
  await settings(db);
  const { supplierId } = await startSync(db, 'admin', { full: false });
  const item = { supplierId, detail: 'x', digest: 'x' };
  await db.supplierSyncReview.createMany({ data: [
    ...Array.from({ length: 150 }, (_, index) => ({ ...item, kind: 'NEW_PRODUCT' as const, reference: 'NEW-' + index })),
    { ...item, kind: 'PRICE' as const, reference: 'SY-00' },
  ] });
  const status = await syncStatus(db);
  assert.equal(status.reviews[0].kind, 'PRICE');
  assert.equal(status.reviews.length, 100);
  assert.deepEqual([status.reviewCounts.PRICE, status.reviewCounts.NEW_PRODUCT], [1, 150]);
});

test('a product list missing much of the catalogue is treated as unreadable, not as removals', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 30);
  await settings(db, { batchSize: 10 });
  const done = await sync(db, supplier({}, [], { scope: Array.from({ length: 12 }, (_, index) => `SY-${String(index).padStart(2, '0')}`) }));
  assert.deepEqual([done.status, done.processed, done.removed, done.listed, done.listIssue, done.checkpointAt],
    ['COMPLETED', 30, 0, false, 'INCOMPLETE', null]);
  assert.equal(await db.supplierSyncReview.count({ where: { kind: 'REMOVED' } }), 0);
});

test('a batch repeated after a crash records no price twice', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 6);
  await settings(db);
  const first = supplier({ 'SY-00': { price: 130 } });
  const started = await startSync(db, 'admin', { full: false });
  first.duringCall(async () => { await controlSync(db, 'admin', started.id, 'pause'); });
  await runSync(first.deps(db), started.id);
  assert.equal(await db.supplierPriceObservation.count(), 3);
  // The process died after writing the batch and before saving the checkpoint.
  await db.supplierSyncJob.update({ where: { id: started.id }, data: { cursor: null, processed: 0, priced: 0 } });
  await controlSync(db, 'admin', started.id, 'resume');
  const second = supplier({ 'SY-00': { price: 130 } });
  await runSync(second.deps(db), started.id);
  assert.deepEqual(second.priced, ['SY-03', 'SY-04', 'SY-05']);
  assert.equal(await db.supplierPriceObservation.count(), 6);
  assert.equal((await job(db, started.id)).priced, 6);
  assert.deepEqual(await open(db), ['PRICE:SY-00']);
  assert.equal(await db.supplierSyncItem.count(), 0, 'a finished run keeps only the items that failed');
});

test('a stale cached delta listing does not advance the incremental checkpoint', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 3);
  await settings(db);
  const first = await sync(db, supplier());
  assert.ok(first.checkpointAt);

  const stale = supplier({}, [], { changes: [{ reference: 'SY-00', change: 'UPDATE' }] });
  const staleDeps = stale.deps(db);
  const started = await startSync(db, 'admin', { full: false });
  await runSync({
    ...staleDeps,
    createClient: (s, limiter) => ({
      ...staleDeps.createClient(s, limiter),
      lastListingFreshness: () => ({ cached: true, serverDate: new Date(Date.now() - 3_600_000), ageSeconds: 3600 }),
    }),
  }, started.id);
  const done = await job(db, started.id);
  assert.deepEqual([done.status, done.listed, done.listIssue, done.checkpointAt], ['COMPLETED', false, 'STALE_CACHE', null]);
});

test('partial and unordered batch responses reconcile by exact reference, and zero-price discontinued items are unavailable', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 3);
  await settings(db, { batchSize: 3 });

  const base = supplier({
    'SY-01': {
      price: 0,
      sourceStatus: { code: 'others', validFrom: '2014-03-10', expirationDate: '2014-03-10', commercialStatuses: [{ locale: 'eng', text: 'End of commerc. - Block' }] },
      relationships: [{ kind: 'replacement', targetReference: 'SY-REPL', quantity: 1 }],
    },
  });
  const baseDeps = base.deps(db);
  const started = await startSync(db, 'admin', { full: true });
  await runSync({
    ...baseDeps,
    createClient: (s, limiter) => {
      const inner = baseDeps.createClient(s, limiter);
      return {
        ...inner,
        // Return unordered partial batch: SY-01 then SY-00, omitting SY-02.
        getProducts: async refs => (await inner.getProducts(refs.filter(r => r !== 'SY-02'))).reverse(),
      };
    },
  }, started.id);
  const done = await job(db, started.id);
  // SY-00 priced + updated; SY-01 unavailable price (not stored, not retried) + updated + lifecycle review; SY-02 omitted -> 1 failed.
  assert.deepEqual([done.status, done.processed, done.updated, done.priced, done.failed], ['COMPLETED', 3, 2, 1, 1]);
  assert.equal(await db.supplierPriceObservation.count(), 1, 'no $0 observation stored for discontinued zero-price SKU');
  assert.deepEqual(await open(db), ['NEW_PRODUCT:SY-REPL', 'LIFECYCLE:SY-01']);
});

test('delta DELETE queues conservative buyer-scope removal without marking global discontinuation', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 2);
  await settings(db);
  await sync(db, supplier());

  const done = await sync(db, supplier({}, [], { changes: [{ reference: 'SY-01', change: 'DELETE' }] }));
  assert.deepEqual([done.status, done.removed], ['COMPLETED', 1]);
  const review = await db.supplierSyncReview.findFirstOrThrow({ where: { kind: 'REMOVED', reference: 'SY-01', status: 'OPEN' } });
  assert.match(review.detail, /buyer scope; not confirmed globally discontinued/i);
  const mp = await db.manufacturerProduct.findFirstOrThrow({ where: { partNumber: 'SY-01' } });
  assert.equal(mp.lifecycle, 'UNVERIFIED');
  assert.equal(await db.catalogItem.count(), 2);
});
