import { reviewedAttributes, reviewedClasses, type ReviewedAttribute, type SpecKey } from './technical-attribute-registry';
import { supplierAttributes, mapAttributes, type SupplierAttribute } from './technical-evidence';
import { displayFeatureValue, parseFeatureValue, unitSymbol, type FeatureValue } from './technical-units';

export { parseFeatureValue, unitSymbol };
export type { FeatureValue };

/**
 * The one place supplier technical metadata is turned into something usable. Retrieval, product details, technical
 * comparison and any later drawing feature read this shape, so they cannot disagree about what a product states.
 * The stored synchronised document (`specifications.schneider.classifications`) is the only source.
 */

export interface NormalisedFeature {
  code: string;
  name: string;
  unit: string | null;
  value: FeatureValue;
  /** Text for display, with the unit symbol. */
  display: string;
  /** The reviewed specification this feature feeds, or null when it is shown but never used for matching. */
  key: SpecKey | null;
  /** Review status of the mapping behind `key`. Null when the feature is shown but not mapped. */
  reviewStatus: ReviewedAttribute['reviewStatus'] | null;
}

/**
 * Physical data kept in four separate parts, because a drawing needs to say which one it is using:
 * product dimensions (front-view width, height, depth), mounting footprint, installation clearances, and the net
 * size per order unit the supplier reports for logistics (no orientation stated, so never a drawing dimension).
 */
export interface PhysicalData {
  productDimensions: { widthMm: number | null; heightMm: number | null; depthMm: number | null; source: 'manufacturer-etim' | 'none'; reviewStatus: ReviewedAttribute['reviewStatus'] | null };
  mountingFootprint: { widthModules: number | null; status: 'modules-only' | 'not-stated' };
  clearances: { status: 'not-stated' };
  packedSize: { label: string; value: string }[];
}

export interface NormalisedMetadata {
  deviceType: { classCode: string; label: string } | null;
  specs: Partial<Record<SpecKey, number[]>>;
  features: NormalisedFeature[];
  physical: PhysicalData;
}

const packedLabels: Readonly<Record<string, string>> = { netLength: 'Length', netWidth: 'Width', netHeight: 'Height', netDepth: 'Depth', netVolume: 'Volume', netWeight: 'Weight' };

/** A dimension counts only when the feature states exactly one value. */
const single = (values: number[] | undefined): number | null => (values && values.length === 1 ? values[0] : null);

function physicalData(specifications: unknown, specs: Partial<Record<SpecKey, number[]>>, features: NormalisedFeature[], registry: readonly ReviewedAttribute[]): PhysicalData {
  const [widthMm, heightMm, depthMm] = [single(specs.widthMm), single(specs.heightMm), single(specs.depthMm)];
  const stated = widthMm !== null || heightMm !== null || depthMm !== null;
  const statuses = new Set(features.filter(feature => feature.key === 'widthMm' || feature.key === 'heightMm' || feature.key === 'depthMm').map(feature => feature.reviewStatus));
  const modules = single(specs.widthModules);
  const net = (specifications as { schneider?: { dimensions?: Record<string, unknown> } } | null)?.schneider?.dimensions ?? {};
  return {
    productDimensions: { widthMm, heightMm, depthMm, source: stated ? 'manufacturer-etim' : 'none', reviewStatus: stated ? (statuses.has('pending') || !statuses.size ? 'pending' : 'approved') : null },
    mountingFootprint: modules === null ? { widthModules: null, status: 'not-stated' } : { widthModules: modules, status: 'modules-only' },
    clearances: { status: 'not-stated' },
    packedSize: Object.entries(packedLabels).flatMap(([key, label]) => typeof net[key] === 'string' && (net[key] as string).trim() ? [{ label, value: (net[key] as string).trim() }] : []),
  };
}

export function normaliseMetadata(specifications: unknown, registry: readonly ReviewedAttribute[] = reviewedAttributes): NormalisedMetadata {
  const attributes = supplierAttributes({ specifications });
  const specs = mapAttributes(attributes, registry);
  const first = attributes.find(attribute => attribute.classCode);
  const deviceType = first?.classCode ? { classCode: first.classCode, label: first.className ?? reviewedClasses[first.classCode] ?? first.classCode } : null;
  const features = attributes.map((attribute: SupplierAttribute): NormalisedFeature => {
    const value = parseFeatureValue(attribute);
    const unit = unitSymbol(attribute.unit);
    const entry = registry.find(item => item.code === attribute.code && item.version === attribute.version && !!attribute.classCode && item.classes.includes(attribute.classCode));
    const mapped = entry && value.kind === 'number' ? entry : null;
    return {
      code: attribute.code, name: attribute.name ?? attribute.code, unit, value, display: displayFeatureValue(value, unit),
      key: mapped?.key ?? null, reviewStatus: mapped?.reviewStatus ?? null,
    };
  });
  return { deviceType, specs, features, physical: physicalData(specifications, specs, features, registry) };
}
