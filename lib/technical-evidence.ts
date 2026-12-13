import { reviewedAttributes, reviewedClasses, type ReviewedAttribute, type SpecKey, type SpecUnit } from './technical-attribute-registry';
import { displayFeatureValue, parseFeatureValue, unitSymbol } from './technical-units';

/**
 * Pure rules for using manufacturer metadata in retrieval. Nothing here reads a database, a price or free text to decide
 * what a product is compatible with. Descriptions only ever produce 'inferred' values, which never outrank a verified one.
 */
export interface SupplierAttribute {
  system: string; version: string | null; classCode: string | null; className?: string | null; code: string; name: string | null;
  unit: string | null; unitName?: string | null; valueNames?: string[]; values: (string | number | boolean)[]; source: 'supplier-metadata';
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads supplier attributes from the synchronised metadata document. That document is the only source: the typed
 * attribute tables have no writer, and reading two sources would let them disagree.
 */
export function supplierAttributes(product: { specifications: unknown }): SupplierAttribute[] {
  const found: SupplierAttribute[] = [];
  const classifications = isRecord(product.specifications) && isRecord(product.specifications.schneider) ? product.specifications.schneider.classifications : null;
  for (const entry of Array.isArray(classifications) ? classifications : []) {
    if (!isRecord(entry) || !Array.isArray(entry.features)) continue;
    for (const feature of entry.features) {
      if (!isRecord(feature) || typeof feature.code !== 'string' || !Array.isArray(feature.values)) continue;
      const values = feature.values.filter((value): value is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof value));
      if (!values.length) continue;
      found.push({
        system: 'ETIM', version: typeof entry.version === 'string' ? entry.version : null,
        classCode: typeof entry.classCode === 'string' ? entry.classCode : null,
        className: typeof entry.className === 'string' ? entry.className : null,
        code: feature.code, name: typeof feature.name === 'string' ? feature.name : null,
        unit: typeof feature.unit === 'string' ? feature.unit : null,
        unitName: typeof feature.unitName === 'string' ? feature.unitName : null,
        valueNames: Array.isArray(feature.valueNames) ? feature.valueNames.filter((name): name is string => typeof name === 'string') : [],
        values, source: 'supplier-metadata',
      });
    }
  }
  return found;
}

const toNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && /^\s*-?\d+(?:\.\d+)?\s*$/.test(value)) return Number(value);
  return null;
};

const scale: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  A: { mA: 0.001, A: 1, kA: 1000 }, kA: { A: 0.001, kA: 1 }, V: { V: 1, kV: 1000 }, mm: { mm: 1 },
};

/** Converts a stated unit symbol to the unit the registry expects. Returns null when the unit is not a known equivalent. */
function convert(value: number, stated: string | null, expected: SpecUnit): number | null {
  if (expected === null) return stated === null || stated === '' ? value : null;
  const factor = scale[expected]?.[(stated ?? '').trim()];
  return factor === undefined ? null : value * factor;
}

/**
 * Verified manufacturer values per specification, using reviewed attribute meanings only: the code, the release and the
 * ETIM class must all match. Only single-valued features count. A range (for example an adjustment range) is a
 * setting window, not a rating, and "-" means not applicable.
 */
export function mapAttributes(attributes: readonly SupplierAttribute[], registry: readonly ReviewedAttribute[] = reviewedAttributes): Partial<Record<SpecKey, number[]>> {
  const mapped: Partial<Record<SpecKey, number[]>> = {};
  for (const attribute of attributes) {
    const entry = registry.find(item => item.system === attribute.system && item.code === attribute.code && item.version === attribute.version
      && attribute.classCode !== null && item.classes.includes(attribute.classCode));
    if (!entry || attribute.values.length !== 1) continue;
    const number = toNumber(attribute.values[0]);
    const value = number === null ? null : convert(number, unitSymbol(attribute.unit), entry.unit);
    if (value !== null) (mapped[entry.key] ??= []).push(Math.round(value * 1e6) / 1e6);
  }
  return mapped;
}

/** Values stated in free text. Only an unambiguous single value counts, and it is only ever 'inferred'. */
export function describedValues(text: string): Partial<Record<SpecKey, number>> {
  const single = (pattern: RegExp, scale = 1): number | undefined => {
    const values = new Set([...text.matchAll(pattern)].map(match => Number(match[1]) * scale));
    return values.size === 1 ? [...values][0] : undefined;
  };
  const result: Partial<Record<SpecKey, number>> = {};
  const amps = single(/\b(\d+(?:\.\d+)?)\s*A\b/gi);
  const poles = single(/\b([1-4])\s*P\b/gi);
  const kiloamps = single(/\b(\d+(?:\.\d+)?)\s*kA\b/gi);
  if (amps !== undefined) result.currentRatingAmps = amps;
  if (poles !== undefined) result.poles = poles;
  if (kiloamps !== undefined) result.breakingCapacityKa = kiloamps;
  return result;
}

export type SpecStatus = 'verified' | 'inferred' | 'conflicting' | 'missing';
export interface SpecCheck {
  key: SpecKey; requested: number; status: SpecStatus;
  manufacturerValues: number[]; descriptionValue: number | null;
  /** The description states a different value from the manufacturer's verified data. */
  descriptionDisagrees: boolean;
}

