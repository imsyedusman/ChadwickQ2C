import prisma, { basePrisma } from '@/lib/prisma';
import { withCatalogueLifecycle, type CatalogueLifecycleNotice } from '@/lib/catalogue-lifecycle';
import { loadEvidence } from '@/lib/catalogue-evidence-store';
import { extractReferenceCandidates, isReferenceOnlyQuery, type ProductEvidence } from '@/lib/technical-evidence';
import { reviewedAttributes, type ReviewedAttribute } from '@/lib/technical-attribute-registry';
import {
  getDependencyHint,
  normalizeBrandLabel,
  parseCompositeComponents,
  parseMccbTokens,
  type CatalogCompositeComponent,
  type CatalogProduct,
} from '@/lib/catalog-selector-utils';
import {
  checkUserAiQuota,
  estimateOpenAiCostUsd,
  getAiConfig,
  recordAiUsage,
  type AiFeatureConfig,
} from '@/lib/ai-settings-service';
import {
  callOpenAiResponses,
  type ResponsesTokenUsage,
} from '@/lib/openai-responses';
import {
  checkConstraints,
  DEVICE_SEARCH_TERMS,
  hasConflict,
  isUnsettled,
  unattributedBrands,
  requestedDevice,
  enforcesRatings,
  type ConstraintCheck,
  type ConstraintKey,
} from '@/lib/product-constraints';
import {
  accessoryKinds, RELEASE_KINDS, BARE_CURVE, readCurrentKinds, readCurrents, readCurves, readForm, readVoltages, unique,
  type AmpRange, type CurrentKind, type DeviceForm, type TripCurve, type Utilisation,
} from '@/lib/product-wording';

if (typeof window !== 'undefined') {
  throw new Error('lib/catalog-retrieval.ts is server-only and cannot be imported in client components.');
}

export type CatalogTripUnitType = 'ELECT' | 'TM' | 'FRAME' | 'TRIP_UNIT';
export type CatalogMeterType = 'Digital' | 'Analogue' | 'Special';

export interface CatalogSearchIntent {
  exactPartNumbers: string[];
  productType: string | null;
  brand: string | null;
  currentRatingAmps: number | null;
  poles: string | null;
  breakingCapacityKa: number | null;
  /** Residual-current sensitivity in milliamps. */
  sensitivityMa?: number | null;
  tripUnitType: CatalogTripUnitType | null;
  meterType: CatalogMeterType | null;
  compositeOnly: boolean;
  keywords: string[];
  missingOrAmbiguous: string[];
  tripCurve?: TripCurve | null;
  ratedVoltage?: number | null;
  coilVoltage?: number | null;
  currentKind?: CurrentKind | null;
  frameCurrentAmps?: number | null;
  currentRange?: AmpRange | null;
  utilisation?: Utilisation | null;
  form?: DeviceForm | null;
  accessoryKinds?: string[];
  ambiguous?: ConstraintKey[];
}

export interface CatalogCandidateRecord extends CatalogProduct {
  notes?: string | null;
  isSheetmetal?: boolean;
}

export interface RetrievedCatalogProduct extends CatalogCandidateRecord {
  score: number;
  matchReasons: string[];
  dependencies: string[];
  isComposite: boolean;
  compositeComponents: CatalogCompositeComponent[];
  pairedBasePartNumber: string | null;
  /** Present only when reviewed manufacturer metadata backs at least one requested specification. */
  evidence?: ProductEvidence;
  /** How each explicit requirement in the query is met. A 'conflicting' entry only occurs on an exact part number. */
  constraints?: ConstraintCheck[];
  /** 'confirmed' when every stated requirement is met, 'review' when an estimator has to settle one. */
  matchStatus?: 'confirmed' | 'review';
  /** Present when the manufacturer has discontinued the product. Replacements are manufacturer-confirmed references only. */
  lifecycleNotice?: CatalogueLifecycleNotice;
}

export interface IntelligentCatalogSearchResponse {
  results: RetrievedCatalogProduct[];
  interpretedIntent: CatalogSearchIntent;
  mode: 'ai' | 'deterministic';
  model: string;
  usage: ResponsesTokenUsage & { estimatedCostUsd: number; latencyMs: number };
  clarifications: string[];
  message: string;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'for', 'with', 'of', 'in', 'to', 'on', 'by', 'at',
  'find', 'show', 'me', 'need', 'want', 'give', 'get', 'search', 'looking', 'please',
  'make', 'it', 'only', 'instead', 'change', 'switch', 'actually', 'rated', 'rated-to',
  'amp', 'amps', 'pole', 'poles', 'breaker', 'breakers', 'device', 'product', 'item',
  'curve', 'type', 'ac', 'dc', 'ac1', 'ac3', 'ac-1', 'ac-3', 'ac-dc', 'accessory', 'accessories', 'or',
]);

const KNOWN_BRAND_PATTERNS: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\bschneider(?:\s+electric)?\b/i, canonical: 'Schneider Electric' },
  { pattern: /\bnhp\b/i, canonical: 'NHP' },
  { pattern: /\bipd\b/i, canonical: 'IPD' },
  { pattern: /\bmercs\b/i, canonical: 'MERCS' },
  { pattern: /\babb\b/i, canonical: 'ABB' },
  { pattern: /\bsocomec\b/i, canonical: 'Socomec' },
  { pattern: /\bcubic\b/i, canonical: 'Cubic' },
  { pattern: /\bchadwick\b/i, canonical: 'Chadwick' },
  { pattern: /\bhager\b/i, canonical: 'Hager' },
  { pattern: /\bsiemens\b/i, canonical: 'Siemens' },
  { pattern: /\beaton\b/i, canonical: 'Eaton' },
  { pattern: /\bterasaki\b/i, canonical: 'Terasaki' },
  { pattern: /\bclipsal\b/i, canonical: 'Clipsal' },
];

