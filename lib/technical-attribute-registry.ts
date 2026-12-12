/**
 * Reviewed meanings of manufacturer technical attributes. A code appears here only after someone has checked what it
 * measures and its unit against the supplier's feature catalogue. Unlisted codes are never read as a rating, a pole
 * count or a breaking capacity, however similar their name looks.
 *
 * Empty until the first review. Retrieval then treats every specification as inferred or missing, exactly as before.
 * To add an entry: confirm the code and unit in the supplier documentation, then record who reviewed it and when.
 */
export type SpecKey = 'currentRatingAmps' | 'poles' | 'breakingCapacityKa';

export interface ReviewedAttribute {
  system: 'ETIM';
  /** The ETIM release the meaning was checked against. Other releases are not matched. */
  version: string;
  code: string;
  key: SpecKey;
  /** The unit the supplier states for this feature. `null` means a plain count. */
  unit: 'A' | 'kA' | null;
  reviewedBy: string;
  reviewedOn: string;
}

export const reviewedAttributes: readonly ReviewedAttribute[] = [];
