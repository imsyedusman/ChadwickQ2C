import { formatNumber, plural } from '../format';

export type SyncJobStatus = 'RUNNING' | 'PAUSED' | 'FAILED' | 'CANCELLED' | 'COMPLETED';

export interface SyncJobSummaryData {
  full: boolean;
  status: SyncJobStatus;
  phase: string;
  interrupted: boolean;
  total: number;
  processed: number;
  updated: number;
  priced: number;
  costsApplied: number;
  failed: number;
  discovered: number;
  removed: number;
  skipped: number;
  listed: boolean;
}

export const jobStatuses: Record<SyncJobStatus, string> = {
  RUNNING: 'Running',
  PAUSED: 'Paused',
  FAILED: 'Stopped',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

export function syncJobStatusLabel(job: Pick<SyncJobSummaryData, 'status' | 'interrupted'>): string {
  return job.interrupted ? 'Interrupted' : jobStatuses[job.status];
}

export function syncProgress(job: Pick<SyncJobSummaryData, 'total' | 'processed' | 'status'>) {
  if (job.total > 0) {
    const value = Math.min(Math.max(job.processed, 0), job.total);
    return { value, max: job.total, percent: Math.round((value / job.total) * 100) };
  }
  const done = job.status === 'COMPLETED';
  return { value: done ? 1 : 0, max: 1, percent: done ? 100 : 0 };
}

export function msToSeconds(ms: number): number {
  return Math.round(ms) / 1000;
}

export function secondsToMs(seconds: number): number {
  return Math.round(seconds * 1000);
}

/** One sentence that claims only what the run actually did. */
export function summariseSyncJob(job: SyncJobSummaryData): string {
  const scope = job.full ? 'Full' : 'Incremental';
  const status = syncJobStatusLabel(job).toLowerCase();

  if (job.phase === 'LISTING') {
    if (job.status === 'RUNNING' && !job.interrupted) {
      return `${scope} sync running, retrieving Schneider’s ${job.full ? 'product list' : 'changes'}.`;
    }
    return `${scope} sync ${status} before checking products.`;
  }

  const tail = [
    job.discovered ? `${formatNumber(job.discovered)} new at Schneider` : null,
    job.removed ? `${formatNumber(job.removed)} no longer listed` : null,
    job.listed ? null : 'new and removed products not checked',
  ];

  if (job.total === 0 && job.skipped > 0 && job.status === 'COMPLETED') {
    return [
      `${scope} sync completed`,
      `${formatNumber(job.skipped)} unchanged`,
      'none needed rechecking',
      ...tail,
    ].filter(Boolean).join(', ') + '.';
  }

  return [
    `${scope} sync ${status}`,
    `${formatNumber(job.processed)} of ${plural(job.total, 'product')} checked`,
    `${formatNumber(job.updated)} with details saved`,
    job.priced ? `${plural(job.priced, 'price')} recorded` : null,
    job.costsApplied ? `${plural(job.costsApplied, 'cost')} updated automatically` : null,
    job.failed ? `${formatNumber(job.failed)} failed` : null,
    ...tail.slice(0, 2),
    job.skipped ? `${formatNumber(job.skipped)} unchanged` : null,
    tail[2],
  ].filter(Boolean).join(', ') + '.';
}
