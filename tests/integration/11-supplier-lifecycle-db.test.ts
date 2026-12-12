import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { schneiderManufacturer } from '../../lib/catalogue-brands';
import { withCatalogueLifecycle, readBoardLifecycle } from '../../lib/catalogue-lifecycle';
import { applyLifecycle, rollbackLifecycle } from '../../lib/suppliers/lifecycle-store';
import { makePreview } from '../../lib/suppliers/reconciliation';
import { readPreviewSnapshot } from '../../lib/suppliers/reconciliation-store';
import type { SupplierProductDetail } from '../../lib/suppliers/schneider-response';
import { issueTicket } from '../../lib/suppliers/sync-store';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());
const reason = 'Synthetic catalogue approval';
const config = { category: 'Switchboard', subcategory: 'Contactors', labourHours: 2, unitPrice: 147,
  approvedCost: true, configuration: 'STANDARD' };
function fixture(status = 'core_product'): SupplierProductDetail {
  return {
    manufacturer: 'Schneider Electric', manufacturerPartNumber: randomUUID(), supplierReference: null,
    descriptions: [{ locale: 'en-AU', short: 'Synthetic supplier description', long: null }], lifecycle: 'UNVERIFIED',
    sourceStatus: { code: status, validFrom: null, expirationDate: null, commercialStatuses: [] },
    etim: [], assets: [], specifications: {}, relationships: [],
  };
}
async function preview(products: SupplierProductDetail[]) {
  const references = products.map(item => item.manufacturerPartNumber);
  const { manufacturerId, snapshot } = await readPreviewSnapshot(db, references, schneiderManufacturer);
  return makePreview(references, products, snapshot, { manufacturerId });
}
async function ticket(...products: SupplierProductDetail[]) {
  return issueTicket('admin', await preview(products), products)!;
}
const whereFor = (product: SupplierProductDetail) => ({ partNumber: product.manufacturerPartNumber });

test('candidate discovery is read-only, then activation is retention-gated and reversible', async () => {
  const product = fixture();
  const reference = product.manufacturerPartNumber;
  delete process.env.SCHNEIDER_METADATA_RETENTION_APPROVED;
  assert.equal((await preview([product])).entries[0].status, 'new-candidate');
  assert.equal(await db.catalogItem.count({ where: whereFor(product) }), 0);
  assert.equal(await ticket(product), undefined);
  const choice = { reference, activation: { ...config, nameOverride: 'Chadwick label' } };
  await assert.rejects(applyLifecycle(db, 'admin', randomUUID(), [choice], reason), /RETENTION_DISABLED/);
  process.env.SCHNEIDER_METADATA_RETENTION_APPROVED = 'true';
  const id = await ticket(product);
  await assert.rejects(applyLifecycle(db, 'someone-else', id, [choice], reason), /INVALID_PREVIEW/);
  const first = await applyLifecycle(db, 'admin', id, [choice], reason);
  const replay = await applyLifecycle(db, 'admin', id, [choice], reason);
  assert.equal(first.id, replay.id);
  const activated = await db.catalogItem.findFirstOrThrow({ where: whereFor(product) });
  assert.deepEqual([activated.unitPrice, activated.labourHours, activated.description, activated.brand],
    [147, 2, 'Synthetic supplier description', 'Schneider Electric']);
  assert.equal(activated.isAutoAdd, false);
  const canonical = await db.manufacturerProduct.findUniqueOrThrow({
    where: { catalogueId: activated.id }, include: { textPolicies: { orderBy: { field: 'asc' } } },
  });
  assert.equal(canonical.activation, 'ACTIVE');
  assert.equal(canonical.lifecycle, 'CURRENT');
  assert.ok(canonical.lifecycleRetrievedAt);
  assert.deepEqual(canonical.textPolicies.map(item => [item.field, item.mode, item.overrideValue]),
    [['NAME', 'OVERRIDE', 'Chadwick label'], ['DESCRIPTION', 'MANUFACTURER', null]]);
  const reversal = await rollbackLifecycle(db, 'admin', first.id);
  assert.equal((await rollbackLifecycle(db, 'admin', first.id)).id, reversal.id);
  assert.equal(await db.catalogItem.count({ where: whereFor(product) }), 0);
});

