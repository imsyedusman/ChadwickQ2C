BEGIN;

-- CreateEnum
CREATE TYPE "ProductLifecycle" AS ENUM ('UNVERIFIED', 'CURRENT', 'DISCONTINUED');

-- CreateEnum
CREATE TYPE "ProductActivation" AS ENUM ('INACTIVE', 'ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "CatalogueTextField" AS ENUM ('NAME', 'DESCRIPTION');

-- CreateEnum
CREATE TYPE "CatalogueTextMode" AS ENUM ('MANUFACTURER', 'OVERRIDE');

-- CreateEnum
CREATE TYPE "ProductRelationshipKind" AS ENUM ('ACCESSORY', 'REPLACEMENT', 'SPARE_PART', 'REQUIRED', 'COMPONENT', 'ALTERNATIVE', 'RELATED');

-- CreateEnum
CREATE TYPE "SupplierTaxTreatment" AS ENUM ('UNVERIFIED', 'TAX_EXCLUSIVE', 'TAX_INCLUSIVE', 'EXEMPT');

-- CreateEnum
CREATE TYPE "SupplierSyncStatus" AS ENUM ('PREVIEW', 'APPROVED', 'APPLIED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Manufacturer" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Manufacturer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManufacturerAlias" (
    "alias" TEXT NOT NULL,
    "manufacturerId" TEXT NOT NULL,

    CONSTRAINT "ManufacturerAlias_pkey" PRIMARY KEY ("alias")
);

-- CreateTable
CREATE TABLE "ManufacturerProduct" (
    "id" TEXT NOT NULL,
    "manufacturerId" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "catalogueId" TEXT,
    "manufacturerName" TEXT,
    "manufacturerDescription" TEXT,
    "sourceLocale" TEXT,
    "metadataSourceId" TEXT,
    "specifications" JSONB,
    "lifecycle" "ProductLifecycle" NOT NULL DEFAULT 'UNVERIFIED',
    "activation" "ProductActivation" NOT NULL DEFAULT 'INACTIVE',
    "lifecycleEffectiveAt" TIMESTAMP(3),
    "lifecycleReason" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManufacturerProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogueProductTextPolicy" (
    "productId" TEXT NOT NULL,
    "field" "CatalogueTextField" NOT NULL,
    "mode" "CatalogueTextMode" NOT NULL,
    "overrideValue" TEXT,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogueProductTextPolicy_pkey" PRIMARY KEY ("productId","field")
);

-- CreateTable
CREATE TABLE "TechnicalAttributeDefinition" (
    "id" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "TechnicalAttributeDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductTechnicalAttribute" (
    "productId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "textValue" TEXT,
    "numericValue" DECIMAL(24,8),
    "numericUpper" DECIMAL(24,8),
    "booleanValue" BOOLEAN,
    "unit" TEXT,
    "originalText" TEXT,

    CONSTRAINT "ProductTechnicalAttribute_pkey" PRIMARY KEY ("productId","definitionId","position")
);

-- CreateTable
CREATE TABLE "ProductAsset" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "locale" TEXT,
    "label" TEXT,

    CONSTRAINT "ProductAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductRelationship" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "targetManufacturerId" TEXT NOT NULL,
    "targetPartNumber" TEXT NOT NULL,
    "kind" "ProductRelationshipKind" NOT NULL,
    "groupKey" TEXT NOT NULL DEFAULT '',
    "quantity" DECIMAL(18,6),
    "metadata" JSONB,

    CONSTRAINT "ProductRelationship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierProduct" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "externalReference" TEXT NOT NULL,
    "sourceStatus" TEXT,
    "sourceLifecycle" JSONB,
    "sourceMetadata" JSONB,
    "retrievedAt" TIMESTAMP(3),

    CONSTRAINT "SupplierProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierAccount" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,

    CONSTRAINT "SupplierAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPriceObservation" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierProductId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "requestedQuantity" DECIMAL(18,6) NOT NULL,
    "netAmount" DECIMAL(24,8) NOT NULL,
    "totalNetAmount" DECIMAL(24,8),
    "listAmount" DECIMAL(24,8),
    "unitOfMeasure" TEXT,
    "sourceNetPriceUom" DECIMAL(18,6),
    "priceBasisQuantity" DECIMAL(18,6),
    "taxTreatment" "SupplierTaxTreatment" NOT NULL DEFAULT 'UNVERIFIED',
    "minimumOrderQuantity" DECIMAL(18,6),
    "standardLeadTime" INTEGER,
    "leadTimeUnit" TEXT,
    "requestedPriceDate" DATE,
    "sourcePriceDate" TIMESTAMP(3),
    "retrievedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupplierPriceObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierSyncRun" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "SupplierSyncStatus" NOT NULL DEFAULT 'PREVIEW',
    "actorId" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "revertsRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierSyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierSyncChange" (
    "runId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "expectedRevision" INTEGER,
    "appliedRevision" INTEGER,

    CONSTRAINT "SupplierSyncChange_pkey" PRIMARY KEY ("runId","sequence")
);

-- CreateIndex
CREATE UNIQUE INDEX "Manufacturer_key_key" ON "Manufacturer"("key");

-- CreateIndex
CREATE INDEX "ManufacturerAlias_manufacturerId_idx" ON "ManufacturerAlias"("manufacturerId");

-- CreateIndex
CREATE UNIQUE INDEX "ManufacturerProduct_catalogueId_key" ON "ManufacturerProduct"("catalogueId");

-- CreateIndex
CREATE INDEX "ManufacturerProduct_activation_lifecycle_idx" ON "ManufacturerProduct"("activation", "lifecycle");

-- CreateIndex
CREATE UNIQUE INDEX "ManufacturerProduct_manufacturerId_partNumber_key" ON "ManufacturerProduct"("manufacturerId", "partNumber");

-- CreateIndex
CREATE UNIQUE INDEX "TechnicalAttributeDefinition_system_version_code_key" ON "TechnicalAttributeDefinition"("system", "version", "code");

-- CreateIndex
CREATE INDEX "ProductTechnicalAttribute_definitionId_unit_numericValue_idx" ON "ProductTechnicalAttribute"("definitionId", "unit", "numericValue");

-- CreateIndex
CREATE INDEX "ProductTechnicalAttribute_definitionId_textValue_idx" ON "ProductTechnicalAttribute"("definitionId", "textValue");

-- CreateIndex
CREATE INDEX "ProductTechnicalAttribute_definitionId_booleanValue_idx" ON "ProductTechnicalAttribute"("definitionId", "booleanValue");

-- CreateIndex
CREATE INDEX "ProductAsset_productId_kind_idx" ON "ProductAsset"("productId", "kind");

-- CreateIndex
CREATE INDEX "ProductRelationship_targetManufacturerId_targetPartNumber_idx" ON "ProductRelationship"("targetManufacturerId", "targetPartNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ProductRelationship_identity_key" ON "ProductRelationship"("productId", "kind", "targetManufacturerId", "targetPartNumber", "groupKey");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_key_key" ON "Supplier"("key");

-- CreateIndex
CREATE INDEX "SupplierProduct_productId_idx" ON "SupplierProduct"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierProduct_supplierId_externalReference_key" ON "SupplierProduct"("supplierId", "externalReference");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierProduct_supplierId_id_key" ON "SupplierProduct"("supplierId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierAccount_supplierId_scopeKey_key" ON "SupplierAccount"("supplierId", "scopeKey");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierAccount_supplierId_id_key" ON "SupplierAccount"("supplierId", "id");

-- CreateIndex
CREATE INDEX "SupplierPriceObservation_lookup_idx" ON "SupplierPriceObservation"("supplierId", "supplierProductId", "accountId", "currency", "requestedQuantity", "retrievedAt" DESC);

-- CreateIndex
CREATE INDEX "SupplierPriceObservation_supplierId_accountId_retrievedAt_idx" ON "SupplierPriceObservation"("supplierId", "accountId", "retrievedAt");

-- CreateIndex
CREATE INDEX "SupplierSyncRun_supplierId_status_createdAt_idx" ON "SupplierSyncRun"("supplierId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SupplierSyncRun_supplierId_revertsRunId_idx" ON "SupplierSyncRun"("supplierId", "revertsRunId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierSyncRun_supplierId_idempotencyKey_key" ON "SupplierSyncRun"("supplierId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierSyncRun_supplierId_id_key" ON "SupplierSyncRun"("supplierId", "id");

-- CreateIndex
CREATE INDEX "SupplierSyncChange_entityType_entityId_idx" ON "SupplierSyncChange"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "ManufacturerAlias" ADD CONSTRAINT "ManufacturerAlias_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManufacturerProduct" ADD CONSTRAINT "ManufacturerProduct_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManufacturerProduct" ADD CONSTRAINT "ManufacturerProduct_catalogueId_fkey" FOREIGN KEY ("catalogueId") REFERENCES "CatalogItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManufacturerProduct" ADD CONSTRAINT "ManufacturerProduct_metadataSourceId_fkey" FOREIGN KEY ("metadataSourceId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueProductTextPolicy" ADD CONSTRAINT "CatalogueProductTextPolicy_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ManufacturerProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductTechnicalAttribute" ADD CONSTRAINT "ProductTechnicalAttribute_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ManufacturerProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductTechnicalAttribute" ADD CONSTRAINT "ProductTechnicalAttribute_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "TechnicalAttributeDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAsset" ADD CONSTRAINT "ProductAsset_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ManufacturerProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductRelationship" ADD CONSTRAINT "ProductRelationship_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ManufacturerProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductRelationship" ADD CONSTRAINT "ProductRelationship_targetManufacturerId_fkey" FOREIGN KEY ("targetManufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierProduct" ADD CONSTRAINT "SupplierProduct_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierProduct" ADD CONSTRAINT "SupplierProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ManufacturerProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierAccount" ADD CONSTRAINT "SupplierAccount_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPriceObservation" ADD CONSTRAINT "SupplierPriceObservation_supplierId_supplierProductId_fkey" FOREIGN KEY ("supplierId", "supplierProductId") REFERENCES "SupplierProduct"("supplierId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPriceObservation" ADD CONSTRAINT "SupplierPriceObservation_supplierId_accountId_fkey" FOREIGN KEY ("supplierId", "accountId") REFERENCES "SupplierAccount"("supplierId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierSyncRun" ADD CONSTRAINT "SupplierSyncRun_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierSyncRun" ADD CONSTRAINT "SupplierSyncRun_supplierId_revertsRunId_fkey" FOREIGN KEY ("supplierId", "revertsRunId") REFERENCES "SupplierSyncRun"("supplierId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierSyncChange" ADD CONSTRAINT "SupplierSyncChange_runId_fkey" FOREIGN KEY ("runId") REFERENCES "SupplierSyncRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A product can be activated only once its lifecycle has been verified as current.
ALTER TABLE "ManufacturerProduct"
    ADD CONSTRAINT "ManufacturerProduct_activation_check" CHECK ("activation" <> 'ACTIVE' OR "lifecycle" = 'CURRENT'),
    ADD CONSTRAINT "ManufacturerProduct_identity_check" CHECK (btrim("partNumber") <> '' AND "revision" >= 0);

-- A missing policy represents unclassified legacy text.
ALTER TABLE "CatalogueProductTextPolicy"
    ADD CONSTRAINT "CatalogueProductTextPolicy_mode_check" CHECK (
        ("mode" = 'OVERRIDE' AND "overrideValue" IS NOT NULL)
        OR ("mode" = 'MANUFACTURER' AND "overrideValue" IS NULL)
    );

ALTER TABLE "ProductTechnicalAttribute"
    ADD CONSTRAINT "ProductTechnicalAttribute_value_check" CHECK (
        "position" >= 0 AND num_nonnulls("textValue", "numericValue", "booleanValue") = 1
        AND ("numericUpper" IS NULL OR ("numericValue" IS NOT NULL AND "numericUpper" >= "numericValue"))
    );

ALTER TABLE "ProductAsset"
    ADD CONSTRAINT "ProductAsset_https_check" CHECK ("url" ~ '^https://[^/?#@[:space:]]+([/?#]|$)');

ALTER TABLE "SupplierPriceObservation"
    ADD CONSTRAINT "SupplierPriceObservation_values_check" CHECK (
        "currency" ~ '^[A-Z]{3}$' AND "requestedQuantity" > 0 AND "netAmount" >= 0
        AND ("totalNetAmount" IS NULL OR "totalNetAmount" >= 0)
        AND ("listAmount" IS NULL OR "listAmount" >= 0)
        AND ("priceBasisQuantity" IS NULL OR "priceBasisQuantity" > 0)
        AND ("minimumOrderQuantity" IS NULL OR "minimumOrderQuantity" >= 0)
        AND ("standardLeadTime" IS NULL OR "standardLeadTime" >= 0)
    );

COMMIT;
