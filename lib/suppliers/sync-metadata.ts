import type { SupplierProductDetail } from './schneider-response';

export const metadataGroups = ['specifications', 'dimensions', 'classifications', 'assets', 'relationships', 'descriptions'] as const;
export type MetadataGroup = typeof metadataGroups[number];

export function selectedMetadata<T extends Partial<Record<MetadataGroup, unknown>>>(source: T, selection: readonly MetadataGroup[]) {
  return Object.fromEntries(selection.filter(group => {
    const value = source[group];
    return value != null && typeof value === 'object' && Object.keys(value).length > 0;
  }).map(group => [group, source[group]]));
}

export function metadataEvidence(source: SupplierProductDetail, verifiedTargets: ReadonlySet<string>) {
  const { unspsc, productSpecifications, logistics } = source.specifications;
  const dimensionNames = ['netLength', 'netWidth', 'netHeight', 'netDepth', 'netVolume', 'netWeight'];
  const dimensions = Object.fromEntries(dimensionNames.flatMap(name => {
    const value = (logistics as Record<string, unknown> | null)?.[name];
    return typeof value === 'string' && value.trim() ? [[name, value]] : [];
  }));
  const relationshipKinds = new Set([
    'accessories', 'base_product', 'consists_of', 'followup', 'mandatory', 'similar', 'select', 'sparepart', 'others', 'replacement',
  ]);
  return {
    specifications: productSpecifications == null ? {} : { productSpecifications },
    dimensions,
    classifications: [...source.etim, ...(unspsc == null ? [] : [{ unspsc }])],
    descriptions: source.descriptions,
    assets: source.assets.filter(asset => {
      const url = new URL(asset.url);
      return url.protocol === 'https:' && !url.username && !url.password &&
        ['se.com', 'schneider-electric.com'].some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain));
    }),
    relationships: source.relationships.filter(relationship => relationshipKinds.has(relationship.kind) && relationship.targetReference !== source.manufacturerPartNumber &&
      verifiedTargets.has(relationship.targetReference)),
  };
}
