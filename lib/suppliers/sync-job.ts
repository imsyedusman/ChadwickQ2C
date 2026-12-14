import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient, type SupplierSyncJob } from '@prisma/client';
import { schneiderManufacturer } from '../catalogue-brands';
import { automaticPriceApplyEnabled, priceRetentionEnabled } from './pricing-env';
import { autoApplyPrices, checkPrices } from './pricing-store';
import { makePreview } from './reconciliation';
import { readPreviewSnapshot } from './reconciliation-store';
import { reconcileReviews, settledElsewhere } from './review-reconcile';
import { bulkAllowance, bulkRequests, createLimiter, requestsToday, type Limiter } from './schneider-limiter';
import type { ListingFreshness } from './schneider-client';
import { SupplierApiError, type ScopeChange, type SupplierPriceQuote, type SupplierProductDetail } from './schneider-response';
import { ensureSupplier } from './shared-records';
import { classifyPreview, discoveries, type Review } from './sync-classify';
import { applySync, discardTicket, issueTicket, previewMetadata, retentionEnabled, rollbackSync } from './sync-store';

/*
 * One manually started synchronisation. A full run lists Schneider's whole scope and refreshes every Schneider product
 * in the catalogue; an incremental run asks what changed since the last completed one. The work list and progress live
 * in the database, so a run can be watched from any page and resumed after a restart. Nothing here is scheduled.
 */

const supplierKey = 'schneider-electric';
const leaseMs = 60_000;
const maxConsecutiveFailures = 5;
const maxBackoffMs = 300_000;
// Q2C's own plausibility check. No paging is documented, so a list that silently lost its tail must not read as removals.
const missingShare = 0.2;
const missingFloor = 10;

export const bulkSyncApproved = () => process.env.SCHNEIDER_BULK_SYNC_APPROVED === 'true';
export const autoMetadataApproved = () => process.env.SCHNEIDER_METADATA_AUTO_APPLY_APPROVED === 'true';

export class SyncError extends Error {
  constructor(readonly code: 'BULK_NOT_APPROVED' | 'SYNC_ALREADY_RUNNING' | 'SYNC_STOPPING' | 'INVALID_STATE' | 'INVALID_SETTINGS') { super(code); }
}

/* ---------- Settings ---------- */

/** Local defaults and bounds. None of these is a Schneider quota. */
export const settingLimits = {
  batchSize: { min: 1, max: 10, default: 5 },
  concurrency: { min: 1, max: 4, default: 1 },
  intervalMs: { min: 0, max: 30_000, default: 250 },
  priceIntervalMs: { min: 0, max: 30_000, default: 250 },
  requestBudget: { min: 50, max: 200_000, default: 40_000 },
} as const;
export type SyncSettings = Record<keyof typeof settingLimits, number>;

export async function readSyncSettings(db: PrismaClient): Promise<SyncSettings> {
  const stored = await db.supplierSyncSettings.findFirst({ where: { supplier: { key: supplierKey } } });
  return Object.fromEntries(Object.entries(settingLimits).map(([key, limit]) => [key, stored?.[key as keyof SyncSettings] ?? limit.default])) as SyncSettings;
}

export async function saveSyncSettings(db: PrismaClient, input: SyncSettings): Promise<SyncSettings> {
  const data = {} as SyncSettings;
  for (const [key, { min, max }] of Object.entries(settingLimits)) {
    const value = input?.[key as keyof SyncSettings];
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new SyncError('INVALID_SETTINGS');
    data[key as keyof SyncSettings] = value;
  }
  const supplier = await ensureSupplier(db);
  await db.supplierSyncSettings.upsert({ where: { supplierId: supplier.id }, create: { supplierId: supplier.id, ...data }, update: data });
  return data;
}

/* ---------- Eligible references ---------- */

/** Schneider products with a reference. Composite assemblies are Chadwick's own and are never synchronised. */
const eligible = Prisma.sql`c."brand" IN (${Prisma.join([...schneiderManufacturer.verifiedNames])}) AND c."partNumber" IS NOT NULL
  AND btrim(c."partNumber") <> '' AND (c."components" IS NULL OR c."components"::text IN ('null', '[]'))`;

/** The last completed run that an incremental one can start from. */
const lastCheckpoint = (db: PrismaClient) => db.supplierSyncJob.findFirst({
  where: { supplier: { key: supplierKey }, status: 'COMPLETED', checkpointAt: { not: null } }, orderBy: { checkpointAt: 'desc' },
});

/* ---------- Control ---------- */

