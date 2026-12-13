import { Prisma, type PrismaClient } from '@prisma/client';
import { schneiderManufacturer } from '../catalogue-brands';

/*
 * Closes review items that have been settled some other way: a targeted preview, a lifecycle review, a price
 * approval, a product edit or an import. It reads what the catalogue now shows, so no other workflow has to know
 * about the queue. Closed this way, an item stays closed until Schneider's evidence changes.
 */
export const settledElsewhere = 'reconciled';

/** One statement per rule: joined by OR, they cannot be planned as joins and take seconds on a full catalogue. */
export async function reconcileReviews(db: Pick<PrismaClient, '$executeRaw'>): Promise<number> {
  const brands = Prisma.join([...schneiderManufacturer.verifiedNames]);
  // The catalogue rows the review's reference stands for.
  const rows = Prisma.sql`SELECT c."id", c."unitPrice" FROM "CatalogItem" c WHERE c."partNumber" = r."reference" AND c."brand" IN (${brands})`;
  // A supplier change applied to this reference after the item was raised. Run times are UTC without a zone.
  const appliedSince = (types: string[]) => Prisma.sql`EXISTS (SELECT 1 FROM "SupplierSyncChange" ch
    JOIN "SupplierSyncRun" run ON run."id" = ch."runId" LEFT JOIN "ManufacturerProduct" mp ON mp."id" = ch."entityId"
    WHERE ch."entityType" IN (${Prisma.join(types)}) AND run."appliedAt" AT TIME ZONE 'UTC' > r."updatedAt"
      AND (ch."after"->>'reference' = r."reference" OR mp."partNumber" = r."reference")
      AND NOT EXISTS (SELECT 1 FROM "SupplierSyncRun" undo WHERE undo."revertsRunId" = run."id"))`;
  const close = (rule: Prisma.Sql) => db.$executeRaw`UPDATE "SupplierSyncReview" r
    SET "status" = 'RESOLVED', "actorId" = ${settledElsewhere}, "updatedAt" = now() WHERE r."status" = 'OPEN' AND ${rule}`;

  const rules = [
    Prisma.sql`r."kind" = 'NEW_PRODUCT' AND EXISTS (${rows})`,
    Prisma.sql`r."kind" <> 'NEW_PRODUCT' AND NOT EXISTS (${rows})`,
    Prisma.sql`r."kind" IN ('METADATA', 'IDENTITY') AND ${appliedSince(['PRODUCT_METADATA'])}`,
    Prisma.sql`r."kind" = 'TEXT' AND EXISTS (SELECT 1 FROM "CatalogueProductTextPolicy" p JOIN "ManufacturerProduct" mp ON mp."id" = p."productId"
      JOIN (${rows}) c ON mp."catalogueId" = c."id" WHERE p."updatedAt" AT TIME ZONE 'UTC' > r."updatedAt")`,
    Prisma.sql`r."kind" IN ('LIFECYCLE', 'REMOVED') AND EXISTS (SELECT 1 FROM "ManufacturerProduct" mp JOIN (${rows}) c ON mp."catalogueId" = c."id"
      WHERE mp."lifecycle" = 'DISCONTINUED')`,
    Prisma.sql`r."kind" IN ('LIFECYCLE', 'REMOVED') AND ${appliedSince(['PRODUCT_LIFECYCLE', 'PRODUCT_ACTIVATION'])}`,
    Prisma.sql`r."kind" = 'PRICE' AND EXISTS (SELECT 1 FROM "CatalogueCostApproval" a JOIN (${rows}) c ON a."catalogueId" = c."id"
      WHERE a."revertedAt" IS NULL AND a."effectiveFrom" > r."updatedAt")`,
    Prisma.sql`r."kind" = 'PRICE' AND EXISTS (SELECT 1 FROM (${rows}) c JOIN "ManufacturerProduct" mp ON mp."catalogueId" = c."id"
      JOIN "SupplierProduct" sp ON sp."productId" = mp."id"
      JOIN LATERAL (SELECT o."netAmount" FROM "SupplierPriceObservation" o WHERE o."supplierProductId" = sp."id"
        AND o."requestedQuantity" = 1 ORDER BY o."retrievedAt" DESC LIMIT 1) latest ON TRUE
      WHERE round(c."unitPrice"::numeric, 4) = round(latest."netAmount", 4))`,
  ];
  let closed = 0;
  for (const rule of rules) closed += await close(rule);
  return closed;
}
