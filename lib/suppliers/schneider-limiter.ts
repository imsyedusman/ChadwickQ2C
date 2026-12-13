import { AsyncLocalStorage } from 'node:async_hooks';
import type { PrismaClient } from '@prisma/client';
import { SupplierApiError } from './schneider-response';

/*
 * Every Schneider request made by Q2C passes through here, whether it comes from a sync, a targeted check or a price
 * check. Schneider has published no quotas; every number below is Q2C's own.
 */

export type Endpoint = 'token' | 'catalogue' | 'listing' | 'net-price';
export interface Limiter {
  acquire(endpoint: Endpoint, signal?: AbortSignal): Promise<void>;
  penalise(endpoint: Endpoint, ms: number): void;
}

/** A sync leaves the rest of the day's allowance for administrators' own checks. */
const bulkShare = 0.9;
/** Longer cool-downs are handed back to the caller, so an interactive request does not hang. */
const longestWaitMs = 30_000;

const bulk = new AsyncLocalStorage<{ requests: number }>();
/** Marks the requests made inside `work` as a sync's, and counts them. */
export const bulkRequests = <T>(counter: { requests: number }, work: () => Promise<T>) => bulk.run(counter, work);
export const bulkAllowance = (dailyBudget: number) => Math.floor(dailyBudget * bulkShare);

export function createPacer({ intervals, now = Date.now, sleep = ms => new Promise<void>(resolve => setTimeout(resolve, ms)) }: {
  intervals: () => Promise<Record<Endpoint, number>>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Limiter {
  const next = new Map<Endpoint, number>();
  const cooling = new Map<Endpoint, number>();
  return {
    async acquire(endpoint) {
      const spacing = (await intervals())[endpoint];
      const cooldown = (cooling.get(endpoint) ?? 0) - now();
      if (cooldown > longestWaitMs) throw new SupplierApiError('HTTP_ERROR', 429, undefined, cooldown);
      // The slot is taken before waiting, so concurrent callers queue behind one another.
      const start = Math.max(now(), next.get(endpoint) ?? 0, cooling.get(endpoint) ?? 0);
      next.set(endpoint, start + spacing);
      if (start > now()) await sleep(start - now());
    },
    penalise(endpoint, ms) {
      cooling.set(endpoint, Math.max(cooling.get(endpoint) ?? 0, now() + ms));
    },
  };
}

const today = () => new Date(new Date().toISOString().slice(0, 10));

export async function requestsToday(db: Pick<PrismaClient, 'supplierRequestUsage'>): Promise<number> {
  const total = await db.supplierRequestUsage.aggregate({ where: { day: today() }, _sum: { count: true } });
  return total._sum.count ?? 0;
}

async function limits(db: PrismaClient) {
  const stored = await db.supplierSyncSettings.findFirst({ where: { supplier: { key: 'schneider-electric' } } });
  return {
    budget: stored?.requestBudget ?? 40_000,
    intervals: { token: 0, catalogue: stored?.intervalMs ?? 250, 'net-price': stored?.priceIntervalMs ?? 250, listing: 5000 },
  };
}

/** A pacer plus the daily allowance, counted in the database so that restarts and every caller share it. */
export function createLimiter({ db, sleep, now }: { db: PrismaClient; sleep?: (ms: number) => Promise<void>; now?: () => number }): Limiter {
  const pacer = createPacer({ intervals: async () => (await limits(db)).intervals, sleep, now });
  return {
    penalise: pacer.penalise,
    async acquire(endpoint, signal) {
      await pacer.acquire(endpoint, signal);
      const counter = bulk.getStore();
      const { budget } = await limits(db);
      const where = { day_endpoint: { day: today(), endpoint } };
      await db.supplierRequestUsage.createMany({ data: [{ day: today(), endpoint }], skipDuplicates: true });
      await db.supplierRequestUsage.update({ where, data: { count: { increment: 1 } } });
      if (await requestsToday(db) > (counter ? bulkAllowance(budget) : budget)) {
        await db.supplierRequestUsage.update({ where, data: { count: { decrement: 1 } } });
        // Status 429 so that previews and price checks stop as they do when Schneider throttles.
        throw new SupplierApiError('BUDGET_EXHAUSTED', 429);
      }
      if (counter) counter.requests++;
    },
  };
}
