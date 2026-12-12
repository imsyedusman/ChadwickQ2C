/**
 * Pure supplier price logic. No database, no environment, no Prisma runtime, so client components can share it.
 * A supplier net price is evidence. It becomes catalogue cost only through an explicit approval.
 */
export const catalogueCurrency = 'AUD';
export const maxObservationAgeHours = 24;
const scale = 1e6;
const units = (value: number) => Math.round(value * scale);

export type TaxTreatment = 'UNVERIFIED' | 'TAX_EXCLUSIVE' | 'TAX_INCLUSIVE' | 'EXEMPT';
export interface ObservationFacts {
  currency: string; requestedQuantity: number; netAmount: number | null; listAmount: number | null;
  unitOfMeasure: string | null; priceBasisQuantity: number | null; taxTreatment: TaxTreatment; accountKnown: boolean;
  retrievedAt: Date | null; sourcePriceDate: Date | null;
}
export interface ProductFacts {
  partNumber: string | null; category: string | null; isCopperPriced: boolean; hasComponents: boolean; formulaPriced: boolean;
  /** An administrator declared the zero cost deliberate. A supplier price must not silently replace it. */
  intentionalZero?: boolean;
}
export type HardBlocker = 'MISSING_PRICE' | 'CURRENCY_MISMATCH' | 'QUANTITY_TIER' | 'GST_INCLUSIVE' | 'STALE_OBSERVATION'
  | 'INTENTIONAL_ZERO' | 'COPPER_PRICED' | 'COMPOSITE' | 'FORMULA_PRICED' | 'AUTO_REPRICED_BUSBAR';
export type UnverifiedBlocker = 'GST_UNVERIFIED' | 'UOM_UNKNOWN' | 'ACCOUNT_UNKNOWN';
export interface Blockers { hard: HardBlocker[]; unverified: UnverifiedBlocker[] }

const hasPrice = (netAmount: number | null): netAmount is number => netAmount !== null && Number.isFinite(netAmount) && netAmount > 0;

export function compareCost(currentCost: number | null, observation: ObservationFacts) {
  const none = { comparable: false, noApprovedCost: false, delta: null, percent: null, direction: 'unknown' as const };
  if (!hasPrice(observation.netAmount) || observation.currency !== catalogueCurrency || observation.requestedQuantity !== 1) return none;
  if (currentCost === null || !Number.isFinite(currentCost) || currentCost <= 0) return { ...none, comparable: true, noApprovedCost: true };
  const difference = units(observation.netAmount) - units(currentCost);
  const direction = difference === 0 ? 'same' as const : difference > 0 ? 'up' as const : 'down' as const;
  return {
    comparable: true, noApprovedCost: false, direction,
    delta: difference / scale,
    percent: Math.round((difference / units(currentCost)) * 1e4) / 100,
  };
}

export type FreshnessLevel = 'fresh' | 'aging' | 'stale' | 'unknown';
/** Freshness follows the retrieval time and the supplier's price date. The older of the two governs. */
export function freshness(dates: { retrievedAt: Date | null; sourcePriceDate: Date | null }, now: Date) {
  const known = [dates.retrievedAt, dates.sourcePriceDate].filter((date): date is Date => date instanceof Date && Number.isFinite(date.getTime()));
  if (!dates.retrievedAt || !known.length) return { level: 'unknown' as FreshnessLevel, ageHours: null };
  const oldest = Math.min(...known.map(date => date.getTime()));
  const ageHours = Math.max(0, (now.getTime() - oldest) / 3_600_000);
  return { level: (ageHours <= maxObservationAgeHours ? 'fresh' : ageHours <= 24 * 7 ? 'aging' : 'stale') as FreshnessLevel, ageHours };
}

