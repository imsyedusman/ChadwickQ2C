'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { formatDateTime, formatNumber, plural } from '@/lib/format';
import type { syncBatches, syncStatus } from '@/lib/suppliers/sync-job';
import { panel, textLink } from './styles';

export type SyncJobSummary = Awaited<ReturnType<typeof syncStatus>>['history'][number];
type Page = Awaited<ReturnType<typeof syncBatches>>;

export const jobStatuses: Record<SyncJobSummary['status'], string> = { RUNNING: 'Running', PAUSED: 'Paused', FAILED: 'Stopped', CANCELLED: 'Cancelled', COMPLETED: 'Completed' };
const conflict = 'Kept: a product in it has been edited since, so rolling back would overwrite that edit.';

/** One sentence that claims only what the run did. */
export function summarise(job: SyncJobSummary) {
  return [
    `${job.full ? 'Full' : 'Incremental'} sync ${jobStatuses[job.status].toLowerCase()}`,
    `${formatNumber(job.processed)} of ${plural(job.total, 'product')} checked`,
    `${formatNumber(job.updated)} with details saved`,
    job.priced ? `${plural(job.priced, 'price')} recorded` : null,
    job.costsApplied ? `${plural(job.costsApplied, 'cost')} updated automatically` : null,
    job.failed ? `${formatNumber(job.failed)} failed` : null,
    job.discovered ? `${formatNumber(job.discovered)} new at Schneider` : null,
    job.removed ? `${formatNumber(job.removed)} no longer listed` : null,
    job.listed ? null : 'new and removed products not checked',
  ].filter(Boolean).join(', ') + '.';
}

/** Synchronisation runs, each opening to the batches it saved. */
export function SyncJobHistory({ jobs, onChanged }: { jobs: SyncJobSummary[]; onChanged: () => void }) {
  if (!jobs.length) return <div className={panel}><p className="p-4 text-sm text-slate-600">No synchronisations yet.</p></div>;
  return (
    <ul className={`${panel} divide-y divide-slate-100 text-sm`}>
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
    <li className="px-3 py-2">
      <Collapsible open={open} onOpenChange={value => { setOpen(value); if (value && !pages.length) void load(); }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 max-w-prose">
            <span className="font-medium text-slate-900">{formatDateTime(job.createdAt)}</span>
            <span className="text-slate-600"> {summarise(job)}</span>
          </p>
          <div className="flex gap-1">
            {job.runs > 0 && (
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm">{open ? 'Hide' : 'Show'} {formatNumber(job.runs)} {job.runs === 1 ? 'batch' : 'batches'}</Button>
              </CollapsibleTrigger>
            )}
            {job.reversible > 0 && job.status !== 'RUNNING' && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => {
                if (window.confirm('Roll back the supplier details saved by this synchronisation? Approved costs are not changed.')) {
                  void rollback('/api/admin/catalogue/schneider-sync', { action: 'rollbackJob', jobId: job.id });
                }
              }}>Roll back run</Button>
            )}
          </div>
        </div>
        <CollapsibleContent className="mt-2 space-y-1 border-t border-slate-100 pt-2">
          {pages.map(batch => (
            <div key={batch.id} className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 break-all text-slate-600">
                {formatDateTime(batch.createdAt)}: <span className="font-mono text-xs">{batch.references.join(', ') || 'no changes'}</span>
                {batch.rolledBack && <span className="font-medium text-slate-900"> (rolled back)</span>}
              </p>
              {!batch.rolledBack && batch.status === 'APPLIED' && batch.references.length > 0 && (
                <Button variant="ghost" size="sm" disabled={busy || job.status === 'RUNNING'} onClick={() => {
                  if (window.confirm('Roll back this batch?')) void rollback('/api/admin/catalogue/supplier-sync', { action: 'rollback', runId: batch.id });
                }}>Roll back batch</Button>
              )}
            </div>
          ))}
          {next && <button type="button" className={textLink} disabled={busy} onClick={() => void load(next)}>Show more batches</button>}
        </CollapsibleContent>
      </Collapsible>
      <p role="status" className="text-slate-700 empty:hidden">{message}</p>
    </li>
  );
}
