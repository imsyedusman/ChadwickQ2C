import { normalizeBrandLabel, parseCompositeComponents, parseMccbTokens, type CatalogProduct } from './catalog-selector-utils';
import {
  accessoryKinds, RELEASE_KINDS, readCurrentKinds, readCurrents, readCurves, readDutyCurrents, readForm, readPoles, readVoltages,
  type AmpRange, type CurrentKind, type DeviceForm, type TripCurve, type Utilisation, type Voltage,
} from './product-wording';

/**
 * Pure rules for the explicit requirements in a search: device type and form, manufacturer, currents, poles, breaking
 * capacity, voltages, AC/DC, trip curve, residual-current sensitivity and trip technology. Shared by catalogue ranking
 * and the optional hybrid layer.
 */
export interface RequestedConstraints {
  productType: string | null;
  currentRatingAmps: number | null;
  poles: string | null;
  breakingCapacityKa: number | null;
  sensitivityMa?: number | null;
  tripUnitType?: string | null;
  brand?: string | null;
  tripCurve?: TripCurve | null;
  ratedVoltage?: number | null;
  coilVoltage?: number | null;
  currentKind?: CurrentKind | null;
  frameCurrentAmps?: number | null;
  currentRange?: AmpRange | null;
  /** Contactor utilisation category named in the request. */
  utilisation?: Utilisation | null;
  /** Set when an accessory or a frame is what was asked for. Otherwise a complete device is. */
  form?: DeviceForm | null;
  accessoryKinds?: string[];
  compositeOnly?: boolean;
  /** Requirements the request states ambiguously. They are not guessed, and every result needs review. */
  ambiguous?: ConstraintKey[];
}

export interface ConstraintCandidate {
  partNumber?: string | null;
  description: string;
  subcategory?: string | null;
  brand?: string | null;
  mccbRole?: string | null;
  /** Composite assembly definition, as stored: a list or its JSON text. */
  components?: unknown;
}

export type NumericKey = 'currentRatingAmps' | 'poles' | 'breakingCapacityKa';
export type ConstraintKey = NumericKey | 'productType' | 'sensitivityMa' | 'tripUnitType' | 'brand' | 'form' | 'tripCurve'
  | 'ratedVoltage' | 'coilVoltage' | 'currentKind' | 'frameCurrentAmps' | 'currentRange';

/**
 * verified: an approved manufacturer mapping states the requested value.
 * pending-review: a manufacturer value states it, but Chadwick has not approved the mapping.
 * inferred: only the catalogue wording states it.
 * missing: nothing states it.
 * unconfirmed: the product may meet it, but an estimator has to decide. The note says why.
 * contradictory: the manufacturer states the requested value and the description states another.
 * conflicting: the product states something other than what was asked.
 */
export type ConstraintStatus = 'verified' | 'pending-review' | 'inferred' | 'missing' | 'unconfirmed' | 'contradictory' | 'conflicting';
export interface ConstraintCheck { key: ConstraintKey; status: ConstraintStatus; note?: string }

export interface ManufacturerValues {
  mapped?: Partial<Record<NumericKey | 'ratedVoltageV' | 'ac3OperationalCurrentAmps', number[]>>;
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
  MCCB: /\bmccb|\bnsx|\bcvs\d/i, MCB: /\bmcb\b/i, ACB: /\bacb\b|air circuit|\bmtz|masterpact/i,
  Contactor: /contactor|contac to r|[34]\s?P\s*(?:EVLK |EVERLINK |REVERS ?)?(?:CTR|CONT)(?![A-Z])|\b(?:CTR|CONT)(?![A-Z])(?=.*\bAC-?[13])|\bAC-?[13]\b.*\b(?:CTR|CONT)(?![A-Z])/i, Isolator: /isolator|main switch|switch[\s-]*disconnector|interpact|\bisw\b|\bINS\d|\bNSX?m?\d+NA\b/i, SPD: /\bspd\b|surge/i, Fuse: /\bfuse/i,
};

