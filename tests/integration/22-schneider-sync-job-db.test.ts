import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { ownDatabase } from './helpers/own-database';
import {
  controlSync, dismissReviews, rollbackJob, runSync, startSync, syncStatus,
} from '../../lib/suppliers/sync-job';
import { SupplierApiError } from '../../lib/suppliers/schneider-response';
import { approve, catalogue, everything, job, settings, supplier, sync } from './helpers/sync-fixtures';

test('a full synchronisation applies routine metadata, queues only exceptions and protects Chadwick data', async t => {
  everything();
  const db = await ownDatabase(t);
  const rows = await catalogue(db, 8);
  await settings(db);
  // Not eligible: a composite assembly and another maker's product.
  await db.catalogItem.create({ data: { brand: 'Schneider Electric', partNumber: 'SY-ASSEMBLY', description: 'Assembly', components: [{ partNumber: 'SY-00' }] } });
  await db.catalogItem.create({ data: { brand: 'ABB', partNumber: 'SY-OTHER', description: 'Other' } });
  await db.catalogItem.update({ where: { id: rows[1].id }, data: { description: 'Chadwick wording' } });
  const quote = await db.quote.create({ data: { quoteNumber: randomUUID() } });
  const board = await db.board.create({ data: { quoteId: quote.id, name: 'Fixture' } });
  const line = await db.item.create({ data: { boardId: board.id, name: 'Historical', category: 'Test', partNumber: 'SY-00', unitPrice: 123 } });
  await db.pairingRule.create({ data: { ruleType: 'fixture', inputPartNumber: 'SY-00', outputPartNumber: 'SY-01' } });
  const protectedColumns = async () => (await db.catalogItem.findMany({ orderBy: { id: 'asc' } }))
    .map(({ updatedAt, ...row }) => row);
  const before = await protectedColumns();
  assert.deepEqual((await syncStatus(db)).coverage, { existing: 8, synchronised: 0, pending: 8, requiringReview: 0 });

  const fake = supplier({
    'SY-02': { sourceStatus: { code: null, validFrom: null, expirationDate: null, commercialStatuses: [] },
      relationships: [{ kind: 'replacement', targetReference: 'SY-NEW', quantity: 1 }] },
    'SY-03': { price: 130 },
  });
  const done = await sync(db, fake);

  assert.equal(done.status, 'COMPLETED');
  assert.deepEqual([done.total, done.processed, done.updated, done.failed], [8, 8, 8, 0]);
  assert.deepEqual(fake.calls.map(call => call.length), [3, 3, 2], 'references are retrieved from the database and batched');
  assert.equal(fake.priced.length, 8);
  const stored = await db.manufacturerProduct.findUniqueOrThrow({ where: { catalogueId: rows[0].id } });
  assert.deepEqual(Object.keys((stored.specifications as any).schneider).sort(), ['assets', 'classifications', 'descriptions', 'dimensions', 'specifications']);
  const reviews = await db.supplierSyncReview.findMany({ where: { status: 'OPEN' }, orderBy: [{ kind: 'asc' }, { reference: 'asc' }] });
  assert.deepEqual(reviews.map(item => `${item.kind}:${item.reference}`), ['NEW_PRODUCT:SY-NEW', 'TEXT:SY-01', 'LIFECYCLE:SY-02', 'PRICE:SY-03']);
  assert.equal(done.review, 4);
  assert.deepEqual(await protectedColumns(), before, 'cost, labour, category, description, components and notes are untouched');
  assert.deepEqual(await db.item.findUnique({ where: { id: line.id } }), line);
  assert.equal(await db.pairingRule.count(), 1);
  assert.equal(await db.supplierPriceObservation.count(), 8);
  const statusAfter = await syncStatus(db);
  assert.ok(statusAfter.lastSuccessAt);
  // 3 existing products have open exceptions (TEXT:SY-01, LIFECYCLE:SY-02, PRICE:SY-03); NEW_PRODUCT:SY-NEW is not in the catalogue yet.
  assert.deepEqual(statusAfter.coverage, { existing: 8, synchronised: 8, pending: 0, requiringReview: 3 });

  // An incremental run skips what was just synchronised; a full run repeats it without new history or duplicate reviews.
  await dismissReviews(db, 'admin', [reviews[1].id]);
  const runs = await db.supplierSyncRun.count();
  const idle = await sync(db, supplier());
  assert.deepEqual([idle.status, idle.total, idle.skipped], ['COMPLETED', 0, 8]);
  const again = await sync(db, supplier({ 'SY-02': { relationships: [{ kind: 'replacement', targetReference: 'SY-NEW', quantity: 1 }] }, 'SY-03': { price: 130 } }), true);
  assert.deepEqual([again.processed, again.updated, again.review], [8, 0, 0]);
  assert.equal(await db.supplierSyncRun.count(), runs);
  assert.equal(await db.supplierSyncReview.count(), 4);
  assert.equal((await db.supplierSyncReview.findUniqueOrThrow({ where: { id: reviews[1].id } })).status, 'DISMISSED');

  // Rolling a job back reverses every batch it applied.
  const reversed = await rollbackJob(db, 'admin', done.id);
  assert.deepEqual(reversed, { reversed: 3, conflicts: 0 });
  assert.equal(await db.manufacturerProduct.count({ where: { catalogueId: { in: rows.map(row => row.id) }, metadataSourceId: { not: null } } }), 0);
});

