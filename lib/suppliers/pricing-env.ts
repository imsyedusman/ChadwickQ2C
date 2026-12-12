import { createHash } from 'node:crypto';

type Env = Readonly<Record<string, string | undefined>>;

/** Server only. The SAP account is hashed into an opaque key. An unset account is unknown context. */
export function accountScope(env: Env): { key: string; known: boolean } {
  const account = env.SCHNEIDER_NETPRICE_SAP_ACCOUNT?.trim();
  if (!account) return { key: 'buyer-default', known: false };
  return { key: 'sap:' + createHash('sha256').update('q2c-netprice-scope:' + account).digest('hex').slice(0, 16), known: true };
}

export const priceRetentionEnabled = (env: Env = process.env) => env.SCHNEIDER_PRICE_RETENTION_APPROVED === 'true';
export const automaticPriceApplyEnabled = (env: Env = process.env) => env.SCHNEIDER_AUTO_PRICE_APPLY_APPROVED === 'true';