/**
 * verified: a reviewed manufacturer attribute equals the request.
 * conflicting: a reviewed manufacturer attribute exists and differs from the request.
 * inferred: only the description states the requested value.
 * missing: nothing states it.
 */
export function evaluateSpecs(
  requested: Partial<Record<SpecKey, number | null>>,
  mapped: Partial<Record<SpecKey, number[]>>,
  described: Partial<Record<SpecKey, number>>,
): SpecCheck[] {
  const checks: SpecCheck[] = [];
  for (const key of Object.keys(requested) as SpecKey[]) {
    const wanted = requested[key];
    if (wanted === null || wanted === undefined) continue;
    const manufacturerValues = mapped[key] ?? [];
    const descriptionValue = described[key] ?? null;
    const base = { key, requested: wanted, manufacturerValues, descriptionValue };
    if (manufacturerValues.length) {
      const verified = manufacturerValues.includes(wanted);
      checks.push({ ...base, status: verified ? 'verified' : 'conflicting', descriptionDisagrees: descriptionValue !== null && !manufacturerValues.includes(descriptionValue) });
    } else checks.push({ ...base, status: descriptionValue === wanted ? 'inferred' : 'missing', descriptionDisagrees: false });
  }
  return checks;
}

export interface ProductEvidence {
  source: 'manufacturer-metadata' | 'catalogue-only';
  specs: SpecCheck[];
  mapped: Partial<Record<SpecKey, number[]>>;
  /** Specifications whose attribute mappings Chadwick has approved. Anything else is pending review. */
  approvedKeys?: SpecKey[];
}

/* ---------- Technical comparison ---------- */

export interface ComparedProduct { id: string; partNumber: string | null; attributes: readonly SupplierAttribute[] }
export interface ComparisonRow { system: string; version: string | null; code: string; name: string | null; unit: string | null; values: (string | null)[]; status: 'same' | 'different' | 'partial' }

/** Readable value with the unit symbol. Null when the supplier marks the feature as not applicable. */
const display = (attribute: SupplierAttribute): string | null => {
  const value = parseFeatureValue(attribute);
  return value.kind === 'not-applicable' ? null : displayFeatureValue(value, unitSymbol(attribute.unit));
};

/**
 * Side-by-side manufacturer attributes. Rows are matched by identical system, release and feature code, never by name.
 * The result states what differs. It does not say whether products are compatible or interchangeable.
 */
export function compareProducts(products: readonly ComparedProduct[]): { products: { id: string; partNumber: string | null; attributeCount: number; deviceType: string | null }[]; rows: ComparisonRow[] } {
  const index = new Map<string, ComparisonRow>();
  products.forEach((product, position) => {
    for (const attribute of product.attributes) {
      const shown = display(attribute);
      if (shown === null) continue;
      const key = [attribute.system, attribute.version ?? '', attribute.code].join('|');
      const row = index.get(key) ?? { system: attribute.system, version: attribute.version, code: attribute.code, name: attribute.name, unit: attribute.unit,
        values: products.map(() => null), status: 'same' as const };
      if (row.values[position] === null) row.values[position] = shown;
      index.set(key, row);
    }
  });
  const rows = [...index.values()].map(row => {
    const present = row.values.filter((value): value is string => value !== null);
    const status: ComparisonRow['status'] = present.length < row.values.length ? 'partial' : new Set(present).size === 1 ? 'same' : 'different';
    return { ...row, status };
  });
  const rank = { different: 0, partial: 1, same: 2 };
  rows.sort((a, b) => rank[a.status] - rank[b.status] || (a.name ?? a.code).localeCompare(b.name ?? b.code));
  return { products: products.map(product => {
    const first = product.attributes.find(attribute => attribute.classCode);
    return { id: product.id, partNumber: product.partNumber, attributeCount: product.attributes.length,
      deviceType: first?.classCode ? first.className ?? reviewedClasses[first.classCode] ?? first.classCode : null };
  }), rows };
}

/* ---------- Automation cross-check ---------- */

export interface AutomationPair { parent: string; accessory: string; rule: string }
export interface ManufacturerRelation { parent: string; target: string; kind: string }
export type CrossCheckStatus = 'confirmed' | 'not-confirmed' | 'manufacturer-only';
export interface CrossCheckRow { parent: string; accessory: string; rule: string | null; status: CrossCheckStatus; manufacturerKind: string | null }

const accessoryKinds = new Set(['ACCESSORY', 'REQUIRED', 'accessories', 'mandatory']);

/**
 * Compares what the automation rules add with what the manufacturer lists. Read-only: it returns findings and never
 * touches a rule. 'not-confirmed' means the manufacturer data does not list the pair, not that the rule is wrong.
 */
