import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import type { PreviewSnapshot } from './reconciliation';

interface VerifiedManufacturer {
  manufacturerKey: string;
  verifiedNames: readonly string[];
}

export async function readPreviewSnapshot(
  db: Pick<PrismaClient, '$transaction'>,
  references: readonly string[],
  config: VerifiedManufacturer,
): Promise<{ manufacturerId: string; snapshot: PreviewSnapshot }> {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return readSnapshotInTransaction(tx, references, config);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 });
}

export async function readSnapshotInTransaction(tx: Prisma.TransactionClient, references: readonly string[], config: VerifiedManufacturer) {
  if (!references.length || references.length > 20 || !config.verifiedNames.length) {
    throw new Error('INVALID_PREVIEW_SCOPE');
  }
  const [schema] = await tx.$queryRaw<{ manufacturer: boolean; aliases: boolean; products: boolean; policies: boolean }[]>`
    SELECT to_regclass('"Manufacturer"') IS NOT NULL AS manufacturer,
           to_regclass('"ManufacturerAlias"') IS NOT NULL AS aliases,
           to_regclass('"ManufacturerProduct"') IS NOT NULL AS products,
           to_regclass('"CatalogueProductTextPolicy"') IS NOT NULL AS policies
  `;
  const tables = Object.values(schema);
  if (tables.some(Boolean) && !tables.every(Boolean)) throw new Error('INCOMPLETE_SUPPLIER_SCHEMA');
  const hasFoundation = tables.every(Boolean);
  const catalogue = await tx.catalogItem.findMany({ where: { partNumber: { in: [...references] } } });
  const manufacturer = hasFoundation
    ? await tx.manufacturer.findUnique({ where: { key: config.manufacturerKey }, select: { id: true } })
    : null;
  const manufacturerId = manufacturer?.id ?? `verified:${config.manufacturerKey}`;
  const relevantAliases = new Set(config.verifiedNames);
  for (const { brand } of catalogue) if (brand !== null) relevantAliases.add(brand);
  const persistedAliases = hasFoundation ? await tx.manufacturerAlias.findMany({
    where: { OR: [{ manufacturerId }, { alias: { in: [...relevantAliases] } }] },
    select: { alias: true, manufacturerId: true },
  }) : [];
  const aliases = new Map(persistedAliases.map(item => [item.alias, item.manufacturerId]));
  for (const alias of config.verifiedNames) {
    const owner = aliases.get(alias);
    if (owner && owner !== manufacturerId) throw new Error('MANUFACTURER_ALIAS_CONFLICT');
    aliases.set(alias, manufacturerId);
  }
  const targetBrands = [...aliases].filter(([, owner]) => owner === manufacturerId).map(([alias]) => alias);
  const coveragePopulation = await tx.catalogItem.count({ where: { brand: { in: targetBrands } } });
  const links = hasFoundation ? await tx.manufacturerProduct.findMany({
    where: { OR: [{ partNumber: { in: [...references] } }, { catalogueId: { in: catalogue.map(row => row.id) } }] },
    include: { textPolicies: { orderBy: { field: 'asc' } } },
  }) : [];
  const rows = catalogue.map(row => ({
    id: row.id, brand: row.brand, partNumber: row.partNumber, description: row.description,
    updatedAt: row.updatedAt.toISOString(), components: row.components,
    stateDigest: createHash('sha256').update(JSON.stringify(row)).digest('hex'),
  }));
  return { manufacturerId, snapshot: {
    aliases: [...aliases].map(([alias, owner]) => ({ alias, manufacturerId: owner })),
    rows, links: links.map(link => ({
      manufacturerId: link.manufacturerId, partNumber: link.partNumber, catalogueId: link.catalogueId,
      revision: link.revision, lifecycle: link.lifecycle, manufacturerName: link.manufacturerName,
      sourceMetadata: link.specifications && typeof link.specifications === 'object' && !Array.isArray(link.specifications)
      ? link.specifications.schneider : undefined,
    policies: link.textPolicies.map(({ field, mode, overrideValue }) => ({ field, mode, overrideValue })),
      stateDigest: createHash('sha256').update(JSON.stringify(link)).digest('hex'),
    })),
    coveragePopulation,
  } };
}