const PRODUCT_TYPE_PATTERNS: Array<{ pattern: RegExp; type: string }> = [
  { pattern: /\btrip\s*unit\b/i, type: 'Trip Unit' },
  { pattern: /\b(?:mccb|moulded\s*case|molded\s*case|nsx\d+)\b/i, type: 'MCCB' },
  { pattern: /\b(?:acb|air\s*circuit\s*breaker|mtz\d*|masterpact)\b/i, type: 'ACB' },
  { pattern: /\b(?:ats|automatic\s*transfer\s*switch)\b/i, type: 'ATS' },
  { pattern: /\b(?:rcbo|rccb|rcd|earth[\s-]*leakage|residual[\s-]*current)\b/i, type: 'RCBO' },
  { pattern: /\b(?:mcb|miniature\s*circuit\s*breaker|chassis)\b/i, type: 'MCB' },
  { pattern: /\b(?:changeover|mts|manual\s*transfer)\b/i, type: 'Changeover' },
  { pattern: /\b(?:isolator|main\s*switch|load\s*break)\b/i, type: 'Isolator' },
  { pattern: /\b(?:power\s*meter|energy\s*meter|multifunction\s*meter|meter|pm\d{3,4})\b/i, type: 'Power Meter' },
  { pattern: /\b(?:contactor)\b/i, type: 'Contactor' },
  { pattern: /\b(?:surge|spd|diverter|arrester)\b/i, type: 'SPD' },
  { pattern: /\b(?:current\s*transformer|\bct\b|\bcts\b)\b/i, type: 'CT' },
  { pattern: /\b(?:fuse|fuse\s*switch|fuse\s*link)\b/i, type: 'Fuse' },
  { pattern: /\b(?:busbar|copper\s*bar|bb-|bbc-)\b/i, type: 'Busbar' },
  { pattern: /\b(?:enclosure|tier|compartment|plinth|sheetmetal)\b/i, type: 'Enclosure' },
];

const SKU_TOKEN_REGEX = /\b(?:LV\d{5,}[A-Z0-9]*|A9[A-Z0-9]{4,}|PM\d{3,4}[A-Z0-9]*|EM\d{4,}[A-Z0-9]*|TRV\d{4,}[A-Z0-9]*|NSX\d{3,4}[A-Z0-9]*|1[AB]-[A-Z0-9-]+|1B1-[A-Z0-9-]+|BBC?-[A-Z0-9-]+|CT-[A-Z0-9-]+|MISC-[A-Z0-9-]+|[A-Z]{2,5}-[A-Z0-9]{2,}(?:-[A-Z0-9]+)*)\b/gi;

export function isPureSkuQuery(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (trimmed.length < 4 || trimmed.length > 32) return false;
  // Pure ratings like "250A" or "36kA" are not SKUs
  if (/^\d{1,4}A$/i.test(trimmed) || /^\d{2,3}kA$/i.test(trimmed)) return false;
  return /^[A-Z0-9][A-Z0-9._-]{3,}$/i.test(trimmed) && /\d/.test(trimmed) && /[A-Z]/i.test(trimmed);
}

export function parseCatalogQueryDeterministically(query: string): CatalogSearchIntent {
  const raw = query.trim();
  const exactPartNumbers: string[] = [];

  if (isPureSkuQuery(raw)) {
    exactPartNumbers.push(raw.toUpperCase());
  } else {
    const skuMatches = raw.match(SKU_TOKEN_REGEX) || [];
    for (const m of skuMatches) {
      const up = m.toUpperCase();
      // Hyphenated electrical wording has the shape of a part number.
      if (!/^(?:AC-DC|EARTH-LEAKAGE|MAIN-SWITCH)$/.test(up) && !exactPartNumbers.includes(up)) exactPartNumbers.push(up);
    }
  }

  let productType: string | null = null;
  for (const entry of PRODUCT_TYPE_PATTERNS) {
    if (entry.pattern.test(raw)) {
      productType = entry.type;
      break;
    }
  }

  productType = requestedDevice(raw, productType);

  let brand: string | null = null;
  for (const entry of KNOWN_BRAND_PATTERNS) {
    if (entry.pattern.test(raw)) {
      // "Cubic" in "cubic busbar" is an enclosure/busbar style, not a brand unless standalone
      if (entry.canonical === 'Cubic' && /\b(busbar|enclosure|tier)\b/i.test(raw)) {
        continue;
      }
      brand = entry.canonical;
      break;
    }
  }

  const currents = readCurrents(raw);
  const ambiguous: ConstraintKey[] = [];
  const notes: string[] = [];
  /** One stated value is a requirement. Two different ones are not guessed between. */
  const one = <T>(values: T[], key: ConstraintKey, name: string): T | null => {
    const found = unique(values);
    if (found.length > 1 && enforcesRatings(productType)) {
      ambiguous.push(key);
      notes.push(`More than one ${name} is stated, so none is applied.`);
      return null;
    }
    return found[0] ?? null;
  };

  const accessories = accessoryKinds(raw);
  const form: DeviceForm | null = accessories.length || /\baccessor(?:y|ies)\b/i.test(raw) ? 'accessory'
    : readForm(raw) === 'frame' ? 'frame' : null;

  const breaker = productType === 'MCB' || productType === 'RCBO';
  const bare = breaker ? raw.match(BARE_CURVE) : null;
  const tripCurve = readCurves(raw)[0] ?? (bare?.[1].toUpperCase() as TripCurve | undefined) ?? null;
  // A frame written as a product family name ("NSX250") is as much a requirement as "250AF".
  const family = [...raw.matchAll(/\bNSXm?\s?(\d{2,4})/gi)].map((match) => Number(match[1]));
  const frameCurrentAmps = one(currents.frames.length ? currents.frames : family, 'frameCurrentAmps', 'frame size');
  const currentRange = currents.ranges[0] ?? null;
  const currentRatingAmps = one(currents.rated.map(Math.trunc), 'currentRatingAmps', 'current rating')
    ?? (bare && !currents.rated.length ? Number(bare[2]) : null);
  const duty = raw.match(/\bAC-?([13])(?!\d)/i);
  const utilisation: Utilisation | null = duty ? (duty[1] === '1' ? 'AC1' : 'AC3') : null;

  const poleWords: Record<string, string> = { one: '1', two: '2', three: '3', four: '4' };
  const poleValues = [...raw.matchAll(/\b([1-4])\s*(?:P|POLE|POLES)\b|\b(one|two|three|four)\s*pole\b/gi)]
    .map((match) => `${match[1] ?? poleWords[match[2].toLowerCase()]}P`);
  const poles = one(poleValues, 'poles', 'pole count');

  const voltage = one(readVoltages(raw).map((v) => v.high), 'ratedVoltage', 'voltage');
  const kinds = readCurrentKinds(raw);
  let currentKind: CurrentKind | null = kinds.length === 1 ? kinds[0] : null;
  let coilVoltage: number | null = null;
  let ratedVoltage: number | null = null;
  const coilDevice = productType === 'Contactor' || accessories.some((kind) => kind === 'coil' || RELEASE_KINDS.includes(kind));
  if (voltage !== null) {
    // On a contactor an AC or unmarked voltage may be the coil or the circuit it switches.
    if (/\bcoil\b/i.test(raw) || (coilDevice && (currentKind === 'DC' || accessories.length > 0))) coilVoltage = voltage;
    else if (coilDevice) {
      ambiguous.push('ratedVoltage');
      notes.push(`State whether ${voltage}V is the coil voltage or the operating voltage.`);
      currentKind = null;
    } else ratedVoltage = voltage;
  }

  const kaMatch = raw.match(/\b(\d{2,3})\s*kA\b/i);
  const breakingCapacityKa = kaMatch ? parseInt(kaMatch[1], 10) : null;

  const maMatch = raw.match(/\b(\d{1,4})\s*mA\b/i);
  const sensitivityMa = maMatch ? parseInt(maMatch[1], 10) : null;

  let tripUnitType: CatalogTripUnitType | null = null;
  if (/\btrip\s*unit\b/i.test(raw)) {
    tripUnitType = 'TRIP_UNIT';
  } else if (/\b(?:electronic|micrologic|elect)\b/i.test(raw)) {
    tripUnitType = 'ELECT';
  } else if (/\b(?:thermal\s*magnetic|tm-?d|\btm\b)\b/i.test(raw)) {
    tripUnitType = 'TM';
  } else if (/\b(?:frame\s*only|breaker\s*frame|base\s*frame)\b/i.test(raw)) {
    tripUnitType = 'FRAME';
  }

  let meterType: CatalogMeterType | null = null;
  if (/\bdigital\b/i.test(raw)) meterType = 'Digital';
  else if (/\banalog(?:ue)?\b/i.test(raw)) meterType = 'Analogue';
  else if (/\bspecial\s*meter\b/i.test(raw)) meterType = 'Special';

  const compositeOnly = /\b(composite|assembly|bundle|kit|with\s+ct)/i.test(raw);

  // Extract remaining meaningful technical keywords
  const stripped = raw
    .replace(SKU_TOKEN_REGEX, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:-|to)\s*\d+(?:[.,]\d+)?\s*A\b/gi, ' ')
      .replace(/\b\d{1,5}\s*(?:A|AMP|AMPS|AF|AT)\b/gi, ' ')
      .replace(/\b\d{2,4}(?:\s*[-/]\s*\d{2,4})?\s*V(?:AC|DC)?\b/gi, ' ')
      .replace(form === 'accessory' ? /(?!)/ : /\bcoil\b/gi, ' ')
      .replace(breaker ? new RegExp(BARE_CURVE.source, 'gi') : /(?!)/, ' ')
      .replace(tripCurve ? /\b[BCDKZ][\s-]+curve\b|\bcurve[\s-]+[BCDKZ]\b|\b[BCDKZ]\d{1,3}A\b/gi : /(?!)/, ' ')
    .replace(/\b\d{2,3}\s*kA\b/gi, ' ')
    .replace(/\b\d{1,4}\s*mA\b/gi, ' ')
    .replace(/\b[1-4]\s*(?:P|POLE|POLES)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ');

  const keywords = Array.from(
    new Set(
      stripped
        .split(/\s+/)
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    )
  ).slice(0, 8);

  const intent: CatalogSearchIntent = {
    exactPartNumbers,
    productType,
    brand,
    currentRatingAmps,
    poles,
    breakingCapacityKa,
    sensitivityMa,
    tripUnitType,
    meterType,
    compositeOnly,
    keywords,
    missingOrAmbiguous: [],
    tripCurve,
    ratedVoltage,
    coilVoltage,
    currentKind,
    frameCurrentAmps,
    currentRange,
    utilisation,
    form,
    accessoryKinds: accessories,
    ambiguous,
  };
  intent.missingOrAmbiguous = [...notes, ...missingSpecifications(intent, raw)];
  return intent;
}

