import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { hybridSearch } from '../../lib/retrieval/hybrid';
import { pgVectorStore, statements } from '../../lib/retrieval/vector-store';

/** Synthetic data in a disposable database. Runs with and without pgvector in the image. */
const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());

const schemaSql = readFileSync(__dirname + '/../../scripts/retrieval/vector-schema.sql', 'utf8');
const embedded: string[] = [];
/** A stand-in model: texts that share words point in similar directions. */
const provider = {
  model: 'fake-test', dimensions: 512,
  async embed(texts: string[]) {
    embedded.push(...texts);
    return { tokens: texts.length, vectors: texts.map(text => {
      const vector = new Array<number>(512).fill(0);
      for (const word of text.toLowerCase().split(/\W+/).filter(Boolean)) vector[[...word].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 512, 7)] += 1;
      return vector;
    }) };
  },
};
const installable = async () => (await db.$queryRawUnsafe<unknown[]>("select 1 from pg_available_extensions where name = 'vector'")).length > 0;
const row = (tag: string, description: string) => db.catalogItem.create({ data: { brand: 'Synthetic', partNumber: tag + randomUUID().slice(0, 8), description, unitPrice: 5, category: 'Local' } });

test('without the retrieval schema, search keeps its lexical results', async () => {
  const lexical = [await row('VEC-', 'fallback breaker 250A')];
  const outcome = await hybridSearch({ query: 'breaker', intent: { exactPartNumbers: [], productType: null, currentRatingAmps: null, poles: null, breakingCapacityKa: null }, lexical, limit: 5, semantic: pgVectorStore(db, provider).semanticSource() });
  assert.equal(outcome.results, lexical);
  assert.equal(outcome.semantic, 'unavailable');
  assert.equal(embedded.length, 0, 'nothing is sent to the provider when the store is absent');
});

test('with pgvector, only new or changed rows are embedded and nearest neighbours are returned', async t => {
  if (!await installable()) return t.skip('pgvector is not in this image');
  // The migrations and schema.prisma already differ in a few places, so compare before with after.
  const schemaDiff = () => spawnSync('npx', ['prisma', 'migrate', 'diff', '--from-url', url.href, '--to-schema-datamodel', 'prisma/schema.prisma'], { shell: true, encoding: 'utf8', cwd: __dirname + '/../..' }).stdout;
  const driftBefore = schemaDiff();
  assert.doesNotMatch(driftBefore, /retrieval|product_embedding/);
  t.after(() => db.$executeRawUnsafe('drop schema if exists retrieval cascade'));
  for (const sql of statements(schemaSql)) await db.$executeRawUnsafe(sql);
  const store = pgVectorStore(db, provider);
  assert.equal(await store.semanticSource().available(), false, 'an empty table is not available');

  const pump = await row('VEC-', 'submersible pump starter panel');
  const meter = await row('VEC-', 'revenue energy meter');
  const rows = [pump, meter];
  assert.deepEqual(await store.sync(rows, { maxProducts: 10 }), { embedded: 2, removed: 0, unchanged: 0, tokens: 2 });
  assert.deepEqual(await store.sync(rows, { maxProducts: 10 }), { embedded: 0, removed: 0, unchanged: 2, tokens: 0 });
  assert.equal((await store.sync([pump, { ...meter, description: 'revenue energy meter class 1' }], { maxProducts: 10 })).embedded, 1);
  await assert.rejects(store.sync(rows, { maxProducts: 1 }), /more than 1/);

  const near = await store.semanticSource().nearest('energy meter', 1, new AbortController().signal);
  assert.deepEqual(near.map(item => item.id), [meter.id]);
  await db.catalogItem.delete({ where: { id: meter.id } });
  assert.ok((await store.semanticSource().nearest('energy meter', 5, new AbortController().signal)).every(item => item.id !== meter.id), 'a deleted product cannot surface');
  assert.equal((await store.sync([pump], { maxProducts: 10, removeMissing: true })).removed, 1);

  assert.equal(schemaDiff(), driftBefore, 'the retrieval schema changes nothing Prisma sees');
});

test('creating the extension needs a superuser', async t => {
  if (!await installable()) return t.skip('pgvector is not in this image');
  const name = 'q2c_plain_' + randomUUID().slice(0, 8);
  await db.$executeRawUnsafe(`create role ${name} login password 'x'`);
  await db.$executeRawUnsafe(`grant create on database q2c_test to ${name}`);
  const plainUrl = new URL(url.href); plainUrl.username = name; plainUrl.password = 'x';
  const plain = new PrismaClient({ datasourceUrl: plainUrl.href, log: [] });
  t.after(async () => { await plain.$disconnect(); await db.$executeRawUnsafe(`drop owned by ${name}`); await db.$executeRawUnsafe(`drop role ${name}`); });
  await plain.$executeRawUnsafe(`create schema ${name}_s`);
  await assert.rejects(plain.$executeRawUnsafe(`create extension vector with schema ${name}_s`), /permission denied/);
});
