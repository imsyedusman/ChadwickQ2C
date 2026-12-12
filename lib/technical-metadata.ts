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
}

export interface NormalisedMetadata {
  deviceType: { classCode: string; label: string } | null;
  specs: Partial<Record<SpecKey, number[]>>;
  features: NormalisedFeature[];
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
    return {
      code: attribute.code, name: attribute.name ?? attribute.code, unit, value, display: displayFeatureValue(value, unit),
      key: entry && value.kind === 'number' ? entry.key : null,
    };
  });
  return { deviceType, specs, features };
}