export function priceBlockers(product: ProductFacts, observation: ObservationFacts, now: Date): Blockers {
  const hard: HardBlocker[] = [];
  const unverified: UnverifiedBlocker[] = [];
  if (!hasPrice(observation.netAmount)) hard.push('MISSING_PRICE');
  if (observation.currency !== catalogueCurrency) hard.push('CURRENCY_MISMATCH');
  if (observation.requestedQuantity !== 1) hard.push('QUANTITY_TIER');
  if (observation.taxTreatment === 'TAX_INCLUSIVE') hard.push('GST_INCLUSIVE');
  const age = freshness({ retrievedAt: observation.retrievedAt, sourcePriceDate: null }, now).ageHours;
  if (age === null || age > maxObservationAgeHours) hard.push('STALE_OBSERVATION');
  if (product.intentionalZero) hard.push('INTENTIONAL_ZERO');
  if (product.isCopperPriced) hard.push('COPPER_PRICED');
  if (product.hasComponents) hard.push('COMPOSITE');
  if (product.formulaPriced) hard.push('FORMULA_PRICED');
  if (/^busbar$/i.test(product.category ?? '') || /^BBC?-/i.test(product.partNumber ?? '')) hard.push('AUTO_REPRICED_BUSBAR');
  if (observation.taxTreatment === 'UNVERIFIED') unverified.push('GST_UNVERIFIED');
  if (!observation.unitOfMeasure || observation.priceBasisQuantity !== 1) unverified.push('UOM_UNKNOWN');
  if (!observation.accountKnown) unverified.push('ACCOUNT_UNKNOWN');
  return { hard, unverified };
}

export interface PricePolicy {
  mode: 'MANUAL' | 'APPROVAL_REQUIRED' | 'AUTOMATIC'; manualException: boolean; maxPercent: number | null; maxAbsolute: number | null;
}
export type PolicyAction = 'AUTO_APPLY' | 'NEEDS_APPROVAL' | 'MANUAL_ONLY' | 'BLOCKED';

export function evaluatePolicy({ policy, comparison, blockers, environment }: {
  policy: PricePolicy | null; comparison: ReturnType<typeof compareCost>; blockers: Blockers; environment: { automaticEnabled: boolean };
}): { action: PolicyAction } {
  if (blockers.hard.length || !comparison.comparable) return { action: 'BLOCKED' };
  if (policy?.mode === 'MANUAL') return { action: 'MANUAL_ONLY' };
  const automatic = environment.automaticEnabled && policy?.mode === 'AUTOMATIC' && !policy.manualException
    && policy.maxPercent !== null && policy.maxAbsolute !== null && !blockers.unverified.length
    && comparison.delta !== null && comparison.percent !== null
    && Math.abs(comparison.percent) <= policy.maxPercent && Math.abs(comparison.delta) <= policy.maxAbsolute;
  return { action: automatic ? 'AUTO_APPLY' : 'NEEDS_APPROVAL' };
}

type Env = Readonly<Record<string, string | undefined>>;

/** GST and unit of measure are verified only when the server operator records the supplier's written confirmation. */
export function commercialSemantics(env: Env) {
  const tax = env.SCHNEIDER_NETPRICE_TAX_TREATMENT;
  const unit = env.SCHNEIDER_NETPRICE_UOM_CONFIRMED;
  const confirmedUnit = unit && /^[A-Z]{1,6}$/.test(unit) ? unit : null;
  return {
    taxTreatment: (tax === 'TAX_EXCLUSIVE' || tax === 'TAX_INCLUSIVE' || tax === 'EXEMPT' ? tax : 'UNVERIFIED') as TaxTreatment,
    unitOfMeasure: confirmedUnit,
    priceBasisQuantity: confirmedUnit ? 1 : null,
  };
}

export const minimumReferenceLength = 12;

/**
 * Prices with unknown GST, unit of measure or account context are applied only against a written reference
 * (for example the supplier's email or price-list terms). A tick box alone is not evidence.
 */
export function verificationGate(
  unverified: readonly string[],
  { acknowledge, verification }: { acknowledge: readonly string[]; verification?: { reference?: unknown } | null },
): { ok: true; reference: string | null } | { ok: false; missing: 'ACKNOWLEDGEMENT' | 'REFERENCE' } {
  if (!unverified.length) return { ok: true, reference: null };
  if (unverified.some(item => !acknowledge.includes(item))) return { ok: false, missing: 'ACKNOWLEDGEMENT' };
  const reference = typeof verification?.reference === 'string' ? verification.reference.trim() : '';
  if (reference.length < minimumReferenceLength || reference.length > 300) return { ok: false, missing: 'REFERENCE' };
  return { ok: true, reference };
}
