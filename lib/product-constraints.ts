import { parseMccbTokens } from './catalog-selector-utils';

/**
 * Pure rules for the explicit requirements in a search: device type, rated current, poles, breaking capacity,
 * residual-current sensitivity and trip technology. Shared by catalogue ranking and the optional hybrid layer.
 */
export interface RequestedConstraints {
  productType: string | null;
  currentRatingAmps: number | null;
  poles: string | null;
  breakingCapacityKa: number | null;
  sensitivityMa?: number | null;
  tripUnitType?: string | null;
}

export interface ConstraintCandidate { partNumber?: string | null; description: string; subcategory?: string | null }

export type NumericKey = 'currentRatingAmps' | 'poles' | 'breakingCapacityKa';
export type ConstraintKey = NumericKey | 'productType' | 'sensitivityMa' | 'tripUnitType';

/**
 * verified: an approved manufacturer mapping states the requested value.
 * pending-review: a manufacturer value states it, but Chadwick has not approved the mapping.
 * inferred: only the catalogue wording states it.
 * missing: nothing states it.
 * contradictory: the manufacturer states the requested value and the description states another.
 * conflicting: the product states something other than what was asked.
 */
export type ConstraintStatus = 'verified' | 'pending-review' | 'inferred' | 'missing' | 'contradictory' | 'conflicting';
export interface ConstraintCheck { key: ConstraintKey; status: ConstraintStatus }

export interface ManufacturerValues {
  mapped?: Partial<Record<NumericKey, number[]>>;
  approvedKeys?: readonly string[];
}

/* ---------- Device type ---------- */

/** Parts that mention residual-current wording without being a residual-current breaker. */
const RESIDUAL_ACCESSORY = /\brelay|toroid|\bsock|socket|o[_ ]?let|outlet|\bgpo\b|\bvigi\b|\blabel\b|padlock|powertag/i;
const RESIDUAL_WORDING = /\brccb\b|\brcds?\b|\biid\b|residual[\s-]*current|earth[\s-]*leakage/i;

/**
 * The device a query asks for, where residual-current wording is involved. The general product-type patterns cannot
 * tell an RCD from an RCBO, so the wording settles it.
 */
export function requestedDevice(query: string, parsed: string | null): string | null {
  const rcbo = /\brcbos?\b/i.test(query);
  if (!rcbo && !RESIDUAL_WORDING.test(query)) return parsed;
  if (!rcbo && parsed && !['RCD', 'RCBO', 'MCB'].includes(parsed)) return parsed;
  if (RESIDUAL_ACCESSORY.test(query)) return null;
  if (rcbo) return 'RCBO';
  return /over[\s-]*(current|load)|\bmcb\b/i.test(query) ? 'RCBO' : 'RCD';
}

const DEVICE_WORDS: Record<string, RegExp> = {
  MCCB: /\bmccb|\bnsx/i, MCB: /\bmcb\b/i, ACB: /\bacb\b|air circuit|\bmtz|masterpact/i,
  Contactor: /contactor/i, Isolator: /isolator|main switch|switch[\s-]*disconnector|interpact|\bisw\b|\bINS\d|\bNSX?m?\d+NA\b/i, SPD: /\bspd\b|surge/i, Fuse: /\bfuse/i,
};

function residualClass(text: string): 'RCBO' | 'RCD' | null {
  if (RESIDUAL_ACCESSORY.test(text)) return null;
  if (/\brcbo/i.test(text)) return 'RCBO';
  return RESIDUAL_WORDING.test(text) ? 'RCD' : null;
}

/**
 * Whether the product is the requested device. A residual-current request needs the product to say so. For other
 * devices, a product that names no device at all is 'missing' rather than wrong. Null when the type is not a device.
 */
function deviceStatus(text: string, wanted: string): ConstraintStatus | null {
  const residual = residualClass(text);
  if (wanted === 'RCD' || wanted === 'RCBO') return residual === wanted ? 'inferred' : 'conflicting';
  const words = DEVICE_WORDS[wanted];
  if (!words) return null;
  if (words.test(text)) return residual && wanted === 'MCB' ? 'conflicting' : 'inferred';
  return residual || Object.values(DEVICE_WORDS).some(pattern => pattern.test(text)) ? 'conflicting' : 'missing';
}

/** Catalogue words that find each device, for reading candidates by name. */
export const DEVICE_SEARCH_TERMS: Readonly<Record<string, readonly string[]>> = {
  RCD: ['rccb', 'rcd', ' iid ', 'residual', 'earth leakage'], RCBO: ['rcbo'], MCB: ['mcb'], MCCB: ['mccb', 'nsx'],
  ACB: ['acb', 'air circuit', 'mtz', 'masterpact'], Contactor: ['contactor'], Isolator: ['isolator', 'main switch', 'disconnector', ' isw ', 'interpact', 'switch nsx', 'ins1', 'ins2', 'ins4', 'ins6', 'ins8'],
  SPD: ['spd', 'surge'], Fuse: ['fuse'],
};

