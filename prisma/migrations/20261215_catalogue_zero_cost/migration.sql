-- Explicit, reviewable decisions about catalogue items whose cost is zero.
-- Additive only: no existing table changes and no rows are inserted, so every legacy zero stays "ambiguous" until reviewed.
CREATE TABLE "CatalogueZeroCostDecision" (
    "catalogueId" TEXT NOT NULL,
    "intentional" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "decidedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogueZeroCostDecision_pkey" PRIMARY KEY ("catalogueId"),
    CONSTRAINT "CatalogueZeroCostDecision_reason_check" CHECK (length(btrim("reason")) > 0)
);

ALTER TABLE "CatalogueZeroCostDecision" ADD CONSTRAINT "CatalogueZeroCostDecision_catalogueId_fkey"
    FOREIGN KEY ("catalogueId") REFERENCES "CatalogItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
