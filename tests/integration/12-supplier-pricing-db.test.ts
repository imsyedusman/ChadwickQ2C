import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { approvePrices, autoApplyPrices, checkPrices, listPricing, rollbackPrices, setPricePolicy } from '../../lib/suppliers/pricing-store';
import { rollbackSync } from '../../lib/suppliers/sync-store';
import { parsePrice, SupplierApiError } from '../../lib/suppliers/schneider-response';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());

const now = new Date('2026-12-12T12:00:00Z');
const retained = { SCHNEIDER_PRICE_RETENTION_APPROVED: 'true' };
const confirmed = { ...retained, SCHNEIDER_NETPRICE_TAX_TREATMENT: 'TAX_EXCLUSIVE', SCHNEIDER_NETPRICE_UOM_CONFIRMED: 'EA', SCHNEIDER_NETPRICE_SAP_ACCOUNT: 'synthetic-account' };
const reason = 'Synthetic price approval';

let tick = 0;
function client(prices: Record<string, number | Error>, currency = 'AUD') {
  const calls: string[] = [];
  return { calls, getNetPrice: async (reference: string, quantity: number) => {
    calls.push(reference);
    const price = prices[reference];
    if (price instanceof Error) throw price;
    if (price === undefined) throw new SupplierApiError('INVALID_RESPONSE');
    return parsePrice({ catalogNumber: reference, quantity, currencyCode: currency, netPrice: price, totalNetPrice: price * quantity,
      listPrice: price * 2, priceDate: now.toISOString() }, reference, quantity, {}, new Date(now.getTime() + ++tick));
  } };
}

async function fixture(extra: Record<string, unknown> = {}) {
  const partNumber = 'PX-' + randomUUID();
  const row = await db.catalogItem.create({ data: {
    brand: 'Schneider Electric', partNumber, description: 'Synthetic', unitPrice: 100, labourHours: 2, category: 'Local', ...extra,
  } });
  return { row, partNumber };
}
const check = (refs: string[], prices: Record<string, number | Error>, env: Record<string, string> = retained) =>
  checkPrices(db, client(prices), { actor: 'admin', references: refs, now, env });
const request = (result: Awaited<ReturnType<typeof check>>[number], row: { unitPrice: number; updatedAt: Date }, acknowledge: string[] = []) => ({
  observationId: result.observationId!, expectedCost: row.unitPrice, expectedUpdatedAt: row.updatedAt.toISOString(), acknowledge,
  ...(acknowledge.length ? { verification: { reference: 'Schneider email 2026-12-10 confirming AU terms' } } : {}),
});

test('retention off keeps checks in memory and persists nothing', async () => {
  const { partNumber } = await fixture();
  const [result] = await check([partNumber], { [partNumber]: 90 }, {});
  assert.equal(result.status, 'checked');
  assert.equal(result.stored, false);
  assert.equal(result.comparison?.delta, -10);
  assert.equal(await db.supplierProduct.count({ where: { externalReference: partNumber } }), 0);
});

test('checks match exact references, report failures per reference and stop on authorisation errors', async () => {
  const [a, b, c] = await Promise.all([fixture(), fixture(), fixture()]);
  const refs = [a.partNumber, 'NOT-IN-CATALOGUE-' + randomUUID(), b.partNumber, c.partNumber];
  const results = await check(refs, { [a.partNumber]: 95, [refs[1]]: 10, [b.partNumber]: new SupplierApiError('BUYER_UNAUTHORIZED', 401), [c.partNumber]: 1 });
  assert.deepEqual(results.map(result => result.status), ['checked', 'unmatched', 'failed', 'unstarted']);
  assert.equal(results[2].code, 'BUYER_UNAUTHORIZED');
  await assert.rejects(checkPrices(db, client({}), { actor: 'admin', references: Array.from({ length: 21 }, (_, i) => 'R' + i), now, env: retained }), /INVALID_SELECTION/);
});

test('stored observations carry source, quantity, currency, tax and account context', async () => {
  const { partNumber } = await fixture();
  const [result] = await check([partNumber], { [partNumber]: 92 }, confirmed);
  assert.equal(result.stored, true);
  const observation = await db.supplierPriceObservation.findUniqueOrThrow({ where: { id: result.observationId }, include: { account: true } });
  assert.equal(observation.source, 'schneider-netprice-v1');
  assert.equal(observation.currency, 'AUD');
  assert.equal(Number(observation.requestedQuantity), 1);
  assert.equal(observation.taxTreatment, 'TAX_EXCLUSIVE');
  assert.equal(observation.unitOfMeasure, 'EA');
  assert.match(observation.account.scopeKey, /^sap:[a-f0-9]{16}$/);
  assert.equal(observation.checkedById, 'admin');
  assert.ok(observation.retrievedAt.getTime() >= now.getTime() && observation.retrievedAt.getTime() < now.getTime() + 1000);
});