function residualClass(text: string): 'RCBO' | 'RCD' | null {
  // "iDPN N Vigi 1PN ... RCBO" is a complete device; a "Vigi" block is an add-on.
  const vigiRcbo = /\bvigi\b.*\brcbo\b/i.test(text) && /\b[1-4]PN?\b/i.test(text) && !/\b(?:block|add[\s-]?on|module)\b/i.test(text);
  if (RESIDUAL_ACCESSORY.test(vigiRcbo ? text.replace(/\bvigi\b/gi, ' ') : text)) return null;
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
  RCD: ['rccb', 'rcd', ' iid ', 'residual', 'earth leakage'], RCBO: ['rcbo'], MCB: ['mcb'], MCCB: ['mccb', 'nsx', 'cvs'],
  ACB: ['acb', 'air circuit', 'mtz', 'masterpact'], Contactor: ['contactor', 'ctr', 'cont '], Isolator: ['isolator', 'main switch', 'disconnector', ' isw ', 'interpact', 'switch nsx', 'ins1', 'ins2', 'ins4', 'ins6', 'ins8'],
  SPD: ['spd', 'surge'], Fuse: ['fuse'],
};

/** Query types whose ratings mean something else (CT ratios, busbar sizes, meter inputs), so they are not filtered. */
const RATED_DEVICES = new Set(['RCD', 'RCBO', ...Object.keys(DEVICE_WORDS), 'ATS', 'Changeover', 'Trip Unit']);
export const enforcesRatings = (productType: string | null) => productType === null || RATED_DEVICES.has(productType);

/* ---------- Values stated in catalogue wording ---------- */

const numbers = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(match => Number(match[1]));

const FRAME_SIZES = [100, 160, 250, 400, 630];

function statedValues(product: ConstraintCandidate) {
  const text = `${product.partNumber ?? ''} ${product.subcategory ?? ''} ${product.description}`;
  const { kA, type } = parseMccbTokens(product.subcategory ?? '');
  const currents = readCurrents(text);
  // A trip code is only read as the rating when no current is written out.
  const trip = numbers(text, /\bTM-?(\d{2,4})[DG]\b/gi);
  // Trip units are described as "NSX rating/frame" followed by the technology ("NSX 63/100 TM").
  const unit = [...text.matchAll(/\bNSX\s*(\d{2,4})\s*\/\s*(\d{2,4})\s+(?:TM|Electronic)\b/gi)];
  // "NSX100-250" covers every frame size between the two; "NSX100/160" names two.
  const named = [...text.matchAll(/\bNSX(?:m)?\s*(\d{2,4})(?:\s*([-/])\s*(\d{2,4})(?![\dA-Z]))?/gi)].flatMap(([, first, joint, second]) => {
    const [low, high] = [Number(first), Number(second ?? first)];
    return joint === '-' ? [low, ...FRAME_SIZES.filter(size => size > low && size < high), high] : second ? [low, high] : [low];
  });
  const read = readForm(product.description);
  const role = product.mccbRole === 'TRIP_UNIT' ? 'trip-unit' : null;
  const form: DeviceForm = read === 'accessory' ? read : type === 'FRAME' ? 'frame' : role ?? read;
  // Accessory wording often drops the family name: "ROTARY HANDLE EXT 400-630".
  if (form === 'accessory' && !named.length) {
    const span = text.match(/\b(100|160|250|400|630)\s*-\s*(100|160|250|400|630)\b(?!\s*[AV])/i);
    if (span) named.push(...FRAME_SIZES.filter(size => size >= Number(span[1]) && size <= Number(span[2])));
  }
  return {
    text,
    currents,
    amps: currents.rated.length ? currents.rated : trip.length ? trip : unit.map(match => Number(match[1])),
    /** Sizes a product name states: a frame, not necessarily the current it trips at. */
    named,
    frames: currents.frames.length ? currents.frames : unit.length ? unit.map(match => Number(match[2])) : named,
    poles: readPoles(text),
    breakingCapacityKa: [...numbers(text, /\b(\d{1,3})\s*kA\b/gi), ...currents.breakingKa, ...(kA ? [kA] : [])],
    sensitivityMa: [...numbers(text, /\b(\d{1,5})\s*mA/gi), ...currents.residualMa],
    trip: type === 'ELECT' || /micrologic|\belectronic\b|\belect\b/i.test(text) ? 'ELECT' : type === 'TM' || /\bTM(?:-?\d*[DG])?\b/i.test(text) ? 'TM' : null,
    form,
    composite: parseCompositeComponents(product.components as CatalogProduct['components']).length > 0,
  };
}