/** A running job whose worker has stopped renewing it, or never took it up. */
const hasLapsed = (expiresAt: Date | null) => expiresAt === null || expiresAt.getTime() < Date.now();

const isActiveConflict = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

export async function startSync(db: PrismaClient, actor: string, { full }: { full: boolean }): Promise<SupplierSyncJob> {
  if (!bulkSyncApproved()) throw new SyncError('BULK_NOT_APPROVED');
  const supplier = await ensureSupplier(db);
  const complete = full || !(await lastCheckpoint(db));
  await reconcileReviews(db);
  try {
    return await db.supplierSyncJob.create({ data: {
      supplierId: supplier.id, actorId: actor, full: complete,
      // Without an owner, this is the time a worker has to claim the job before it counts as interrupted.
      leaseExpiresAt: claimBy(),
    } });
  } catch (error) {
    if (isActiveConflict(error)) throw new SyncError('SYNC_ALREADY_RUNNING');
    throw error;
  }
}

/** Requests in flight for jobs run by this process, so pause and cancel take effect at once. */
const running = new Map<string, AbortController>();
const claimBy = () => new Date(Date.now() + leaseMs);

export async function controlSync(db: PrismaClient, actor: string, jobId: string, action: 'pause' | 'resume' | 'cancel') {
  const job = await db.supplierSyncJob.findUnique({ where: { id: jobId } });
  if (!job) throw new SyncError('INVALID_STATE');
  const live = job.leaseOwner !== null && job.leaseExpiresAt !== null && job.leaseExpiresAt.getTime() > Date.now();

  if (action === 'resume') {
    const interrupted = job.status === 'RUNNING' && hasLapsed(job.leaseExpiresAt);
    if (job.status !== 'PAUSED' && job.status !== 'FAILED' && !interrupted) throw new SyncError('INVALID_STATE');
    // The previous worker is still finishing its batch.
    if (live) throw new SyncError('SYNC_STOPPING');
    try {
      return await db.supplierSyncJob.update({ where: { id: jobId },
        data: { status: 'RUNNING', reasonCode: null, waitUntil: null, finishedAt: null, leaseOwner: null, leaseExpiresAt: claimBy(), actorId: actor } });
    } catch (error) {
      if (isActiveConflict(error)) throw new SyncError('SYNC_ALREADY_RUNNING');
      throw error;
    }
  }

  const from = action === 'pause' ? ['RUNNING' as const] : ['RUNNING' as const, 'PAUSED' as const, 'FAILED' as const];
  const changed = await db.supplierSyncJob.updateMany({
    where: { id: jobId, status: { in: from } },
    data: action === 'pause' ? { status: 'PAUSED', reasonCode: 'BY_ADMINISTRATOR', waitUntil: null }
      : { status: 'CANCELLED', reasonCode: null, waitUntil: null, finishedAt: new Date() },
  });
  if (!changed.count) throw new SyncError('INVALID_STATE');
  // A pause lets the current batch finish and be recorded. A cancel also stops its requests.
  if (action === 'cancel') running.get(jobId)?.abort();
  return db.supplierSyncJob.findUniqueOrThrow({ where: { id: jobId } });
}

/* ---------- Worker ---------- */

export interface SyncClient {
  getScope(signal?: AbortSignal): Promise<string[]>;
  getChanges(since: string, signal?: AbortSignal): Promise<ScopeChange[]>;
  getProducts(references: readonly string[], signal?: AbortSignal): Promise<SupplierProductDetail[]>;
  getNetPrice(reference: string, quantity: number, options?: { signal?: AbortSignal }): Promise<SupplierPriceQuote>;
  lastListingFreshness?(): ListingFreshness | null;
}
export interface SyncDependencies {
  db: PrismaClient;
  /** `limiter` is for a client built here; the server's shared client already carries its own. */
  createClient(settings: SyncSettings, limiter: Limiter): SyncClient;
  sleep?: (ms: number) => Promise<void>;
}

/** Ends the worker. A status means the job is to be left in it; without one, something else already decided. */
class Stop extends Error {
  constructor(readonly status?: 'PAUSED' | 'FAILED', readonly reason?: string) { super(reason ?? 'stopped'); }
}

type Row = { id: string; partNumber: string };
const chunk = <T>(values: readonly T[], size: number) => Array.from({ length: Math.ceil(values.length / size) }, (_, i) => values.slice(i * size, i * size + size));
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

