import prisma from '@/lib/prisma';
import {
  DEFAULT_WORKSPACE_MODE,
  normalizeWorkspaceMode,
  type WorkspaceMode,
} from '@/lib/workspace-preference';

if (typeof window !== 'undefined') {
  throw new Error('lib/user-preferences-service.ts is server-only and cannot be imported in client components.');
}

/**
 * Reads the authenticated user's persisted workspace preference from PostgreSQL.
 * Requires the controlled Prisma deployment migration `20261210_add_user_workspace_preference`
 * (no runtime DDL / schema alterations).
 */
export async function getUserWorkspacePreference(userId: string): Promise<WorkspaceMode> {
  const rows = await prisma.$queryRaw<Array<{ workspacePreference: string | null }>>`
    SELECT "workspacePreference" FROM "User" WHERE "id" = ${userId} LIMIT 1
  `;
  return normalizeWorkspaceMode(rows[0]?.workspacePreference ?? DEFAULT_WORKSPACE_MODE);
}

/**
 * Persists the authenticated user's workspace preference in PostgreSQL.
 * Strictly scoped to the authenticated user's account ID.
 */
export async function setUserWorkspacePreference(
  userId: string,
  mode: WorkspaceMode
): Promise<WorkspaceMode> {
  await prisma.$executeRaw`
    UPDATE "User" SET "workspacePreference" = ${mode} WHERE "id" = ${userId}
  `;
  return mode;
}
