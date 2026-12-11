-- Estimator Productivity: Account-level catalogue shortcuts & reusable board templates
CREATE TABLE IF NOT EXISTS "UserCatalogPreference" (
  "userId" TEXT NOT NULL,
  "favourites" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "recents" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserCatalogPreference_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE IF NOT EXISTS "BoardTemplate" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "boardType" TEXT,
  "enclosureType" TEXT,
  "config" TEXT,
  "mccbVariant" TEXT,
  "itemsJson" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "itemCount" INTEGER NOT NULL DEFAULT 0,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BoardTemplate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BoardTemplate_createdAt_idx" ON "BoardTemplate"("createdAt");
