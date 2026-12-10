export type WorkspaceMode = 'classic' | 'new';

export const DEFAULT_WORKSPACE_MODE: WorkspaceMode = 'classic';
export const WORKSPACE_PREF_STORAGE_KEY = 'chadwick_workspace_preference';

export function normalizeWorkspaceMode(value: unknown): WorkspaceMode {
  return value === 'new' ? 'new' : 'classic';
}

export function isValidWorkspaceMode(value: unknown): value is WorkspaceMode {
  return value === 'classic' || value === 'new';
}
