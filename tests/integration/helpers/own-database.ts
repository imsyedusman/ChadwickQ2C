import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://invalid/');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/q2c_test') throw new Error('Disposable database required');

/** A freshly migrated database that no other test writes to, dropped when the test ends. */
export async function ownDatabase(t: { after(fn: () => Promise<void>): void }) {
  const name = 'q2c_own_' + randomUUID().slice(0, 8);
  const own = new URL(url.href);
  own.pathname = '/' + name;
  const admin = new PrismaClient({ datasourceUrl: url.href });
  await admin.$executeRawUnsafe(`create database ${name}`);
  const deploy = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { shell: true, encoding: 'utf8', cwd: __dirname + '/../../..',
    env: { ...process.env, DATABASE_URL: own.href } });
  if (deploy.status !== 0) throw new Error(deploy.stdout + deploy.stderr);
  const db = new PrismaClient({ datasourceUrl: own.href });
  t.after(async () => {
    await db.$disconnect();
    await admin.$executeRawUnsafe(`drop database ${name} with (force)`);
    await admin.$disconnect();
  });
  return db;
}
