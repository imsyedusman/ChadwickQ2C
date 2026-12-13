import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { findKnownReferences, parseCatalogQueryDeterministically, retrieveCatalogProductsFromDb, type CatalogSearchIntent } from '../../lib/catalog-retrieval';
import { loadComparable } from '../../lib/catalogue-evidence-store';
import { readAutomationCrossCheckInputs } from '../../lib/automation-crosscheck';
import { compareProducts, crossCheckAutomation } from '../../lib/technical-evidence';
import type { ReviewedAttribute } from '../../lib/technical-attribute-registry';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());

const registry: ReviewedAttribute[] = [{ system: 'ETIM', version: '9', code: 'FIXTURE-AMPS', name: 'fixture', classes: ['EC1'], reviewStatus: 'pending', checkedAgainst: [], key: 'currentRatingAmps', unit: 'A', reviewedBy: 'fixture', reviewedOn: '2026-12-12' }];
const intent = (over: Partial<CatalogSearchIntent>): CatalogSearchIntent => ({ ...parseCatalogQueryDeterministically(''), ...over });

async function manufacturer() {
  return db.manufacturer.upsert({ where: { key: 'schneider-electric' }, create: { key: 'schneider-electric', name: 'Schneider Electric' }, update: {} });
}
async function product(token: string, description: string, linked?: { amps?: number; lifecycle?: 'DISCONTINUED'; replacements?: string[]; brand?: string; relationships?: { kind: string; targetReference: string }[] }) {
  const partNumber = `${token}-${randomUUID().slice(0, 6)}`.toUpperCase();
  const row = await db.catalogItem.create({ data: { brand: linked?.brand ?? 'Schneider Electric', partNumber, description: `${token} ${description}`, unitPrice: 25, category: 'Local' } });
  if (linked) {
    const maker = await manufacturer();
    await db.manufacturerProduct.create({ data: {
      manufacturerId: maker.id, partNumber, catalogueId: row.id,
      lifecycle: linked.lifecycle ?? 'UNVERIFIED',
      lifecycleEvidence: linked.replacements ? { replacements: linked.replacements.map(targetReference => ({ kind: 'replacement', targetReference })) } : undefined,
      specifications: { schneider: {
        classifications: linked.amps === undefined ? [] : [{ version: '9', classCode: 'EC1', features: [{ code: 'FIXTURE-AMPS', name: 'Rated current', unit: 'A', values: [linked.amps] }] }],
        relationships: linked.relationships ?? [],
      } },
    } });
  }
  return { row, partNumber };
}
const search = (token: string, amps: number, reg = registry) =>
  retrieveCatalogProductsFromDb({ intent: intent({ currentRatingAmps: amps, keywords: [token] }), limit: 10, registry: reg });

test('verified manufacturer ratings outrank descriptions, and a contradicted description is excluded', async () => {
  const token = 'ZV' + randomUUID().slice(0, 8).toUpperCase();
  const verified = await product(token, 'compact breaker', { amps: 100 });
  const described = await product(token, 'compact breaker 100A');
  const contradicted = await product(token, 'compact breaker 100A', { amps: 63 });
  const approved: ReviewedAttribute[] = registry.map(entry => ({ ...entry, reviewStatus: 'approved' }));
  const results = await search(token, 100, approved);
  const ids = results.map(item => item.id);
  assert.equal(ids[0], verified.row.id);
  assert.ok(ids.includes(described.row.id));
  assert.ok(!ids.includes(contradicted.row.id));
  assert.equal(results[0].evidence?.source, 'manufacturer-metadata');
  assert.equal(results[0].evidence?.specs[0].status, 'verified');
  assert.equal(results.find(item => item.id === described.row.id)?.evidence, undefined);
  // Until the mapping is approved, the product that states the value in its description comes first.
  const pending = await search(token, 100);
  // Rows left by other tests may also match the rating, so only this test's products are compared.
  const own = pending.filter(item => [verified, described, contradicted].some(entry => entry.row.id === item.id));
  assert.deepEqual(own.map(item => [item.id, item.matchStatus]), [[described.row.id, 'confirmed'], [verified.row.id, 'review']]);
});

test('without reviewed attribute meanings, retrieval matches the description-only behaviour', async () => {
  const token = 'ZF' + randomUUID().slice(0, 8).toUpperCase();
  const liar = await product(token, 'compact breaker 100A', { amps: 63 });
  const results = await search(token, 100, []);
  assert.ok(results.some(item => item.id === liar.row.id));
  assert.ok(results.every(item => item.evidence === undefined));
});

