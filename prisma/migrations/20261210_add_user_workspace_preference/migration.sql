-- Add account-level workspace preference (defaults to classic)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "workspacePreference" TEXT NOT NULL DEFAULT 'classic';
