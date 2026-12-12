import { Prisma, type PrismaClient } from '@prisma/client';
import { brandName, spellingsFor } from './catalogue-brands';
import { catalogueCost, costFreshness, supplierPriceState } from './catalogue-cost';
import { freshness } from './suppliers/pricing';
import { normaliseMetadata } from './technical-metadata';

/** Everything the product details drawer shows. Built from recorded data only; absent data stays absent. */
export interface DetailsInput {
  now: Date;
  canViewSupplierPricing: boolean;
  catalogue: { id: string; brand: string | null; partNumber: string | null; description: string; unitPrice: number; updatedAt: Date; hasComponents: boolean; imageUrl: string | null };
  product: null | {
    manufacturerName: string | null; manufacturerDescription: string | null; sourceLocale: string | null; specifications: unknown;
    lifecycle: 'UNVERIFIED' | 'CURRENT' | 'DISCONTINUED'; lifecycleEffectiveAt: Date | null; lifecycleReason: string | null; lifecycleRetrievedAt: Date | null;
    textPolicies: { field: string; mode: string; overrideValue: string | null }[];
    attributes: { system: string; version: string; code: string; name: string; position: number; textValue: string | null; numericValue: unknown; numericUpper: unknown; booleanValue: boolean | null; unit: string | null; originalText: string | null }[];
    assets: { kind: string; url: string; locale: string | null; label: string | null }[];
    relationships: { kind: string; targetPartNumber: string; quantity: unknown; targetManufacturerName: string; groupKey: string }[];
  };
  verifiedTargets: ReadonlyMap<string, { id: string; description: string }>;
  approval: null | { effectiveFrom: Date; approvedCost: number };
  approvedZero: boolean;
  declaredZero?: boolean;
  supplierObservation: null | { netAmount: number | null; currency: string; retrievedAt: Date; sourcePriceDate: Date | null; taxTreatment: string; unitOfMeasure: string | null };
}

export function canViewSupplierPricing(user: { role?: string; permissions?: string[] } | null | undefined): boolean {
  return Boolean(user && (user.role === 'ADMIN' || user.permissions?.includes('catalog:manage')));
}

const trustedHosts = ['se.com', 'schneider-electric.com'];
function trustedUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && trustedHosts.some(host => url.hostname === host || url.hostname.endsWith('.' + host));
  } catch { return false; }
}

const dimensionLabels: Record<string, string> = { netLength: 'Length', netWidth: 'Width', netHeight: 'Height', netDepth: 'Depth', netVolume: 'Volume', netWeight: 'Weight' };

type Attribute = NonNullable<DetailsInput['product']>['attributes'][number];

function attributeValue(a: Attribute): string | null {
  const unit = a.unit ? ' ' + a.unit : '';
  if (a.textValue?.trim()) return a.textValue.trim();
  if (a.numericValue !== null && a.numericValue !== undefined) {
    const low = Number(a.numericValue);
    const high = a.numericUpper === null || a.numericUpper === undefined ? null : Number(a.numericUpper);
    return Number.isFinite(low) ? (high !== null && Number.isFinite(high) ? `${low}–${high}` : String(low)) + unit : a.originalText?.trim() || null;
  }
  if (a.booleanValue !== null) return a.booleanValue ? 'Yes' : 'No';
  return a.originalText?.trim() || null;
}

function firstVersion(specifications: unknown): string | null {
  const classifications = (specifications as { schneider?: { classifications?: { version?: unknown }[] } } | null)?.schneider?.classifications;
  const version = Array.isArray(classifications) ? classifications.find(entry => typeof entry?.version === 'string')?.version : null;
  return typeof version === 'string' ? version : null;
}

const isImage = (kind: string) => /image|illustration|picture|photo/i.test(kind);

