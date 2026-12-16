import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import {
  getUserPreferences,
  getUserThemePreference,
  setUserThemePreference,
  updateUserPreferences,
} from '@/lib/user-preferences-service';

const testDbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? '';
const parsed = new URL(testDbUrl || 'postgresql://invalid/');
if (parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/q2c_test') {
  throw new Error('Disposable q2c_test database required for theme preference integration tests');
}

test('User.themePreference defaults to system, persists per user account, and isolates users', async (t) => {
  const userAId = `theme-a-${randomUUID()}`;
  const userBId = `theme-b-${randomUUID()}`;

  t.after(async () => {
    await prisma.$executeRaw`DELETE FROM "User" WHERE "id" IN (${userAId}, ${userBId})`;
  });

  await prisma.$executeRaw`
    INSERT INTO "User" ("id", "email", "name", "updatedAt")
    VALUES
      (${userAId}, ${`${userAId}@example.test`}, 'Theme User A', NOW()),
      (${userBId}, ${`${userBId}@example.test`}, 'Theme User B', NOW())
  `;

  // Defaults to system
  assert.equal(await getUserThemePreference(userAId), 'system');
  assert.equal(await getUserThemePreference(userBId), 'system');

  // Persist dark for user A without affecting user B or workspacePreference
  const savedDark = await setUserThemePreference(userAId, 'dark');
  assert.equal(savedDark, 'dark');
  assert.equal(await getUserThemePreference(userAId), 'dark');
  assert.equal(await getUserThemePreference(userBId), 'system');

  assert.deepEqual(await getUserPreferences(userAId), {
    workspacePreference: 'classic',
    themePreference: 'dark',
  });

  assert.deepEqual(await updateUserPreferences(userAId, { workspacePreference: 'new' }), {
    workspacePreference: 'new',
    themePreference: 'dark',
  });

  // Combined update updates both preferences
  const updatedA = await updateUserPreferences(userAId, {
    workspacePreference: 'classic',
    themePreference: 'light',
  });
  assert.deepEqual(updatedA, {
    workspacePreference: 'classic',
    themePreference: 'light',
  });

  // Independent read confirms persistence and isolation
  assert.deepEqual(await getUserPreferences(userAId), {
    workspacePreference: 'classic',
    themePreference: 'light',
  });
  assert.deepEqual(await getUserPreferences(userBId), {
    workspacePreference: 'classic',
    themePreference: 'system',
  });
});
