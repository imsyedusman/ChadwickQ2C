-- CreateEnum
CREATE TYPE "SupplierSyncJobStatus" AS ENUM ('RUNNING', 'PAUSED', 'FAILED', 'CANCELLED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "SupplierSyncReviewKind" AS ENUM ('NEW_PRODUCT', 'METADATA', 'TEXT', 'LIFECYCLE', 'IDENTITY', 'PRICE');

-- CreateEnum
CREATE TYPE "SupplierSyncReviewStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

-- AlterTable
ALTER TABLE "SupplierSyncRun" ADD COLUMN     "jobId" TEXT;

-- CreateTable
CREATE TABLE "SupplierSyncJob" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "status" "SupplierSyncJobStatus" NOT NULL DEFAULT 'RUNNING',
    "full" BOOLEAN NOT NULL DEFAULT false,
    "actorId" TEXT NOT NULL,
    "cursor" TEXT,
    "total" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "review" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "requestsUsed" INTEGER NOT NULL DEFAULT 0,
    "reasonCode" TEXT,
    "waitUntil" TIMESTAMPTZ(3),
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SupplierSyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierSyncReview" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "kind" "SupplierSyncReviewKind" NOT NULL,
    "reference" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "status" "SupplierSyncReviewStatus" NOT NULL DEFAULT 'OPEN',
    "jobId" TEXT,
    "actorId" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupplierSyncReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierSyncSettings" (
    "supplierId" TEXT NOT NULL,
    "batchSize" INTEGER NOT NULL DEFAULT 5,
    "concurrency" INTEGER NOT NULL DEFAULT 1,
    "intervalMs" INTEGER NOT NULL DEFAULT 250,
    "requestBudget" INTEGER NOT NULL DEFAULT 1000,
    "refreshDays" INTEGER NOT NULL DEFAULT 7,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupplierSyncSettings_pkey" PRIMARY KEY ("supplierId")
);

-- CreateTable
CREATE TABLE "SupplierSyncMarker" (
    "catalogueId" TEXT NOT NULL,
    "syncedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupplierSyncMarker_pkey" PRIMARY KEY ("catalogueId")
);

-- CreateIndex
CREATE INDEX "SupplierSyncJob_supplierId_createdAt_idx" ON "SupplierSyncJob"("supplierId", "createdAt");

-- CreateIndex
CREATE INDEX "SupplierSyncReview_supplierId_status_kind_idx" ON "SupplierSyncReview"("supplierId", "status", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierSyncReview_supplierId_kind_reference_key" ON "SupplierSyncReview"("supplierId", "kind", "reference");

-- CreateIndex
CREATE INDEX "SupplierSyncRun_jobId_idx" ON "SupplierSyncRun"("jobId");

-- AddForeignKey
ALTER TABLE "SupplierSyncRun" ADD CONSTRAINT "SupplierSyncRun_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "SupplierSyncJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierSyncJob" ADD CONSTRAINT "SupplierSyncJob_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierSyncReview" ADD CONSTRAINT "SupplierSyncReview_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierSyncSettings" ADD CONSTRAINT "SupplierSyncSettings_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierSyncMarker" ADD CONSTRAINT "SupplierSyncMarker_catalogueId_fkey" FOREIGN KEY ("catalogueId") REFERENCES "CatalogItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One running or paused job per supplier, so two starts can never synchronise at once.
CREATE UNIQUE INDEX "SupplierSyncJob_one_active" ON "SupplierSyncJob" ("supplierId") WHERE "status" IN ('RUNNING', 'PAUSED');
