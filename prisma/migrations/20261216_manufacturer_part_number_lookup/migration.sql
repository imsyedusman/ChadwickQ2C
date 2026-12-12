-- Exact part number lookups on supplier products (retrieval and reference detection). Additive; no data is changed.
CREATE INDEX IF NOT EXISTS "ManufacturerProduct_partNumber_idx" ON "ManufacturerProduct"("partNumber");
