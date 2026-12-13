import { checkConstraints, hasConflict, isUnsettled, type ConstraintCandidate, type ManufacturerValues, type RequestedConstraints } from '../product-constraints';

export { requestedDevice } from '../product-constraints';
export type RequestedSpecs = RequestedConstraints;
export type SpecCandidate = ConstraintCandidate;
export type ReviewedValues = NonNullable<ManufacturerValues['mapped']>;
export type SpecVerdict = 'match' | 'conflict' | 'unstated';

/**
 * Whether one product satisfies every requested specification. 'conflict' means the product states something else,
 * 'unstated' means it says nothing about at least one of them. Similarity never turns either into a match.
 */
export function specVerdict(product: SpecCandidate, requested: RequestedSpecs, reviewed: ReviewedValues = {}): SpecVerdict {
  const checks = checkConstraints(product, requested, { mapped: reviewed });
  if (hasConflict(checks)) return 'conflict';
  // Reviewed manufacturer values outrank the wording, so a contradiction between them still counts as a match here.
  return isUnsettled(checks.filter(check => check.status !== 'contradictory')) ? 'unstated' : 'match';
}
