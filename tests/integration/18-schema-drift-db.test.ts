import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';

/** The migrations and schema.prisma must describe the same database. Synthetic rows in a disposable database only. */
const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');
const db = new PrismaClient({ datasourceUrl: url.href });
test.after(() => db.$disconnect());

const prisma = (...args: string[]) => spawnSync('npx', ['prisma', ...args], {
  shell: true, encoding: 'utf8', cwd: __dirname + '/../..', env: { ...process.env, DATABASE_URL: url.href },
});

test('a freshly migrated database has no drift from schema.prisma', () => {
  const diff = prisma('migrate', 'diff', '--from-url', `"${url.href}"`, '--to-schema-datamodel', 'prisma/schema.prisma', '--script', '--exit-code');
  assert.equal(diff.status, 0, diff.stdout + diff.stderr);
});

test('rows written by the raw-SQL services are readable through the models and survive a redeploy', async t => {
  const id = 'drift-' + randomUUID();
  t.after(async () => {
    await db.$executeRaw`delete from "AiSettings" where "id" = ${id}`;
    await db.$executeRaw`delete from "AiUsageLog" where "id" = ${id}`;
    await db.$executeRaw`delete from "AiKnowledgeDoc" where "id" = ${id}`;
  });
  await db.$executeRaw`insert into "AiSettings" ("id", "model") values (${id}, 'synthetic-model')`;
  await db.$executeRaw`insert into "AiUsageLog" ("id", "intent", "model", "mode", "tokens") values (${id}, 'synthetic', 'synthetic-model', 'openai', 7)`;
  await db.$executeRaw`insert into "AiKnowledgeDoc" ("id", "title", "category", "referenceCode", "summary", "updatedAt") values (${id}, 'Synthetic', 'chadwick_rule', 'SYN-1', 'Synthetic note', now())`;

  const deploy = prisma('migrate', 'deploy');
  assert.equal(deploy.status, 0, deploy.stdout + deploy.stderr);

  assert.equal((await db.aiSettings.findUniqueOrThrow({ where: { id } })).model, 'synthetic-model');
  assert.equal((await db.aiUsageLog.findUniqueOrThrow({ where: { id } })).tokens, 7);
  assert.equal((await db.aiKnowledgeDoc.findUniqueOrThrow({ where: { id } })).referenceCode, 'SYN-1');
});
