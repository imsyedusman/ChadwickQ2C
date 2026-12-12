-- CreateEnum
CREATE TYPE "SupplierPricePolicyMode" AS ENUM ('MANUAL', 'APPROVAL_REQUIRED', 'AUTOMATIC');

-- AlterTable
ALTER TABLE "SupplierPriceObservation" ADD COLUMN     "checkedById" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'schneider-netprice-v1';

-- CreateTable
CREATE TABLE "SupplierPricePolicy" (
    "productId" TEXT NOT NULL,
    "mode" "SupplierPricePolicyMode" NOT NULL DEFAULT 'APPROVAL_REQUIRED',
    "manualException" BOOLEAN NOT NULL DEFAULT false,
    "maxPercent" DECIMAL(9,4),
    "maxAbsolute" DECIMAL(24,8),
    "actorId" TEXT,
    "reason" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierPricePolicy_pkey" PRIMARY KEY ("productId")
);

-- CreateTable
CREATE TABLE "CatalogueCostApproval" (
    "id" TEXT NOT NULL,
    "catalogueId" TEXT NOT NULL,
    "observationId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "previousCost" DECIMAL(24,8),
    "approvedCost" DECIMAL(24,8) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "acknowledged" TEXT[],
    "reason" TEXT NOT NULL,
    "approvedById" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revertedAt" TIMESTAMPTZ(3),

    CONSTRAINT "CatalogueCostApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CatalogueCostApproval_catalogueId_effectiveFrom_idx" ON "CatalogueCostApproval"("catalogueId", "effectiveFrom" DESC);

-- AddForeignKey
ALTER TABLE "SupplierPricePolicy" ADD CONSTRAINT "SupplierPricePolicy_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ManufacturerProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueCostApproval" ADD CONSTRAINT "CatalogueCostApproval_observationId_fkey" FOREIGN KEY ("observationId") REFERENCES "SupplierPriceObservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueCostApproval" ADD CONSTRAINT "CatalogueCostApproval_runId_fkey" FOREIGN KEY ("runId") REFERENCES "SupplierSyncRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity checks beyond the Prisma schema
ALTER TABLE "SupplierPricePolicy" ADD CONSTRAINT "SupplierPricePolicy_thresholds_check"
  CHECK (("maxPercent" IS NULL OR "maxPercent" >= 0) AND ("maxAbsolute" IS NULL OR "maxAbsolute" >= 0));
ALTER TABLE "SupplierPricePolicy" ADD CONSTRAINT "SupplierPricePolicy_automatic_thresholds_check"
  CHECK ("mode" <> 'AUTOMATIC' OR ("maxPercent" IS NOT NULL AND "maxAbsolute" IS NOT NULL));
ALTER TABLE "CatalogueCostApproval" ADD CONSTRAINT "CatalogueCostApproval_cost_check"
  CHECK ("approvedCost" > 0 AND ("previousCost" IS NULL OR "previousCost" >= 0));
ALTER TABLE "CatalogueCostApproval" ADD CONSTRAINT "CatalogueCostApproval_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
