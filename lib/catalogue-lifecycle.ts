import { Prisma, type PrismaClient } from '@prisma/client';
import { schneiderManufacturer } from './catalogue-brands';
import { resolveCatalogueText } from './suppliers/catalogue-identity';

export interface CatalogueLifecycleNotice {
  reference: string;
  replacements: string[];
}

export function confirmedReplacementReferences(evidence: unknown): string[] {
  if (!evidence || typeof evidence !== 'object' || !('replacements' in evidence) || !Array.isArray(evidence.replacements)) return [];
  return [...new Set<string>(evidence.replacements.flatMap(item =>
    item && (item.kind === 'followup' || item.kind === 'replacement') && typeof item.targetReference === 'string' ? [item.targetReference] : []))];
}

/** A supplier link counts only when the catalogue row carries the same part number and a reviewed spelling of the manufacturer. */
export function isVerifiedLink(link: {
  partNumber: string; catalogue: { brand: string | null; partNumber: string | null } | null;
  manufacturer: { key: string; aliases: { alias: string }[] };
}): boolean {
  const brand = link.catalogue?.brand;
  if (!link.catalogue || link.catalogue.partNumber !== link.partNumber || !brand) return false;
  return link.manufacturer.aliases.some(alias => alias.alias === brand) ||
    (link.manufacturer.key === schneiderManufacturer.manufacturerKey && schneiderManufacturer.verifiedNames.includes(brand));
}

type LifecycleEnrichment = { manufacturerDisplayName?: string | null; lifecycleNotice?: CatalogueLifecycleNotice };

export async function withCatalogueLifecycle<T extends { id: string }>(db: PrismaClient, items: T[]): Promise<(T & LifecycleEnrichment)[]> {
  const ids = items.map(item => item.id);
  if (!ids.length) return items;
  try {
    const enriched = new Map<string, LifecycleEnrichment>();
    for (let offset = 0; offset < ids.length; offset += 5000) {
      const links = await db.manufacturerProduct.findMany({
        where: { catalogueId: { in: ids.slice(offset, offset + 5000) } },
        select: { partNumber: true, catalogueId: true, manufacturerName: true, lifecycle: true,
          catalogue: { select: { brand: true, partNumber: true } },
          manufacturer: { select: { key: true, aliases: { select: { alias: true } } } },
          lifecycleEvidence: true, textPolicies: { where: { field: 'NAME' }, select: { mode: true, overrideValue: true } } },
      });
      for (const link of links) {
        if (!link.catalogueId || !isVerifiedLink(link)) continue;
        const manufacturerDisplayName = resolveCatalogueText(null, link.manufacturerName, link.textPolicies[0]).value;
        const lifecycleNotice = link.lifecycle === 'DISCONTINUED'
          ? { reference: link.partNumber, replacements: confirmedReplacementReferences(link.lifecycleEvidence) } : undefined;
        enriched.set(link.catalogueId, { manufacturerDisplayName, lifecycleNotice });
      }
    }
    return items.map(item => enriched.has(item.id) ? { ...item, ...enriched.get(item.id) } : item);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2021', 'P2022'].includes(error.code)) return items;
    throw error;
  }
}

export async function readBoardLifecycle(db: PrismaClient, references: string[]) {
  const entries = await db.catalogItem.findMany({
    where: { partNumber: { in: references } }, select: { id: true, partNumber: true },
  });
  const counts = new Map<string | null, number>();
  for (const item of entries) counts.set(item.partNumber, (counts.get(item.partNumber) ?? 0) + 1);
  return (await withCatalogueLifecycle(db, entries.filter(item => counts.get(item.partNumber) === 1)))
    .flatMap(item => item.lifecycleNotice ? [item.lifecycleNotice] : []);
}
