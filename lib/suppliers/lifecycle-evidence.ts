import { validDate, type SupplierProductDetail } from './schneider-response';

type SourceStatus = SupplierProductDetail['sourceStatus'];
type Relationships = SupplierProductDetail['relationships'];

export function lifecycleObservation(source: SourceStatus | undefined, relationships: Relationships, reference: string, retrievedAt: Date) {
  if (!source) return null;
  const code = source.code?.trim().toLowerCase();
  const discontinued = code === 'discontinued' || source.commercialStatuses.some(status =>
    /^en(?:g|[-_].+)?$/i.test(status.locale ?? '') && status.text.trim().toLowerCase() === 'discontinued');
  const date = retrievedAt.toISOString().slice(0, 10);
  const future = source.validFrom && (!validDate(source.validFrom) || source.validFrom > date);
  const expired = source.expirationDate && (!validDate(source.expirationDate) || source.expirationDate < date);
  const current = !future && !expired && ['core_product', 'new', 'new_product'].includes(code ?? '');
  const replacements = relationships.filter(relation =>
    (relation.kind === 'replacement' || relation.kind === 'followup') &&
    relation.targetReference !== reference && /^[^\x00-\x20\x7f]{1,128}$/u.test(relation.targetReference));
  return {
    status: discontinued ? 'DISCONTINUED' as const : current ? 'CURRENT' as const : 'UNVERIFIED' as const,
    source, retrievedAt: retrievedAt.toISOString(), replacements,
  };
}

export type LifecycleObservation = NonNullable<ReturnType<typeof lifecycleObservation>>;

export function parseActivation(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('INVALID_SELECTION');
  const value = input as Record<string, unknown>;
  const label = (key: string, max: number, required = false) => {
    const item = value[key];
    if (item === undefined && !required) return null;
    if (typeof item !== 'string' || item.length > max || !item.trim() || /[\x00-\x1f\x7f]/u.test(item)) throw new Error('INVALID_SELECTION');
    return item.trim();
  };
  const amount = (key: string) => {
    const item = value[key];
    if (typeof item !== 'number' || !Number.isFinite(item) || item < 0) throw new Error('INVALID_SELECTION');
    return item;
  };
  if (value.approvedCost !== true || value.configuration !== 'STANDARD') throw new Error('INVALID_SELECTION');
  const meterType = label('meterType', 24);
  if (meterType && !['Direct', 'CT', 'NMI', 'NMI / Special', 'Special'].includes(meterType)) throw new Error('INVALID_SELECTION');
  const category = label('category', 200, true)!;
  if (!['Basics', 'Busbar', 'Switchboard'].includes(category)) throw new Error('INVALID_SELECTION');
  return {
    category, subcategory: label('subcategory', 200, true)!,
    labourHours: amount('labourHours'), unitPrice: amount('unitPrice'), meterType,
    nameOverride: label('nameOverride', 200), descriptionOverride: label('descriptionOverride', 2000),
  };
}
