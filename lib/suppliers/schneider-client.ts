import { Buffer } from 'node:buffer';
import { object, parseCatalogue, parseListingStream, parsePrice, SupplierApiError, validDate } from './schneider-response';
import type { ScopeChange, SupplierApiErrorCode, SupplierPriceQuote, SupplierProductDetail } from './schneider-response';
import type { Limiter } from './schneider-limiter';

const cataloguePath = '/v2/reference-data/product/product-catalog/products';
const pricePath = '/v1/customer-journey/distributor/product-netprice/product-reference';
const allowedOrigins = new Set(['https://api.se.com', 'https://api.qa.se.com']);
const retryableStatus = new Set([408, 429, 500, 502, 503, 504]);
const maxResponseBytes = 2 * 1024 * 1024;
// The scope list names every product in one response: tens of thousands of identifiers.
const maxListingBytes = 64 * 1024 * 1024;
const listingTimeoutMs = 60_000;
const maxRetryDelayMs = 30_000;
const maxServerDateSkewMs = 5 * 60_000;

export interface ListingFreshness {
  cached: boolean;
  serverDate: Date | null;
  ageSeconds: number;
}

type IdType = 'specific' | 'duns';
type Operation = 'token' | 'catalogue' | 'listing' | 'net-price';

export interface SchneiderConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  supplierId: string;
  supplierIdType: IdType;
  buyerId: string;
  buyerIdType: IdType;
  netPriceAccount?: string;
  /** Optional known-valid reference used to distinguish out-of-scope product 401s from buyer-auth failures. */
  probeReference?: string;
  timeoutMs?: number;
  minimumIntervalMs?: number;
  maxRetries?: number;
  maxCatalogueReferences?: number;
}

interface LogEvent {
  operation: Operation;
  attempt: number;
  status?: number;
  code: SupplierApiErrorCode;
}

interface ClientDependencies {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (event: LogEvent) => void;
  /** Every transport attempt, including token requests and retries, so callers can keep a request budget. */
  onRequest?: (operation: Operation) => void;
  /** The pacing and allowance shared by every caller in Q2C. Replaces this client's own interval. */
  limiter?: Limiter;
}

interface CachedToken {
  value: string;
  refreshAt: number;
}

function isIdType(value: string | undefined): value is IdType {
  return value === 'specific' || value === 'duns';
}

export function schneiderConfig(env: Readonly<Record<string, string | undefined>> = process.env): SchneiderConfig {
  const required = (value: string | undefined): string => {
    if (!value?.trim()) throw new SupplierApiError('INVALID_CONFIG');
    return value;
  };
  const supplierIdType = env.SCHNEIDER_SUPPLIER_ID_TYPE;
  const buyerIdType = env.SCHNEIDER_CUSTOMER_ID_TYPE;
  if (!isIdType(supplierIdType) || !isIdType(buyerIdType)) throw new SupplierApiError('INVALID_CONFIG');
  return {
    baseUrl: required(env.SCHNEIDER_API_BASE_URL),
    clientId: required(env.SCHNEIDER_CLIENT_ID),
    clientSecret: required(env.SCHNEIDER_CLIENT_SECRET),
    supplierId: required(env.SCHNEIDER_SUPPLIER_ID),
    supplierIdType,
    buyerId: required(env.SCHNEIDER_CUSTOMER_ID),
    buyerIdType,
    netPriceAccount: env.SCHNEIDER_NETPRICE_SAP_ACCOUNT?.trim() || undefined,
    probeReference: env.SCHNEIDER_PROBE_REFERENCE?.trim() || undefined,
  };
}

function integerSetting(value: number | undefined, fallback: number, min: number, max: number): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < min || result > max) throw new SupplierApiError('INVALID_CONFIG');
  return result;
}

function isReference(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && value.trim().length > 0 && !/[\u0000-\u001f\u007f]/u.test(value);
}

function retryAfterMs(value: string | null, now: number): number {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

async function readJson(response: Response, limit = maxResponseBytes): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new SupplierApiError('INVALID_RESPONSE');
  let bytes = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const chunks: string[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new SupplierApiError('INVALID_RESPONSE');
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return JSON.parse(chunks.join('')) as unknown;
  } finally {
    reader.releaseLock();
  }
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new SupplierApiError('CANCELLED'));
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    void promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

class RetryableHttpError extends SupplierApiError {
  constructor(status: number, readonly retryAfter: number) {
    super('HTTP_ERROR', status);
  }
}

