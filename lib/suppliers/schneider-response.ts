export type SupplierApiErrorCode =
  | 'INVALID_CONFIG'
  | 'INVALID_REQUEST'
  | 'INVALID_RESPONSE'
  | 'HTTP_ERROR'
  | 'BUYER_UNAUTHORIZED'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'CANCELLED'
  | 'PRICE_UNAVAILABLE'
  /** Q2C's own daily allowance, not an answer from Schneider. */
  | 'BUDGET_EXHAUSTED';

export class SupplierApiError extends Error {
  constructor(
    readonly code: SupplierApiErrorCode,
    readonly status?: number,
    readonly reason?: 'DUPLICATE_REFERENCE',
    /** How long Schneider asked callers to wait, when it did. */
    readonly retryAfterMs?: number,
  ) {
    super(status === undefined ? code : `${code} (HTTP ${status})`);
    this.name = 'SupplierApiError';
  }
}

export interface SupplierPriceQuote {
  reference: string;
  currency: string;
  requestedQuantity: number;
  netAmount: number;
  totalNetAmount: number | null;
  listAmount: number | null;
  unitOfMeasure: null;
  priceBasisQuantity: null;
  sourceNetPriceUom: number | null;
  taxTreatment: 'UNVERIFIED';
  minimumOrderQuantity: number | null;
  standardLeadTime: number | null;
  leadTimeUnit: null;
  requestedPriceDate: string | null;
  sourcePriceDate: Date | null;
  retrievedAt: Date;
  warningCount: number;
}

export interface SupplierProductDetail {
  manufacturer: string;
  manufacturerPartNumber: string;
  supplierReference: string | null;
  descriptions: { locale: string | null; short: string | null; long: string | null }[];
  lifecycle: 'UNVERIFIED';
  sourceStatus: { code: string | null; validFrom: string | null; expirationDate: string | null; commercialStatuses: { locale: string | null; text: string }[] };
  etim: { version: string | null; classCode: string | null; className?: string | null; features: SupplierTechnicalFeature[] }[];
  assets: { kind: string; url: string; locales: string[] }[];
  relationships: {
    kind: string; targetReference: string; quantity: number | null;
    groupKey?: string; replacementType?: string | null; sourceQuantity?: number | null; rank?: number | null;
  }[];
  specifications: Record<string, unknown>;
}

interface SupplierTechnicalFeature {
  code: string;
  name: string | null;
  unit: string | null;
  /** Supplier-declared English unit and value names. Absent from metadata stored before they were captured. */
  unitName?: string | null;
  valueNames?: string[];
  values: (string | number | boolean)[];
}

type JsonObject = Record<string, unknown>;

export function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SupplierApiError('INVALID_RESPONSE');
  return value as JsonObject;
}

function array(value: unknown): unknown[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new SupplierApiError('INVALID_RESPONSE');
  return value;
}

function optionalText(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new SupplierApiError('INVALID_RESPONSE');
  return value;
}

function requiredText(value: unknown): string {
  const result = optionalText(value);
  if (!result?.trim()) throw new SupplierApiError('INVALID_RESPONSE');
  return result;
}

