import type { PrismaClient } from '@prisma/client';
import { isVerifiedLink } from './catalogue-lifecycle';
import { shapeDrawingMetadata, type DrawingMetadata } from './drawing-metadata';

/**
 * Manufacturer data for the part numbers on a board, read on demand. A part number resolves only when exactly one
 * catalogue row carries it and that row has a verified supplier link, so a shared part number across brands never
 * borrows another product's data. Nothing is written, and no price or cost is read.
 */
export async function loadDrawingMetadata(
  db: Pick<PrismaClient, 'catalogItem' | 'manufacturerProduct'>,
  partNumbers: readonly string[],
): Promise<Record<string, DrawingMetadata>> {
  const wanted = [...new Set(partNumbers.map(value => value.trim()).filter(Boolean))].slice(0, 60);
  if (!wanted.length) return {};
  const rows = await db.catalogItem.findMany({ where: { partNumber: { in: wanted } }, select: { id: true, partNumber: true } });
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.partNumber!, (counts.get(row.partNumber!) ?? 0) + 1);
  const unique = rows.filter(row => counts.get(row.partNumber!) === 1);
  if (!unique.length) return {};
  const links = await db.manufacturerProduct.findMany({
    where: { catalogueId: { in: unique.map(row => row.id) } },
    include: {
      catalogue: { select: { brand: true, partNumber: true } },
      manufacturer: { select: { key: true, aliases: { select: { alias: true } } } },
      assets: { select: { kind: true, url: true, label: true }, take: 100 },
    },
  });
  const result: Record<string, DrawingMetadata> = {};
  for (const link of links) {
    if (!link.catalogueId || !isVerifiedLink(link)) continue;
    const row = unique.find(candidate => candidate.id === link.catalogueId)!;
    result[row.partNumber!] = shapeDrawingMetadata({
      catalogueId: row.id, partNumber: row.partNumber!, manufacturerName: link.manufacturerName ?? null,
      specifications: link.specifications, assets: link.assets,
    });
  }
  return result;
}