/** What the request leaves unsaid. Nothing is filled in for it. */
function missingSpecifications(intent: CatalogSearchIntent, raw: string): string[] {
  if (intent.exactPartNumbers.length > 0) return [];
  const missing: string[] = [];
  const device = !intent.form && !intent.ambiguous?.length;
  if (intent.productType === 'MCCB') {
    if (!intent.breakingCapacityKa) missing.push('Breaking capacity (kA) not specified — showing multiple kA ratings.');
    if (!intent.poles) missing.push('Pole configuration (3P/4P) not specified.');
  } else if ((intent.productType === 'MCB' || intent.productType === 'RCBO') && device && !intent.tripCurve) {
    missing.push('Trip curve not specified — showing every curve.');
  } else if (intent.productType === 'Contactor' && device && !intent.coilVoltage) {
    missing.push('Coil voltage not specified.');
  } else if (!intent.productType && /\b(?:circuit\s*)?breaker\b/i.test(raw)) {
    missing.push('"Breaker" may mean MCB, MCCB or ACB — no device type is applied.');
  } else if (!intent.productType && intent.keywords.length <= 1 && !intent.currentRatingAmps) {
    missing.push('Query is broad — add product type, current rating (A), or breaking capacity (kA) to narrow results.');
  }
  return missing;
}

export function mergeCatalogSearchIntents(
  previous: CatalogSearchIntent | null,
  next: CatalogSearchIntent,
  rawQuery: string
): CatalogSearchIntent {
  if (!previous) return next;

  // If user entered a brand-new exact SKU or switched to a different product type, start fresh
  if (next.exactPartNumbers.length > 0 && !/\b(instead|make|change|switch|only|also)\b/i.test(rawQuery)) {
    return next;
  }
  if (next.productType && previous.productType && next.productType !== previous.productType) {
    return next;
  }

  const mergedProductType = next.productType || previous.productType;
  const mergedKa = next.breakingCapacityKa ?? previous.breakingCapacityKa;
  const mergedPoles = next.poles ?? previous.poles;
  const stated = <K extends keyof CatalogSearchIntent>(key: K) => next[key] ?? previous[key];
  // A requirement restated in the follow-up is no longer ambiguous.
  const restated: Partial<Record<ConstraintKey, unknown>> = {
    currentRatingAmps: next.currentRatingAmps, poles: next.poles, ratedVoltage: next.ratedVoltage ?? next.coilVoltage, frameCurrentAmps: next.frameCurrentAmps,
  };

  const merged: CatalogSearchIntent = {
    exactPartNumbers:
      next.exactPartNumbers.length > 0 ? next.exactPartNumbers : previous.exactPartNumbers,
    productType: mergedProductType,
    brand: next.brand ?? previous.brand,
    currentRatingAmps: next.currentRatingAmps ?? previous.currentRatingAmps,
    poles: mergedPoles,
    breakingCapacityKa: mergedKa,
    sensitivityMa: next.sensitivityMa ?? previous.sensitivityMa,
    tripUnitType: next.tripUnitType ?? previous.tripUnitType,
    meterType: next.meterType ?? previous.meterType,
    compositeOnly: next.compositeOnly || previous.compositeOnly,
    keywords: Array.from(new Set([...previous.keywords, ...next.keywords])).slice(0, 8),
    missingOrAmbiguous: [],
    tripCurve: stated('tripCurve'),
    ratedVoltage: stated('ratedVoltage'),
    coilVoltage: stated('coilVoltage'),
    currentKind: stated('currentKind'),
    frameCurrentAmps: stated('frameCurrentAmps'),
    currentRange: stated('currentRange'),
    utilisation: stated('utilisation'),
    form: stated('form'),
    accessoryKinds: next.accessoryKinds?.length ? next.accessoryKinds : previous.accessoryKinds,
    ambiguous: unique([...(previous.ambiguous ?? []), ...(next.ambiguous ?? [])]).filter((key) => !restated[key]),
  };
  merged.missingOrAmbiguous = missingSpecifications(merged, rawQuery);
  return merged;
}

