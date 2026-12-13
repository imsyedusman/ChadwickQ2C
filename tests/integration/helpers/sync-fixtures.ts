import type { PrismaClient } from '@prisma/client';
import { runSync, saveSyncSettings, startSync } from '../../../lib/suppliers/sync-job';
import type { Limiter } from '../../../lib/suppliers/schneider-limiter';
import { parsePrice, type SupplierProductDetail } from '../../../lib/suppliers/schneider-response';

export const flags = ['SCHNEIDER_BULK_SYNC_APPROVED', 'SCHNEIDER_METADATA_RETENTION_APPROVED', 'SCHNEIDER_METADATA_AUTO_APPLY_APPROVED',
  'SCHNEIDER_PRICE_RETENTION_APPROVED', 'SCHNEIDER_AUTO_PRICE_APPLY_APPROVED'] as const;
export const approve = (...on: (typeof flags)[number][]) => { for (const flag of flags) process.env[flag] = on.includes(flag) ? 'true' : ''; };
export const everything = () => approve(...flags.slice(0, 4));

export type Extra = Partial<SupplierProductDetail> & { price?: number };
export function product(reference: string, extra: Extra = {}): SupplierProductDetail {
  return {
    manufacturer: 'Schneider Electric', manufacturerPartNumber: reference, supplierReference: null,
    descriptions: [{ short: 'Synthetic ' + reference, long: null, locale: 'en-AU' }], lifecycle: 'UNVERIFIED',
    sourceStatus: { code: null, validFrom: null, expirationDate: null, commercialStatuses: [] },
    etim: [{ version: '9', classCode: 'EC_SYNTH', features: [] }], assets: [{ kind: 'image', url: 'https://example.se.com/a.png', locales: [] }],
    relationships: [], specifications: { productSpecifications: { height: 45 }, logistics: { netHeight: '45 mm' } }, ...extra,
  };
}

export type Change = { reference: string; change: 'NEW' | 'UPDATE' | 'DELETE' };

/**
 * A synthetic Schneider. `failures` are thrown by the next detail requests, in order. Its scope is the catalogue's own
 * Schneider references unless `scope` says otherwise; `changes` answers the date-based query.
 */
export function supplier(overrides: Record<string, Extra> = {}, failures: unknown[] = [],
  listing: { scope?: string[]; changes?: Change[]; scopeFailure?: unknown; changesFailure?: unknown } = {}) {
  const calls: string[][] = [], priced: string[] = [], waits: number[] = [], scopes: number[] = [], since: string[] = [];
  let during: ((call: number) => Promise<void>) | undefined;
  return {
    calls, priced, waits, scopes, since,
    duringCall(fn: (call: number) => Promise<void>) { during = fn; },
    deps: (db: PrismaClient) => ({
      db,
      sleep: async (ms: number) => { waits.push(ms); },
      createClient: (_settings: unknown, limiter: Limiter) => ({
        getScope: async () => {
          await limiter.acquire('listing');
          scopes.push(1);
          if (listing.scopeFailure) throw listing.scopeFailure;
          return listing.scope ?? (await db.catalogItem.findMany({ where: { brand: 'Schneider Electric', partNumber: { not: null } },
            select: { partNumber: true } })).map(row => row.partNumber!);
        },
        getChanges: async (date: string) => {
          await limiter.acquire('listing');
          since.push(date);
          if (listing.changesFailure) throw listing.changesFailure;
          return listing.changes ?? [];
        },
        getProducts: async (references: readonly string[]) => {
          await limiter.acquire('catalogue');
          if (failures.length) throw failures.shift();
          calls.push([...references]);
          await during?.(calls.length);
          return references.map(reference => product(reference, overrides[reference]));
        },
        getNetPrice: async (reference: string, quantity: number) => {
          await limiter.acquire('net-price');
          priced.push(reference);
          const price = overrides[reference]?.price ?? 100;
          return parsePrice({ catalogNumber: reference, quantity, currencyCode: 'AUD', netPrice: price, totalNetPrice: price,
            listPrice: price * 2, priceDate: new Date().toISOString() }, reference, quantity, {}, new Date());
        },
      }),
    }),
  };
}

export async function catalogue(db: PrismaClient, count: number) {
  const rows = [];
  for (let index = 0; index < count; index++) {
    const partNumber = `SY-${String(index).padStart(2, '0')}`;
    rows.push(await db.catalogItem.create({ data: { id: `id-${String(index).padStart(2, '0')}`, brand: 'Schneider Electric', partNumber,
      description: 'Synthetic ' + partNumber, unitPrice: 100, labourHours: 3, category: 'Local', subcategory: 'Kept', notes: 'Private' } }));
  }
  return rows;
}
export const settings = (db: PrismaClient, extra: Partial<Record<'batchSize' | 'concurrency' | 'requestBudget', number>> = {}) =>
  saveSyncSettings(db, { batchSize: 3, concurrency: 1, intervalMs: 0, priceIntervalMs: 0, requestBudget: 1000, ...extra });
export const job = (db: PrismaClient, id: string) => db.supplierSyncJob.findUniqueOrThrow({ where: { id } });
export async function sync(db: PrismaClient, fake: ReturnType<typeof supplier>, full = false) {
  const started = await startSync(db, 'admin', { full });
  await runSync(fake.deps(db), started.id);
  return job(db, started.id);
}