export function crossCheckAutomation(pairs: readonly AutomationPair[], relations: readonly ManufacturerRelation[]): CrossCheckRow[] {
  const listed = new Map(relations.filter(item => accessoryKinds.has(item.kind)).map(item => [item.parent + '\u0000' + item.target, item.kind]));
  const parents = new Set(pairs.map(pair => pair.parent));
  const rows: CrossCheckRow[] = pairs.map(pair => {
    const kind = listed.get(pair.parent + '\u0000' + pair.accessory) ?? null;
    return { parent: pair.parent, accessory: pair.accessory, rule: pair.rule, status: kind ? 'confirmed' : 'not-confirmed', manufacturerKind: kind };
  });
  const automated = new Set(pairs.map(pair => pair.parent + '\u0000' + pair.accessory));
  for (const relation of relations) {
    if (!accessoryKinds.has(relation.kind) || !parents.has(relation.parent) || automated.has(relation.parent + '\u0000' + relation.target)) continue;
    rows.push({ parent: relation.parent, accessory: relation.target, rule: null, status: 'manufacturer-only', manufacturerKind: relation.kind });
  }
  return rows;
}

/* ---------- Exact references in free text ---------- */

const REFERENCE = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9][A-Za-z0-9._/-]{3,31}$/;
const RATING = /^\d{1,4}(?:A|kA|V|W|mm)$/i;
const FILLER = new Set(['a', 'an', 'the', 'for', 'and', 'or', 'of', 'to', 'in', 'with', 'need', 'needs', 'find', 'show', 'me', 'part', 'parts', 'sku', 'skus', 'item', 'items', 'code', 'number', 'numbers', 'please', 'is', 'are', 'what', 'about', 'on', 'quote', 'add', 'x']);

/** Tokens shaped like manufacturer part numbers, in order, upper-cased. Ratings such as 250A are not references. */
export function extractReferenceCandidates(query: string): string[] {
  const tokens = query.split(/[\s,;]+/).map(token => token.replace(/^[("']+|[)"'.:]+$/g, '')).filter(Boolean);
  return [...new Set(tokens.filter(token => REFERENCE.test(token) && !RATING.test(token)).map(token => token.toUpperCase()))].slice(0, 12);
}

/** True when nothing but filler remains once the references are removed, so a language model adds nothing. */
export function isReferenceOnlyQuery(query: string, references: readonly string[]): boolean {
  if (!references.length) return false;
  const known = new Set(references.map(reference => reference.toUpperCase()));
  return query.split(/[\s,;]+/).map(token => token.replace(/^[("']+|[)"'.:]+$/g, '')).filter(Boolean)
    .every(token => known.has(token.toUpperCase()) || FILLER.has(token.toLowerCase()));
}

/* ---------- Compact, price-free prompt context ---------- */

/** 'rating A 100 verified' style summaries for the specifications the manufacturer's reviewed data speaks to. */
export function specSummary(evidence: ProductEvidence | undefined): string[] {
  return (evidence?.specs ?? []).filter(spec => spec.status === 'verified' || spec.status === 'conflicting')
    .map(spec => `${specLabel[spec.key]} ${spec.requested} ${statusText(spec.status)}`);
}

/** Plain-language lifecycle warning from manufacturer data, with manufacturer-confirmed replacement references only. */
export function lifecycleWarning(notice: { reference: string; replacements: string[] } | undefined): string | undefined {
  if (!notice) return undefined;
  return notice.replacements.length
    ? `Discontinued by the manufacturer. Manufacturer-confirmed replacement: ${notice.replacements.join(', ')}. Review before substituting.`
    : 'Discontinued by the manufacturer. No replacement is confirmed.';
}


export interface PromptEvidenceInput {
  partNumber: string | null; brand: string | null; description: string;
  evidence?: ProductEvidence; lifecycleNotice?: { reference: string; replacements: string[] };
}

const specLabel: Record<SpecKey, string> = {
  currentRatingAmps: 'rating A', ac3OperationalCurrentAmps: 'AC-3 A', widthModules: 'modules', poles: 'poles', breakingCapacityKa: 'breaking kA', ratedVoltageV: 'rated V', widthMm: 'width mm', heightMm: 'height mm', depthMm: 'depth mm',
};

/** Every registry mapping is still pending Chadwick review, so a match is never worded as verified. */
const statusText = (status: SpecStatus) => (status === 'verified' ? 'manufacturer data, mapping pending review' : status);

/** One short line per product. It carries identity, verified or conflicting specs and lifecycle. Never a price. */
export function promptLine(product: PromptEvidenceInput): string {
  const parts = [product.partNumber ?? 'no part number', product.brand ?? ''].filter(Boolean);
  const specs = (product.evidence?.specs ?? []).filter(spec => spec.status !== 'missing').map(spec =>
    `${specLabel[spec.key]} ${spec.requested} ${statusText(spec.status)}${spec.status === 'conflicting' ? ` (manufacturer ${spec.manufacturerValues.join('/')})` : ''}`);
  const lifecycle = product.lifecycleNotice
    ? `DISCONTINUED${product.lifecycleNotice.replacements.length ? `; manufacturer replacement ${product.lifecycleNotice.replacements.join(', ')}` : '; no replacement confirmed'}` : '';
  return [parts.join(' '), product.description.slice(0, 80), ...specs, lifecycle].filter(Boolean).join(' | ');
}