export function shapeProductDetails(input: DetailsInput) {
  const { catalogue, product, now } = input;
  const policy = product?.textPolicies.find(item => item.field === 'DESCRIPTION') ?? null;
  const manufacturerDescription = product?.manufacturerDescription?.trim() || null;
  const synced = { ...normaliseMetadata(product?.specifications), version: firstVersion(product?.specifications) };
  const schneider = (product?.specifications as { schneider?: { dimensions?: Record<string, unknown> } } | null)?.schneider;

  const assets = (product?.assets ?? []).filter(asset => trustedUrl(asset.url))
    .map(asset => ({ kind: asset.kind, url: asset.url, locale: asset.locale, label: asset.label?.trim() || asset.kind.replace(/_/g, ' ') }));
  const relationships = (product?.relationships ?? []).flatMap(relationship => {
    const target = input.verifiedTargets.get(relationship.targetPartNumber);
    return target ? [{ kind: relationship.kind, partNumber: relationship.targetPartNumber, description: target.description, catalogueId: target.id,
      quantity: relationship.quantity === null || relationship.quantity === undefined ? null : Number(relationship.quantity) }] : [];
  });

  const cost = catalogueCost({ unitPrice: catalogue.unitPrice, hasComponents: catalogue.hasComponents, approvedZero: input.approvedZero, declaredZero: input.declaredZero });
  const observation = input.canViewSupplierPricing ? input.supplierObservation : null;

  return {
    id: catalogue.id,
    partNumber: catalogue.partNumber,
    manufacturer: brandName(catalogue.brand),
    descriptions: {
      chadwick: catalogue.description,
      manufacturer: manufacturerDescription,
      locale: product?.sourceLocale ?? null,
      source: (policy?.mode === 'OVERRIDE' ? 'chadwick-override' : manufacturerDescription && manufacturerDescription === catalogue.description.trim() ? 'manufacturer' : 'chadwick') as 'chadwick-override' | 'manufacturer' | 'chadwick',
    },
    // Synchronised metadata is the source. Typed rows are shown only for a product that has none.
    specifications: synced.features.length
      ? synced.features.filter(feature => feature.value.kind !== 'not-applicable')
        .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code))
        .map(feature => ({ system: 'ETIM', version: synced.version ?? '', code: feature.code, name: feature.name, value: feature.display }))
      : [...(product?.attributes ?? [])].sort((a, b) => a.name.localeCompare(b.name) || a.position - b.position).flatMap(attribute => {
        const value = attributeValue(attribute);
        return value ? [{ system: attribute.system, version: attribute.version, code: attribute.code, name: attribute.name, value }] : [];
      }),
    deviceType: synced.deviceType?.label ?? null,
    dimensions: Object.entries(dimensionLabels).flatMap(([key, label]) => {
      const value = schneider?.dimensions?.[key];
      return typeof value === 'string' && value.trim() ? [{ label, value: value.trim() }] : [];
    }),
    images: assets.filter(asset => isImage(asset.kind)),
    documents: assets.filter(asset => !isImage(asset.kind)),
    relationships,
    unverifiedRelationships: (product?.relationships.length ?? 0) - relationships.length,
    lifecycle: {
      status: product?.lifecycle ?? 'UNVERIFIED',
      effectiveAt: product?.lifecycleEffectiveAt?.toISOString() ?? null,
      retrievedAt: product?.lifecycleRetrievedAt?.toISOString() ?? null,
      reason: product?.lifecycleReason ?? null,
    },
    cost: { ...cost, freshness: costFreshness(input.approval?.effectiveFrom ?? null, now) },
    supplierPricing: observation && {
      state: supplierPriceState(observation.netAmount), netAmount: observation.netAmount, currency: observation.currency,
      taxTreatment: observation.taxTreatment, unitOfMeasure: observation.unitOfMeasure,
      retrievedAt: observation.retrievedAt.toISOString(),
      freshness: freshness({ retrievedAt: observation.retrievedAt, sourcePriceDate: observation.sourcePriceDate }, now),
    },
  };
}

export type ProductDetails = ReturnType<typeof shapeProductDetails>;

/** A declaration counts only while the cost is zero. A database without the table yet has no declarations. */
async function declaredZero(db: Pick<PrismaClient, 'catalogueZeroCostDecision'>, catalogueId: string): Promise<boolean> {
  try {
    return (await db.catalogueZeroCostDecision.findUnique({ where: { catalogueId }, select: { intentional: true } }))?.intentional === true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2021') return false;
    throw error;
  }
}

