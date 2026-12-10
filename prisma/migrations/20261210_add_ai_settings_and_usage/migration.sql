-- Add AiSettings and AiUsageLog tables for server-side OpenAI configuration & usage tracking
CREATE TABLE IF NOT EXISTS "AiSettings" (
  "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'global',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "model" TEXT NOT NULL DEFAULT 'gpt-4o-mini',
  "enableExplanations" BOOLEAN NOT NULL DEFAULT true,
  "enableMissingItems" BOOLEAN NOT NULL DEFAULT true,
  "enableSldExtraction" BOOLEAN NOT NULL DEFAULT true,
  "enablePreselectionAutofill" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "AiUsageLog" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT,
  "quoteId" TEXT,
  "intent" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "tokens" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "AiUsageLog_createdAt_idx" ON "AiUsageLog"("createdAt");
