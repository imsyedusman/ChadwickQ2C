import { basePrisma } from '@/lib/prisma';
import { getSchneiderClient } from './schneider-server';
import { runSync } from './sync-job';

/**
 * Starts the worker in this server process and returns at once, so it carries on after the browser has gone.
 * A server restart ends it; the job then shows as interrupted and an administrator resumes it.
 */
export function launchSync(jobId: string): void {
  // The same client as targeted checks and pricing: one token, one pace, one allowance.
  void runSync({ db: basePrisma, createClient: () => getSchneiderClient() }, jobId).catch(error => console.error('Schneider synchronisation worker failed', (error as Error)?.name));
}
