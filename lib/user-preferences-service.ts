import prisma from '@/lib/prisma';
import {
  DEFAULT_WORKSPACE_MODE,
  normalizeWorkspaceMode,
  type WorkspaceMode,
} from '@/lib/workspace-preference';

if (typeof window !== 'undefined') {
  throw new Error('lib/user-preferences-service.ts is server-only and cannot be imported in client components.');
}

let workspaceColumnVerified = false;

export function resetWorkspacePreferenceColumnCacheForTest() {
  workspaceColumnVerified = false;
}

function isUndefinedColumnError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || '');
  const code = (err as { code?: string; meta?: { code?: string } })?.meta?.code || (err as { code?: string })?.code;
  return code === '42703' || msg.includes('42703') || msg.includes('workspacePreference');
}

async function ensureWorkspacePreferenceColumn(): Promise<void> {
  if (workspaceColumnVerified) return;
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "workspacePreference" TEXT NOT NULL DEFAULT 'classic'`
  );
  workspaceColumnVerified = true;
}

export async function getUserWorkspacePreference(userId: string): Promise<WorkspaceMode> {
  try {
    const rows = await prisma.$queryRaw<Array<{ workspacePreference: string | null }>>`
      SELECT "workspacePreference" FROM "User" WHERE "id" = ${userId} LIMIT 1
    `;
    workspaceColumnVerified = true;
    return normalizeWorkspaceMode(rows[0]?.workspacePreference ?? DEFAULT_WORKSPACE_MODE);
  } catch (err) {
    if (!isUndefinedColumnError(err)) throw err;
    await ensureWorkspacePreferenceColumn();
    const rows = await prisma.$queryRaw<Array<{ workspacePreference: string | null }>>`
      SELECT "workspacePreference" FROM "User" WHERE "id" = ${userId} LIMIT 1
    `;
    return normalizeWorkspaceMode(rows[0]?.workspacePreference ?? DEFAULT_WORKSPACE_MODE);
  }
}

export async function setUserWorkspacePreference(
  userId: string,
  mode: WorkspaceMode
): Promise<WorkspaceMode> {
  try {
    await prisma.$executeRaw`
      UPDATE "User" SET "workspacePreference" = ${mode} WHERE "id" = ${userId}
    `;
    workspaceColumnVerified = true;
    return mode;
  } catch (err) {
    if (!isUndefinedColumnError(err)) throw err;
    await ensureWorkspacePreferenceColumn();
    await prisma.$executeRaw`
      UPDATE "User" SET "workspacePreference" = ${mode} WHERE "id" = ${userId}
    `;
    return mode;
  }
}
