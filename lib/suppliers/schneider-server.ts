import { basePrisma } from '@/lib/prisma';
import { SchneiderClient, schneiderConfig } from './schneider-client';
import { createLimiter } from './schneider-limiter';

// Held on globalThis so that reloaded modules do not start a second pace or token.
const shared = globalThis as typeof globalThis & { schneiderClient?: SchneiderClient };

/** One client per process for targeted checks, pricing and synchronisation alike. */
export function getSchneiderClient(): SchneiderClient {
  shared.schneiderClient ??= new SchneiderClient({ ...schneiderConfig(), maxRetries: 1 }, { limiter: createLimiter({ db: basePrisma }) });
  return shared.schneiderClient;
}