/** Runs one job until it completes or stops. Safe to call twice: only one caller can hold the lease. */
export async function runSync(deps: SyncDependencies, jobId: string): Promise<void> {
  const { db } = deps;
  const owner = randomUUID();
  const lease = () => new Date(Date.now() + leaseMs);
  const claimed = await db.supplierSyncJob.updateMany({
    where: { id: jobId, status: 'RUNNING', OR: [{ leaseOwner: null }, { leaseExpiresAt: { lt: new Date() } }] },
    data: { leaseOwner: owner, leaseExpiresAt: lease() },
  });
  if (!claimed.count) return;
  const abort = new AbortController();
  running.set(jobId, abort);
  const heartbeat = setInterval(() => {
    void db.supplierSyncJob.updateMany({ where: { id: jobId, leaseOwner: owner }, data: { leaseExpiresAt: lease() } }).catch(() => {});
  }, leaseMs / 4);
  heartbeat.unref?.();

  try {
    const counter = { requests: 0 };
    await bulkRequests(counter, () => work(deps, jobId, owner, abort.signal, counter));
  } catch (error) {
    let stop = error instanceof Stop ? error : undefined;
    if (!stop && !abort.signal.aborted) {
      console.error('Schneider synchronisation failed', (error as Error)?.name, (error as { code?: string })?.code ?? '');
      stop = new Stop('FAILED', 'SYNC_FAILED');
    }
    if (stop?.status) {
      await db.supplierSyncJob.updateMany({ where: { id: jobId, leaseOwner: owner, status: 'RUNNING' },
        data: { status: stop.status, reasonCode: stop.reason ?? null, waitUntil: null } });
    }
  } finally {
    clearInterval(heartbeat);
    running.delete(jobId);
    await db.supplierSyncJob.updateMany({ where: { id: jobId, leaseOwner: owner }, data: { leaseOwner: null, leaseExpiresAt: null } });
  }
}

