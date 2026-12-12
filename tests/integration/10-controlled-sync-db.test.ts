import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { deleteCatalogueProducts } from '../../lib/catalogue-deletion';
import { schneiderManufacturer } from '../../lib/catalogue-brands';
import { makePreview } from '../../lib/suppliers/reconciliation';
import { readPreviewSnapshot } from '../../lib/suppliers/reconciliation-store';
import { applySync, cancelTicket, issueTicket, rollbackSync } from '../../lib/suppliers/sync-store';
import type { SupplierProductDetail } from '../../lib/suppliers/schneider-response';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());

async function fixture() {
  const partNumber = randomUUID();
  const row = await db.catalogItem.create({ data: {
    brand: 'schneider electric', partNumber, description: 'Existing', unitPrice: 49, labourHours: 3, category: 'Local', notes: 'Private',
  } });
  const product: SupplierProductDetail = {
    manufacturer: 'Schneider Electric', manufacturerPartNumber: partNumber, supplierReference: null,
    descriptions: [{ short: 'Synthetic upstream', long: null, locale: 'en-AU' }],
    lifecycle: 'UNVERIFIED', sourceStatus: { code: null, validFrom: null, expirationDate: null, commercialStatuses: [] },
    etim: [], assets: [], relationships: [], specifications: { productSpecifications: { height: 45 } },
  };
  return { row, product, partNumber };
}

async function ticket(fixtures: Awaited<ReturnType<typeof fixture>>[], actor = 'admin') {
  const references = fixtures.map(item => item.partNumber);
  const { snapshot, manufacturerId } = await readPreviewSnapshot(db, references, schneiderManufacturer);
  const products = fixtures.map(item => item.product);
  return issueTicket(actor, makePreview(references, products, snapshot, { manufacturerId }), products)!;
}

const selection = (reference: string) => ({ reference, groups: ['specifications'], name: 'keep', description: 'use:0' });
const reason = 'Synthetic sync test';

test('retention gate and preview ownership precede any write', async () => {
  delete process.env.SCHNEIDER_METADATA_RETENTION_APPROVED;
  const product = await fixture();
  assert.equal(await ticket([product]), undefined);
  await assert.rejects(applySync(db, 'admin', randomUUID(), [selection(product.partNumber)], reason), /RETENTION_DISABLED/);
  process.env.SCHNEIDER_METADATA_RETENTION_APPROVED = 'true';
  const id = await ticket([product]);
  await assert.rejects(applySync(db, 'different actor', id, [selection(product.partNumber)], reason), /INVALID_PREVIEW/);
});

test('concurrent replay applies once, preserves catalogue and quotation data, and rolls back once', async () => {
  const product = await fixture();
  const { partNumber, row } = product;
  const quote = await db.quote.create({ data: { quoteNumber: randomUUID() } });
  const board = await db.board.create({ data: { quoteId: quote.id, name: 'Fixture' } });
  const quoteItem = await db.item.create({ data: { boardId: board.id, name: 'Historical', category: 'Test', partNumber, unitPrice: 123 } });
  const id = await ticket([product]);
  const apply = () => applySync(db, 'admin', id, [selection(partNumber)], reason);
  const [first, replay] = await Promise.all([apply(), apply()]);
  assert.equal(first.id, replay.id);
  assert.equal(first.status, 'APPLIED');
  await assert.rejects(applySync(db, 'admin', id, [selection(partNumber)], 'Different reason'), /REPLAY_CONFLICT/);
  const actual = await db.catalogItem.findUniqueOrThrow({ where: { id: row.id } });
  assert.deepEqual(actual, { ...row, description: 'Synthetic upstream', updatedAt: actual.updatedAt });
  assert.deepEqual(await db.item.findUnique({ where: { id: quoteItem.id } }), quoteItem);
  const canonical = await db.manufacturerProduct.findUniqueOrThrow({ where: { catalogueId: row.id }, include: { textPolicies: true } });
  assert.equal(canonical.revision, 1);
  assert.equal(canonical.activation, 'INACTIVE');
  assert.deepEqual(canonical.specifications, { schneider: { specifications: { productSpecifications: { height: 45 } } } });
  assert.deepEqual(Object.fromEntries(canonical.textPolicies.map(policy => [policy.field, policy.mode])), {
    NAME: 'OVERRIDE', DESCRIPTION: 'MANUFACTURER',
  });
  const reversal = await rollbackSync(db, 'admin', first.id);
  assert.equal((await rollbackSync(db, 'admin', first.id)).id, reversal.id);
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: row.id } })).description, row.description);
  assert.equal(await db.manufacturerProduct.count({ where: { catalogueId: row.id } }), 0);
  await assert.rejects(deleteCatalogueProducts(db, { id: row.id }), /referenced/);
});