test('approval gates decide what is read, stored and applied', async t => {
  const db = await ownDatabase(t);
  await catalogue(db, 2);
  await settings(db);
  approve('SCHNEIDER_METADATA_RETENTION_APPROVED');
  await assert.rejects(startSync(db, 'admin', { full: false }), /BULK_NOT_APPROVED/);

  approve('SCHNEIDER_BULK_SYNC_APPROVED');
  const fake = supplier({ 'SY-00': { descriptions: [{ short: 'Different', long: null, locale: 'en-AU' }] } });
  const dry = await sync(db, fake);
  assert.deepEqual([dry.status, dry.processed, dry.updated, dry.review], ['COMPLETED', 2, 0, 1]);
  assert.equal(fake.priced.length, 0, 'no price requests without price retention');
  assert.deepEqual(await Promise.all([db.manufacturerProduct.count(), db.supplierSyncReview.count(), db.supplierPriceObservation.count(), db.supplierSyncRun.count()]), [0, 0, 0, 0]);
  assert.equal(dry.checkpointAt, null, 'nothing was kept, so the next sync cannot be incremental');

  approve('SCHNEIDER_BULK_SYNC_APPROVED', 'SCHNEIDER_METADATA_RETENTION_APPROVED');
  const reviewed = await sync(db, supplier());
  assert.deepEqual([reviewed.updated, reviewed.review], [0, 2]);
  assert.deepEqual((await db.supplierSyncReview.findMany()).map(item => item.kind), ['METADATA', 'METADATA']);
  assert.equal(await db.manufacturerProduct.count(), 0);
});

test('only one synchronisation can be running or paused', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 2);
  const both = await Promise.allSettled([startSync(db, 'admin', { full: false }), startSync(db, 'other', { full: false })]);
  assert.deepEqual(both.map(result => result.status).sort(), ['fulfilled', 'rejected']);
  assert.match(String(both.find(result => result.status === 'rejected')!.status === 'rejected' && (both.find(result => result.status === 'rejected') as PromiseRejectedResult).reason), /SYNC_ALREADY_RUNNING/);
  const [{ id }] = await db.supplierSyncJob.findMany();
  await controlSync(db, 'admin', id, 'pause');
  await assert.rejects(startSync(db, 'admin', { full: false }), /SYNC_ALREADY_RUNNING/);
  await controlSync(db, 'admin', id, 'cancel');
  assert.equal((await startSync(db, 'admin', { full: false })).status, 'RUNNING');
});