/** Query types whose ratings mean something else (CT ratios, busbar sizes, meter inputs), so they are not filtered. */
const RATED_DEVICES = new Set(['RCD', 'RCBO', ...Object.keys(DEVICE_WORDS), 'ATS', 'Changeover', 'Trip Unit']);
export const enforcesRatings = (productType: string | null) => productType === null || RATED_DEVICES.has(productType);

/* ---------- Values stated in catalogue wording ---------- */

const numbers = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(match => Number(match[1]));

function statedValues(product: ConstraintCandidate) {
  const text = `${product.partNumber ?? ''} ${product.subcategory ?? ''} ${product.description}`;
  const { kA, type } = parseMccbTokens(product.subcategory ?? '');
  // "ML2.0A" is a trip unit version, not a current. A curve letter may be written against the rating ("C25A"), and a
  // residual current may be written in amps ("0.03A").
  const rated = text.replace(/\b(?:ML|M\.?logic|Micrologic)\s*\d[.,]\d\s*[A-Z]?\b/gi, ' ');
  const written = [...numbers(rated, /(?:(?<![\d.])\b|(?<=\b[BCDKZ]))(\d+(?:\.\d+)?)\s*A\b/gi), ...numbers(rated, /\b(\d{1,5})\/[15]\s*A\b/gi)];
  const amps = written.filter(value => value >= 0.5);
  const residualAmps = written.filter(value => value < 0.5).map(value => Math.round(value * 1000));
  // A frame size or trip code is only read as the rating when no current is written out.
  const trip = numbers(text, /\bTM-?(\d{2,4})D\b/gi);
  const poles = numbers(text, /\b([1-4])\s*(?:P(?=\b|\dD)|POLES?\b)/gi);
  // A switched or unswitched neutral (1P+N, 3PN) counts as either the protected or the total number of poles.
  for (const protectedPoles of numbers(text, /\b([13])\s*P?(?:\+\s*)?P?N/gi)) poles.push(protectedPoles, protectedPoles + 1);
  // Trip units are described as "NSX rating/frame" followed by the technology ("NSX 63/100 TM").
  const unit = numbers(text, /\bNSX\s*(\d{2,4})\s*\/\s*\d{2,4}\s+(?:TM|Electronic)\b/gi);
  return {
    text,
    currentRatingAmps: amps.length ? amps : trip.length ? trip : unit.length ? unit : [...text.matchAll(/\bNSX\s*(\d{2,4})(?:\s*[-/]\s*(\d{2,4})(?![\dA-Z]))?/gi)].flatMap(match => match.slice(1).filter(Boolean).map(Number)),
    poles,
    breakingCapacityKa: [...numbers(text, /\b(\d{1,3})\s*kA\b/gi), ...(kA ? [kA] : [])],
    sensitivityMa: [...numbers(text, /\b(\d{1,5})\s*mA/gi), ...residualAmps],
    trip: type === 'ELECT' || /micrologic|\belectronic\b|\belect\b/i.test(text) ? 'ELECT' : type === 'TM' || /\bTM(?:-?\d*D)?\b/i.test(text) ? 'TM' : null,
  };
}

/* ---------- Evaluation ---------- */

/** One entry per requirement in the request, in a fixed order. */
export function checkConstraints(product: ConstraintCandidate, requested: RequestedConstraints, manufacturer: ManufacturerValues = {}): ConstraintCheck[] {
  const stated = statedValues(product);
  const checks: ConstraintCheck[] = [];
  const add = (key: ConstraintKey, status: ConstraintStatus | null) => { if (status) checks.push({ key, status }); };
  const fromText = (wanted: number, values: number[]): ConstraintStatus => !values.length ? 'missing' : values.includes(wanted) ? 'inferred' : 'conflicting';

  if (requested.productType) add('productType', deviceStatus(stated.text, requested.productType));
  if (!enforcesRatings(requested.productType)) return checks;

  const numeric = (key: NumericKey, wanted: number | null) => {
    if (wanted === null) return;
    const verified = manufacturer.mapped?.[key];
    if (!verified?.length) return add(key, fromText(wanted, stated[key]));
    if (!verified.includes(wanted)) return add(key, 'conflicting');
    if (stated[key].length && !stated[key].includes(wanted)) return add(key, 'contradictory');
    add(key, manufacturer.approvedKeys?.includes(key) ? 'verified' : 'pending-review');
  };
  numeric('currentRatingAmps', requested.currentRatingAmps);
  numeric('poles', requested.poles ? Number(requested.poles[0]) : null);
  numeric('breakingCapacityKa', requested.breakingCapacityKa);
  if (requested.sensitivityMa != null) add('sensitivityMa', fromText(requested.sensitivityMa, stated.sensitivityMa));
  // Frames and trip units are separate parts of one assembly, so only the two trip technologies exclude each other.
  if (requested.tripUnitType === 'ELECT' || requested.tripUnitType === 'TM') {
    add('tripUnitType', !stated.trip ? 'missing' : stated.trip === requested.tripUnitType ? 'inferred' : 'conflicting');
  }
  return checks;
}

export const hasConflict = (checks: readonly ConstraintCheck[]) => checks.some(check => check.status === 'conflicting');
export const isUnsettled = (checks: readonly ConstraintCheck[]) => checks.some(check => check.status === 'missing' || check.status === 'contradictory');
