import { trustedUrl } from './trusted-hosts';
import type { ComponentDimensionMetadata } from './drawing-placement';
import type { SpecKey } from './technical-attribute-registry';
import { normaliseMetadata, type PhysicalData } from './technical-metadata';

/**
 * Manufacturer data for one catalogue product, shaped for drawings and the drawing inspector. Built from the shared
 * metadata normaliser, so drawings, product details and comparison cannot disagree. It carries no price or cost.
 */
export const specLabels: Readonly<Record<SpecKey, string>> = {
  currentRatingAmps: 'Rated current', ac3OperationalCurrentAmps: 'AC-3 operational current', poles: 'Poles',
  breakingCapacityKa: 'Breaking capacity', ratedVoltageV: 'Rated voltage',
  widthMm: 'Width', heightMm: 'Height', depthMm: 'Depth', widthModules: 'Width in modules',
};

export interface DrawingMetadata {
  catalogueId: string;
  partNumber: string;
  manufacturer: string | null;
  deviceType: string | null;
  physical: PhysicalData;
  /** Mapped specifications only. Each states whether Chadwick has reviewed the mapping. */
  specifications: { key: SpecKey; label: string; value: string; reviewStatus: 'pending' | 'approved' }[];
  /** Non-image documents on trusted manufacturer hosts. Links only: nothing is downloaded. */
  documents: { kind: string; url: string; label: string }[];
}

const isImage = (kind: string) => /image|illustration|picture|photo/i.test(kind);

export function shapeDrawingMetadata(input: {
  catalogueId: string; partNumber: string; manufacturerName: string | null; specifications: unknown;
  assets: readonly { kind: string; url: string; label: string | null }[];
}): DrawingMetadata {
  const normalised = normaliseMetadata(input.specifications);
  return {
    catalogueId: input.catalogueId,
    partNumber: input.partNumber,
    manufacturer: input.manufacturerName,
    deviceType: normalised.deviceType?.label ?? null,
    physical: normalised.physical,
    specifications: normalised.features.flatMap(feature => feature.key && feature.reviewStatus
      ? [{ key: feature.key, label: specLabels[feature.key], value: feature.display, reviewStatus: feature.reviewStatus }] : []),
    documents: input.assets.filter(asset => !isImage(asset.kind) && trustedUrl(asset.url))
      .map(asset => ({ kind: asset.kind, url: asset.url, label: asset.label?.trim() || asset.kind.replace(/_/g, ' ') })),
  };
}

/** What the placement engine needs from a product's manufacturer data. */
export function toPlacementDimensions(metadata: DrawingMetadata): ComponentDimensionMetadata & { provenance: 'manufacturer-etim' | undefined } {
  const { productDimensions, mountingFootprint } = metadata.physical;
  return {
    widthMm: productDimensions.widthMm, heightMm: productDimensions.heightMm, depthMm: productDimensions.depthMm,
    provenance: productDimensions.source === 'none' ? undefined : 'manufacturer-etim',
    reviewStatus: productDimensions.reviewStatus,
    mountingModules: mountingFootprint.widthModules,
    manufacturer: metadata.manufacturer,
  };
}