function optionalNumber(value: unknown, kind: 'nonnegative' | 'integer' | 'positive' = 'nonnegative'): number | null {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0
      || (kind === 'positive' && value === 0) || (kind === 'integer' && !Number.isSafeInteger(value))) {
    throw new SupplierApiError('INVALID_RESPONSE');
  }
  return value;
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parsePrice(
  payload: unknown,
  reference: string,
  quantity: number,
  options: { currency?: string; priceDate?: string },
  retrievedAt: Date,
): SupplierPriceQuote {
  const body = object(payload);
  const currency = requiredText(body.currencyCode);
  const amount = optionalNumber(body.netPrice);
  if (body.catalogNumber !== reference || body.quantity !== quantity || !/^[A-Z]{3}$/.test(currency)
      || (options.currency && options.currency !== currency) || amount === null || array(body.errorMessages).length > 0) {
    throw new SupplierApiError('INVALID_RESPONSE');
  }
  // Discontinued or blocked SKUs (e.g. A9F74106) return HTTP 200 with netPrice: 0 and no warnings/errors.
  if (amount <= 0) throw new SupplierApiError('PRICE_UNAVAILABLE');
  const timestamp = optionalText(body.priceDate);
  let sourcePriceDate: Date | null = null;
  if (timestamp !== null) {
    sourcePriceDate = new Date(timestamp);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)
        || !validDate(timestamp.slice(0, 10)) || !Number.isFinite(sourcePriceDate.getTime())) {
      throw new SupplierApiError('INVALID_RESPONSE');
    }
  }
  return {
    reference, currency, requestedQuantity: quantity, netAmount: amount,
    totalNetAmount: optionalNumber(body.totalNetPrice),
    listAmount: optionalNumber(body.listPrice),
    unitOfMeasure: null,
    priceBasisQuantity: null,
    sourceNetPriceUom: optionalNumber(body.netPriceUOM),
    taxTreatment: 'UNVERIFIED',
    minimumOrderQuantity: optionalNumber(body.minOrderQuantity, 'integer'),
    standardLeadTime: optionalNumber(body.standardLeadTime, 'integer'),
    leadTimeUnit: null,
    requestedPriceDate: options.priceDate ?? null,
    sourcePriceDate, retrievedAt,
    warningCount: array(body.warningMessages).length,
  };
}

const englishLanguages = ['eng', 'en', 'en-GB', 'en-AU'];

function parseEtimFeature(value: unknown): SupplierTechnicalFeature {
  const feature = object(value);
  const names = array(feature.names).map(entry => object(entry));
  const english = (pick: (entry: JsonObject) => unknown): string | null => {
    const matching = names.filter(entry => pick(entry));
    const chosen = matching.find(entry => englishLanguages.includes(String(entry.lang))) ?? matching[0];
    return chosen ? optionalText(pick(chosen)) : null;
  };
  const name = english(entry => entry.name);
  const unitName = english(entry => entry.unitName);
  const valueNames = names.filter(entry => englishLanguages.includes(String(entry.lang)))
    .map(entry => optionalText(entry.valueName)).filter((entry): entry is string => !!entry);
  // The published schema and examples disagree on the value shape. Retain documented scalar
  // values and arrays without coercing ETIM value codes or interpreting their units.
  const raw = feature.value != null && typeof feature.value === 'object' && !Array.isArray(feature.value)
    ? object(feature.value) : null;
  const contents = raw ? raw.value : feature.value;
  const values = contents == null ? [] : Array.isArray(contents) ? contents : [contents];
  if (values.some(entry => !['string', 'number', 'boolean'].includes(typeof entry)
    || (typeof entry === 'number' && !Number.isFinite(entry)))) {
    throw new SupplierApiError('INVALID_RESPONSE');
  }
  return {
    code: requiredText(feature.id), name, unit: optionalText(feature.unit ?? raw?.unit), unitName, valueNames,
    values: values as SupplierTechnicalFeature['values'],
  };
}

function englishClassName(value: unknown): string | null {
  const entries = array(value).map(entry => object(entry));
  const chosen = entries.find(entry => englishLanguages.includes(String(entry.lang)) && entry.value) ?? entries.find(entry => entry.value);
  return chosen ? optionalText(chosen.value) : null;
}

