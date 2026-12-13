/**
 * Pure readers for the way ratings, voltages, curves and device forms are written, in catalogue descriptions and in
 * search requests. Nothing here decides whether a product matches; lib/product-constraints.ts does that.
 * The interpretation rules are listed in docs/retrieval/electrical-interpretation.md.
 */

export type CurrentKind = 'AC' | 'DC';
export type TripCurve = 'B' | 'C' | 'D' | 'K' | 'Z';
export type Utilisation = 'AC1' | 'AC3';
export interface AmpRange { min: number; max: number }
export interface Voltage { low: number; high: number; kind: CurrentKind | 'ACDC' | null; operating: boolean }

const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)];
const decimal = (value: string) => Number(value.replace(',', '.'));
export const unique = <T>(values: T[]) => [...new Set(values)];

/* ---------- Current ---------- */

/** "17-23A", "8 - 11.5A", "2.5 to 4.0A": a setting range, not a rating. */
const RANGE = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:-|–|\bto\b|\.\.+)\s*(\d+(?:[.,]\d+)?)\s*A(?:MPS?)?\b/gi;
const EXPLICIT_FRAME = /(?<![\d.])(\d{2,4})\s*(?:AF\b|A(?:MPS?)?[\s-]*frame\b)|\bframe\s*(?:size\s*)?(\d{2,4})\s*A(?:MPS?)?\b/gi;
/** A curve letter may be written against the rating ("C25A"), and contactors run it into the type ("CTR9A"). */
const AMPS = /(?:(?<!\d)(?<!\d[.,])\b|(?<=\b[BCDKZ])|(?<=CTR|CONT))(\d+(?:\.\d+)?)\s*(?:A(?:MPS?)?|AT)\b/gi;

export interface Currents {
  /** Rated or trip currents written out, in amps. */
  rated: number[];
  ranges: AmpRange[];
  /** Frame sizes written as such ("400AF", "400A frame"). */
  frames: number[];
  residualMa: number[];
  /** Currents written as breaking capacities ("10000A"). */
  breakingKa: number[];
}

export function readCurrents(text: string): Currents {
  const ranges: AmpRange[] = [];
  // "ML2.0A" is a trip unit version, not a current.
  let rest = text.replace(/\b(?:ML|M\.?logic|Micrologic)\s*\d[.,]\d\s*[A-Z]?\b/gi, ' ');
  rest = rest.replace(RANGE, (whole, from: string, to: string) => {
    const [min, max] = [decimal(from), decimal(to)];
    if (min >= max) return whole;
    ranges.push({ min, max });
    return ' ';
  });
  const frames: number[] = [];
  rest = rest.replace(EXPLICIT_FRAME, (_, first?: string, second?: string) => { frames.push(Number(first ?? second)); return ' '; });
  const written = [...matches(rest, AMPS), ...matches(rest, /\b(\d{1,5})\/[15]\s*A\b/gi)].map(match => Number(match[1]));
  let rated = written.filter(value => value >= 0.5);
  const breakingKa: number[] = [];
  // "C 63A 10000A": the second figure is the breaking capacity in amps.
  if (rated.some(value => value < 4500)) {
    breakingKa.push(...rated.filter(value => value >= 4500).map(value => value / 1000));
    rated = rated.filter(value => value < 4500);
  }
  return { rated, ranges, frames, residualMa: written.filter(value => value < 0.5).map(value => Math.round(value * 1000)), breakingKa };
}

/** Contactor currents by utilisation category, where the wording names it. */
export function readDutyCurrents(text: string): Record<Utilisation, number[]> {
  const found: Record<Utilisation, number[]> = { AC1: [], AC3: [] };
  const add = (category: string, amps: string) => found[category === '1' ? 'AC1' : 'AC3'].push(Number(amps));
  const rest = text.replace(/(?:(?<![\d.])|(?<=CTR|CONT))(\d+(?:\.\d+)?)\s*A\s*,?\s*AC-?([13])(?!\d)/gi, (_, amps: string, category: string) => { add(category, amps); return ' '; });
  for (const match of matches(rest, /AC-?([13])(?!\d)(?:\s*\d{2,4}\s*V(?:AC)?)?\s*(\d+(?:\.\d+)?)\s*A\b/gi)) add(match[1], match[2]);
  return found;
}

