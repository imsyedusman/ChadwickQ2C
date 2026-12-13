import { Prisma, type PrismaClient } from '@prisma/client';
import { isVerifiedLink } from './catalogue-lifecycle';
import type { ReviewedAttribute, SpecKey } from './technical-attribute-registry';
import { describedValues, evaluateSpecs, mapAttributes, supplierAttributes, type ProductEvidence, type SupplierAttribute } from './technical-evidence';

type LinkRow = Prisma.ManufacturerProductGetPayload<{ include: { catalogue: { select: { brand: true; partNumber: true } }; manufacturer: { select: { key: true; aliases: { select: { alias: true } } } } } }>;

const attributesOf = (link: Pick<LinkRow, 'specifications'>): SupplierAttribute[] => supplierAttributes({ specifications: link.specifications });

/**
 * Verified manufacturer values for candidate products. Only supplier links that pass the same identity check as lifecycle
 * notices are used, and only reviewed attribute meanings. Products without a link or a reviewed value get no entry, so
 * they keep the existing description-based ranking.
 */
export async function loadEvidence(
  db: Pick<PrismaClient, 'manufacturerProduct'>,
  candidates: readonly { id: string; description: string; partNumber?: string | null }[],
  requested: { currentRatingAmps: number | null; poles: string | null; breakingCapacityKa: number | null; ratedVoltage?: number | null },
  registry: readonly ReviewedAttribute[],
): Promise<Map<string, ProductEvidence>> {
  const evidence = new Map<string, ProductEvidence>();
  if (!candidates.length || !registry.length) return evidence;
  const wanted: Partial<Record<SpecKey, number | null>> = {
    currentRatingAmps: requested.currentRatingAmps, poles: requested.poles ? Number(requested.poles[0]) : null, breakingCapacityKa: requested.breakingCapacityKa,
    ratedVoltageV: requested.ratedVoltage,
  };
  try {
    const links = await db.manufacturerProduct.findMany({
      where: { catalogueId: { in: candidates.map(item => item.id) } },
      include: { catalogue: { select: { brand: true, partNumber: true } }, manufacturer: { select: { key: true, aliases: { select: { alias: true } } } } },
    });
    const byId = new Map(candidates.map(item => [item.id, item]));
    for (const link of links) {
      const candidate = link.catalogueId ? byId.get(link.catalogueId) : undefined;
      if (!candidate || !isVerifiedLink(link)) continue;
      const mapped = mapAttributes(attributesOf(link), registry);
      if (!Object.values(mapped).some(values => values.length)) continue;
      const approvedKeys = (Object.keys(mapped) as SpecKey[]).filter(key => registry.every(entry => entry.key !== key || entry.reviewStatus === 'approved'));
      evidence.set(candidate.id, {
        source: 'manufacturer-metadata', mapped, ...(approvedKeys.length ? { approvedKeys } : {}),
        specs: evaluateSpecs(wanted, mapped, describedValues(`${candidate.description} ${candidate.partNumber ?? ''}`)),
      });
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2021', 'P2022'].includes(error.code)) return new Map();
    throw error;
  }
  return evidence;
}

/** Attribute lists for technical comparison, by catalogue id. Verified links only. */
export async function loadComparable(db: Pick<PrismaClient, 'catalogItem' | 'manufacturerProduct'>, ids: readonly string[]) {
  const [items, links] = await Promise.all([
    db.catalogItem.findMany({ where: { id: { in: [...ids] } }, select: { id: true, partNumber: true, brand: true } }),
    db.manufacturerProduct.findMany({
      where: { catalogueId: { in: [...ids] } },
      include: { catalogue: { select: { brand: true, partNumber: true } }, manufacturer: { select: { key: true, aliases: { select: { alias: true } } } } },
    }),
  ]);
  const verified = new Map(links.filter(isVerifiedLink).map(link => [link.catalogueId!, attributesOf(link)]));
  return ids.flatMap(id => {
    const item = items.find(candidate => candidate.id === id);
    return item ? [{ id, partNumber: item.partNumber, brand: item.brand, hasManufacturerData: verified.has(id), attributes: verified.get(id) ?? [] }] : [];
  });
}
