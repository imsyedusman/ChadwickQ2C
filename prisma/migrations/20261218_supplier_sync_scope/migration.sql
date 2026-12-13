-- AlterEnum
ALTER TYPE "SupplierSyncReviewKind" ADD VALUE 'REMOVED';

-- DropForeignKey
ALTER TABLE "SupplierSyncMarker" DROP CONSTRAINT "SupplierSyncMarker_catalogueId_fkey";

-- AlterTable
ALTER TABLE "SupplierSyncJob" ADD COLUMN     "checkpointAt" TIMESTAMPTZ(3),
ADD COLUMN     "costsApplied" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "discovered" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "listIssue" TEXT,
ADD COLUMN     "listed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "phase" TEXT NOT NULL DEFAULT 'LISTING',
ADD COLUMN     "priced" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "removed" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SupplierSyncSettings" DROP COLUMN "refreshDays",
ALTER COLUMN "requestBudget" SET DEFAULT 40000,
ADD COLUMN     "priceIntervalMs" INTEGER NOT NULL DEFAULT 250;

-- DropTable
DROP TABLE "SupplierSyncMarker";

-- CreateTable
CREATE TABLE "SupplierSyncItem" (
    "jobId" TEXT NOT NULL,
    "catalogueId" TEXT NOT NULL,
    "failed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SupplierSyncItem_pkey" PRIMARY KEY ("jobId","catalogueId")
);

-- CreateTable
CREATE TABLE "SupplierRequestUsage" (
    "day" DATE NOT NULL,
    "endpoint" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SupplierRequestUsage_pkey" PRIMARY KEY ("day","endpoint")
);

-- AddForeignKey
ALTER TABLE "SupplierSyncItem" ADD CONSTRAINT "SupplierSyncItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "SupplierSyncJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