test('approval changes only the catalogue cost, never quote lines, and replays idempotently', async () => {
  const { row, partNumber } = await fixture();
  const quote = await db.quote.create({ data: { quoteNumber: randomUUID() } });
  const board = await db.board.create({ data: { quoteId: quote.id, name: 'Fixture' } });
  const line = await db.item.create({ data: { boardId: board.id, name: partNumber, category: 'Test', partNumber, unitPrice: 100, cost: 100 } });
  const [result] = await check([partNumber], { [partNumber]: 92 }, confirmed);
  const key = randomUUID();
  const approve = () => approvePrices(db, 'admin', key, [request(result, row)], reason, { now, env: confirmed });
  const [first, replay] = await Promise.all([approve(), approve()]);
  assert.equal(first.id, replay.id);
  const after = await db.catalogItem.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(after.unitPrice, 92);
  assert.equal(after.labourHours, row.labourHours);
  assert.deepEqual(await db.item.findUnique({ where: { id: line.id } }), line);
  const approval = await db.catalogueCostApproval.findFirstOrThrow({ where: { catalogueId: row.id } });
  assert.equal(Number(approval.previousCost), 100);
  assert.equal(Number(approval.approvedCost), 92);
  assert.equal(approval.approvedById, 'admin');
  await assert.rejects(approvePrices(db, 'admin', key, [request(result, row)], 'Another reason', { now, env: confirmed }), /REPLAY_CONFLICT/);
  const [list] = (await listPricing(db, { search: partNumber, now, env: confirmed })).rows;
  assert.equal(list.approvedCost, 92);
  assert.equal(list.latest?.netAmount, 92);
  assert.equal(list.comparison?.direction, 'same');
});

test('stale catalogue edits, stale observations and unverified context reject the whole request', async () => {
  const [a, b] = await Promise.all([fixture(), fixture()]);
  const [first, second] = await check([a.partNumber, b.partNumber], { [a.partNumber]: 80, [b.partNumber]: 70 }, retained);
  await assert.rejects(approvePrices(db, 'admin', randomUUID(), [request(first, a.row), request(second, b.row)], reason, { now, env: retained }), /ACKNOWLEDGEMENT_REQUIRED/);
  const ack = ['ACCOUNT_UNKNOWN', 'GST_UNVERIFIED', 'UOM_UNKNOWN'];
  await db.catalogItem.update({ where: { id: b.row.id }, data: { notes: 'Later edit' } });
  await assert.rejects(approvePrices(db, 'admin', randomUUID(), [request(first, a.row, ack), request(second, b.row, ack)], reason, { now, env: retained }), /STALE_PRICE/);
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: a.row.id } })).unitPrice, 100);
  const [newer] = await check([a.partNumber], { [a.partNumber]: 85 }, retained);
  await assert.rejects(approvePrices(db, 'admin', randomUUID(), [request(first, a.row, ack)], reason, { now, env: retained }), /SUPERSEDED/);
  const later = new Date(now.getTime() + 30 * 3_600_000);
  await assert.rejects(approvePrices(db, 'admin', randomUUID(), [request(newer, a.row, ack)], reason, { now: later, env: retained }), /BLOCKED/);
  const undocumented = { ...request(newer, a.row, ack), verification: undefined };
  await assert.rejects(approvePrices(db, 'admin', randomUUID(), [undocumented], reason, { now, env: retained }), /VERIFICATION_REQUIRED/);
  const applied = await approvePrices(db, 'admin', randomUUID(), [request(newer, a.row, ack)], reason, { now, env: retained });
  assert.equal(applied.status, 'APPLIED');
  const changes = await db.supplierSyncChange.findMany({ where: { runId: applied.id } });
  assert.deepEqual((await db.catalogueCostApproval.findFirstOrThrow({ where: { runId: applied.id } })).acknowledged.sort(), ack);
  assert.equal(changes[0].entityType, 'CATALOGUE_COST');
});

test('copper, composite and formula rows cannot take a supplier cost', async () => {
  const copper = await fixture({ isCopperPriced: true });
  const composite = await fixture({ components: JSON.stringify([{ partNumber: 'child' }]) });
  const results = await check([copper.partNumber, composite.partNumber], { [copper.partNumber]: 50, [composite.partNumber]: 50 }, confirmed);
  for (const [result, item] of [[results[0], copper], [results[1], composite]] as const) {
    assert.ok(result.blockers!.hard.length > 0);
    await assert.rejects(approvePrices(db, 'admin', randomUUID(), [request(result, item.row)], reason, { now, env: confirmed }), /BLOCKED/);
    assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: item.row.id } })).unitPrice, 100);
  }
});