function matchesProductType(item: CatalogCandidateRecord, productType: string): boolean {
  const hay = `${item.category || ''} ${item.subcategory || ''} ${item.description || ''} ${item.partNumber || ''}`.toLowerCase();
  switch (productType) {
    case 'Trip Unit':
      return item.mccbRole === 'TRIP_UNIT' || hay.includes('trip unit');
    case 'MCCB':
      return hay.includes('mccb') || hay.includes('nsx') || item.mccbRole === 'BREAKER' || item.mccbRole === 'TRIP_UNIT';
    case 'ACB':
      return hay.includes('acb') || hay.includes('air circuit') || hay.includes('mtz');
    case 'ATS':
      return hay.includes('ats') || hay.includes('automatic transfer');
    case 'MCB':
      return /\bmcb\b/i.test(hay) || hay.includes('chassis');
    case 'RCBO':
      return hay.includes('rcbo');
    case 'RCD':
      return /\brccb\b|\brcds?\b|\biid\b|residual|earth[\s-]*leakage/.test(hay);
    case 'Isolator':
      return hay.includes('isolator') || hay.includes('main switch') || hay.includes('switches > isolator');
    case 'Changeover':
      return hay.includes('changeover') || hay.includes('mts');
    case 'Power Meter':
      return hay.includes('meter') || Boolean(item.meterType);
    case 'Contactor':
      return hay.includes('contactor');
    case 'SPD':
      return hay.includes('surge') || hay.includes('spd');
    case 'CT':
      return hay.includes('current transformer') || hay.includes('ct metering') || /\bct\b/i.test(hay);
    case 'Fuse':
      return hay.includes('fuse');
    case 'Busbar':
      return (item.category || '').toLowerCase() === 'busbar' || hay.includes('busbar') || Boolean(item.isCopperPriced);
    case 'Enclosure':
      return (item.category || '').toLowerCase() === 'basics' || hay.includes('enclosure') || hay.includes('tier');
    default:
      return hay.includes(productType.toLowerCase());
  }
}

const CONSTRAINT_NAMES: Record<ConstraintCheck['key'], string> = {
  productType: 'device type', currentRatingAmps: 'current rating', poles: 'poles', breakingCapacityKa: 'breaking capacity',
  sensitivityMa: 'sensitivity', tripUnitType: 'trip technology', brand: 'manufacturer', form: 'device form', tripCurve: 'trip curve',
  ratedVoltage: 'rated voltage', coilVoltage: 'coil voltage', currentKind: 'AC/DC', frameCurrentAmps: 'frame size', currentRange: 'current range',
};
const CONSTRAINT_NOTES = [
  ['conflicting', 'Differs from request'], ['contradictory', 'Manufacturer and description disagree'], ['missing', 'Not stated'],
] as const;