export class SchneiderClient {
  readonly #config: SchneiderConfig;
  readonly #origin: string;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #log?: (event: LogEvent) => void;
  readonly #onRequest?: (operation: Operation) => void;
  readonly #limiter?: Limiter;
  readonly #timeoutMs: number;
  readonly #minimumIntervalMs: number;
  readonly #maxRetries: number;
  readonly #maxCatalogueReferences: number;

  #token?: CachedToken;
  #renewal?: Promise<CachedToken>;
  #startQueue = Promise.resolve();
  #nextStart = 0;
  #knownValidReference?: string;
  #lastListingFreshness: ListingFreshness | null = null;

  constructor(config: SchneiderConfig, deps: ClientDependencies = {}) {
    let url: URL;
    try {
      url = new URL(config.baseUrl);
    } catch {
      throw new SupplierApiError('INVALID_CONFIG');
    }
    const netPriceAccount = config.netPriceAccount?.trim() || undefined;
    const probeReference = config.probeReference?.trim() || undefined;
    if (!allowedOrigins.has(url.origin) || url.pathname !== '/' || url.search || url.hash || url.username || url.password
        || ![config.clientId, config.clientSecret, config.supplierId, config.buyerId].every(value => value?.trim())
        || config.clientId.includes(':') || !isIdType(config.supplierIdType) || !isIdType(config.buyerIdType)
        || (netPriceAccount !== undefined && (!isReference(netPriceAccount) || netPriceAccount === config.buyerId))
        || (probeReference !== undefined && !isReference(probeReference))) {
      throw new SupplierApiError('INVALID_CONFIG');
    }
    this.#config = { ...config, netPriceAccount, probeReference };
    this.#knownValidReference = probeReference;
    this.#origin = url.origin;
    this.#fetch = deps.fetch ?? fetch;
    this.#now = deps.now ?? Date.now;
    this.#sleep = deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
    this.#log = deps.log;
    this.#onRequest = deps.onRequest;
    this.#limiter = deps.limiter;
    this.#timeoutMs = integerSetting(config.timeoutMs, 12_000, 1, 60_000);
    this.#minimumIntervalMs = integerSetting(deps.limiter ? 0 : config.minimumIntervalMs, 250, 0, 30_000);
    this.#maxRetries = integerSetting(config.maxRetries, 2, 0, 4);
    this.#maxCatalogueReferences = integerSetting(config.maxCatalogueReferences, 10, 1, 100);
  }

