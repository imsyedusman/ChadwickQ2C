import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { readPreviewSnapshot } from '../../lib/suppliers/reconciliation-store';
import { assertFreshPreview, makePreview } from '../../lib/suppliers/reconciliation';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/q2c_test') {
  throw new Error('Supplier preview tests require a disposable local q2c_test database');
}
const prisma = new PrismaClient({ datasourceUrl: url.href });
test.after(() => prisma.$disconnect());

test('reads bounded catalogue, reviewed aliases and policies, then detects a legacy edit', async () => {
  const key = randomUUID();
  const brand = key + ' legacy';
  const part = '001-' + key;
  const manufacturer = await prisma.manufacturer.create({
    data: { key, name: key, aliases: { create: { alias: brand } } },
  });
  const original = await prisma.catalogItem.create({
    data: { brand, partNumber: part, description: 'Original', unitPrice: 18, labourHours: 2 },
  });
  await prisma.catalogItem.create({ data: { brand, partNumber: part.toLowerCase().replace('001-', '1-'), description: 'Other' } });
  await prisma.manufacturerProduct.create({
    data: { manufacturerId: manufacturer.id, partNumber: part, catalogueId: original.id,
      textPolicies: { create: { field: 'DESCRIPTION', mode: 'OVERRIDE', overrideValue: 'Private', actorId: 'fixture', reason: 'fixture' } } },
  });
  const config = { manufacturerKey: key, verifiedNames: [key] };
  const first = await readPreviewSnapshot(prisma, [part], config);
  assert.equal(first.manufacturerId, manufacturer.id);
  assert.equal(first.snapshot.rows.length, 1);
  assert.equal(first.snapshot.coveragePopulation, 2);
  assert.equal(first.snapshot.links[0].policies[0].overrideValue, 'Private');
  assert.deepEqual(await prisma.catalogItem.findUniqueOrThrow({ where: { id: original.id } }), original);
  const preview = makePreview([part], [{
    manufacturer: key, manufacturerPartNumber: part, supplierReference: null,
    descriptions: [{ locale: 'eng', short: 'Upstream', long: null }], lifecycle: 'UNVERIFIED',
    sourceStatus: { code: null, validFrom: null, expirationDate: null, commercialStatuses: [] },
    etim: [], assets: [], relationships: [], specifications: {},
  }], first.snapshot, { manufacturerId: first.manufacturerId });
  assert.equal(preview.entries[0].fields.DESCRIPTION?.action, 'protected-override');
  assert.doesNotThrow(() => assertFreshPreview(preview, first.snapshot));
  await prisma.catalogItem.update({ where: { id: original.id }, data: { description: 'Edited' } });
  const latest = await readPreviewSnapshot(prisma, [part], config);
  assert.throws(() => assertFreshPreview(preview, latest.snapshot), /STALE_PREVIEW/);
});

test('allows verified fallback aliases without seeding and fails closed on a conflicting persisted alias', async () => {
  const key = randomUUID();
  const brand = key + ' verified';
  const config = { manufacturerKey: key, verifiedNames: [brand] };
  const initial = await readPreviewSnapshot(prisma, ['FALLBACK'], config);
  assert.deepEqual(initial.snapshot.aliases, [{ alias: brand, manufacturerId: initial.manufacturerId }]);
  assert.equal(await prisma.manufacturer.count({ where: { key } }), 0);
  await prisma.manufacturer.create({ data: { key: key + '-other', name: 'Fixture', aliases: { create: { alias: brand } } } });
  await assert.rejects(readPreviewSnapshot(prisma, ['FALLBACK'], config), /MANUFACTURER_ALIAS_CONFLICT/);
});