export function scoreAndRankCatalogCandidates(
  candidates: CatalogCandidateRecord[],
  intent: CatalogSearchIntent,
  options?: {
    mccbPairingMap?: Record<string, string>;
    limit?: number;
    /** Verified manufacturer values by catalogue id. They replace description-derived specifications for those products. */
    evidence?: ReadonlyMap<string, ProductEvidence>;
    /** False only for the preselection pass that runs before manufacturer data is loaded, which may overrule wording. */
    enforce?: boolean;
  }
): RetrievedCatalogProduct[] {
  const pairingMap = options?.mccbPairingMap || {};
  const limit = options?.limit ?? 30;
  const scored: RetrievedCatalogProduct[] = [];
  /** Products that only share a rating with a request whose device type was not understood. */
  const unidentified = new Set<string>();

  const exactSet = new Set(intent.exactPartNumbers.map((s) => s.toUpperCase()));

  for (const item of candidates) {
    let score = 0;
    let contradicted = false;
    const verified = options?.evidence?.get(item.id)?.mapped;
    const matchReasons: string[] = [];
    const partUp = (item.partNumber || '').trim().toUpperCase();
    const desc = item.description || '';
    const descUp = desc.toUpperCase();
    const sub = item.subcategory || '';
    const subUp = sub.toUpperCase();
    const combined = `${partUp} ${descUp} ${subUp} ${(item.category || '').toUpperCase()} ${(item.brand || '').toUpperCase()} ${(item.notes || '').toUpperCase()}`;

    const constraints = checkConstraints(item, intent, options?.evidence?.get(item.id));
    const checked = new Map(constraints.map((check) => [check.key, check.status]));
    /** The wording satisfies a requirement in a form the simple patterns below do not see ("CTR9A", "10000A"). */
    const readAs = (key: ConstraintKey) => checked.get(key) === 'inferred' || checked.get(key) === 'unconfirmed';

    // 1. Exact / prefix SKU match (highest priority)
    let isExactSku = false;
    if (exactSet.size > 0) {
      if (partUp && exactSet.has(partUp)) {
        score += 1000;
        isExactSku = true;
        matchReasons.push(`Exact SKU match (${item.partNumber})`);
      } else {
        for (const sku of exactSet) {
          if (partUp.startsWith(sku)) {
            score += 400;
            matchReasons.push(`SKU prefix match (${sku})`);
          } else if (partUp.includes(sku) || descUp.includes(sku)) {
            score += 180;
            matchReasons.push(`Matches code ${sku}`);
          }
        }
      }
    }

    // 2. Product type match
    if (intent.productType) {
      if (matchesProductType(item, intent.productType) || checked.get('productType') === 'inferred') {
        score += 120;
        matchReasons.push(`Product type: ${intent.productType}`);
      } else if (!isExactSku) {
        // Hard penalty if user asked for a specific product type and this item doesn't match it
        score -= 100;
      }
    }

    // 3. Brand match (supplier-agnostic)
    if (intent.brand) {
      const itemBrand = normalizeBrandLabel(item.brand).toLowerCase();
      const targetBrand = normalizeBrandLabel(intent.brand).toLowerCase();
      if (itemBrand === targetBrand || itemBrand.includes(targetBrand)) {
        score += 90;
        matchReasons.push(`Brand: ${normalizeBrandLabel(item.brand)}`);
      } else if (!isExactSku) {
        score -= 60;
      }
    }

    // 4. Current rating (Amps)
    if (intent.currentRatingAmps !== null && verified?.currentRatingAmps?.length) {
      if (verified.currentRatingAmps.includes(intent.currentRatingAmps)) {
        score += 160;
        matchReasons.push(`${intent.currentRatingAmps}A rating (manufacturer data, pending review)`);
      } else contradicted = true;
    } else if (intent.currentRatingAmps !== null) {
      const ampRegex = new RegExp(`\\b${intent.currentRatingAmps}\\s*A\\b`, 'i');
      const nsxRegex = new RegExp(`NSX${intent.currentRatingAmps}\\b`, 'i');
      if (ampRegex.test(combined) || nsxRegex.test(combined) || readAs('currentRatingAmps')) {
        score += 110;
        matchReasons.push(`${intent.currentRatingAmps}A rating`);
      } else if (!isExactSku) {
        score -= 70;
      }
    }

    // 5. Poles (1P / 2P / 3P / 4P)
    if (intent.poles && verified?.poles?.length) {
      if (verified.poles.includes(Number(intent.poles[0]))) {
        score += 130;
        matchReasons.push(`${intent.poles} poles (manufacturer data, pending review)`);
      } else contradicted = true;
    } else if (intent.poles) {
      const poleDigit = intent.poles[0];
      const poleRegex = new RegExp(`\\b${poleDigit}\\s*(?:P|POLE)\\b`, 'i');
      if (poleRegex.test(combined) || readAs('poles')) {
        score += 90;
        matchReasons.push(`${intent.poles} poles`);
      } else if (!isExactSku) {
        score -= 40;
      }
    }

    // 6. Breaking capacity (kA)
    if (intent.breakingCapacityKa !== null && verified?.breakingCapacityKa?.length) {
      if (verified.breakingCapacityKa.includes(intent.breakingCapacityKa)) {
        score += 140;
        matchReasons.push(`${intent.breakingCapacityKa}kA breaking capacity (manufacturer data, pending review)`);
      } else contradicted = true;
    } else if (intent.breakingCapacityKa !== null) {
      const { kA } = parseMccbTokens(sub);
      const kaRegex = new RegExp(`\\b${intent.breakingCapacityKa}\\s*KA\\b`, 'i');
      if (kA === intent.breakingCapacityKa || kaRegex.test(combined) || readAs('breakingCapacityKa')) {
        score += 100;
        matchReasons.push(`${intent.breakingCapacityKa}kA breaking capacity`);
      } else if (!isExactSku) {
        score -= 55;
      }
    }

    // 7. Trip unit / MCCB technology
    if (intent.tripUnitType) {
      const { type } = parseMccbTokens(sub);
      const isTrip = item.mccbRole === 'TRIP_UNIT' || descUp.includes('TRIP UNIT');
      const isElect = type === 'ELECT' || descUp.includes('ELECT') || descUp.includes('MICROLOGIC');
      const isTm = type === 'TM' || /\bTM(?:-?D)?\b/i.test(descUp);
      const isFrame = type === 'FRAME' || descUp.includes('FRAME');

      if (
        (intent.tripUnitType === 'TRIP_UNIT' && isTrip) ||
        (intent.tripUnitType === 'ELECT' && isElect) ||
        (intent.tripUnitType === 'TM' && isTm) ||
        (intent.tripUnitType === 'FRAME' && isFrame)
      ) {
        score += 85;
        const label =
          intent.tripUnitType === 'ELECT'
            ? 'Electronic trip unit'
            : intent.tripUnitType === 'TM'
            ? 'Thermal-magnetic trip'
            : intent.tripUnitType === 'TRIP_UNIT'
            ? 'Trip unit'
            : 'Breaker frame';
        matchReasons.push(label);
      } else if (!isExactSku) {
        score -= 45;
      }
    }

    // Requirements with no wording pattern of their own above.
    for (const key of ['frameCurrentAmps', 'currentRange', 'tripCurve', 'ratedVoltage', 'coilVoltage', 'currentKind'] as const) {
      if (!readAs(key)) continue;
      score += 70;
      matchReasons.push(`${checked.get(key) === 'inferred' ? 'Matches' : 'Possible'} ${CONSTRAINT_NAMES[key]}`);
    }

    // 8. Meter type
    if (intent.meterType) {
      if (
        (item.meterType || '').toLowerCase() === intent.meterType.toLowerCase() ||
        descUp.includes(intent.meterType.toUpperCase())
      ) {
        score += 80;
        matchReasons.push(`${intent.meterType} meter`);
      } else if (!isExactSku) {
        score -= 40;
      }
    }

    // 9. Composite assembly check
    const compositeComponents = parseCompositeComponents(item.components);
    const isComposite = compositeComponents.length > 0;
    if (intent.compositeOnly) {
      if (isComposite) {
        score += 75;
        matchReasons.push(`Composite assembly (${compositeComponents.length} components)`);
      } else if (!isExactSku) {
        score -= 50;
      }
    }

    // 10. Full-text keyword matching
    let matchedKeywords = 0;
    for (const kw of intent.keywords) {
      if (combined.includes(kw.toUpperCase())) {
        score += 35;
        matchedKeywords++;
      }
    }
    if (matchedKeywords > 0 && matchReasons.length === 0) {
      matchReasons.push(`Matched ${matchedKeywords} search term${matchedKeywords === 1 ? '' : 's'}`);
    }

    // The manufacturer's reviewed data contradicts a requested specification. A description cannot rescue it.
    if (contradicted && !isExactSku) continue;

    // A product that states a different value is not an answer, however well the rest of it matches.
    if (options?.enforce !== false && !isExactSku && hasConflict(constraints)) continue;

    // Reject false positives / nonexistent products (must have meaningful positive relevance)
    const minScoreThreshold = exactSet.size > 0 ? 150 : 60;
    if (score < minScoreThreshold || matchReasons.length === 0) {
      continue;
    }

    // Said straight after the leading reason, so that screens which shorten the list still show them.
    const pairedBasePartNumber =
      (item.partNumber && pairingMap[item.partNumber]) ||
      (partUp && pairingMap[partUp]) ||
      null;
    // The pairing automation adds the base, so the note must not send the estimator looking for a second one.
    const checks = !pairedBasePartNumber ? constraints : constraints.map((check) => (check.key === 'form' && check.note?.startsWith('trip unit only')
      ? { ...check, note: `trip unit only, its base ${pairedBasePartNumber} is added by the pairing rule (variant set by the board)` }
      : check));

    const warnings: string[] = CONSTRAINT_NOTES.flatMap(([status, label]) => {
      const keys = constraints.filter((check) => check.status === status).map((check) => CONSTRAINT_NAMES[check.key]);
      return keys.length ? [`${label}: ${keys.join(', ')}`] : [];
    });
    const why = unique(checks.flatMap((check) => (check.note ? [check.note] : [])));
    if (why.length) warnings.push(`Review: ${why.join('; ')}`);
    // With no device type understood, matching a rating does not make a product the thing that was asked for.
    const understood = intent.productType !== null || Boolean(intent.form)
      || (intent.keywords.length > 0 && intent.keywords.every((kw) => combined.includes(kw.toUpperCase())));
    if (!understood && !isExactSku && constraints.length) {
      warnings.push('Review: device type not identified from the request');
      unidentified.add(item.id);
    }
    matchReasons.splice(1, 0, ...warnings);
    const settled = !hasConflict(constraints) && !isUnsettled(constraints) && !constraints.some((check) => check.status === 'pending-review')
      && (isExactSku || understood);
    const matchStatus = isExactSku || constraints.length ? (settled ? ('confirmed' as const) : ('review' as const)) : undefined;

    // Build dependency & pairing metadata
    const dependencies: string[] = [];
    const depHint = getDependencyHint(item);
    if (depHint) dependencies.push(depHint);

    if (pairedBasePartNumber) {
      dependencies.push(`Auto-pairs with MCCB base ${pairedBasePartNumber}`);
    }

    scored.push({
      ...item,
      brand: normalizeBrandLabel(item.brand),
      score,
      matchReasons,
      dependencies,
      isComposite,
      compositeComponents,
      pairedBasePartNumber,
      ...(options?.evidence?.has(item.id) ? { evidence: options.evidence.get(item.id) } : {}),
      ...(checks.length ? { constraints: checks } : {}),
      ...(matchStatus ? { matchStatus } : {}),
    });
  }

  // Exact part numbers first, then products that settle every requirement, then those silent or contradictory on one.
  // Conflicting products only reach this point in the preselection pass, and go behind everything else.
  // A row awaiting approval of a manufacturer value is labelled for review but keeps its evidence-based rank.
  const tier = (item: RetrievedCatalogProduct) =>
    exactSet.has((item.partNumber || '').trim().toUpperCase()) ? 0
      : hasConflict(item.constraints ?? []) ? 3 : isUnsettled(item.constraints ?? []) || unidentified.has(item.id) ? 2 : 1;

  scored.sort((a, b) => {
    if (tier(a) !== tier(b)) return tier(a) - tier(b);
    if (b.score !== a.score) return b.score - a.score;
    return (a.partNumber || a.description).localeCompare(b.partNumber || b.description);
  });

  return scored.slice(0, limit);
}

