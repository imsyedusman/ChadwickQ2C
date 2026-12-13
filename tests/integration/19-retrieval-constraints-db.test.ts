import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';

/**
 * Synthetic rows: far more near-misses than the general candidate query reads. Uses its own disposable database,
 * because which rows a limited read returns depends on everything else in the table.
 */
const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');

test('matching products are found however many other rows share a word or a rating', async t => {
  const name = 'q2c_crowd_' + randomUUID().slice(0, 8);
  const own = new URL(url.href);
  own.pathname = '/' + name;
  const admin = new PrismaClient({ datasourceUrl: url.href });
  await admin.$executeRawUnsafe(`create database ${name}`);
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL = own.href;
  const deploy = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { shell: true, encoding: 'utf8', cwd: __dirname + '/../..', env: process.env });
  assert.equal(deploy.status, 0, deploy.stdout + deploy.stderr);
  // Loaded only now, so that the application client connects to this database.
  const prisma = (await import('../../lib/prisma')).default;
  const { parseCatalogQueryDeterministically, retrieveCatalogProductsFromDb } = await import('../../lib/catalog-retrieval');
  t.after(async () => {
    await prisma.$disconnect();
    await admin.$executeRawUnsafe(`drop database ${name} with (force)`);
    await admin.$disconnect();
  });

  // Prisma reads a limited page in id order and ids are otherwise random, so fixed ids place every near-miss first.
  const row = (description: string, index: number) => ({ id: `${index < 900 ? 'a' : 'z'}-${String(index).padStart(3, '0')}`, brand: 'Crowd', partNumber: `CROWD-${index}`, description, unitPrice: 1, category: 'Local' });
  await prisma.catalogItem.createMany({ data: Array.from({ length: 700 }, (_, i) => row(i % 2 ? 'Fict MCB 1P 63A 6kA' : 'Fict isolator 4P 63A', i)) });
  await prisma.catalogItem.createMany({ data: [row('Fict iID 4P 63A 30mA RCCB', 901), row('Fict MCB 3P 63A 6kA', 902)] });

  const general = await prisma.catalogItem.findMany({ where: { OR: [{ description: { contains: 'MCB', mode: 'insensitive' } }, { description: { contains: '63A', mode: 'insensitive' } }] }, take: 300, select: { description: true } });
  assert.ok(!general.some(item => item.description === 'Fict MCB 3P 63A 6kA'), 'precondition: the general candidate read is crowded');

  const find = async (query: string) => (await retrieveCatalogProductsFromDb({ intent: parseCatalogQueryDeterministically(query), limit: 10, registry: [] }))
    .map(item => item.description);
  assert.deepEqual(await find('63A 4P RCD 30mA'), ['Fict iID 4P 63A 30mA RCCB']);
  assert.deepEqual(await find('63A 3P MCB'), ['Fict MCB 3P 63A 6kA']);
});