/* ---------- Evaluation ---------- */

type Outcome = ConstraintStatus | readonly [ConstraintStatus, string];
type Stated = ReturnType<typeof statedValues>;

/** Distributors and house brands list other makers' products, so their name does not say who made one. */
const PENDING_NOTE = 'manufacturer value not yet approved';
const DISTRIBUTORS = ['nhp', 'ipd', 'chadwick'];
function brandStatus(product: ConstraintCandidate, wanted: string): Outcome {
  const stated = normalizeBrandLabel(product.brand ?? '').toLowerCase();
  const asked = normalizeBrandLabel(wanted).toLowerCase();
  if ((product.brand?.trim() && stated.includes(asked)) || product.description.toLowerCase().includes(asked)) return 'inferred';
  if (!product.brand?.trim()) return 'missing';
  if (DISTRIBUTORS.includes(stated) && !DISTRIBUTORS.includes(asked)) return ['unconfirmed', `listed under ${product.brand}, maker not stated`];
  if (asked === 'clipsal' && stated.includes('schneider')) return ['unconfirmed', 'Clipsal is a Schneider brand'];
  return 'conflicting';
}

/** Device types where an accessory, frame or trip unit must not pass for the device. */
const FORM_TYPES = new Set([...Object.keys(DEVICE_WORDS), 'RCD', 'RCBO', 'ATS', 'Changeover', 'Trip Unit']);

function formStatus(stated: Stated, requested: RequestedConstraints): Outcome | null {
  const wanted = requested.productType === 'Trip Unit' && !requested.form ? 'trip-unit' : requested.form;
  const specified = requested.currentRatingAmps !== null || Boolean(requested.poles) || requested.breakingCapacityKa !== null
    || Boolean(requested.currentRange || requested.coilVoltage || requested.ratedVoltage);
  if (requested.productType ? !FORM_TYPES.has(requested.productType) : !wanted && !specified) return null;
  if (wanted === 'accessory') {
    if (stated.form !== 'accessory') return 'conflicting';
    const kinds = requested.accessoryKinds?.filter(kind => kind !== 'other') ?? [];
    // "Voltage release" alone does not say which release, so any of them answers it.
    const offered = accessoryKinds(stated.text);
    const specific = kinds.filter(kind => kind !== 'release');
    const fits = specific.length ? offered.some(kind => specific.includes(kind))
      : !kinds.length || offered.some(kind => (kinds.includes('release') ? RELEASE_KINDS : kinds).includes(kind));
    return fits ? null : 'conflicting';
  }
  if (wanted) return stated.form === wanted ? null : 'conflicting';
  if (stated.form === 'accessory') return 'conflicting';
  if (stated.form === 'frame') return ['unconfirmed', 'frame only, needs a trip unit'];
  if (stated.form === 'trip-unit') return ['unconfirmed', 'trip unit only, needs a breaker frame'];
  return stated.composite && !requested.compositeOnly ? ['unconfirmed', 'composite assembly, check its components'] : null;
}

function contactorStatus(wanted: number, duty: Record<Utilisation, number[]>, utilisation: Utilisation | null | undefined): Outcome | null {
  if (!duty.AC1.length && !duty.AC3.length) return null;
  if (utilisation === 'AC1') {
    if (duty.AC1.length) return duty.AC1.includes(wanted) ? 'inferred' : 'conflicting';
    return duty.AC3.includes(wanted) ? ['unconfirmed', `${wanted}A is the AC-3 rating, AC-1 not stated`] : 'missing';
  }
  if (duty.AC3.includes(wanted)) return 'inferred';
  if (utilisation === 'AC3') return duty.AC3.length ? 'conflicting' : 'missing';
  return duty.AC1.includes(wanted) ? ['unconfirmed', `${wanted}A is the AC-1 rating`] : 'conflicting';
}

