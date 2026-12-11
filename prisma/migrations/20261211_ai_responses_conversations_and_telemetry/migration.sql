-- Upgrade AiSettings and AiUsageLog for OpenAI Responses API routing, limits & telemetry
ALTER TABLE "AiSettings"
  ADD COLUMN IF NOT EXISTS "routineModel" TEXT NOT NULL DEFAULT 'gpt-6-luna',
  ADD COLUMN IF NOT EXISTS "reasoningModel" TEXT NOT NULL DEFAULT 'gpt-6.2-sol',
  ADD COLUMN IF NOT EXISTS "dailyRequestLimitPerUser" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS "dailyTokenLimitPerUser" INTEGER NOT NULL DEFAULT 150000,
  ADD COLUMN IF NOT EXISTS "maxHistoryTurns" INTEGER NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS "requestTimeoutMs" INTEGER NOT NULL DEFAULT 30000;

ALTER TABLE "AiUsageLog"
  ADD COLUMN IF NOT EXISTS "boardId" TEXT,
  ADD COLUMN IF NOT EXISTS "inputTokens" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "outputTokens" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "estimatedCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "latencyMs" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'completed';

CREATE INDEX IF NOT EXISTS "AiUsageLog_userId_createdAt_idx" ON "AiUsageLog"("userId", "createdAt");

-- Persistent multi-turn AI conversations scoped to authorised user, quote and board
CREATE TABLE IF NOT EXISTS "AiConversation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "boardId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "AiConversation_userId_quoteId_boardId_key"
  ON "AiConversation"("userId", "quoteId", "boardId");
CREATE INDEX IF NOT EXISTS "AiConversation_userId_updatedAt_idx"
  ON "AiConversation"("userId", "updatedAt");
CREATE INDEX IF NOT EXISTS "AiConversation_quoteId_boardId_idx"
  ON "AiConversation"("quoteId", "boardId");

CREATE TABLE IF NOT EXISTS "AiMessage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "conversationId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "structuredJson" JSONB,
  "model" TEXT,
  "mode" TEXT,
  "inputTokens" INTEGER NOT NULL DEFAULT 0,
  "outputTokens" INTEGER NOT NULL DEFAULT 0,
  "totalTokens" INTEGER NOT NULL DEFAULT 0,
  "estimatedCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "latencyMs" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'completed',
  "attachmentName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiMessage_conversationId_fkey"
    FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AiMessage_conversationId_createdAt_idx"
  ON "AiMessage"("conversationId", "createdAt");
