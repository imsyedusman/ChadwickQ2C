ALTER TABLE "ManufacturerProduct"
    ADD COLUMN "lifecycleEvidence" JSONB,
    ADD COLUMN "lifecycleRetrievedAt" TIMESTAMPTZ(3);