const CATALOG_INTENT_JSON_SCHEMA = {
  name: 'q2c_catalog_search_intent',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'exactPartNumbers',
      'productType',
      'brand',
      'currentRatingAmps',
      'poles',
      'breakingCapacityKa',
      'tripUnitType',
      'meterType',
      'compositeOnly',
      'keywords',
      'missingOrAmbiguous',
    ],
    properties: {
      exactPartNumbers: { type: 'array', items: { type: 'string' } },
      productType: {
        type: ['string', 'null'],
        enum: [
          'MCCB', 'MCB', 'ACB', 'ATS', 'RCBO', 'RCD', 'Isolator', 'Changeover',
          'Power Meter', 'Contactor', 'Fuse', 'SPD', 'CT', 'Busbar',
          'Enclosure', 'Trip Unit', null,
        ],
      },
      brand: { type: ['string', 'null'] },
      currentRatingAmps: { type: ['integer', 'null'] },
      poles: { type: ['string', 'null'], enum: ['1P', '2P', '3P', '4P', null] },
      breakingCapacityKa: { type: ['integer', 'null'] },
      tripUnitType: {
        type: ['string', 'null'],
        enum: ['ELECT', 'TM', 'FRAME', 'TRIP_UNIT', null],
      },
      meterType: {
        type: ['string', 'null'],
        enum: ['Digital', 'Analogue', 'Special', null],
      },
      compositeOnly: { type: 'boolean' },
      keywords: { type: 'array', items: { type: 'string' } },
      missingOrAmbiguous: { type: 'array', items: { type: 'string' } },
    },
  },
} as const;

export async function interpretCatalogSearchWithAi(params: {
  query: string;
  previousIntent?: CatalogSearchIntent | null;
  config: AiFeatureConfig;
  apiKey?: string | null;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<{
  intent: CatalogSearchIntent;
  mode: 'ai' | 'deterministic';
  model: string;
  usage: ResponsesTokenUsage;
  latencyMs: number;
}> {
  const deterministic = mergeCatalogSearchIntents(
    params.previousIntent || null,
    parseCatalogQueryDeterministically(params.query),
    params.query
  );

  // Skip AI for pure exact SKU lookups to minimise token usage and latency
  if (isPureSkuQuery(params.query) || !params.config.enabled || !params.apiKey?.trim()) {
    return {
      intent: deterministic,
      mode: 'deterministic',
      model: 'deterministic',
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      latencyMs: 0,
    };
  }

  const routineModel = params.config.routineModel || params.config.model || 'gpt-6-luna';

  try {
    const res = await callOpenAiResponses({
      apiKey: params.apiKey.trim(),
      model: routineModel,
      maxOutputTokens: 260,
      timeoutMs: Math.min(params.config.requestTimeoutMs || 15000, 15000),
      signal: params.signal,
      fetchImpl: params.fetchImpl,
      jsonSchema: {
        name: CATALOG_INTENT_JSON_SCHEMA.name,
        strict: CATALOG_INTENT_JSON_SCHEMA.strict,
        schema: CATALOG_INTENT_JSON_SCHEMA.schema as Record<string, unknown>,
      },
      input: [
        {
          role: 'developer',
          content:
            'Extract structured electrical switchboard catalogue search filters from the user query. Never invent SKUs or brands. If previousIntent is provided and the query refines it, merge unchanged filters. Keep keywords concise.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            query: params.query.slice(0, 500),
            previousIntent: params.previousIntent || null,
          }),
        },
      ],
    });

    const parsed = JSON.parse(res.outputText);
    const aiIntent: CatalogSearchIntent = {
      // Requirements the model is not asked about come from the wording itself.
      ...deterministic,
      exactPartNumbers: Array.isArray(parsed.exactPartNumbers)
        ? parsed.exactPartNumbers.map((s: unknown) => String(s).trim().toUpperCase()).filter(Boolean)
        : deterministic.exactPartNumbers,
      productType: requestedDevice(params.query, parsed.productType ?? deterministic.productType),
      brand: parsed.brand ? normalizeBrandLabel(String(parsed.brand)) : deterministic.brand,
      currentRatingAmps:
        typeof parsed.currentRatingAmps === 'number' && !deterministic.frameCurrentAmps && !deterministic.currentRange && !deterministic.ambiguous?.includes('currentRatingAmps')
          ? parsed.currentRatingAmps
          : deterministic.currentRatingAmps,
      poles: deterministic.ambiguous?.includes('poles') ? null : parsed.poles ?? deterministic.poles,
      breakingCapacityKa:
        typeof parsed.breakingCapacityKa === 'number'
          ? parsed.breakingCapacityKa
          : deterministic.breakingCapacityKa,
      sensitivityMa: deterministic.sensitivityMa,
      tripUnitType: parsed.tripUnitType ?? deterministic.tripUnitType,
      meterType: parsed.meterType ?? deterministic.meterType,
      compositeOnly: Boolean(parsed.compositeOnly),
      keywords: Array.isArray(parsed.keywords)
        ? parsed.keywords.map((k: unknown) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 8)
        : deterministic.keywords,
      missingOrAmbiguous: Array.isArray(parsed.missingOrAmbiguous)
        ? unique([...deterministic.missingOrAmbiguous, ...parsed.missingOrAmbiguous.map((m: unknown) => String(m)).slice(0, 3)])
        : deterministic.missingOrAmbiguous,
    };

    return {
      intent: aiIntent,
      mode: 'ai',
      model: routineModel,
      usage: res.usage,
      latencyMs: res.latencyMs,
    };
  } catch {
    return {
      intent: deterministic,
      mode: 'deterministic',
      model: 'deterministic',
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      latencyMs: 0,
    };
  }
}