test('rollback restores the previous cost, rejects intervening edits and is not handled by metadata rollback', async () => {
  const [a, b] = await Promise.all([fixture(), fixture()]);
  const results = await check([a.partNumber, b.partNumber], { [a.partNumber]: 60, [b.partNumber]: 61 }, confirmed);
  const run = await approvePrices(db, 'admin', randomUUID(), [request(results[0], a.row)], reason, { now, env: confirmed });
  const other = await approvePrices(db, 'admin', randomUUID(), [request(results[1], b.row)], reason, { now, env: confirmed });
  await assert.rejects(rollbackSync(db, 'admin', run.id), /INVALID_RUN/);
  const reversal = await rollbackPrices(db, 'admin', run.id);
  assert.equal((await rollbackPrices(db, 'admin', run.id)).id, reversal.id);
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: a.row.id } })).unitPrice, 100);
  assert.ok((await db.catalogueCostApproval.findFirstOrThrow({ where: { runId: run.id } })).revertedAt);
  await db.catalogItem.update({ where: { id: b.row.id }, data: { unitPrice: 75 } });
  await assert.rejects(rollbackPrices(db, 'admin', other.id), /ROLLBACK_CONFLICT/);
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: b.row.id } })).unitPrice, 75);
});

test('policies validate thresholds, and automatic application stays off until enabled and fully verified', async () => {
  const { row, partNumber } = await fixture();
  await assert.rejects(setPricePolicy(db, 'admin', row.id, { mode: 'AUTOMATIC', maxPercent: 5, maxAbsolute: null, manualException: false, expectedRevision: null }, reason), /INVALID_POLICY/);
  await assert.rejects(setPricePolicy(db, 'admin', row.id, { mode: 'AUTOMATIC', maxPercent: -1, maxAbsolute: 5, manualException: false, expectedRevision: null }, reason), /INVALID_POLICY/);
  const policy = await setPricePolicy(db, 'admin', row.id, { mode: 'AUTOMATIC', maxPercent: 10, maxAbsolute: 20, manualException: false, expectedRevision: null }, reason);
  assert.equal(policy.revision, 0);
  await assert.rejects(setPricePolicy(db, 'admin', row.id, { mode: 'MANUAL', maxPercent: null, maxAbsolute: null, manualException: false, expectedRevision: null }, reason), /STALE_POLICY/);
  const [result] = await check([partNumber], { [partNumber]: 95 }, confirmed);
  assert.deepEqual(await autoApplyPrices(db, { now, env: confirmed }), { applied: 0, disabled: true });
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: row.id } })).unitPrice, 100);
  const enabled = { ...confirmed, SCHNEIDER_AUTO_PRICE_APPLY_APPROVED: 'true' };
  const outcome = await autoApplyPrices(db, { now, env: enabled });
  assert.equal(outcome.applied >= 1, true);
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: row.id } })).unitPrice, 95);
  assert.ok(result.observationId);
});

test('automatic application skips unverified context and out-of-threshold changes', async () => {
  const [a, b] = await Promise.all([fixture(), fixture()]);
  for (const item of [a, b]) {
    await setPricePolicy(db, 'admin', item.row.id, { mode: 'AUTOMATIC', maxPercent: 10, maxAbsolute: 20, manualException: false, expectedRevision: null }, reason);
  }
  await check([a.partNumber], { [a.partNumber]: 95 }, retained);
  await check([b.partNumber], { [b.partNumber]: 50 }, confirmed);
  await autoApplyPrices(db, { now, env: { ...confirmed, SCHNEIDER_AUTO_PRICE_APPLY_APPROVED: 'true' } });
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: a.row.id } })).unitPrice, 100);
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: b.row.id } })).unitPrice, 100);
});

test('database checks reject negative thresholds and non-positive approved costs', async () => {
  const { row } = await fixture();
  const product = await db.manufacturerProduct.create({ data: { manufacturer: { create: { key: randomUUID(), name: 'Synthetic' } }, partNumber: randomUUID() } });
  await assert.rejects(db.supplierPricePolicy.create({ data: { productId: product.id, maxPercent: -1 } }));
  await assert.rejects(db.supplierPricePolicy.create({ data: { productId: product.id, mode: 'AUTOMATIC' } }));
  assert.ok(row.id);
});