/** Reads one product's detail on demand. Supplier observations are queried only for an authorised viewer. */
export async function loadProductDetails(
  db: Pick<PrismaClient, 'catalogItem' | 'catalogueCostApproval' | 'catalogueZeroCostDecision' | 'supplierPriceObservation'>,
  id: string, { canViewSupplierPricing: privileged, now = new Date() }: { canViewSupplierPricing: boolean; now?: Date },
): Promise<ProductDetails | null> {
  const row = await db.catalogItem.findUnique({
    where: { id },
    include: { manufacturerProduct: { include: {
      textPolicies: true, attributes: { include: { definition: true }, take: 400 }, assets: { take: 200 },
      relationships: { include: { targetManufacturer: true }, take: 200 },
    } } },
  });
  if (!row) return null;
  const product = row.manufacturerProduct;
  const targetNames = [...new Set((product?.relationships ?? []).map(item => item.targetPartNumber))];
  const manufacturers = [...new Set((product?.relationships ?? []).flatMap(item => spellingsFor(item.targetManufacturer.name)))];
  const [targets, approval, zeroApprovals, declared, observation] = await Promise.all([
    targetNames.length ? db.catalogItem.findMany({ where: { partNumber: { in: targetNames }, brand: { in: manufacturers } }, select: { id: true, partNumber: true, description: true, brand: true } }) : [],
    db.catalogueCostApproval.findFirst({ where: { catalogueId: id, revertedAt: null }, orderBy: { effectiveFrom: 'desc' } }),
    row.unitPrice === 0 ? db.catalogueCostApproval.count({ where: { catalogueId: id, revertedAt: null, approvedCost: 0 } }) : 0,
    row.unitPrice === 0 ? declaredZero(db, id) : false,
    privileged && product
      ? db.supplierPriceObservation.findFirst({ where: { supplierProduct: { productId: product.id }, requestedQuantity: 1 }, orderBy: { retrievedAt: 'desc' } })
      : null,
  ]);
  // A part number must resolve to exactly one catalogue row, or the relationship stays unverified.
  const counts = new Map<string, number>();
  for (const target of targets) counts.set(target.partNumber!, (counts.get(target.partNumber!) ?? 0) + 1);
  const verified = new Map(targets.filter(target => counts.get(target.partNumber!) === 1).map(target => [target.partNumber!, { id: target.id, description: target.description }]));

  return shapeProductDetails({
    now, canViewSupplierPricing: privileged, verifiedTargets: verified,
    catalogue: { id: row.id, brand: row.brand, partNumber: row.partNumber, description: row.description, unitPrice: row.unitPrice, updatedAt: row.updatedAt,
      hasComponents: row.components !== null, imageUrl: row.imageUrl },
    product: product && {
      manufacturerName: product.manufacturerName, manufacturerDescription: product.manufacturerDescription, sourceLocale: product.sourceLocale,
      specifications: product.specifications, lifecycle: product.lifecycle, lifecycleEffectiveAt: product.lifecycleEffectiveAt,
      lifecycleReason: product.lifecycleReason, lifecycleRetrievedAt: product.lifecycleRetrievedAt, textPolicies: product.textPolicies,
      attributes: product.attributes.map(a => ({ system: a.definition.system, version: a.definition.version, code: a.definition.code, name: a.definition.name,
        position: a.position, textValue: a.textValue, numericValue: a.numericValue, numericUpper: a.numericUpper, booleanValue: a.booleanValue, unit: a.unit, originalText: a.originalText })),
      assets: product.assets,
      relationships: product.relationships.map(r => ({ kind: r.kind, targetPartNumber: r.targetPartNumber, quantity: r.quantity, targetManufacturerName: r.targetManufacturer.name, groupKey: r.groupKey })),
    },
    approval: approval && { effectiveFrom: approval.effectiveFrom, approvedCost: Number(approval.approvedCost) },
    approvedZero: zeroApprovals > 0,
    declaredZero: declared,
    supplierObservation: observation && { netAmount: observation.netAmount === null ? null : Number(observation.netAmount), currency: observation.currency,
      retrievedAt: observation.retrievedAt, sourcePriceDate: observation.sourcePriceDate, taxTreatment: observation.taxTreatment, unitOfMeasure: observation.unitOfMeasure },
  });
}