async function work(deps: SyncDependencies, jobId: string, owner: string, signal: AbortSignal, counter: { requests: number }) {
  const { db } = deps;
  const sleep = deps.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const settings = await readSyncSettings(db);
  const storeMetadata = retentionEnabled();
  const storePrices = priceRetentionEnabled();
  let recorded = 0;
  let consecutive = 0;
  const client = deps.createClient(settings, createLimiter({ db, sleep: deps.sleep }));

  const current = async () => {
    const job = await db.supplierSyncJob.findUniqueOrThrow({ where: { id: jobId } });
    if (job.status !== 'RUNNING' || job.leaseOwner !== owner) throw new Stop();
    return job;
  };

  /** Waits out throttling and transient faults. Access problems stop the job at once. */
  async function handle(error: unknown): Promise<'retry' | 'skip'> {
    if (!(error instanceof SupplierApiError)) throw error;
    if (error.code === 'CANCELLED') throw new Stop();
    if (error.code === 'BUDGET_EXHAUSTED') throw new Stop('PAUSED', 'BUDGET');
    if (error.code === 'INVALID_CONFIG' || error.code === 'BUYER_UNAUTHORIZED' || error.status === 401 || error.status === 403) {
      throw new Stop('FAILED', error.code === 'HTTP_ERROR' ? 'ACCESS_DENIED' : error.code);
    }
    const throttled = error.status === 429;
    const transient = error.code === 'TIMEOUT' || error.code === 'NETWORK_ERROR' || (error.status ?? 0) >= 500 || error.status === 408;
    if (!throttled && !transient) return 'skip';
    if (++consecutive > maxConsecutiveFailures) throw new Stop('PAUSED', throttled ? 'RATE_LIMITED' : 'TRANSIENT_FAILURES');
    let remaining = error.retryAfterMs ?? Math.min(5000 * 2 ** (consecutive - 1), maxBackoffMs);
    await db.supplierSyncJob.updateMany({ where: { id: jobId, leaseOwner: owner },
      data: { waitUntil: new Date(Date.now() + remaining), reasonCode: throttled ? 'RATE_LIMITED' : 'RETRYING' } });
    while (remaining > 0) {
      const slice = Math.min(remaining, 10_000);
      await sleep(slice);
      remaining -= slice;
      await current();
    }
    await db.supplierSyncJob.updateMany({ where: { id: jobId, leaseOwner: owner }, data: { waitUntil: null, reasonCode: null } });
    return 'retry';
  }

  /** Null means the request cannot succeed by waiting. */
  async function attempt<T>(request: () => Promise<T>): Promise<T | null> {
    for (;;) {
      try {
        const result = await request();
        consecutive = 0;
        return result;
      } catch (error) {
        if (await handle(error) === 'skip') return null;
      }
    }
  }

  async function prices(actor: string, references: string[]) {
    let pending = references;
    const reviews: Review[] = [], settled: string[] = [], failed = new Set<string>(), unavailable = new Set<string>();
    while (pending.length) {
      let thrown: unknown;
      const watched = { getNetPrice: (reference: string, quantity: number, options?: { signal?: AbortSignal }) =>
        client.getNetPrice(reference, quantity, options).catch(error => { thrown = error; throw error; }) };
      const results = await checkPrices(db, watched, { actor, references: pending, signal });
      const unfinished: string[] = [];
      for (const result of results) {
        if (result.status === 'checked') {
          settled.push(result.reference);
          consecutive = 0;
          if (result.action === 'NEEDS_APPROVAL' && result.comparison?.direction !== 'same') {
            reviews.push({ kind: 'PRICE', reference: result.reference, detail: 'The supplier price differs from the approved cost and needs approval.' });
          }
        } else if (result.status === 'failed' && result.code === 'PRICE_UNAVAILABLE') {
          // Discontinued/blocked SKUs return HTTP 200 with netPrice: 0; treat as unavailable without retrying.
          unavailable.add(result.reference);
          consecutive = 0;
        } else if (result.status === 'unstarted' || (result.status === 'failed' && result.code !== 'STORE_FAILED' && result.code !== 'IDENTITY_CONFLICT'
          && thrown instanceof SupplierApiError && thrown.code !== 'INVALID_RESPONSE' && thrown.code !== 'PRICE_UNAVAILABLE')) unfinished.push(result.reference);
        else failed.add(result.reference);
      }
      if (!unfinished.length) break;
      if (signal.aborted) throw new Stop();
      pending = await handle(thrown) === 'retry' ? unfinished : [];
      if (!pending.length) unfinished.forEach(reference => failed.add(reference));
    }
    return { reviews, settled, failed, unavailable };
  }

  /** Opens new exceptions, keeps dismissed ones closed while nothing about them changed, and closes settled ones. */
  async function record(supplierId: string, reviews: Review[], checked: string[], kinds: Review['kind'][]) {
    let opened = 0;
    for (const item of reviews) {
      const where = { supplierId_kind_reference: { supplierId, kind: item.kind, reference: item.reference } };
      const digest = sha(item.detail);
      const existing = storeMetadata ? await db.supplierSyncReview.findUnique({ where }) : null;
      // A decision stands while Schneider's evidence is unchanged; an item the sync itself cleared can come back.
      const decided = existing?.digest === digest && (existing.status === 'DISMISSED' || existing.actorId === settledElsewhere);
      if (existing && (existing.status === 'OPEN' || decided)) {
        if (existing.digest !== digest) await db.supplierSyncReview.update({ where, data: { digest, detail: item.detail, jobId } });
        continue;
      }
      opened++;
      if (!storeMetadata) continue;
      const data = { digest, detail: item.detail, jobId, status: 'OPEN' as const, actorId: null };
      await db.supplierSyncReview.upsert({ where, create: { supplierId, kind: item.kind, reference: item.reference, ...data }, update: data });
    }
    for (const kind of storeMetadata ? kinds : []) {
      const open = reviews.filter(item => item.kind === kind).map(item => item.reference);
      await db.supplierSyncReview.updateMany({ where: { supplierId, kind, status: 'OPEN', reference: { in: checked.filter(ref => !open.includes(ref)) } },
        data: { status: 'RESOLVED' } });
    }
    return opened;
  }

  /** Raises new-product and removed-product items in bulk; decisions already made on them stand. */
  async function raise(supplierId: string, kind: 'NEW_PRODUCT' | 'REMOVED', references: string[], detail: string) {
    for (const batch of chunk(references, 5000)) {
      await db.supplierSyncReview.createMany({ skipDuplicates: true,
        data: batch.map(reference => ({ supplierId, kind, reference, detail, digest: sha(detail), jobId })) });
      await db.supplierSyncReview.updateMany({ where: { supplierId, kind, reference: { in: batch }, status: 'RESOLVED', actorId: null },
        data: { status: 'OPEN', jobId } });
    }
  }
  const settle = async (supplierId: string, kind: 'NEW_PRODUCT' | 'REMOVED', references: string[]) => {
    for (const batch of chunk(references, 5000)) {
      await db.supplierSyncReview.updateMany({ where: { supplierId, kind, status: 'OPEN', reference: { in: batch } }, data: { status: 'RESOLVED' } });
    }
  };

  /** Asks Schneider what exists or what changed, and writes the work list. Repeated if the run stops before it commits. */
  async function list(job: SupplierSyncJob) {
    const since = job.full ? null : await lastCheckpoint(db);
    let scope: string[] | null = null;
    let changes: ScopeChange[] = [];
    if (since) {
      // The specification gives a date with no timezone or boundary rule, so the window overlaps by a day.
      const from = new Date(since.checkpointAt!.getTime() - 86_400_000).toISOString().slice(0, 10);
      const answered = await attempt(() => client.getChanges(from, signal));
      if (!answered) throw new Stop('FAILED', 'CHANGES_UNAVAILABLE');
      changes = answered;
    } else scope = await attempt(() => client.getScope(signal));
    await current();

    const catalogue = await db.catalogItem.findMany({ where: { brand: { in: [...schneiderManufacturer.verifiedNames] }, partNumber: { not: null } },
      select: { partNumber: true } });
    const held = new Set(catalogue.map(row => row.partNumber!));
    const rows = await db.$queryRaw<(Row & { createdAt: Date; updatedAt: Date })[]>`
      SELECT c."id", c."partNumber", c."createdAt", c."updatedAt" FROM "CatalogItem" c WHERE ${eligible}`;

    let inScope = scope ? new Set(scope) : null;
    const missing = inScope ? rows.filter(row => !inScope!.has(row.partNumber)).length : 0;
    const incomplete = missing >= missingFloor && missing > rows.length * missingShare;
    if (incomplete) inScope = null;
    // Catalog V2 returns `Cache-Control: public, max-age=604800`; if a stale cached listing was served,
    // do not advance the incremental checkpoint so updates between the cached timestamp and now are not missed.
    const staleCache = client.lastListingFreshness?.()?.cached === true;
    const listIssue = staleCache ? 'STALE_CACHE' : since || inScope ? null : incomplete ? 'INCOMPLETE' : 'UNREADABLE';
    // Build deleted, changed and discovered sets in a single pass to keep listing memory bounded.
    const deleted = new Set<string>();
    const changed = new Set<string>();
    const discoveredSet = new Set<string>();
    if (inScope) {
      for (const reference of inScope) {
        if (!held.has(reference)) discoveredSet.add(reference);
      }
    } else {
      for (const item of changes) {
        if (item.change === 'DELETE') deleted.add(item.reference);
        else {
          changed.add(item.reference);
          if (item.change === 'NEW' && !held.has(item.reference)) discoveredSet.add(item.reference);
        }
      }
    }
    const gone = rows.filter(row => inScope ? !inScope.has(row.partNumber) : deleted.has(row.partNumber));
    const goneIds = new Set(gone.map(row => row.id));
    const discovered = [...discoveredSet];

    let chosen = rows.filter(row => !goneIds.has(row.id));
    if (since) {
      const failures = new Set((await db.supplierSyncItem.findMany({
        where: { failed: true, job: { supplierId: job.supplierId, createdAt: { gte: since.createdAt } } }, select: { catalogueId: true },
      })).map(item => item.catalogueId));
      // What Schneider changed, what failed last time, and what was added or edited here since.
      chosen = chosen.filter(row => changed.has(row.partNumber) || failures.has(row.id)
        || row.createdAt > since.createdAt || row.updatedAt > (since.finishedAt ?? since.createdAt));
    }

    if (storeMetadata) {
      const removed = [...new Set(gone.map(row => row.partNumber))];
      await raise(job.supplierId, 'NEW_PRODUCT', discovered, inScope ? 'In Schneider’s product list and not in the catalogue' : 'Added to Schneider’s product list');
      await raise(job.supplierId, 'REMOVED', removed, inScope
        ? 'Not in Schneider’s current product list'
        : 'Schneider delta reported DELETE (removed from buyer scope; not confirmed globally discontinued)');
      await settle(job.supplierId, 'NEW_PRODUCT', [...deleted]);
      await settle(job.supplierId, 'REMOVED', inScope ? rows.filter(row => inScope.has(row.partNumber)).map(row => row.partNumber) : [...changed]);
    }
    await db.$transaction(async tx => {
      await tx.supplierSyncItem.deleteMany({ where: { jobId } });
      for (const batch of chunk(chosen, 5000)) await tx.supplierSyncItem.createMany({ data: batch.map(row => ({ jobId, catalogueId: row.id })) });
      const saved = await tx.supplierSyncJob.updateMany({ where: { id: jobId, leaseOwner: owner, status: { not: 'CANCELLED' } }, data: {
        phase: 'PRODUCTS', total: chosen.length, skipped: rows.length - chosen.length - gone.length, discovered: discovered.length,
        removed: gone.length, listed: listIssue === null, listIssue, requestsUsed: { increment: counter.requests - recorded },
      } });
      if (!saved.count) throw new Stop();
    }, { timeout: 60_000 });
    recorded = counter.requests;
  }

  const first = await current();
  if (first.phase === 'LISTING') await list(first);

  for (;;) {
    const job = await current();
    const rows = await db.$queryRaw<Row[]>`
      SELECT c."id", c."partNumber" FROM "SupplierSyncItem" i JOIN "CatalogItem" c ON c."id" = i."catalogueId"
      WHERE i."jobId" = ${jobId} AND c."partNumber" IS NOT NULL AND i."catalogueId" > ${job.cursor ?? ''}
      ORDER BY i."catalogueId" LIMIT ${settings.batchSize * settings.concurrency}`;
    if (!rows.length) break;

    const batches = chunk(rows, settings.batchSize).map(batch => ({ rows: batch, references: [...new Set(batch.map(row => row.partNumber))] }));
    const cost = batches.length + (storePrices ? rows.length : 0);
    if (await requestsToday(db) + cost > bulkAllowance(settings.requestBudget)) throw new Stop('PAUSED', 'BUDGET');

    const fetched = await Promise.all(batches.map(batch => attempt(() => client.getProducts(batch.references, signal))));
    // Nothing is written once another worker may have taken the job over.
    const owned = await db.supplierSyncJob.findUniqueOrThrow({ where: { id: jobId } });
    if (owned.leaseOwner !== owner || owned.status === 'CANCELLED') throw new Stop();

    const tally = { updated: 0, review: 0, failed: 0, priced: 0 };
    const failures: string[] = [];
    for (const [index, batch] of batches.entries()) {
      const products = fetched[index];
      if (!products) {
        tally.failed += batch.rows.length;
        failures.push(...batch.rows.map(row => row.id));
        continue;
      }
      // Reconcile partial and unordered batch responses by exact manufacturer part number.
      const byReference = new Map(products.map(product => [product.manufacturerPartNumber, product]));
      const returned = batch.references.filter(reference => byReference.has(reference));
      const matchedProducts = returned.map(reference => byReference.get(reference)!);
      const failed = new Set(batch.references.filter(reference => !byReference.has(reference)));
      const reviews: Review[] = [];
      let priced: string[] = [];

      // Prices go first: they create the supplier record, so a later metadata rollback leaves it alone.
      if (storePrices && returned.length) {
        // A batch repeated after a crash already has some of its prices.
        const recorded = new Set((await db.supplierPriceObservation.findMany({
          where: { supplierId: job.supplierId, retrievedAt: { gte: job.createdAt }, supplierProduct: { externalReference: { in: returned } } },
          select: { supplierProduct: { select: { externalReference: true } } },
        })).map(item => item.supplierProduct.externalReference));
        const outcome = await prices(job.actorId, returned.filter(reference => !recorded.has(reference)));
        tally.review += await record(job.supplierId, outcome.reviews, outcome.settled, ['PRICE']);
        priced = [...recorded, ...outcome.settled];
        outcome.failed.forEach(reference => failed.add(reference));
      }

      if (returned.length) {
        const targets = [...new Set(matchedProducts.flatMap(product => product.relationships.map(item => item.targetReference)))];
        const inCatalogue = new Set((await db.catalogItem.findMany({
          where: { partNumber: { in: targets }, brand: { in: [...schneiderManufacturer.verifiedNames] } }, select: { partNumber: true },
        })).map(row => row.partNumber!));
        const { manufacturerId, snapshot } = await readPreviewSnapshot(db, returned, schneiderManufacturer);
        const preview = makePreview(returned, matchedProducts, snapshot, { manufacturerId });
        const found = classifyPreview(preview, previewMetadata(preview, matchedProducts, inCatalogue), inCatalogue);
        reviews.push(...found.reviews, ...discoveries(matchedProducts, inCatalogue));

        if (found.choices.length && storeMetadata && !autoMetadataApproved()) {
          reviews.push(...found.choices.map((choice): Review => ({ kind: 'METADATA', reference: choice.reference,
            detail: `Supplier changes to review: ${[...choice.groups, ...(choice.name ? ['name'] : []), ...(choice.description ? ['description'] : [])].join(', ')}` })));
        } else if (found.choices.length && storeMetadata) {
          const ticket = issueTicket(job.actorId, preview, matchedProducts, inCatalogue);
          try {
            if (!ticket) throw new Error('INCOMPLETE_PREVIEW');
            const run = await applySync(db, job.actorId, ticket, found.choices, 'Schneider synchronisation', signal);
            if (run.status !== 'APPLIED') throw new Error(run.failureCode ?? 'SYNC_FAILED');
            await db.supplierSyncRun.update({ where: { id: run.id }, data: { jobId } });
            tally.updated += await db.supplierSyncChange.count({ where: { runId: run.id, entityType: 'PRODUCT_METADATA' } });
          } catch {
            if (signal.aborted) throw new Stop();
            // A product edited while it was being synchronised is left for the next run.
            found.choices.forEach(choice => failed.add(choice.reference));
          } finally {
            if (ticket) discardTicket(ticket);
          }
        }

        const clean = returned.filter(reference => !failed.has(reference));
        tally.review += await record(job.supplierId, reviews, clean,
          ['TEXT', 'LIFECYCLE', 'IDENTITY', 'METADATA']);
      }
      tally.priced += priced.length;
      const unsuccessful = batch.rows.filter(row => failed.has(row.partNumber));
      tally.failed += unsuccessful.length;
      failures.push(...unsuccessful.map(row => row.id));
    }

    if (failures.length) await db.supplierSyncItem.updateMany({ where: { jobId, catalogueId: { in: failures } }, data: { failed: true } });
    const saved = await db.supplierSyncJob.updateMany({ where: { id: jobId, leaseOwner: owner }, data: {
      cursor: rows[rows.length - 1].id, processed: { increment: rows.length }, updated: { increment: tally.updated },
      review: { increment: tally.review }, failed: { increment: tally.failed }, priced: { increment: tally.priced },
      requestsUsed: { increment: counter.requests - recorded }, leaseExpiresAt: new Date(Date.now() + leaseMs),
    } });
    recorded = counter.requests;
    if (!saved.count) throw new Stop();
  }

  const applied = storePrices && automaticPriceApplyEnabled() ? (await autoApplyPrices(db)).applied : 0;
  await reconcileReviews(db);
  const done = await current();
  await db.supplierSyncJob.updateMany({ where: { id: jobId, leaseOwner: owner, status: 'RUNNING' }, data: {
    status: 'COMPLETED', reasonCode: null, finishedAt: new Date(), costsApplied: applied,
    // Only a run that saw the list and kept what it read can be the start of the next incremental one.
    checkpointAt: storeMetadata && done.listed ? done.createdAt : null,
  } });
  // Only failures are needed by the next sync.
  await db.supplierSyncItem.deleteMany({ where: { jobId, failed: false } });
}

