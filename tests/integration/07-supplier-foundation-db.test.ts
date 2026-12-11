import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { findCatalogueMatch } from '../../lib/suppliers/catalogue-identity';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/q2c_test') {
  throw new Error('Supplier integration tests require a disposable local q2c_test database');
}
const prisma = new PrismaClient({ datasourceUrl: url.href });
test.after(() => prisma.$disconnect());

test('links canonical product data without rewriting legacy catalogue content and supports indexed technical lookup', async () => {
  const code = randomUUID();
  const legacy = await prisma.catalogItem.create({
    data: { brand: code, partNumber: '001-A', description: 'Existing wording', unitPrice: 75, labourHours: 1.5,
      components: { sample: true }, isAutoAdd: true },
  });
  await prisma.catalogItem.create({ data: { brand: code, partNumber: '001-a', description: 'Case variant' } });
  const manufacturer = await prisma.manufacturer.create({ data: { key: code, name: 'Fixture', aliases: { create: { alias: code } } } });
  assert.deepEqual(await findCatalogueMatch(prisma, { manufacturerId: manufacturer.id, partNumber: '001-A' }), {
    status: 'matched', catalogueId: legacy.id,
  });
  const product = await prisma.manufacturerProduct.create({
    data: {
      manufacturerId: manufacturer.id, partNumber: '001-A', catalogueId: legacy.id, manufacturerName: 'Factory name',
      manufacturerDescription: 'Factory description', specifications: { logistics: { level: 1 } },
      textPolicies: { create: { field: 'DESCRIPTION', mode: 'OVERRIDE', overrideValue: 'Chadwick', reason: 'Customer wording', actorId: 'test-estimator' } },
      attributes: { create: { definition: { create: { system: 'ETIM', version: '9', code: code, name: 'Current' } }, position: 0, numericValue: '16.5', unit: 'A' } },
      assets: { create: { kind: 'image', url: 'https://example.com/fixture.png' } },
      relationships: { create: { kind: 'REPLACEMENT', targetManufacturerId: manufacturer.id, targetPartNumber: 'NEXT', quantity: 2, groupKey: '1' } },
    },
    include: { textPolicies: true },
  });
  assert.equal(product.activation, 'INACTIVE');
  assert.equal(product.lifecycle, 'UNVERIFIED');
  assert.equal(product.textPolicies[0].overrideValue, 'Chadwick');
  const attributes = await prisma.productTechnicalAttribute.findMany({
    where: { definition: { system: 'ETIM', code }, numericValue: { gte: new Prisma.Decimal(16) }, unit: 'A' },
  });
  assert.equal(attributes[0].productId, product.id);
  assert.deepEqual(await prisma.catalogItem.findUniqueOrThrow({ where: { id: legacy.id } }), legacy);
  await assert.rejects(prisma.manufacturerProduct.create({
    data: { manufacturerId: manufacturer.id, partNumber: '001-A' },
  }), { code: 'P2002' });
  await assert.rejects(prisma.manufacturerProduct.create({
    data: { manufacturerId: manufacturer.id, partNumber: 'SECOND', catalogueId: legacy.id },
  }), { code: 'P2002' });
  await prisma.manufacturerProduct.update({ where: { id: product.id }, data: { lifecycle: 'DISCONTINUED', activation: 'RETIRED' } });
  assert.ok(await prisma.catalogItem.findUnique({ where: { id: legacy.id } }));
});

test('stores independent account-specific price observations and reversible audit references', async () => {
  const key = randomUUID();
  const manufacturer = await prisma.manufacturer.create({ data: { key, name: 'Test Manufacturer' } });
  const supplier = await prisma.supplier.create({ data: { key, name: 'Test Supplier' } });
  const otherSupplier = await prisma.supplier.create({ data: { key: randomUUID(), name: 'Another Supplier' } });
  const product = await prisma.manufacturerProduct.create({ data: { manufacturerId: manufacturer.id, partNumber: 'Fixture' } });
  const external = await prisma.supplierProduct.create({ data: { supplierId: supplier.id, productId: product.id, externalReference: 'S-001' } });
  const account = await prisma.supplierAccount.create({ data: { supplierId: supplier.id, scopeKey: 'account-a' } });
  const independent = await prisma.supplierAccount.create({ data: { supplierId: supplier.id, scopeKey: 'account-b' } });
  const wrong = await prisma.supplierAccount.create({ data: { supplierId: otherSupplier.id, scopeKey: 'account-a' } });
  const base = {
    supplierId: supplier.id, supplierProductId: external.id, accountId: account.id, currency: 'AUD',
    requestedQuantity: '20', netAmount: '12.345678', retrievedAt: new Date('2026-12-11T01:00:00Z'),
  };
  const first = await prisma.supplierPriceObservation.create({ data: base });
  await prisma.supplierPriceObservation.create({ data: { ...base, accountId: independent.id } });
  await prisma.supplierPriceObservation.create({ data: { ...base, retrievedAt: new Date('2026-12-12T01:00:00Z'), netAmount: '12.50' } });
  assert.equal(first.netAmount.toString(), '12.345678');
  assert.equal(first.taxTreatment, 'UNVERIFIED');
  assert.equal(first.unitOfMeasure, null);
  assert.equal(first.sourcePriceDate, null);
  assert.equal(await prisma.supplierPriceObservation.count({ where: { accountId: account.id } }), 2);
  await assert.rejects(prisma.supplierPriceObservation.create({ data: { ...base, accountId: wrong.id } }), { code: 'P2003' });

  const run = await prisma.supplierSyncRun.create({ data: { supplierId: supplier.id, idempotencyKey: 'fixture', actorId: 'test-estimator' } });
  const change = await prisma.supplierSyncChange.create({
    data: { runId: run.id, sequence: 1, entityType: 'ManufacturerProduct', entityId: product.id, before: { lifecycle: 'UNVERIFIED' }, after: { lifecycle: 'CURRENT' }, expectedRevision: 0 },
  });
  const rollback = await prisma.supplierSyncRun.create({
    data: { supplierId: supplier.id, idempotencyKey: 'fixture-revert', revertsRunId: run.id, actorId: 'test-estimator' },
  });
  assert.equal(change.expectedRevision, 0);
  assert.equal(run.status, 'PREVIEW');
  assert.equal(rollback.revertsRunId, run.id);
  await assert.rejects(prisma.supplierSyncRun.create({ data: { supplierId: supplier.id, idempotencyKey: 'fixture' } }), { code: 'P2002' });
});
