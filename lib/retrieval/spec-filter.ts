export interface RequestedSpecs {
  productType: string | null;
  currentRatingAmps: number | null;
  poles: string | null;
  breakingCapacityKa: number | null;
}

export interface SpecCandidate {
  partNumber?: string | null;
  description: string;
  subcategory?: string | null;
}

export type ReviewedValues = Partial<Record<'currentRatingAmps' | 'poles' | 'breakingCapacityKa', number[]>>;
export type SpecVerdict = 'match' | 'conflict' | 'unstated';

/** Device words that must not stand in for one another. */
const deviceWords: Record<string, RegExp> = {
  MCCB: /\bmccb\b|\bnsx/i, MCB: /\bmcb\b/i, RCBO: /\brcbo\b/i, RCD: /\brcd\b/i, ACB: /\bacb\b|air circuit/i,
  Contactor: /contactor/i, Isolator: /isolator|main switch/i, SPD: /\bspd\b|surge/i, Fuse: /\bfuse/i,
};

/**
 * Residual-current devices must not be confused with each other or with plain breakers, and the deterministic query
 * parser folds RCD into RCBO. The wording of the query settles it.
 */
export function requestedDevice(query: string, parsed: string | null): string | null {
  if (/\brcbo\b/i.test(query)) return 'RCBO';
  if (!/\brcd\b|residual[\s-]*current|earth[\s-]*leakage/i.test(query)) return parsed;
  return /over[\s-]*(current|load)/i.test(query) ? 'RCBO' : 'RCD';
}

const numbers = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(match => Number(match[1]));

/**
 * Whether one product satisfies every requested specification. 'conflict' means the product states something else,
 * 'unstated' means it says nothing about at least one of them. Similarity never turns either into a match.
 */
export function specVerdict(product: SpecCandidate, requested: RequestedSpecs, reviewed: ReviewedValues = {}): SpecVerdict {
  const text = `${product.partNumber ?? ''} ${product.subcategory ?? ''} ${product.description}`;
  const wantedWords = requested.productType ? deviceWords[requested.productType] : undefined;
  if (wantedWords && !wantedWords.test(text) && Object.values(deviceWords).some(pattern => pattern.test(text))) return 'conflict';

  const verdicts: SpecVerdict[] = [];
  const check = (wanted: number | null, verified: number[] | undefined, stated: number[]) => {
    if (wanted === null) return;
    const known = verified?.length ? verified : stated;
    verdicts.push(!known.length ? 'unstated' : known.includes(wanted) ? 'match' : 'conflict');
  };
  check(requested.currentRatingAmps, reviewed.currentRatingAmps, [...numbers(text, /\b(\d{1,5})\s*A\b/gi), ...numbers(text, /\bNSX(\d{2,4})/gi)]);
  check(requested.poles ? Number(requested.poles[0]) : null, reviewed.poles, numbers(text, /\b([1-4])\s*(?:P|POLES?)\b/gi));
  check(requested.breakingCapacityKa, reviewed.breakingCapacityKa, numbers(text, /\b(\d{1,3})\s*kA\b/gi));
  return verdicts.includes('conflict') ? 'conflict' : verdicts.includes('unstated') ? 'unstated' : 'match';
}
