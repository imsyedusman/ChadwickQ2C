-- Admin-managed Engineering Knowledge Base for grounded AI citations
CREATE TABLE IF NOT EXISTS "AiKnowledgeDoc" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "referenceCode" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