export function readPoles(text: string): number[] {
  const poles = matches(text, /(?:\b|(?<=TeSys))([1-4])\s*(?:P(?=\b|\dD|CTR|CONT|REV)|POLES?\b)/gi).map(match => Number(match[1]));
  // A switched or unswitched neutral (1P+N, 3PN) counts as either the protected or the total number of poles.
  for (const match of matches(text, /\b([13])\s*P?(?:\+\s*)?P?N/gi)) poles.push(Number(match[1]), Number(match[1]) + 1);
  return poles;
}

/* ---------- Voltage and AC/DC ---------- */

const VOLTAGE = /(?<![\d.,])(?:\b(AC|DC)\s*)?(\d{2,4}(?:\s*(?:-|_|\/|\bto\b)\s*\d{2,4}Y?)*)\s*V(?:\s*(AC\s*[/&-]?\s*V?DC|AC|DC|CA|CC)(?![A-Z]))?(?![A-UW-Z])(\s*and\s*AC\b)?/gi;

const kindOf = (suffix: string): Voltage['kind'] => {
  const value = suffix.toUpperCase();
  if (!value) return null;
  if (value === 'CA') return 'AC';
  if (value === 'CC') return 'DC';
  const [ac, dc] = [value.includes('AC'), value.includes('DC')];
  return ac && dc ? 'ACDC' : ac ? 'AC' : 'DC';
};

export function readVoltages(text: string): Voltage[] {
  return matches(text, VOLTAGE).flatMap(match => {
    const [, before = '', figures, after = '', andAc] = match;
    const marked = andAc && /DC/i.test(after) ? 'ACDC' : kindOf(after || before);
    // "AC3 440V" states the voltage the duty rating applies at, not a coil.
    // A coil marked "50/60HZ" is an AC coil.
    const hertz = !kindOf(after || before) && /^\s*50(?:\s*\/\s*60)?\s*HZ/i.test(text.slice(match.index! + match[0].length));
    const kind = marked ?? (hertz ? 'AC' : null);
    const operating = !kind && /AC-?[13](?!\d)[\s,]*(?:[\d.]+\s*A\s*)?$/i.test(text.slice(0, match.index));
    return figures.split('/').map(part => {
      const bounds = part.split(/-|_|\bto\b/i).map(value => parseInt(value, 10)).filter(Number.isFinite);
      return { low: Math.min(...bounds), high: Math.max(...bounds), kind, operating };
    });
  });
}

/** Every AC or DC the wording states. Utilisation categories and residual-current types are not supply kinds. */
export function readCurrentKinds(text: string): CurrentKind[] {
  const supply = text.replace(/\bAC-?[1-7][a-z]?(?!\d)|\btype\s*(?:AC|A)\b|(?<=\d\s?mA)\s*(?:AC|A)\b/gi, ' ');
  const kinds: (CurrentKind | 'ACDC' | null)[] = [
    ...readVoltages(supply).map(voltage => voltage.kind),
    /\bAC\s*[/&-]?\s*DC\b/i.test(supply) ? 'ACDC' : null,
    /\bDC\b/i.test(supply) ? 'DC' : null,
    /\bAC\b/i.test(supply) ? 'AC' : null,
  ];
  return unique(kinds.flatMap(kind => kind === 'ACDC' ? ['AC', 'DC'] as const : kind ? [kind] : []));
}

/* ---------- Trip curve ---------- */