/* ---------- Reading and follow-up ---------- */

/** Default queue order: what changes a quote first. New products come last, as there can be thousands. */
const queueOrder = ['PRICE', 'TEXT', 'LIFECYCLE', 'IDENTITY', 'REMOVED', 'METADATA', 'NEW_PRODUCT'] as const;

export async function syncStatus(db: PrismaClient, { kind }: { kind?: (typeof queueOrder)[number] } = {}) {
  // A running job reconciles at its start and finish, so its two-second polls do not.
  const active = await db.supplierSyncJob.findFirst({ where: { supplier: { key: supplierKey }, status: 'RUNNING', leaseExpiresAt: { gt: new Date() } }, select: { id: true } });
  if (!active) await reconcileReviews(db);
  const where = { supplier: { key: supplierKey } };
  const [jobs, last, checkpoint, reviews, counts, settings, used, coverageRows, reviewProducts] = await Promise.all([
    db.supplierSyncJob.findMany({ where, orderBy: { createdAt: 'desc' }, take: 10 }),
    db.supplierSyncJob.findFirst({ where: { ...where, status: 'COMPLETED' }, orderBy: { finishedAt: 'desc' }, select: { finishedAt: true } }),
    lastCheckpoint(db),
    (async () => {
      const found = [];
      for (const next of kind ? [kind] : queueOrder) {
        if (found.length >= 100) break;
        found.push(...await db.supplierSyncReview.findMany({ where: { ...where, status: 'OPEN', kind: next }, orderBy: { reference: 'asc' },
          take: 100 - found.length, select: { id: true, kind: true, reference: true, detail: true, updatedAt: true } }));
      }
      return found;
    })(),
    db.supplierSyncReview.groupBy({ by: ['kind'], where: { ...where, status: 'OPEN' }, _count: { _all: true } }),
    readSyncSettings(db),
    requestsToday(db),
    db.$queryRaw<{ existing: number; synchronised: number }[]>`
      SELECT COUNT(*)::int AS "existing",
        COUNT(CASE WHEN mp."metadataSourceId" IS NOT NULL THEN 1 END)::int AS "synchronised"
      FROM "CatalogItem" c
      LEFT JOIN "ManufacturerProduct" mp ON mp."catalogueId" = c."id"
      WHERE ${eligible}`,
    db.$queryRaw<{ count: number }[]>`
      SELECT COUNT(DISTINCT r."reference")::int AS "count"
      FROM "SupplierSyncReview" r
      JOIN "Supplier" s ON s."id" = r."supplierId"
      WHERE s."key" = ${supplierKey} AND r."status" = 'OPEN' AND r."kind" <> 'NEW_PRODUCT'`,
  ]);
  const existing = coverageRows[0]?.existing ?? 0;
  const synchronised = coverageRows[0]?.synchronised ?? 0;
  const coverage = {
    existing,
    synchronised,
    pending: Math.max(existing - synchronised, 0),
    requiringReview: reviewProducts[0]?.count ?? 0,
  };
  const applied = { jobId: { in: jobs.map(job => job.id) }, status: 'APPLIED' as const, revertsRunId: null };
  const [saved, standing] = await Promise.all([
    db.supplierSyncRun.groupBy({ by: ['jobId'], where: applied, _count: { _all: true } }),
    db.supplierSyncRun.groupBy({ by: ['jobId'], where: { ...applied, reversals: { none: {} } }, _count: { _all: true } }),
  ]);
  const count = (groups: typeof saved, id: string) => groups.find(group => group.jobId === id)?._count._all ?? 0;
  const history = jobs.map(({ supplierId, cursor, leaseOwner, leaseExpiresAt, ...job }) => ({
    ...job,
    interrupted: job.status === 'RUNNING' && hasLapsed(leaseExpiresAt),
    runs: count(saved, job.id),
    reversible: count(standing, job.id),
  }));
  return {
    job: history[0] ?? null,
    history,
    coverage,
    lastSuccessAt: last?.finishedAt ?? null,
    nextIsFull: !checkpoint,
    requestsToday: used,
    reviews,
    reviewCounts: Object.fromEntries(counts.map(item => [item.kind, item._count._all])) as Partial<Record<Review['kind'] | 'REMOVED', number>>,
    settings,
    approvals: {
      bulk: bulkSyncApproved(), metadataRetention: retentionEnabled(), metadataAutoApply: autoMetadataApproved(),
      priceRetention: priceRetentionEnabled(), priceAutoApply: automaticPriceApplyEnabled(),
    },
  };
}