/**
 * Authoritative PostgreSQL retrieval using exact SKU lookup, structured SQL filters,
 * and multi-token search, followed by deterministic attribute scoring and dependency/pairing enrichment.
 */
export async function retrieveCatalogProductsFromDb(params: {
  intent: CatalogSearchIntent;
  boardMccbVariant?: string | null;
  limit?: number;
  /** Reviewed attribute meanings. Defaults to the shipped registry. */
  registry?: readonly ReviewedAttribute[];
}): Promise<RetrievedCatalogProduct[]> {
  const { intent, boardMccbVariant, limit = 30, registry = reviewedAttributes } = params;
  const candidateMap = new Map<string, CatalogCandidateRecord>();

  // 1. Exact SKU lookup (highest priority)
  if (intent.exactPartNumbers.length > 0) {
    const exactRows = await prisma.catalogItem.findMany({
      where: {
        OR: intent.exactPartNumbers.flatMap((pn) => [
          { partNumber: { equals: pn, mode: 'insensitive' as const } },
          { partNumber: { startsWith: pn, mode: 'insensitive' as const } },
        ]),
      },
      take: 40,
    });
    for (const r of exactRows) {
      candidateMap.set(r.id, r as unknown as CatalogCandidateRecord);
    }
    // The manufacturer's own part number may be linked to a catalogue row whose stored spelling differs.
    const linked = await prisma.manufacturerProduct.findMany({
      where: { partNumber: { in: intent.exactPartNumbers.map((pn) => pn.toUpperCase()) }, catalogueId: { not: null } },
      select: { catalogueId: true },
      take: 40,
    }).catch(() => []);
    const linkedIds = linked.map((link) => link.catalogueId).filter((id): id is string => Boolean(id) && !candidateMap.has(id as string));
    if (linkedIds.length > 0) {
      for (const r of await prisma.catalogItem.findMany({ where: { id: { in: linkedIds } } })) {
        candidateMap.set(r.id, r as unknown as CatalogCandidateRecord);
      }
    }
  }

  // 2. Structured + multi-token PostgreSQL retrieval
  const orConditions: any[] = [];
  if (intent.productType) {
    const pt = intent.productType;
    if (pt === 'Trip Unit') {
      orConditions.push({ mccbRole: 'TRIP_UNIT' }, { description: { contains: 'trip unit', mode: 'insensitive' } });
    } else if (pt === 'Power Meter') {
      orConditions.push({ meterType: { not: null } }, { subcategory: { contains: 'Meter', mode: 'insensitive' } }, { description: { contains: 'meter', mode: 'insensitive' } });
    } else if (pt === 'Busbar') {
      orConditions.push({ category: 'Busbar' }, { isCopperPriced: true });
    } else if (pt === 'Enclosure') {
      orConditions.push({ category: 'Basics' }, { isSheetmetal: true });
    } else {
      orConditions.push(
        { subcategory: { contains: pt, mode: 'insensitive' } },
        { description: { contains: pt, mode: 'insensitive' } }
      );
    }
  }

  if (intent.currentRatingAmps !== null) {
    const ampStr = `${intent.currentRatingAmps}A`;
    orConditions.push(
      { description: { contains: ampStr, mode: 'insensitive' } },
      { partNumber: { contains: ampStr, mode: 'insensitive' } }
    );
  }

  for (const kw of intent.keywords.slice(0, 4)) {
    orConditions.push(
      { description: { contains: kw, mode: 'insensitive' } },
      { partNumber: { contains: kw, mode: 'insensitive' } },
      { subcategory: { contains: kw, mode: 'insensitive' } }
    );
  }

  // Rows that name the requested device and rating are read first, so that the general candidate limit below, which
  // any shared word or rating can fill, never crowds them out before filtering.
  // A named maker is read first. Rows that may still be theirs (no brand, or a distributor's) are read separately, so
  // that they reach review without crowding the maker's own rows out of the limit.
  const makers = intent.brand
    ? [
        { brand: { contains: intent.brand, mode: 'insensitive' as const } },
        { OR: [{ brand: null }, { brand: '' }, ...unattributedBrands(intent.brand).map((name) => ({ brand: { contains: name, mode: 'insensitive' as const } }))] },
      ]
    : [null];
  const deviceTerms = intent.productType ? DEVICE_SEARCH_TERMS[intent.productType] : undefined;
  if (deviceTerms) {
    const amps = intent.currentRatingAmps;
    for (const maker of makers) {
      const deviceRows = await prisma.catalogItem.findMany({
        where: {
          AND: [
            { OR: deviceTerms.map((word) => ({ description: { contains: word, mode: 'insensitive' as const } })) },
            ...(amps !== null ? [{ OR: [`${amps}A`, `NSX${amps}`].map((word) => ({ description: { contains: word, mode: 'insensitive' as const } })) }] : []),
            ...(intent.poles ? [{ OR: [`${intent.poles[0]}P`, `${intent.poles[0]} P`].map((word) => ({ description: { contains: word, mode: 'insensitive' as const } })) }] : []),
            ...(maker ? [maker] : []),
          ],
        },
        orderBy: { partNumber: 'asc' },
        take: 300,
      });
      for (const r of deviceRows) {
        candidateMap.set(r.id, r as unknown as CatalogCandidateRecord);
      }
    }
  }

  if (orConditions.length > 0 || intent.brand || intent.meterType) {
    for (const maker of makers) {
      const andClauses: any[] = maker ? [maker] : [];
      if (intent.meterType) {
        andClauses.push({ meterType: { equals: intent.meterType, mode: 'insensitive' } });
      }
      if (orConditions.length > 0) {
        andClauses.push({ OR: orConditions });
      }

      const dbRows = await prisma.catalogItem.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : undefined,
        take: 300,
      });
      for (const r of dbRows) {
        candidateMap.set(r.id, r as unknown as CatalogCandidateRecord);
      }
    }
  }

  const allCandidates = Array.from(candidateMap.values());
  if (allCandidates.length === 0) return [];

  // 3. Look up MCCB Trip/Base pairing rules for any trip unit candidates
  const tripPartNumbers = allCandidates
    .filter((c) => c.mccbRole === 'TRIP_UNIT' || (c.description || '').toUpperCase().includes('TRIP UNIT'))
    .map((c) => c.partNumber)
    .filter((pn): pn is string => Boolean(pn));

  const mccbPairingMap: Record<string, string> = {};
  if (tripPartNumbers.length > 0) {
    const rules = await prisma.mccbTripBaseRule.findMany({
      where: {
        tripPartNumber: { in: tripPartNumbers },
        ...(boardMccbVariant ? { variant: boardMccbVariant } : {}),
      },
    });
    for (const rule of rules) {
      if (!mccbPairingMap[rule.tripPartNumber]) {
        mccbPairingMap[rule.tripPartNumber] = rule.basePartNumber;
      }
    }
  }

  const wantsSpecs = intent.currentRatingAmps !== null || Boolean(intent.poles) || intent.breakingCapacityKa !== null || Boolean(intent.ratedVoltage);
  // Manufacturer metadata is large, so it is fetched only for the best description-ranked slice, and only when
  // reviewed attribute meanings exist and the query asks for a specification they could verify.
  let evidence = new Map<string, ProductEvidence>();
  let pool = allCandidates;
  if (wantsSpecs && registry.length > 0) {
    const slice = scoreAndRankCatalogCandidates(allCandidates, intent, { mccbPairingMap, limit: Math.max(limit * 3, 60), enforce: false });
    const ids = new Set(slice.map((item) => item.id));
    pool = allCandidates.filter((item) => ids.has(item.id) || allCandidates.length <= 60);
    evidence = await loadEvidence(basePrisma, pool, intent, registry);
  }

  const ranked = scoreAndRankCatalogCandidates(pool, intent, { mccbPairingMap, limit, evidence });
  // Lifecycle warnings and manufacturer-confirmed replacements, for every consumer of retrieval.
  return withCatalogueLifecycle(basePrisma, ranked);
}