const CURVE_PATTERNS = [
  /\b([BCDKZ])\s?\d{1,3}(?:\.\d)?A\b/gi,
  /\b([BCDKZ])[\s-]*curve\b/gi,
  /\bcurve[\s-]*([BCDKZ])\b/gi,
  /\btype[\s-]*([BCDKZ])\b/gi,
  /\b[1-4]\s?P(?:PNS|\+N|N)?\s+([BCDKZ])\b/gi,
  /(?<=\d\s?A\s)\s*([BCD])\b/gi,
];
/** "C16" in a breaker request. Only standard ratings, so that range names such as C60 and C120 are not curves. */
export const BARE_CURVE = /\b([BCD])(1|2|3|4|6|10|13|16|20|25|32|40|50|63|80|100|125)\b/i;

export function readCurves(text: string): TripCurve[] {
  return unique(CURVE_PATTERNS.flatMap(pattern => matches(text, pattern).map(match => match[1].toUpperCase() as TripCurve)));
}

/* ---------- Device form ---------- */

export type DeviceForm = 'complete' | 'accessory' | 'frame' | 'trip-unit';

const ACCESSORY_KINDS: ReadonlyArray<readonly [string, RegExp]> = [
  ['handle', /\bhandles?\b/i],
  // Releases do different jobs, so asking for one never offers another.
  ['shunt', /\b(?:shunt (?:trip|release)|opening coil)\b|\bmx(?![a-z])/i],
  ['undervoltage', /\b(?:under[\s-]?voltage|uvr)\b|\bmn(?![a-z])/i],
  ['closing', /\bclosing coil\b|\bxf(?![a-z])/i],
  ['release', /\bvoltage release\b|\bcoil st\b/i],
  ['coil', /^\s*coil\b|\bcoil (?:for|adapt\w*|only|spare|old)\b|\b(?:spare|replacement) coil\b/i],
  ['auxiliary', /\baux(?:iliary|\.)?\s*(?:contacts?|switch)\b|\bcontact blocks?\b|^\s*aux\b/i],
  ['cover', /\b(?:terminal (?:shield|cover|extension|block|extender|spreader)s?|covers?|shields?|phase barriers?)\b/i],
  ['lock', /\b(?:padlock(?:ing)?|interlock(?:ing)?|(?:key )?lock (?:device|kit|set))\b/i],
  ['mounting', /\b(?:spreaders?|brackets?|adapt[oe]rs?|gaskets?|plates?|chassis|alignment base|base for|(?:mounting|connection|con|earthing|fixing) kit|motor ?mech\w*|motorised mechanism)\b/i],
  ['other', /\b(?:accessor(?:y|ies)|spare ?parts?|(?:spare|replacement) cartridge|toroid|powertag|busbar|label|(?:sensor|rating) plug)\b|\bvigi\b(?!.*\brcbo\b)|\bvigi (?:block|add[\s-]?on|module)\b/i],
];

export const RELEASE_KINDS: readonly string[] = ['shunt', 'undervoltage', 'closing', 'release'];

/** What follows "with" describes what a device includes, not what the product is. */
const head = (text: string) => text.replace(/(?:\bwith\b|\bw\/(?!o)|\bc\/w\b|\bincl(?:\.|uding\b|udes\b)?).*$/i, ' ');

export function accessoryKinds(text: string): string[] {
  const own = head(text);
  const found = ACCESSORY_KINDS.filter(([, pattern]) => pattern.test(own)).map(([kind]) => kind);
  // "Contactor coil" names a spare coil only when no current rating says it is the contactor itself.
  if (/\bcontactor coil\b/i.test(own) && !/\d\s*A\b/i.test(own)) found.push('coil');
  return found;
}

const FRAME_WORDING = /\bbas(?:ic|e)\s+(?:frame|breaker|unit)\b|\bframe only\b|\bbreaker frame\b|\b(?:without|w\/o)\s+(?:a\s+)?trip unit\b/i;

export function readForm(text: string): DeviceForm {
  if (accessoryKinds(text).length) return 'accessory';
  if (FRAME_WORDING.test(text)) return 'frame';
  if (/\btrip[\s-]*unit\b/i.test(head(text)) || /^\s*micrologic\b/i.test(text)) return 'trip-unit';
  return 'complete';
}
