import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { listProducts } from '../../lib/catalogue-products';
import { parseCatalogueQuery } from '../../lib/catalogue-query';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/q2c_test') {
  throw new Error('Catalogue product tests require a disposable local q2c_test database');
}
const prisma = new PrismaClient({ datasourceUrl: url.href });
const key = 'cat-' + randomUUID().slice(0, 8);

const row = (partNumber: string | null, brand: string | null, extra: object = {}) =>
  ({ partNumber, brand, description: 'Item ' + partNumber, category: key, subcategory: 'Switches', unitPrice: 1, ...extra });

test.before(async () => {
  await prisma.catalogItem.createMany({ data: [
    row(`${key}-AAA`, 'NHP', { unitPrice: 30, description: `Mentions ${key}-ZZ9` }),
    row(`${key}-BBB`, 'nhp', { unitPrice: 10, subcategory: 'Switches > Isolators' }),
    row(`${key}-ZZ9`, 'Acme', { unitPrice: 20, subcategory: 'SwitchesOther' }),
    row(`${key}-CCC`, 'acme'),
    row(null, null),
    ...Array.from({ length: 60 }, (_, index) => row(`${key}-P${String(index).padStart(3, '0')}`, 'Bulk')),
  ] });
});
test.after(async () => {
  await prisma.catalogItem.deleteMany({ where: { category: key } });
  await prisma.$disconnect();
});

const list = (query: string) => listProducts(prisma, parseCatalogueQuery(new URLSearchParams(`category=${key}&${query}`)));

test('pages 50 rows by default, keeps pages disjoint and clamps past the end', async () => {
  const first = await list('');
  const second = await list('page=2');
  const beyond = await list('page=99');
  assert.equal(first.total, 65);
  assert.equal(first.items.length, 50);
  assert.equal(second.items.length, 15);
  assert.equal(beyond.page, 2);
  assert.equal(new Set([...first.items, ...second.items].map(item => item.id)).size, 65);
});

test('a manufacturer filter covers its reviewed spellings and nothing else', async () => {
  assert.deepEqual((await list('brand=NHP')).items.map(item => item.brand).sort(), ['NHP', 'nhp']);
  assert.deepEqual((await list('brand=Acme')).items.map(item => item.brand), ['Acme']);
  assert.equal((await list('brand=__none')).total, 1);
});

test('subcategory filtering includes nested paths but not lookalike names', async () => {
  const result = await list('subcategory=Switches&pageSize=200');
  assert.equal(result.total, 64);
  assert.ok(result.items.some(item => item.subcategory === 'Switches > Isolators'));
  assert.ok(!result.items.some(item => item.subcategory === 'SwitchesOther'));
});

test('search puts the exact part number first, including rows without part numbers', async () => {
  const result = await list(`search=${key.toUpperCase()}-ZZ9`);
  assert.deepEqual(result.items.map(item => item.partNumber), [`${key}-ZZ9`, `${key}-AAA`]);
  assert.equal(result.total, 2);
  const next = await list(`search=${key}-ZZ9&pageSize=1&page=2`);
  assert.deepEqual(next.items.map(item => item.partNumber), [`${key}-AAA`]);
});

test('an explicit sort overrides relevance', async () => {
  const result = await list('brand=NHP&sort=unitPrice&direction=desc');
  assert.deepEqual(result.items.map(item => item.unitPrice), [30, 10]);
});

test('filter options carry counts that respect the other filters', async () => {
  const result = await list('brand=NHP');
  assert.equal(result.brands.find(group => group.name === 'NHP')?.count, 2);
  assert.equal(result.brands.find(group => group.name === 'Bulk')?.count, 60);
  assert.deepEqual(result.subcategories, [{ value: 'Switches', count: 2 }, { value: 'Switches > Isolators', count: 1 }]);
  assert.ok(result.summary.products >= 65);
});