/** Which of these tokens are exact part numbers in the catalogue or in linked manufacturer records. One small indexed query each. */
export async function findKnownReferences(references: readonly string[]): Promise<string[]> {
  if (!references.length) return [];
  const [catalogue, manufacturer] = await Promise.all([
    prisma.catalogItem.findMany({
      where: { OR: references.map((reference) => ({ partNumber: { equals: reference, mode: 'insensitive' as const } })) },
      select: { partNumber: true }, take: 60,
    }),
    prisma.manufacturerProduct.findMany({ where: { partNumber: { in: [...references] } }, select: { partNumber: true }, take: 60 }).catch(() => []),
  ]);
  const known = new Set([...catalogue, ...manufacturer].map((row) => (row.partNumber || '').toUpperCase()));
  return references.filter((reference) => known.has(reference.toUpperCase()));
}

export async function runIntelligentCatalogSearch(params: {
  query: string;
  useAi?: boolean;
  previousIntent?: CatalogSearchIntent | null;
  userId?: string | null;
  quoteId?: string | null;
  boardId?: string | null;
  limit?: number;
  signal?: AbortSignal;
}): Promise<IntelligentCatalogSearchResponse> {
  const started = Date.now();
  const aiConfig = await getAiConfig();

  let boardMccbVariant: string | null = null;
  if (params.boardId) {
    const board = await prisma.board.findUnique({
      where: { id: params.boardId },
      select: { mccbVariant: true },
    });
    boardMccbVariant = board?.mccbVariant || null;
  }

  let allowAi = Boolean(params.useAi) && aiConfig.enabled && Boolean(process.env.OPENAI_API_KEY?.trim());
  if (allowAi) {
    const quota = await checkUserAiQuota(params.userId, aiConfig);
    if (!quota.allowed) {
      allowAi = false;
    }
  }

  // Exact manufacturer part numbers inside a longer query are resolved without a language model when nothing else is asked.
  const knownReferences = await findKnownReferences(extractReferenceCandidates(params.query));
  const referenceOnly = isReferenceOnlyQuery(params.query, knownReferences);

  const interpreted = await interpretCatalogSearchWithAi({
    query: params.query,
    previousIntent: params.previousIntent,
    config: aiConfig,
    apiKey: allowAi && !referenceOnly ? process.env.OPENAI_API_KEY : null,
    signal: params.signal,
  });
  if (knownReferences.length > 0) {
    interpreted.intent = {
      ...interpreted.intent,
      exactPartNumbers: [...new Set([...interpreted.intent.exactPartNumbers, ...knownReferences.map((reference) => reference.toUpperCase())])],
      ...(referenceOnly ? { keywords: [] } : {}),
    };
  }

  const results = await retrieveCatalogProductsFromDb({
    intent: interpreted.intent,
    boardMccbVariant,
    limit: params.limit ?? 30,
  });

  const latencyMs = Date.now() - started;
  const estimatedCostUsd =
    interpreted.mode === 'ai'
      ? estimateOpenAiCostUsd(
          interpreted.model,
          interpreted.usage.inputTokens,
          interpreted.usage.outputTokens
        )
      : 0;

  if (interpreted.mode === 'ai') {
    await recordAiUsage({
      userId: params.userId,
      quoteId: params.quoteId,
      boardId: params.boardId,
      intent: 'catalog_search',
      model: interpreted.model,
      mode: 'openai',
      inputTokens: interpreted.usage.inputTokens,
      outputTokens: interpreted.usage.outputTokens,
      tokens: interpreted.usage.totalTokens,
      estimatedCostUsd,
      latencyMs,
      status: 'completed',
    });
  }

  const review = results.filter((result) => result.matchStatus === 'review').length;
  const message =
    results.length > 0
      ? `Found ${results.length} catalogue product${results.length === 1 ? '' : 's'}${review ? `: ${results.length - review} matched, ${review} to review` : ''}.`
      : 'No verified products in the Chadwick catalogue matched all requested specifications.';

  return {
    results,
    interpretedIntent: interpreted.intent,
    mode: interpreted.mode,
    model: interpreted.model,
    usage: {
      ...interpreted.usage,
      estimatedCostUsd,
      latencyMs,
    },
    clarifications: interpreted.intent.missingOrAmbiguous,
    message,
  };
}
