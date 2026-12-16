'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { formatDateTime, formatNumber, plural } from '@/lib/format';
import type { syncBatches, syncStatus } from '@/lib/suppliers/sync-job';
import { jobStatuses, summariseSyncJob, syncJobStatusLabel } from '@/lib/suppliers/sync-summary';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from './ConfirmDialog';
import { panel, textLink } from './styles';

export type SyncJobSummary = Awaited<ReturnType<typeof syncStatus>>['history'][number];
type Page = Awaited<ReturnType<typeof syncBatches>>;

export { jobStatuses };
export const summarise = summariseSyncJob;

const conflict = 'Kept: a product in it has been edited since, so rolling back would overwrite that edit.';

function statusBadgeClass(job: Pick<SyncJobSummary, 'status' | 'interrupted'>) {
  if (job.interrupted) return 'border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300';
  switch (job.status) {
    case 'COMPLETED':
      return 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-300';
    case 'RUNNING':
      return 'border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300';
    case 'PAUSED':
      return 'border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300';
    case 'FAILED':
      return 'border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300';
    default:
      return 'border-border bg-muted/50 text-foreground/85';
  }
}

/** Synchronisation runs, each opening to the batches it saved. */
export function SyncJobHistory({ jobs, onChanged }: { jobs: SyncJobSummary[]; onChanged: () => void }) {
  if (!jobs.length) {
    return (
      <div className={panel}>
        <p className="p-4 text-sm text-muted-foreground">
          No synchronisations yet. Run Sync now above to record a synchronisation run and its batches here.
        </p>
      </div>
    );
  }
  return (
    <ul className={`${panel} divide-y divide-border text-sm`}>
      {jobs.map(job => <JobRow key={job.id} job={job} onChanged={onChanged} />)}
    </ul>
  );
}

function JobRow({ job, onChanged }: { job: SyncJobSummary; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState<Page['batches']>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [pendingRollback, setPendingRollback] = useState<
    | { kind: 'run' }
    | { kind: 'batch'; runId: string; count: number }
    | null
  >(null);

  async function load(after?: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/catalogue/schneider-sync?batches=${job.id}${after ? `&after=${after}` : ''}`);
      if (!response.ok) throw new Error();
      const page: Page = await response.json();
      setPages(previous => after ? [...previous, ...page.batches] : page.batches);
      setNext(page.next);
    } catch {
      setMessage('The batches couldn’t be loaded.');
    } finally {
      setBusy(false);
    }
  }

  async function rollback(url: string, body: Record<string, string>) {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) setMessage(result.code === 'ROLLBACK_CONFLICT' ? conflict : 'The rollback could not be completed.');
      else setMessage(result.conflicts ? `${plural(result.conflicts, 'batch')} not rolled back. ${conflict}` : 'Rolled back.');
      if (open) await load();
      onChanged();
    } catch {
      setMessage('The Q2C server could not be reached.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="px-4 py-3">
      <Collapsible open={open} onOpenChange={value => { setOpen(value); if (value && !pages.length) void load(); }}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 max-w-prose space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground tabular-nums">{formatDateTime(job.createdAt)}</span>
              <Badge variant="outline" className={cn('text-xs font-medium', statusBadgeClass(job))}>
                {syncJobStatusLabel(job)}
              </Badge>
            </div>
            <p className="text-muted-foreground">{summariseSyncJob(job)}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {job.runs > 0 && (
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="text-foreground/85">
                  {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                  {open ? 'Hide' : 'Show'} {formatNumber(job.runs)} {job.runs === 1 ? 'batch' : 'batches'}
                </Button>
              </CollapsibleTrigger>
            )}
            {job.reversible > 0 && job.status !== 'RUNNING' && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setPendingRollback({ kind: 'run' })}
              >
                <RotateCcw className="size-3.5" />
                Roll back run
              </Button>
            )}
          </div>
        </div>
        <CollapsibleContent className="mt-3 space-y-1.5 border-t border-border pt-2.5">
          {pages.map(batch => (
            <div key={batch.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-1.5">
              <p className="min-w-0 break-all text-muted-foreground">
                <span className="tabular-nums text-muted-foreground">{formatDateTime(batch.createdAt)}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="font-mono text-xs text-foreground">{batch.references.join(', ') || 'no changes'}</span>
                {batch.rolledBack && <Badge variant="secondary" className="ml-2 text-xs">Rolled back</Badge>}
              </p>
              {!batch.rolledBack && batch.status === 'APPLIED' && batch.references.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || job.status === 'RUNNING'}
                  onClick={() => setPendingRollback({ kind: 'batch', runId: batch.id, count: batch.references.length })}
                >
                  Roll back batch
                </Button>
              )}
            </div>
          ))}
          {next && (
            <button type="button" className={cn(textLink, 'text-xs')} disabled={busy} onClick={() => void load(next)}>
              Show more batches
            </button>
          )}
        </CollapsibleContent>
      </Collapsible>
      <p role="status" className="mt-1.5 text-xs text-foreground/85 empty:hidden">{message}</p>

      <ConfirmDialog
        open={pendingRollback !== null}
        onOpenChange={isOpen => { if (!isOpen) setPendingRollback(null); }}
        title={pendingRollback?.kind === 'batch' ? 'Roll back this batch?' : 'Roll back synchronisation run?'}
        description={
          pendingRollback?.kind === 'batch'
            ? `Reverses supplier metadata saved for ${plural(pendingRollback.count, 'product')} in this batch. Any product edited since will block rollback to preserve later edits.`
            : 'Reverses the supplier details saved by this synchronisation run. Approved costs are not changed, and batches with later edits are kept.'
        }
        confirmLabel={pendingRollback?.kind === 'batch' ? 'Roll back batch' : 'Roll back run'}
        destructive
        busy={busy}
        onConfirm={() => {
          if (!pendingRollback) return;
          if (pendingRollback.kind === 'run') {
            void rollback('/api/admin/catalogue/schneider-sync', { action: 'rollbackJob', jobId: job.id });
          } else {
            void rollback('/api/admin/catalogue/supplier-sync', { action: 'rollback', runId: pendingRollback.runId });
          }
        }}
      />
    </li>
  );
}