  /** Requests a new access token and nothing else. */
  async testConnection(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new SupplierApiError('CANCELLED');
    this.#token = undefined;
    await abortable(this.#getToken(), signal);
  }

  /** Freshness metadata from the most recent scope or delta listing response. */
  lastListingFreshness(): ListingFreshness | null {
    return this.#lastListingFreshness;
  }

  async getProducts(references: readonly string[], signal?: AbortSignal): Promise<SupplierProductDetail[]> {
    const unique = [...new Set(references)];
    if (!unique.length || unique.length > this.#maxCatalogueReferences || unique.some(reference => !isReference(reference))) {
      throw new SupplierApiError('INVALID_REQUEST');
    }
    const url = this.#catalogueUrl({ 'etim-version': 'ETIM-9.0', 'data-filtering': 'all' });
    for (const reference of unique) url.searchParams.append('product-reference', reference);
    try {
      const products = parseCatalogue(await this.#get('catalogue', url, signal), unique);
      if (products.length) this.#knownValidReference ??= products[0].manufacturerPartNumber;
      return products;
    } catch (error) {
      // Schneider returns the exact same 401 ("Unauthorized access for the Supplier and Buyer.") when all
      // requested references are unknown or out of scope. Verify with one bounded known-valid reference probe.
      const probe = this.#knownValidReference;
      if (error instanceof SupplierApiError && error.code === 'BUYER_UNAUTHORIZED' && probe && !unique.includes(probe)) {
        const probeUrl = this.#catalogueUrl({ 'etim-version': 'ETIM-9.0', 'data-filtering': 'all', 'product-reference': probe });
        const probeProducts = parseCatalogue(await this.#get('catalogue', probeUrl, signal), [probe]);
        if (probeProducts.some(item => item.manufacturerPartNumber === probe)) return [];
        // HTTP 200 proved buyer authentication succeeded, but the probe reference was omitted; do not misclassify as 401.
        throw new SupplierApiError('INVALID_RESPONSE');
      }
      throw error;
    }
  }

  #catalogueUrl(query: Record<string, string> = {}): URL {
    const url = new URL(cataloguePath, this.#origin);
    url.search = new URLSearchParams({
      supplierid: this.#config.supplierId,
      'supplierid-type': this.#config.supplierIdType,
      customerid: this.#config.buyerId,
      'customerid-type': this.#config.buyerIdType,
      ...query,
    }).toString();
    return url;
  }

  /** Every reference in the buyer's scope. A bulk request, streamed with bounded memory. */
  async getScope(signal?: AbortSignal): Promise<string[]> {
    this.#lastListingFreshness = null;
    const listed = (await this.#get('listing', this.#catalogueUrl(), signal)) as ScopeChange[];
    if (!listed.length) throw new SupplierApiError('INVALID_RESPONSE');
    return listed.map(item => item.reference);
  }

  /** Changes since a date (YYYY-MM-DD). A date query ignores product references, so none are ever sent with it. */
  async getChanges(since: string, signal?: AbortSignal): Promise<ScopeChange[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !validDate(since)) throw new SupplierApiError('INVALID_REQUEST');
    this.#lastListingFreshness = null;
    return (await this.#get('listing', this.#catalogueUrl({ 'date-of-reference': since, 'change-type': 'all' }), signal)) as ScopeChange[];
  }

  async getNetPrice(
    reference: string,
    quantity: number,
    options: { currency?: string; priceDate?: string; signal?: AbortSignal } = {},
  ): Promise<SupplierPriceQuote> {
    if (!isReference(reference) || !Number.isSafeInteger(quantity) || quantity <= 0
        || (options.currency !== undefined && !/^[A-Z]{3}$/.test(options.currency))
        || (options.priceDate !== undefined && !validDate(options.priceDate))) {
      throw new SupplierApiError('INVALID_REQUEST');
    }
    const url = new URL(pricePath, this.#origin);
    url.search = new URLSearchParams({ 'catalog-number': reference, quantity: String(quantity) }).toString();
    if (options.currency) url.searchParams.set('currency-code', options.currency);
    if (options.priceDate) url.searchParams.set('price-date', options.priceDate);
    if (this.#config.netPriceAccount) url.searchParams.set('customer-id', this.#config.netPriceAccount);
    return parsePrice(await this.#get('net-price', url, options.signal), reference, quantity, options, new Date(this.#now()));
  }

  async #get(operation: Exclude<Operation, 'token'>, url: URL, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted) throw new SupplierApiError('CANCELLED');
    const get = (token: CachedToken) => this.#request(operation, url, {
      method: 'GET', signal,
      headers: {
        Authorization: `Bearer ${token.value}`,
        Accept: 'application/json',
        // Catalog V2 returns `Cache-Control: public, max-age=604800`; request revalidation on listing/delta calls.
        ...(operation === 'listing' ? { 'Cache-Control': 'no-cache' } : {}),
      },
    });
    const token = await abortable(this.#getToken(), signal);
    try {
      return await get(token);
    } catch (error) {
      if (!(error instanceof SupplierApiError) || error.status !== 401 || error.code === 'BUYER_UNAUTHORIZED') throw error;
      if (this.#token === token) this.#token = undefined;
      return get(await abortable(this.#getToken(), signal));
    }
  }

  async #getToken(): Promise<CachedToken> {
    if (this.#token && this.#token.refreshAt > this.#now()) return this.#token;
    if (this.#renewal) return this.#renewal;

    this.#renewal = this.#request('token', new URL('/token', this.#origin), {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${this.#config.clientId}:${this.#config.clientSecret}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
    }).then(payload => {
      const body = object(payload);
      if (typeof body.access_token !== 'string' || !/^[A-Za-z0-9_.~+/-]+=*$/.test(body.access_token)
          || (body.token_type !== undefined && (typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer'))
          || !['number', 'string'].includes(typeof body.expires_in)) throw new SupplierApiError('INVALID_RESPONSE');
      const expiresIn = Number(body.expires_in);
      if (!Number.isSafeInteger(expiresIn) || expiresIn <= 0 || expiresIn > 86_400) throw new SupplierApiError('INVALID_RESPONSE');
      const ttl = expiresIn * 1000;
      this.#token = { value: body.access_token, refreshAt: this.#now() + ttl - Math.min(30_000, ttl / 10) };
      return this.#token;
    }).finally(() => { this.#renewal = undefined; });
    return this.#renewal;
  }

  #waitForStart(): Promise<void> {
    const turn = this.#startQueue.then(async () => {
      const wait = this.#nextStart - this.#now();
      if (wait > 0) await this.#sleep(wait);
      this.#nextStart = this.#now() + this.#minimumIntervalMs;
    });
    this.#startQueue = turn.catch(() => undefined);
    return turn;
  }

  async #request(operation: Operation, url: URL, init: RequestInit): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      if (init.signal?.aborted) throw new SupplierApiError('CANCELLED');
      await abortable(this.#waitForStart(), init.signal);
      // Outside the try: a spent allowance is final, not a failed attempt to retry.
      if (this.#limiter) await abortable(this.#limiter.acquire(operation, init.signal ?? undefined), init.signal);
      try {
        this.#onRequest?.(operation);
        return await this.#send(operation, url, init);
      } catch (error) {
        if (!(error instanceof SupplierApiError)) throw error;
        try {
          this.#log?.({ operation, attempt, status: error.status, code: error.code });
        } catch {
          // A diagnostic sink cannot change an API result or expose its own error.
        }
        const retryable = error instanceof RetryableHttpError || error.code === 'TIMEOUT' || error.code === 'NETWORK_ERROR';
        const asked = error instanceof RetryableHttpError && error.retryAfter > 0 ? error.retryAfter : undefined;
        const giveUp = () => new SupplierApiError(error.code, error.status, undefined, asked);
        if (error.status === 429) this.#limiter?.penalise(operation, asked ?? 1000);
        if (attempt > this.#maxRetries || !retryable) throw giveUp();
        const backoff = 250 * 2 ** (attempt - 1);
        const delay = error instanceof RetryableHttpError ? Math.max(backoff, error.retryAfter) : backoff;
        if (delay > maxRetryDelayMs) throw giveUp();
        await abortable(this.#sleep(delay), init.signal);
      }
    }
  }

  async #send(operation: Operation, url: URL, init: RequestInit): Promise<unknown> {
    const controller = new AbortController();
    const signal = init.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new SupplierApiError('TIMEOUT'));
        controller.abort();
      }, operation === 'listing' ? Math.max(this.#timeoutMs, listingTimeoutMs) : this.#timeoutMs);
    });
    const exchange = async () => {
      const response = await this.#fetch(url, { ...init, signal, cache: 'no-store', redirect: 'error' });
      if (retryableStatus.has(response.status)) {
        throw new RetryableHttpError(response.status, retryAfterMs(response.headers.get('Retry-After'), this.#now()));
      }
      if (!response.ok) {
        if ((operation === 'catalogue' || operation === 'listing') && response.status === 401) {
          const body = await readJson(response).catch(() => null);
          if (JSON.stringify(body)?.includes('Unauthorized access for the Supplier and Buyer')) {
            throw new SupplierApiError('BUYER_UNAUTHORIZED', 401);
          }
        }
        if (operation === 'net-price' && response.status === 400) {
          const body = await readJson(response).catch(() => null);
          if (body && typeof body === 'object' && (body as { code?: unknown }).code === 'Invalid_CustomerId') {
            throw new SupplierApiError('INVALID_CONFIG', 400);
          }
        }
        throw new SupplierApiError('HTTP_ERROR', response.status);
      }
      if (operation === 'listing') {
        const rawAge = response.headers.get('Age');
        const ageSeconds = rawAge && /^\d+$/.test(rawAge.trim()) ? Number(rawAge.trim()) : 0;
        const rawDate = response.headers.get('Date');
        const parsedDate = rawDate ? Date.parse(rawDate) : Number.NaN;
        const serverDate = Number.isFinite(parsedDate) ? new Date(parsedDate) : null;
        const cached = ageSeconds > 0 || (serverDate !== null && this.#now() - serverDate.getTime() > maxServerDateSkewMs);
        this.#lastListingFreshness = { cached, serverDate, ageSeconds };
        try {
          return await parseListingStream(response.body, maxListingBytes);
        } catch (error) {
          if (error instanceof SupplierApiError) throw error;
          throw new SupplierApiError('INVALID_RESPONSE', response.status);
        }
      }
      try {
        return await readJson(response, maxResponseBytes);
      } catch {
        throw new SupplierApiError('INVALID_RESPONSE', response.status);
      }
    };
    try {
      return await abortable(Promise.race([exchange(), timeout]), init.signal);
    } catch (error) {
      if (error instanceof SupplierApiError) throw error;
      throw new SupplierApiError('NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }
}