test('throttling is waited out, and persistent failures stop the job with a reason', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 3);
  await settings(db);
  const limited = () => new SupplierApiError('HTTP_ERROR', 429, undefined, 42_000);
  const fake = supplier({}, [limited(), new SupplierApiError('TIMEOUT')]);
  const done = await sync(db, fake);
  assert.deepEqual([done.status, done.processed, done.failed], ['COMPLETED', 3, 0]);
  assert.equal(fake.waits.reduce((sum, ms) => sum + ms, 0), 42_000 + 10_000, 'Retry-After, then backoff');

  const stuck = supplier({}, Array.from({ length: 20 }, limited));
  const paused = await sync(db, stuck, true);
  assert.deepEqual([paused.status, paused.reasonCode, paused.processed], ['PAUSED', 'RATE_LIMITED', 0]);
  await controlSync(db, 'admin', paused.id, 'cancel');

  const refused = supplier({}, [new SupplierApiError('BUYER_UNAUTHORIZED', 401)]);
  const failed = await sync(db, refused, true);
  assert.deepEqual([failed.status, failed.reasonCode, refused.calls.length, refused.waits.length], ['FAILED', 'BUYER_UNAUTHORIZED', 0, 0]);

  const garbled = await sync(db, supplier({}, [new SupplierApiError('INVALID_RESPONSE')]), true);
  assert.deepEqual([garbled.status, garbled.processed, garbled.failed], ['COMPLETED', 3, 3]);
});

test('pause, interruption and the request budget keep a checkpoint that resume continues from', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 9);
  await settings(db);

  const first = supplier();
  const started = await startSync(db, 'admin', { full: false });
  first.duringCall(async call => {
    if (call !== 1) return;
    await assert.rejects(controlSync(db, 'admin', started.id, 'resume'), /SYNC_STOPPING|INVALID_STATE/);
    await controlSync(db, 'admin', started.id, 'pause');
  });
  await runSync(first.deps(db), started.id);
  let current = await job(db, started.id);
  assert.deepEqual([current.status, current.processed, current.leaseOwner], ['PAUSED', 3, null]);

  await controlSync(db, 'admin', started.id, 'resume');
  const second = supplier();
  // The process dies part way: the job is left running with a lease that runs out.
  second.duringCall(async call => {
    if (call === 2) {
      await db.supplierSyncJob.update({ where: { id: started.id }, data: { leaseOwner: 'dead-process', leaseExpiresAt: new Date(Date.now() - 1000) } });
    }
  });
  await runSync(second.deps(db), started.id);
  assert.equal((await syncStatus(db)).job?.interrupted, true);

  await controlSync(db, 'admin', started.id, 'resume');
  await settings(db, { requestBudget: 50 });
  const third = supplier();
  await runSync(third.deps(db), started.id);
  current = await job(db, started.id);
  assert.deepEqual([current.status, current.processed, current.updated], ['COMPLETED', 9, 9]);
  assert.deepEqual(third.calls.flat(), ['SY-06', 'SY-07', 'SY-08'], 'nothing before the checkpoint is requested again');
  assert.equal(await db.manufacturerProduct.count(), 9);
  assert.equal(await db.supplierSyncReview.count(), 0);
});

test('a run stops at its request budget and continues when resumed', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 60);
  await settings(db, { batchSize: 10, requestBudget: 50 });
  // One listing request, then each batch costs one detail request and ten price requests. A sync may use 90%.
  const done = await sync(db, supplier());
  assert.deepEqual([done.status, done.reasonCode, done.processed, done.requestsUsed], ['PAUSED', 'BUDGET', 40, 45]);
  // The allowance is shared and daily, so resuming needs a larger one.
  await settings(db, { batchSize: 10, requestBudget: 1000 });
  await controlSync(db, 'admin', done.id, 'resume');
  await runSync(supplier().deps(db), done.id);
  assert.deepEqual([(await job(db, done.id)).status, (await job(db, done.id)).processed], ['COMPLETED', 60]);
});

test('a job no worker ever picked up is shown as interrupted and can be resumed', async t => {
  everything();
  const db = await ownDatabase(t);
  await catalogue(db, 2);
  const started = await startSync(db, 'admin', { full: false });
  assert.equal((await syncStatus(db)).job?.interrupted, false, 'a worker has a moment to claim it');
  await controlSync(db, 'admin', started.id, 'pause');
  await controlSync(db, 'admin', started.id, 'resume');
  // The process died before claiming the job, and the claim window has passed.
  await db.supplierSyncJob.update({ where: { id: started.id }, data: { leaseExpiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await syncStatus(db)).job?.interrupted, true);
  await controlSync(db, 'admin', started.id, 'resume');
  await runSync(supplier().deps(db), started.id);
  assert.equal((await job(db, started.id)).status, 'COMPLETED');
});