test('competing previews and ambiguous manufacturer identity cannot create duplicates', async () => {
  const product = fixture();
  const reference = product.manufacturerPartNumber;
  const [first, second] = await Promise.all([ticket(product), ticket(product)]);
  const apply = (id: string) => applyLifecycle(db, 'admin', id, [{ reference, activation: config }], reason);
  const results = await Promise.allSettled([apply(first), apply(second)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(await db.catalogItem.count({ where: whereFor(product) }), 1);
  const unknown = fixture();
  await db.catalogItem.create({ data: { partNumber: unknown.manufacturerPartNumber, description: 'Brand unresolved' } });
  assert.equal((await preview([unknown])).entries[0].status, 'ambiguous');
  assert.equal(await ticket(unknown), undefined);
});

test('bulk review is atomic and an unverified product cannot be activated', async () => {
  const available = fixture();
  const uncertain = fixture('old_product');
  await assert.rejects(applyLifecycle(db, 'admin', await ticket(available, uncertain), [
    { reference: available.manufacturerPartNumber, activation: config }, { reference: uncertain.manufacturerPartNumber, activation: config },
  ], reason), /ACTIVATION_UNVERIFIED/);
  assert.equal(await db.catalogItem.count({ where: { partNumber: { in: [available.manufacturerPartNumber, uncertain.manufacturerPartNumber] } } }), 0);
  await applyLifecycle(db, 'admin', await ticket(available, uncertain), [available, uncertain].map(product => ({
    reference: product.manufacturerPartNumber,
  })), reason);
  const active = await applyLifecycle(db, 'admin', await ticket(available), [{ reference: available.manufacturerPartNumber, activation: config }], reason);
  await rollbackLifecycle(db, 'admin', active.id);
  const candidate = await db.manufacturerProduct.findFirstOrThrow({ where: whereFor(available) });
  assert.equal(candidate.catalogueId, null);
  assert.equal(candidate.lifecycle, 'CURRENT');
});

test('discontinuation displays only confirmed successors and leaves estimating snapshots untouched', async () => {
  const product = fixture('discontinued');
  product.relationships = [
    { kind: 'followup', targetReference: 'CONFIRMED', quantity: 1 },
    { kind: 'accessories', targetReference: 'ACCESSORY', quantity: null },
  ];
  const reference = product.manufacturerPartNumber;
  const catalogue = await db.catalogItem.create({ data: {
    partNumber: reference, brand: 'schneider electric', description: 'Original', unitPrice: 42, labourHours: 6,
  } });
  const quote = await db.quote.create({ data: { quoteNumber: randomUUID() } });
  const board = await db.board.create({ data: { quoteId: quote.id, name: 'Fixture' } });
  const item = await db.item.create({ data: { boardId: board.id, name: reference, partNumber: reference, category: 'Switchboard',
    description: 'Quoted', unitPrice: 92 } });
  const run = await applyLifecycle(db, 'admin', await ticket(product), [{ reference }], reason);
  const warnings = await readBoardLifecycle(db, [reference]);
  assert.deepEqual(warnings, [{ reference, replacements: ['CONFIRMED'] }]);
  assert.deepEqual(await db.catalogItem.findUnique({ where: { id: catalogue.id } }), catalogue);
  assert.deepEqual(await db.item.findUnique({ where: { id: item.id } }), item);
  await rollbackLifecycle(db, 'admin', run.id);
  assert.deepEqual(await withCatalogueLifecycle(db, [catalogue]), [catalogue]);
});

test('an activation used by a quotation cannot be rolled back', async () => {
  const product = fixture();
  const reference = product.manufacturerPartNumber;
  const run = await applyLifecycle(db, 'admin', await ticket(product), [{ reference, activation: config }], reason);
  const catalog = await db.catalogItem.findFirstOrThrow({ where: whereFor(product) });
  const quote = await db.quote.create({ data: { quoteNumber: randomUUID() } });
  const board = await db.board.create({ data: { quoteId: quote.id, name: 'Fixture' } });
  await db.item.create({ data: { boardId: board.id, name: 'Historical', partNumber: reference, category: 'Switchboard' } });
  await assert.rejects(rollbackLifecycle(db, 'admin', run.id), /ROLLBACK_CONFLICT/);
  assert.deepEqual(await db.catalogItem.findUnique({ where: { id: catalog.id } }), catalog);
});

test('inconclusive observations preserve previously confirmed lifecycle evidence', async () => {
  const product = fixture('discontinued');
  const reference = product.manufacturerPartNumber;
  await applyLifecycle(db, 'admin', await ticket(product), [{ reference }], reason);
  const before = await db.manufacturerProduct.findFirstOrThrow({ where: whereFor(product) });
  product.sourceStatus.code = 'old_product';
  await applyLifecycle(db, 'admin', await ticket(product), [{ reference }], reason);
  const after = await db.manufacturerProduct.findUniqueOrThrow({ where: { id: before.id } });
  assert.equal(after.lifecycle, 'DISCONTINUED');
  assert.deepEqual(after.lifecycleEvidence, before.lifecycleEvidence);
  assert.deepEqual(after.lifecycleRetrievedAt, before.lifecycleRetrievedAt);
});