test('manufacturer data from an unverified link is ignored', async () => {
  const token = 'ZU' + randomUUID().slice(0, 8).toUpperCase();
  const stranger = await product(token, 'compact breaker 100A', { amps: 63, brand: 'Unreviewed Maker' });
  const results = await search(token, 100);
  assert.ok(results.some(item => item.id === stranger.row.id));
  assert.equal(results.find(item => item.id === stranger.row.id)?.evidence, undefined);
});

test('discontinued products carry a lifecycle notice with manufacturer-confirmed replacements only', async () => {
  const token = 'ZL' + randomUUID().slice(0, 8).toUpperCase();
  const old = await product(token, 'obsolete contactor', { lifecycle: 'DISCONTINUED', replacements: ['NEW-REF-1'] });
  const bare = await product(token + 'B', 'obsolete contactor', { lifecycle: 'DISCONTINUED' });
  const [first] = await retrieveCatalogProductsFromDb({ intent: intent({ exactPartNumbers: [old.partNumber] }), limit: 5 });
  assert.equal(first.id, old.row.id);
  assert.deepEqual(first.lifecycleNotice?.replacements, ['NEW-REF-1']);
  const [second] = await retrieveCatalogProductsFromDb({ intent: intent({ exactPartNumbers: [bare.partNumber] }), limit: 5 });
  assert.equal(second.id, bare.row.id);
  assert.deepEqual(second.lifecycleNotice?.replacements, []);
});

test('an exact part number ranks first and is found without any description match', async () => {
  const token = 'ZE' + randomUUID().slice(0, 8).toUpperCase();
  const wanted = await product(token, 'plain item');
  await product(token, 'plain item 100A', { amps: 100 });
  const results = await retrieveCatalogProductsFromDb({ intent: intent({ exactPartNumbers: [wanted.partNumber], currentRatingAmps: 100 }), limit: 5, registry });
  assert.equal(results[0].id, wanted.row.id);
  assert.deepEqual(await findKnownReferences([wanted.partNumber, 'NOT-A-REAL-PART-9']), [wanted.partNumber]);
  assert.deepEqual(await findKnownReferences([wanted.partNumber.toLowerCase()]), [wanted.partNumber.toLowerCase()]);
  assert.deepEqual(await findKnownReferences([]), []);
});

test('retrieval results never carry supplier prices', async () => {
  const token = 'ZP' + randomUUID().slice(0, 8).toUpperCase();
  await product(token, 'priced breaker', { amps: 100 });
  const text = JSON.stringify(await search(token, 100));
  assert.doesNotMatch(text, /netAmount|supplierPrice|listAmount/);
});

test('comparison reads verified links only and states differences without compatibility claims', async () => {
  const token = 'ZC' + randomUUID().slice(0, 8).toUpperCase();
  const a = await product(token, 'one', { amps: 100 });
  const b = await product(token, 'two', { amps: 63 });
  const stranger = await product(token, 'three', { amps: 63, brand: 'Unreviewed Maker' });
  const items = await loadComparable(db, [a.row.id, b.row.id, stranger.row.id]);
  assert.deepEqual(items.map(item => item.hasManufacturerData), [true, true, false]);
  const result = compareProducts(items);
  assert.equal(result.rows[0].status, 'partial');
  assert.doesNotMatch(JSON.stringify(result), /compatib/i);
});

test('the automation cross-check reads rules and manufacturer relationships and writes nothing', async () => {
  const parent = await product('ZX' + randomUUID().slice(0, 6), 'parent', { relationships: [{ kind: 'accessories', targetReference: 'ACC-CONFIRMED' }, { kind: 'mandatory', targetReference: 'ACC-EXTRA' }] });
  await db.pairingRule.create({ data: { ruleType: 'T1-' + randomUUID(), inputPartNumber: parent.partNumber, outputPartNumber: 'ACC-CONFIRMED' } });
  await db.pairingRule.create({ data: { ruleType: 'T2-' + randomUUID(), inputPartNumber: parent.partNumber, outputPartNumber: 'ACC-RULE-ONLY' } });
  const before = await db.pairingRule.count();
  const { pairs, relations } = await readAutomationCrossCheckInputs(db);
  const rows = crossCheckAutomation(pairs, relations).filter(row => row.parent === parent.partNumber);
  assert.deepEqual(rows.map(row => [row.accessory, row.status]).sort(), [['ACC-CONFIRMED', 'confirmed'], ['ACC-EXTRA', 'manufacturer-only'], ['ACC-RULE-ONLY', 'not-confirmed']]);
  assert.equal(await db.pairingRule.count(), before);
});
