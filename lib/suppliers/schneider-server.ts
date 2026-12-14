import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { basePrisma } from '@/lib/prisma';
import { SchneiderClient, schneiderConfig } from './schneider-client';
import { createLimiter } from './schneider-limiter';

// Held on globalThis so that reloaded modules do not start a second pace or token.
const shared = globalThis as typeof globalThis & { schneiderClient?: SchneiderClient };

/**
 * Loads the explicit NetPrice SAP account from the ignored private onboarding file when not already
 * injected via the environment, so both `SchneiderClient` and `accountScope` share the same explicit context.
 */
export function loadPrivateNetPriceAccount(
  env: Record<string, string | undefined> = process.env,
  filePath = join(process.cwd(), 'docs', 'schneider', 'private', '.env.netprice'),
): string | undefined {
  const existing = env.SCHNEIDER_NETPRICE_SAP_ACCOUNT?.trim();
  if (existing) return existing;
  // Production must use deployment environment variables only; never read local private files.
  if (env.NODE_ENV === 'production' || env.Q2C_TEST_ISOLATED === '1') return undefined;
  try {
    if (!existsSync(filePath)) return undefined;
    for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
      const match = /^\s*SCHNEIDER_NETPRICE_SAP_ACCOUNT\s*=\s*(.+?)\s*$/.exec(line);
      if (!match) continue;
      const value = match[1].replace(/^(['"])(.*)\1$/, '$2').trim();
      if (value) {
        env.SCHNEIDER_NETPRICE_SAP_ACCOUNT = value;
        return value;
      }
    }
  } catch {
    // Missing or unreadable private file leaves SAP account unset (treated as unknown context).
  }
  return undefined;
}

/** One client per process for targeted checks, pricing and synchronisation alike. */
export function getSchneiderClient(): SchneiderClient {
  loadPrivateNetPriceAccount();
  shared.schneiderClient ??= new SchneiderClient({ ...schneiderConfig(), maxRetries: 1 }, { limiter: createLimiter({ db: basePrisma }) });
  return shared.schneiderClient;
}
