import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';

/** Synthetic rows in its own disposable database: Smart Catalogue and SLD matching must judge them identically. */
const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');

test('Smart Catalogue and SLD matching give the same candidates and the same review status', async t => {
  const name = 'q2c_consist_' + randomUUID().slice(0, 8);
  const own = new URL(url.href);
  own.pathname = '/' + name;
  const admin = new PrismaClient({ datasourceUrl: url.href });
  await admin.$executeRawUnsafe(`create database ${name}`);
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL = own.href;
  const deploy = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { shell: true, encoding: 'utf8', cwd: __dirname + '/../..', env: process.env });
  assert.equal(deploy.status, 0, deploy.stdout + deploy.stderr);
  const prisma = (await import('../../lib/prisma')).default;
  const { runIntelligentCatalogSearch } = await import('../../lib/catalog-retrieval');
  const { extractSldRequirements } = await import('../../lib/sld-extractor');
  const { DEFAULT_AI_CONFIG } = await import('../../lib/ai-settings-service');
  t.after(async () => {
    await prisma.$disconnect();
    await admin.$executeRawUnsafe(`drop database ${name} with (force)`);
    await admin.$disconnect();
  });

  const row = (partNumber: string, description: string) => ({ brand: 'Fict', partNumber, description, unitPrice: 1, category: 'Switchboard' });
  await prisma.catalogItem.createMany({ data: [
    row('CON-1', 'Fict 3P CTR 9A AC3 4KW 24VDC'), row('CON-2', 'Fict 3P CTR 9A AC3 4KW 24VAC COIL'),
    row('CON-3', 'Fict contactor 3P 9A AC3'), row('CON-4', 'Fict COIL FOR contactor 9A 3P 24VDC'),
  ] });
  const made = (partNumber: string, brand: string | null) => ({ ...row(partNumber, 'Fict MCB 1P C 16A'), brand });
  await prisma.catalogItem.createMany({ data: [made('MCB-SE', 'Schneider Electric'), made('MCB-NONE', null), made('MCB-NHP', 'NHP'), made('MCB-ABB', 'ABB')] });

  const maker = await runIntelligentCatalogSearch({ query: 'Schneider 16A 1P C curve MCB', useAi: false });
  assert.deepEqual(Object.fromEntries(maker.results.map(item => [item.partNumber, item.matchStatus])),
    { 'MCB-SE': 'confirmed', 'MCB-NONE': 'review', 'MCB-NHP': 'review' }, 'unattributed rows reach review from the database too');

  const query = '9A 3P contactor 24VDC coil';
  const found = await runIntelligentCatalogSearch({ query, useAi: false });
  const expected = [['CON-1', 'confirmed'], ['CON-3', 'review']];
  assert.deepEqual(found.results.map(item => [item.partNumber, item.matchStatus]), expected);
  assert.match(found.message, /1 matched, 1 to review/);

  const reply = { boards: [{ boardKey: 'B', boardName: 'B', devices: [{ role: 'other', label: 'K1', deviceType: 'Contactor', quantity: 1, searchQuery: query }] }] };
  const sld = await extractSldRequirements({
    quoteId: 'q', boardId: 'b', filename: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x'), skipCache: true, apiKey: 'test-key',
    config: { ...DEFAULT_AI_CONFIG, enabled: true, enableSldExtraction: true },
    fetchImpl: (async () => new Response(JSON.stringify({ id: 'r', status: 'completed', output_text: JSON.stringify(reply), usage: {} }), { status: 200 })) as typeof fetch,
  });
  assert.deepEqual(sld.extraction.boards[0].devices[0].matchedCatalogProducts.map(item => [item.partNumber, item.matchStatus]), expected);
});