test('stale and cancelled previews are recorded without changing products', async () => {
  const product = await fixture();
  const { row, partNumber } = product;
  const stale = await ticket([product]);
  await db.catalogItem.update({ where: { id: row.id }, data: { notes: 'Later edit' } });
  await assert.rejects(applySync(db, 'admin', stale, [selection(partNumber)], reason), /STALE_PREVIEW/);
  const cancelled = await ticket([product]);
  assert.throws(() => cancelTicket('other actor', cancelled), /INVALID_PREVIEW/);
  cancelTicket('admin', cancelled);
  await assert.rejects(applySync(db, 'admin', cancelled, [selection(partNumber)], reason), /CANCELLED/);
  const history = await db.supplierSyncRun.findMany({ where: { idempotencyKey: { in: [stale, cancelled].map(id => 'apply:' + id) } } });
  assert.deepEqual(new Set(history.map(run => run.status)), new Set(['FAILED', 'CANCELLED']));
  assert.equal(await db.manufacturerProduct.count({ where: { catalogueId: row.id } }), 0);
});

test('a failed selection rolls back earlier writes and a later edit prevents compensation', async () => {
  const products = (await Promise.all([fixture(), fixture()])).sort((a, b) => a.partNumber.localeCompare(b.partNumber));
  const [first, second] = products;
  const id = await ticket(products);
  await assert.rejects(applySync(db, 'admin', id, [selection(first.partNumber), { ...selection(second.partNumber), description: 'use:9' }], reason), /INVALID_SELECTION/);
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: first.row.id } })).description, first.row.description);
  const next = await ticket(products);
  const run = await applySync(db, 'admin', next, [selection(first.partNumber)], reason);
  assert.equal(await db.supplierSyncChange.count({ where: { runId: run.id, entityType: 'SKIPPED' } }), 1);
  await db.catalogItem.update({ where: { id: first.row.id }, data: { notes: 'Later edit' } });
  await assert.rejects(rollbackSync(db, 'admin', run.id), /ROLLBACK_CONFLICT/);
  assert.equal((await db.catalogItem.findUniqueOrThrow({ where: { id: first.row.id } })).notes, 'Later edit');
});

test('bulk deletion rejects composite and automation references without deleting any selected item', async () => {
  const protectedProduct = await fixture();
  const freeProduct = await fixture();
  const composite = await db.catalogItem.create({ data: {
    description: 'Composite', components: JSON.stringify([{ partNumber: protectedProduct.partNumber.toUpperCase() }]),
  } });
  const where = { id: { in: [protectedProduct.row.id, freeProduct.row.id] } };
  await assert.rejects(deleteCatalogueProducts(db, where), /referenced/);
  await db.catalogItem.delete({ where: { id: composite.id } });
  await db.pairingRule.create({ data: { ruleType: 'fixture', inputPartNumber: protectedProduct.partNumber, outputPartNumber: 'other' } });
  await assert.rejects(deleteCatalogueProducts(db, where), /referenced/);
  assert.equal(await db.catalogItem.count({ where }), 2);
});

test('competing previews cannot both apply and verified metadata groups can be rolled back', async () => {
  const [source, target] = await Promise.all([fixture(), fixture()]);
  source.product.specifications.logistics = { netHeight: '45 mm', price: 123 };
  source.product.etim = [{ version: '9', classCode: 'EC_TEST', features: [] }];
  source.product.assets = [{ url: 'https://example.se.com/test.png', locales: [], kind: 'image' }];
  source.product.relationships = [{ kind: 'accessories', targetReference: target.partNumber, quantity: 1 }];
  const first = await ticket([source, target]);
  const second = await ticket([source, target]);
  const choices = [{ reference: source.partNumber, groups: ['dimensions', 'classifications', 'assets', 'relationships', 'descriptions'] }];
  const results = await Promise.allSettled([applySync(db, 'admin', first, choices, reason), applySync(db, 'admin', second, choices, reason)]);
  const runs = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  assert.equal(runs.length, 1);
  assert.match(String(results.find(result => result.status === 'rejected')?.reason), /STALE_PREVIEW/);
  const product = await db.manufacturerProduct.findUniqueOrThrow({ where: { catalogueId: source.row.id } });
  assert.deepEqual(product.specifications, { schneider: {
    dimensions: { netHeight: '45 mm' }, classifications: source.product.etim, assets: source.product.assets,
    relationships: source.product.relationships, descriptions: source.product.descriptions,
  } });
  assert.deepEqual(await db.catalogItem.findUnique({ where: { id: source.row.id } }), source.row);
  await rollbackSync(db, 'admin', runs[0].id);
  assert.equal(await db.manufacturerProduct.count({ where: { catalogueId: source.row.id } }), 0);
});
