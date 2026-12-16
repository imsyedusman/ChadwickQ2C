import prisma from '@/lib/prisma';
import {
  DEFAULT_WORKSPACE_MODE,
  normalizeWorkspaceMode,
  type WorkspaceMode,
} from '@/lib/workspace-preference';
import {
  DEFAULT_THEME_PREFERENCE,
  normalizeThemePreference,
  type ThemePreference,
} from '@/lib/theme-preference';

if (typeof window !== 'undefined') {
  throw new Error('lib/user-preferences-service.ts is server-only and cannot be imported in client components.');
}

export interface UserPreferences {
  workspacePreference: WorkspaceMode;
  themePreference: ThemePreference;
}

/**
 * Reads the authenticated user's persisted preferences from PostgreSQL.
 * Requires the controlled Prisma deployment migrations:
 * - `20261210_add_user_workspace_preference`
 * - `20261219_add_user_theme_preference`
 */
export async function getUserPreferences(userId: string): Promise<UserPreferences> {
  const rows = await prisma.$queryRaw<
    Array<{ workspacePreference: string | null; themePreference: string | null }>
  >`
    SELECT "workspacePreference", "themePreference" FROM "User" WHERE "id" = ${userId} LIMIT 1
  `;
  return {
    workspacePreference: normalizeWorkspaceMode(
      rows[0]?.workspacePreference ?? DEFAULT_WORKSPACE_MODE
    ),
    themePreference: normalizeThemePreference(
      rows[0]?.themePreference ?? DEFAULT_THEME_PREFERENCE
    ),
  };
}

/**
 * Reads the authenticated user's persisted workspace preference from PostgreSQL.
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

/**
 * Reads the authenticated user's persisted theme preference from PostgreSQL.
 */
export async function getUserThemePreference(userId: string): Promise<ThemePreference> {
  const rows = await prisma.$queryRaw<Array<{ themePreference: string | null }>>`
    SELECT "themePreference" FROM "User" WHERE "id" = ${userId} LIMIT 1
  `;
  return normalizeThemePreference(rows[0]?.themePreference ?? DEFAULT_THEME_PREFERENCE);
}

/**
 * Persists the authenticated user's theme preference in PostgreSQL.
 * Strictly scoped to the authenticated user's account ID.
 */
export async function setUserThemePreference(
  userId: string,
  theme: ThemePreference
): Promise<ThemePreference> {
  await prisma.$executeRaw`
    UPDATE "User" SET "themePreference" = ${theme} WHERE "id" = ${userId}
  `;
  return theme;
}

/**
 * Updates one or both account-level user preferences for the authenticated user.
 */
export async function updateUserPreferences(
  userId: string,
  updates: {
    workspacePreference?: WorkspaceMode;
    themePreference?: ThemePreference;
  }
): Promise<UserPreferences> {
  if (updates.workspacePreference !== undefined) {
    await setUserWorkspacePreference(userId, updates.workspacePreference);
  }
  if (updates.themePreference !== undefined) {
    await setUserThemePreference(userId, updates.themePreference);
  }
  return getUserPreferences(userId);
}