/** The saved batches of one run, a page at a time. */
export async function syncBatches(db: PrismaClient, jobId: string, { after, take = 20 }: { after?: string; take?: number } = {}) {
  const runs = await db.supplierSyncRun.findMany({
    where: { jobId, revertsRunId: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: take + 1,
    ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    select: { id: true, createdAt: true, status: true, reversals: { select: { id: true } },
      changes: { where: { entityType: 'PRODUCT_METADATA' }, orderBy: { sequence: 'asc' }, select: { after: true } } },
  });
  return {
    batches: runs.slice(0, take).map(({ changes, reversals, ...run }) => ({
      ...run, rolledBack: reversals.length > 0,
      references: changes.map(change => (change.after as { reference?: string } | null)?.reference ?? ''),
    })),
    next: runs.length > take ? runs[take - 1].id : null,
  };
}

export async function dismissReviews(db: PrismaClient, actor: string, ids: readonly string[]) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || ids.some(id => typeof id !== 'string')) throw new SyncError('INVALID_STATE');
  return db.supplierSyncReview.updateMany({ where: { id: { in: [...ids] }, status: 'OPEN' }, data: { status: 'DISMISSED', actorId: actor } });
}

/** Reverses a job's batches, newest first. A batch whose products were edited since is left and counted. */
export async function rollbackJob(db: PrismaClient, actor: string, jobId: string) {
  const job = await db.supplierSyncJob.findUnique({ where: { id: jobId } });
  if (!job || job.status === 'RUNNING') throw new SyncError('INVALID_STATE');
  const runs = await db.supplierSyncRun.findMany({ where: { jobId, status: 'APPLIED', revertsRunId: null, reversals: { none: {} } },
    orderBy: { createdAt: 'desc' }, select: { id: true } });
  let reversed = 0, conflicts = 0;
  for (const run of runs) {
    try {
      await rollbackSync(db, actor, run.id);
      reversed++;
    } catch (error) {
      if (!(error instanceof Error && error.message === 'ROLLBACK_CONFLICT')) throw error;
      conflicts++;
    }
  }
  return { reversed, conflicts };
}
