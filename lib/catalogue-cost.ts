/** Pure cost presentation rules. Safe for client components. */

export type CostState = 'priced' | 'zero-by-design' | 'not-set';

/**
 * A zero cost is intentional only when the product is priced from its components, a cost approval recorded it, or an administrator declared it.
 * Any other zero is a cost nobody set, and it is never presented as free.
 */
export function catalogueCost({ unitPrice, hasComponents, approvedZero, declaredZero = false }: { unitPrice: number; hasComponents: boolean; approvedZero: boolean; declaredZero?: boolean }) {
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return { state: 'not-set' as CostState, amount: null };
  if (unitPrice > 0) return { state: 'priced' as CostState, amount: unitPrice };
  return hasComponents || approvedZero || declaredZero ? { state: 'zero-by-design' as CostState, amount: 0 } : { state: 'not-set' as CostState, amount: null };
}

export type SupplierPriceState = 'priced' | 'zero' | 'missing';
/** A supplier that returned 0 is reported as zero. One that returned nothing is missing. Neither becomes a cost. */
export function supplierPriceState(netAmount: number | null | undefined): SupplierPriceState {
  if (netAmount === null || netAmount === undefined || !Number.isFinite(netAmount) || netAmount < 0) return 'missing';
  return netAmount === 0 ? 'zero' : 'priced';
}

export const costReviewDays = 90;
export type CostFreshnessLevel = 'current' | 'review' | 'unrecorded';
export function costFreshness(approvedAt: Date | null, now: Date) {
  if (!approvedAt || !Number.isFinite(approvedAt.getTime())) return { level: 'unrecorded' as CostFreshnessLevel, days: null, label: 'No cost approval recorded' };
  const days = Math.max(0, Math.floor((now.getTime() - approvedAt.getTime()) / 86_400_000));
  return {
    level: (days <= costReviewDays ? 'current' : 'review') as CostFreshnessLevel, days,
    label: days === 0 ? 'Cost approved today' : `Cost approved ${days} day${days === 1 ? '' : 's'} ago`,
  };
}
