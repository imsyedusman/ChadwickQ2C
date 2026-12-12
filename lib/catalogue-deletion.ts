import { Prisma, type PrismaClient } from '@prisma/client';
import { parseCompositeComponents } from './catalog-selector-utils';

export class CatalogueInUse extends Error {
  constructor() { super('Products referenced by quotations, composites, automation or supplier records cannot be deleted.'); }
}

export function isCatalogueReference(rows: { id: string; partNumber: string | null }[]) {
  const ids = new Set(rows.map(row => row.id));
  const parts = new Set(rows.flatMap(row => row.partNumber ? [row.partNumber.trim().toUpperCase()] : []));
  return (value: string | null) => value !== null && (ids.has(value) || parts.has(value.trim().toUpperCase()));
}

export async function lockCatalogueReferences(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`LOCK TABLE "CatalogItem", "Item", "MccbTripBaseRule", "PairingRule", "ManufacturerProduct" IN SHARE ROW EXCLUSIVE MODE`;
}

export async function assertCatalogueUnreferenced(tx: Prisma.TransactionClient, where: Prisma.CatalogItemWhereInput) {
  const rows = await tx.catalogItem.findMany({ where, select: { id: true, partNumber: true } });
  if (!rows.length) return { count: 0, partNumber: null };
  const matches = isCatalogueReference(rows);
  const [items, composites, trips, pairings, links] = await Promise.all([
    tx.$queryRaw<{ reference: string }[]>`SELECT DISTINCT COALESCE(NULLIF(btrim("partNumber"), ''), "name") AS reference FROM "Item"`,
    tx.catalogItem.findMany({ where: { components: { not: Prisma.AnyNull } }, select: { components: true } }),
    tx.mccbTripBaseRule.findMany(),
    tx.pairingRule.findMany(),
    tx.manufacturerProduct.count({ where: { catalogue: { is: where } } }),
  ]);
  if (links || items.some(item => matches(item.reference))
    || composites.some(item => parseCompositeComponents(item.components as Parameters<typeof parseCompositeComponents>[0]).some(part => matches(part.partNumber)))
    || trips.some(rule => matches(rule.tripPartNumber) || matches(rule.basePartNumber))
    || pairings.some(rule => matches(rule.inputPartNumber) || matches(rule.outputPartNumber))) throw new CatalogueInUse();
  return { count: rows.length, partNumber: rows[0]?.partNumber ?? null };
}

export function deleteCatalogueProducts(db: Pick<PrismaClient, '$transaction'>, where: Prisma.CatalogItemWhereInput) {
  return db.$transaction(async tx => {
    await lockCatalogueReferences(tx);
    const result = await assertCatalogueUnreferenced(tx, where);
    await tx.catalogItem.deleteMany({ where });
    return result;
  }, { timeout: 20_000 });
}