function currentStatus(stated: Stated, wanted: number, requested: RequestedConstraints): Outcome {
  if (requested.productType === 'Contactor' || requested.utilisation) {
    const duty = contactorStatus(wanted, readDutyCurrents(stated.text), requested.utilisation);
    if (duty) return duty;
  }
  if (stated.amps.includes(wanted)) return 'inferred';
  const range = stated.currents.ranges.find(item => wanted >= item.min && wanted <= item.max);
  if (range) return ['unconfirmed', `within the ${range.min}-${range.max}A setting range`];
  if (stated.amps.length || stated.currents.ranges.length) return 'conflicting';
  const frames = [...stated.currents.frames, ...stated.named];
  if (!frames.length) return 'missing';
  if (!frames.includes(wanted)) return 'conflicting';
  // An accessory that names a frame fits it. A device that only names one does not say what it trips at. A request
  // naming no device type may mean the frame.
  return stated.form === 'accessory' || !requested.productType ? 'inferred' : ['unconfirmed', 'only the frame size is stated'];
}

function rangeStatus(stated: Stated, wanted: AmpRange): Outcome {
  const { ranges } = stated.currents;
  if (ranges.some(range => range.min === wanted.min && range.max === wanted.max)) return 'inferred';
  if (ranges.length) {
    return ranges.some(range => range.min <= wanted.max && range.max >= wanted.min) ? ['unconfirmed', 'setting range only overlaps'] : 'conflicting';
  }
  if (!stated.amps.length) return 'missing';
  return stated.amps.some(value => value >= wanted.min && value <= wanted.max) ? ['unconfirmed', 'fixed rating inside the requested range'] : 'conflicting';
}

/** Nominal supply voltages that are close but not the same figure, such as 400V and 415V. */
const near = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b) <= 0.05;
const inBand = (voltage: Voltage, wanted: number) => wanted >= voltage.low && wanted <= voltage.high;
const closeTo = (voltage: Voltage, wanted: number) => near(voltage.low, wanted) || near(voltage.high, wanted);

function ratedVoltageStatus(voltages: readonly Voltage[], wanted: number): Outcome {
  if (!voltages.length) return 'missing';
  if (voltages.some(voltage => inBand(voltage, wanted))) return 'inferred';
  const close = voltages.find(voltage => closeTo(voltage, wanted));
  if (close) return ['unconfirmed', `states ${close.high}V, not ${wanted}V`];
  return voltages.some(voltage => voltage.low > wanted) ? ['unconfirmed', `rated above ${wanted}V, check it suits`] : 'conflicting';
}

function coilStatus(stated: Stated, wanted: number, kind: CurrentKind | null | undefined): Outcome {
  const named = /\bcoil\b/i.test(stated.text) || accessoryKinds(stated.text).some(kind => RELEASE_KINDS.includes(kind));
  // Without the word "coil", only a contactor's voltage marked AC or DC is taken to be its coil.
  const contactor = DEVICE_WORDS.Contactor.test(stated.text);
  const voltages = readVoltages(stated.text).filter(voltage => !voltage.operating && (named || (contactor && voltage.kind)));
  if (!voltages.length) return 'missing';
  const fits = voltages.filter(voltage => inBand(voltage, wanted));
  if (!fits.length) return voltages.some(voltage => closeTo(voltage, wanted)) ? ['unconfirmed', `coil voltage is close to ${wanted}V but not the same`] : 'conflicting';
  if (!kind || fits.some(voltage => voltage.kind === kind || voltage.kind === 'ACDC')) return 'inferred';
  return fits.some(voltage => !voltage.kind) ? ['unconfirmed', 'coil AC/DC not stated'] : 'conflicting';
}