function externalUrl(candidate: unknown): string | null {
  if (typeof candidate !== 'string') return null;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function parseRelationships(product: JsonObject): SupplierProductDetail['relationships'] {
  // An entry without a type says nothing about how the products relate, so it is dropped rather than given a kind.
  const direct = array(product.references).map(object).filter(reference => reference.type != null && reference.type !== '').map(reference => ({
    kind: requiredText(reference.type),
    targetReference: requiredText(reference.productReference),
    quantity: optionalNumber(reference.qty),
  }));
  const replacements = array(product.substitutions).flatMap((entry, index) => {
    const substitution = object(entry);
    const details = substitution.details == null ? {} : object(substitution.details);
    const rank = optionalNumber(substitution.ranking, 'integer');
    return array(details.substitutionGroups).map(target => {
      const candidate = object(target);
      return {
        kind: 'replacement', targetReference: requiredText(candidate.productReference),
        quantity: optionalNumber(candidate.newQty, 'integer'), groupKey: String(index),
        replacementType: optionalText(substitution.replacementType),
        sourceQuantity: optionalNumber(details.oldQty, 'integer'),
        rank: optionalNumber(candidate.ranking, 'integer') ?? rank,
      };
    });
  });
  return [...direct, ...replacements];
}

export function parseCatalogue(payload: unknown, references: readonly string[]): SupplierProductDetail[] {
  const body = object(payload);
  if (!Array.isArray(body.products)) throw new SupplierApiError('INVALID_RESPONSE');
  const outstanding = new Set(references);
  return body.products.map(entry => {
    const product = object(entry);
    const identifiers = object(product.identifiers);
    const manufacturerPartNumber = requiredText(identifiers.manufacturerPID);
    if (!outstanding.delete(manufacturerPartNumber)) {
      const reason = references.includes(manufacturerPartNumber) ? 'DUPLICATE_REFERENCE' : undefined;
      throw new SupplierApiError('INVALID_RESPONSE', undefined, reason);
    }
    const status = product.status == null ? {} : object(product.status);
    const specifications = Object.fromEntries(
      ['productSpecifications', 'logistics', 'unspsc', 'sustainability', 'warranty'].flatMap(key => product[key] == null ? [] : [[key, product[key]]]),
    );
    return {
      manufacturer: requiredText(object(product.manufacturer).name),
      manufacturerPartNumber,
      supplierReference: optionalText(identifiers.supplierPID),
      descriptions: array(product.descriptions).map(value => {
        const description = object(value);
        return { locale: optionalText(description.lang), short: optionalText(description.short), long: optionalText(description.long) };
      }),
      lifecycle: 'UNVERIFIED',
      sourceStatus: {
        code: optionalText(status.statusCode),
        validFrom: optionalText(status.validFrom),
        expirationDate: optionalText(status.expirationDate),
        commercialStatuses: array(status.commercialStatus).map(entry => {
          const item = object(entry);
          return { locale: optionalText(item.lang), text: requiredText(item.value) };
        }),
      },
      etim: array(product.etim).map(value => {
        const classification = object(value);
        return {
          version: optionalText(classification.version),
          classCode: optionalText(classification.class),
          className: englishClassName(classification.className),
          features: array(classification.features).map(parseEtimFeature),
        };
      }),
      assets: array(product.mimeInfos).flatMap(value => {
        const asset = object(value);
        const kind = optionalText(asset.type ?? asset.code ?? asset.codeEnum);
        const locales = array(asset.lang).filter((entry): entry is string => typeof entry === 'string');
        return kind ? array(asset.sources).flatMap(source => {
          const url = externalUrl(source);
          return url ? [{ kind, url, locales }] : [];
        }) : [];
      }),
      relationships: parseRelationships(product),
      specifications,
    };
  });
}

export type ScopeChange = { reference: string; change: 'NEW' | 'UPDATE' | 'DELETE' };

const pagingKeyPattern = /page|next|cursor|offset|total|limit|link|more/i;
const maxListingItemChars = 64 * 1024;

function recordListingItem(item: unknown, found: Map<string, ScopeChange>): void {
  const entry = object(item);
  const identifiers = object(entry.identifiers ?? {});
  // The scope example names it commercialReference and the change example productReference.
  const reference = identifiers.commercialReference ?? identifiers.productReference;
  if (typeof reference !== 'string' || !reference.trim() || reference.length > 128) return;
  const change = String(entry.delta ?? '').toUpperCase();
  found.set(reference, { reference, change: change === 'NEW' || change === 'DELETE' ? change : 'UPDATE' });
}

/**
 * The identifier list answered by the scope and date-based queries. Neither documents paging, so a response that
 * carries paging fields is refused: reading only its first page would look like products had left the scope.
 */
export function parseListing(payload: unknown): ScopeChange[] {
  const body = object(payload);
  if (Object.keys(body).some(key => pagingKeyPattern.test(key))) throw new SupplierApiError('INVALID_RESPONSE');
  // `products` is not required by the specification.
  const products = body.products ?? [];
  if (!Array.isArray(products)) throw new SupplierApiError('INVALID_RESPONSE');
  const found = new Map<string, ScopeChange>();
  for (const item of products) recordListingItem(item, found);
  if (products.length && !found.size) throw new SupplierApiError('INVALID_RESPONSE');
  return [...found.values()];
}

/**
 * Streams a scope or delta JSON response one `products` element at a time so multi-megabyte delta payloads
 * stay bounded in memory. Enforces the same paging-field refusal and item validation as `parseListing`.
 */
export async function parseListingStream(body: ReadableStream<Uint8Array> | null, limit: number): Promise<ScopeChange[]> {
  if (!body) throw new SupplierApiError('INVALID_RESPONSE');
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const found = new Map<string, ScopeChange>();

  type State =
    | 'START'
    | 'OBJ_KEY_OR_END'
    | 'OBJ_KEY'
    | 'OBJ_COLON'
    | 'OBJ_AFTER_VAL'
    | 'SKIP_VAL'
    | 'PRODUCTS_START'
    | 'PRODUCTS_ELEM_OR_END'
    | 'PRODUCTS_ELEM'
    | 'PRODUCTS_AFTER_ELEM'
    | 'DONE';

  let state: State = 'START';
  let bytes = 0;
  let seenProducts = 0;
  let strBuf = '';
  let strEscape = false;
  let currentKey = '';
  let depth = 0;
  let inString = false;
  let escape = false;
  let elemBuf = '';
  let skipPrimitive = false;
  let nullIdx = 0;
  const nullWord = 'null';

  const isWs = (ch: string) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';

  const finishElement = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(elemBuf) as unknown;
    } catch {
      throw new SupplierApiError('INVALID_RESPONSE');
    }
    elemBuf = '';
    seenProducts++;
    recordListingItem(parsed, found);
  };

  const feed = (chunk: string) => {
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];

      if (state === 'START') {
        if (isWs(ch)) continue;
        if (ch !== '{') throw new SupplierApiError('INVALID_RESPONSE');
        state = 'OBJ_KEY_OR_END';
        continue;
      }

      if (state === 'OBJ_KEY_OR_END') {
        if (isWs(ch)) continue;
        if (ch === '}') { state = 'DONE'; continue; }
        if (ch !== '"') throw new SupplierApiError('INVALID_RESPONSE');
        strBuf = '"';
        strEscape = false;
        state = 'OBJ_KEY';
        continue;
      }

      if (state === 'OBJ_KEY') {
        strBuf += ch;
        if (strBuf.length > 4096) throw new SupplierApiError('INVALID_RESPONSE');
        if (strEscape) { strEscape = false; continue; }
        if (ch === '\\') { strEscape = true; continue; }
        if (ch === '"') {
          try {
            currentKey = JSON.parse(strBuf) as string;
          } catch {
            throw new SupplierApiError('INVALID_RESPONSE');
          }
          if (pagingKeyPattern.test(currentKey)) throw new SupplierApiError('INVALID_RESPONSE');
          state = 'OBJ_COLON';
        }
        continue;
      }

      if (state === 'OBJ_COLON') {
        if (isWs(ch)) continue;
        if (ch !== ':') throw new SupplierApiError('INVALID_RESPONSE');
        if (currentKey === 'products') {
          nullIdx = 0;
          state = 'PRODUCTS_START';
        } else {
          depth = 0;
          inString = false;
          escape = false;
          skipPrimitive = false;
          state = 'SKIP_VAL';
        }
        continue;
      }

      if (state === 'SKIP_VAL') {
        if (depth === 0 && !inString && !skipPrimitive) {
          if (isWs(ch)) continue;
          if (ch === '{' || ch === '[') { depth = 1; continue; }
          if (ch === '"') { inString = true; escape = false; continue; }
          if (ch === ',' || ch === '}') throw new SupplierApiError('INVALID_RESPONSE');
          skipPrimitive = true;
          continue;
        }
        if (inString) {
          if (escape) { escape = false; continue; }
          if (ch === '\\') { escape = true; continue; }
          if (ch === '"') {
            inString = false;
            if (depth === 0) state = 'OBJ_AFTER_VAL';
          }
          continue;
        }
        if (skipPrimitive) {
          if (ch === ',') { state = 'OBJ_KEY_OR_END'; continue; }
          if (ch === '}') { state = 'DONE'; continue; }
          if (isWs(ch)) { state = 'OBJ_AFTER_VAL'; continue; }
          continue;
        }
        if (ch === '"') { inString = true; escape = false; continue; }
        if (ch === '{' || ch === '[') { depth++; continue; }
        if (ch === '}' || ch === ']') {
          depth--;
          if (depth === 0) state = 'OBJ_AFTER_VAL';
        }
        continue;
      }

      if (state === 'OBJ_AFTER_VAL') {
        if (isWs(ch)) continue;
        if (ch === ',') { state = 'OBJ_KEY_OR_END'; continue; }
        if (ch === '}') { state = 'DONE'; continue; }
        throw new SupplierApiError('INVALID_RESPONSE');
      }

      if (state === 'PRODUCTS_START') {
        if (nullIdx === 0 && isWs(ch)) continue;
        if (nullIdx === 0 && ch === '[') { state = 'PRODUCTS_ELEM_OR_END'; continue; }
        if (ch === nullWord[nullIdx]) {
          nullIdx++;
          if (nullIdx === nullWord.length) state = 'OBJ_AFTER_VAL';
          continue;
        }
        throw new SupplierApiError('INVALID_RESPONSE');
      }

      if (state === 'PRODUCTS_ELEM_OR_END') {
        if (isWs(ch)) continue;
        if (ch === ']') { state = 'OBJ_AFTER_VAL'; continue; }
        if (ch !== '{') throw new SupplierApiError('INVALID_RESPONSE');
        elemBuf = '{';
        depth = 1;
        inString = false;
        escape = false;
        state = 'PRODUCTS_ELEM';
        continue;
      }

      if (state === 'PRODUCTS_ELEM') {
        elemBuf += ch;
        if (elemBuf.length > maxListingItemChars) throw new SupplierApiError('INVALID_RESPONSE');
        if (inString) {
          if (escape) { escape = false; continue; }
          if (ch === '\\') { escape = true; continue; }
          if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') { inString = true; escape = false; continue; }
        if (ch === '{' || ch === '[') { depth++; continue; }
        if (ch === '}' || ch === ']') {
          depth--;
          if (depth === 0) {
            finishElement();
            state = 'PRODUCTS_AFTER_ELEM';
          }
        }
        continue;
      }

      if (state === 'PRODUCTS_AFTER_ELEM') {
        if (isWs(ch)) continue;
        if (ch === ',') { state = 'PRODUCTS_ELEM_OR_END'; continue; }
        if (ch === ']') { state = 'OBJ_AFTER_VAL'; continue; }
        throw new SupplierApiError('INVALID_RESPONSE');
      }

      if (state === 'DONE') {
        if (isWs(ch)) continue;
        throw new SupplierApiError('INVALID_RESPONSE');
      }
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new SupplierApiError('INVALID_RESPONSE');
      feed(decoder.decode(value, { stream: true }));
    }
    const tail = decoder.decode();
    if (tail) feed(tail);
    if ((state as State) !== 'DONE') throw new SupplierApiError('INVALID_RESPONSE');
    if (seenProducts > 0 && !found.size) throw new SupplierApiError('INVALID_RESPONSE');
    return [...found.values()];
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