/** One entry per requirement in the request, in a fixed order. */
export function checkConstraints(product: ConstraintCandidate, requested: RequestedConstraints, manufacturer: ManufacturerValues = {}): ConstraintCheck[] {
  const stated = statedValues(product);
  const checks: ConstraintCheck[] = [];
  const add = (key: ConstraintKey, outcome: Outcome | null, pendingNote?: string) => {
    if (!outcome) return;
    const [status, note] = typeof outcome === 'string' ? [outcome, undefined] : outcome;
    const said = note ?? pendingNote;
    checks.push({ key, status, ...(said ? { note: said } : {}) });
  };
  const fromList = <T>(wanted: T, values: readonly T[]): ConstraintStatus => !values.length ? 'missing' : values.includes(wanted) ? 'inferred' : 'conflicting';

  if (requested.productType) add('productType', deviceStatus(stated.text, requested.productType));
  if (requested.brand) add('brand', brandStatus(product, requested.brand));
  if (!enforcesRatings(requested.productType)) return checks;

  const numeric = (key: NumericKey, wanted: number | null, values: readonly number[], fromWording: () => Outcome, mappedKey: NumericKey | 'ac3OperationalCurrentAmps' = key) => {
    if (wanted === null) return;
    const verified = manufacturer.mapped?.[mappedKey];
    if (!verified?.length) return add(key, fromWording());
    if (!verified.includes(wanted)) return add(key, 'conflicting');
    if (values.length && !values.includes(wanted)) return add(key, 'contradictory');
    if (manufacturer.approvedKeys?.includes(mappedKey)) return add(key, 'verified');
    // An unapproved mapping adds nothing, and takes nothing away from wording that already states the value.
    if (values.includes(wanted)) return add(key, fromWording());
    add(key, 'pending-review', PENDING_NOTE);
  };
  const amps = requested.currentRatingAmps;
  const ac3 = requested.productType === 'Contactor' && requested.utilisation !== 'AC1' && manufacturer.mapped?.ac3OperationalCurrentAmps?.length;
  numeric('currentRatingAmps', amps, stated.amps, () => currentStatus(stated, amps!, requested), ac3 ? 'ac3OperationalCurrentAmps' : 'currentRatingAmps');
  const poles = requested.poles ? Number(requested.poles[0]) : null;
  numeric('poles', poles, stated.poles, () => fromList(poles!, stated.poles));
  numeric('breakingCapacityKa', requested.breakingCapacityKa, stated.breakingCapacityKa, () => fromList(requested.breakingCapacityKa!, stated.breakingCapacityKa));
  if (requested.frameCurrentAmps) add('frameCurrentAmps', fromList(requested.frameCurrentAmps, stated.frames));
  if (requested.currentRange) add('currentRange', rangeStatus(stated, requested.currentRange));
  if (requested.sensitivityMa != null) add('sensitivityMa', fromList(requested.sensitivityMa, stated.sensitivityMa));
  if (requested.tripCurve) add('tripCurve', fromList(requested.tripCurve, readCurves(stated.text)));

  if (requested.ratedVoltage) {
    const verified = manufacturer.mapped?.ratedVoltageV;
    const voltages = verified?.length ? verified.map(value => ({ low: value, high: value, kind: null, operating: false })) : readVoltages(stated.text);
    const outcome = ratedVoltageStatus(voltages, requested.ratedVoltage);
    const written = verified?.length ? ratedVoltageStatus(readVoltages(stated.text), requested.ratedVoltage) : outcome;
    if (!verified?.length || outcome !== 'inferred') add('ratedVoltage', outcome);
    else if (manufacturer.approvedKeys?.includes('ratedVoltageV')) add('ratedVoltage', 'verified');
    else if (written === 'missing') add('ratedVoltage', 'pending-review', PENDING_NOTE);
    else add('ratedVoltage', written);
  }
  if (requested.coilVoltage) add('coilVoltage', coilStatus(stated, requested.coilVoltage, requested.currentKind));
  else if (requested.currentKind) add('currentKind', fromList(requested.currentKind, readCurrentKinds(stated.text)));

  // Frames and trip units are separate parts of one assembly, so only the two trip technologies exclude each other.
  if (requested.tripUnitType === 'ELECT' || requested.tripUnitType === 'TM') {
    add('tripUnitType', !stated.trip ? 'missing' : stated.trip === requested.tripUnitType ? 'inferred' : 'conflicting');
  }
  add('form', formStatus(stated, requested));
  for (const key of requested.ambiguous ?? []) add(key, ['unconfirmed', 'the request does not say which']);
  return checks;
}

/** Catalogue brands whose rows may still be the named maker's product, so retrieval must read them too. */
export function unattributedBrands(wanted: string): string[] {
  return /schneider/i.test(wanted) ? [...DISTRIBUTORS, 'clipsal'] : [...DISTRIBUTORS];
}

export const hasConflict = (checks: readonly ConstraintCheck[]) => checks.some(check => check.status === 'conflicting');
export const isUnsettled = (checks: readonly ConstraintCheck[]) => checks.some(check => check.status === 'missing' || check.status === 'unconfirmed' || check.status === 'contradictory');
