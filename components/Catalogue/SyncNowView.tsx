'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatNumber, plural } from '@/lib/format';
import type { schneiderStatus } from '@/lib/suppliers/preview-service';
import type { syncStatus, SyncSettings } from '@/lib/suppliers/sync-job';
import { cn } from '@/lib/utils';
import { cell, control, head, panel, textLink } from './styles';
import { jobStatuses as statuses, SyncJobHistory, type SyncJobSummary as Job } from './SyncJobHistory';

type Loaded = Awaited<ReturnType<typeof syncStatus>> & { connection: ReturnType<typeof schneiderStatus> };
type Kind = Loaded['reviews'][number]['kind'];

const endpoint = '/api/admin/catalogue/schneider-sync';
const kinds: Record<Kind, string> = {
  NEW_PRODUCT: 'New product', REMOVED: 'No longer listed', METADATA: 'Supplier details', TEXT: 'Description conflict',
  LIFECYCLE: 'Lifecycle change', IDENTITY: 'Identity', PRICE: 'Price approval',
};
const reasons: Record<string, string> = {
  BY_ADMINISTRATOR: 'Paused by an administrator.',
  BUDGET: 'Today’s Schneider request allowance is used up. Resume tomorrow, or raise the daily allowance.',
  CHANGES_UNAVAILABLE: 'Schneider’s change list could not be read. Run a full sync instead.',
  RATE_LIMITED: 'Schneider is limiting requests.',
  RETRYING: 'A request failed and will be retried.',
  TRANSIENT_FAILURES: 'Schneider kept failing. Resume when it is available again.',
  BUYER_UNAUTHORIZED: 'Schneider does not authorise this supplier and buyer combination.',
  ACCESS_DENIED: 'Schneider refused access.',
  INVALID_CONFIG: 'Schneider settings are missing or invalid on the server.',
  SYNC_FAILED: 'The synchronisation hit a server error. Progress up to the last batch is saved.',
};
const listIssues: Record<string, string> = {
  UNREADABLE: 'Schneider’s product list could not be read, so new and removed products were not checked.',
  INCOMPLETE: 'Schneider’s product list was missing more than a fifth of the catalogue, so it was treated as incomplete. New and removed products were not checked.',
};
const errors: Record<string, string> = {
  BULK_NOT_APPROVED: 'Full synchronisation has not been approved on this server.',
  SYNC_ALREADY_RUNNING: 'Another synchronisation is running or paused.',
  SYNC_STOPPING: 'The current batch is still finishing. Try again in a moment.',
  INVALID_STATE: 'The synchronisation has already moved on. The latest status is shown.',
  INVALID_SETTINGS: 'A limit is outside its allowed range.',
  INVALID_CONFIG: 'Schneider settings are missing or invalid on the server.',
};
const settingLabels: Record<keyof SyncSettings, [string, number, number]> = {
  batchSize: ['References per request', 1, 10],
  concurrency: ['Requests at once', 1, 4],
  intervalMs: ['Ms between detail requests', 0, 30_000],
  priceIntervalMs: ['Ms between price requests', 0, 30_000],
  requestBudget: ['Requests per day', 50, 200_000],
};

interface Props {
  active: boolean;
  /** Set when a product is to be checked individually; opens the advanced section. */
  request: { reference: string } | null;
  onReview: (reference: string) => void;
  onPrice: (reference: string) => void;
  /** The targeted product check. */
  children: ReactNode;
}

export function SyncNowView({ active, request, onReview, onPrice, children }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [full, setFull] = useState(false);
  const [kind, setKind] = useState<Kind | ''>('');
  const [draft, setDraft] = useState<SyncSettings | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(kind ? `${endpoint}?kind=${kind}` : endpoint);
      if (!response.ok) throw new Error();
      setData(await response.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [kind]);

  const job = data?.job ?? null;
  const working = job?.status === 'RUNNING' && !job.interrupted;
  useEffect(() => { if (active) void load(); }, [active, load]);
  useEffect(() => {
    if (!active || !working) return;
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [active, working, load]);
  useEffect(() => { if (request) setAdvanced(true); }, [request]);

  async function act(body: Record<string, unknown>, done = '') {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json();
      setMessage(response.ok
        ? result.conflicts ? `Not everything was rolled back: ${plural(result.conflicts, 'saved group')} had later edits.` : done
        : errors[result.code] ?? 'The request could not be completed.');
    } catch {
      setMessage('The Q2C server could not be reached.');
    } finally {
      await load();
      setBusy(false);
    }
  }

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    await act({ action: 'settings', settings: draft }, 'Limits saved. They apply from the next start or resume.');
    setDraft(null);
  };

  const open = job && (job.status === 'RUNNING' || job.status === 'PAUSED' || job.status === 'FAILED');
  const holdsSlot = job?.status === 'RUNNING' || job?.status === 'PAUSED';
  const approvals = data?.approvals;
  const reviews = data?.reviews ?? [];
  // Why Sync now cannot be used, in the order an administrator would have to fix it.
  const blockers = data ? [
    data.approvals.bulk ? null : 'Schneider has not approved bulk requests. Once confirmed in writing, set SCHNEIDER_BULK_SYNC_APPROVED on the server.',
    data.connection.configured ? null : `Server settings are missing: ${data.connection.missing.join(', ')}.`,
  ].filter(Boolean) : [];
  // New products are a discovery list, not an exception, and can run to thousands.
  const newProducts = data?.reviewCounts.NEW_PRODUCT ?? 0;
  const reviewTotal = Object.values(data?.reviewCounts ?? {}).reduce((sum, count) => sum + (count ?? 0), 0) - newProducts;
  const settings = draft ?? data?.settings;

  return (
    <div className="space-y-6">
      <section aria-labelledby="sync-heading" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="sync-heading" className="font-semibold text-slate-950">Schneider Electric</h2>
            {data ? (
              <p className="text-slate-600">
                {data.connection.configured
                  ? `Connection configured (${data.connection.environment}).`
                  : <span className="text-red-700">Not configured. {plural(data.connection.missing.length, 'server setting')} missing.</span>}
                {' '}Last successful sync: {data.lastSuccessAt ? formatDateTime(data.lastSuccessAt) : 'never'}.
              </p>
            ) : !failed && <p role="status" className="text-slate-600">Loading status…</p>}
          </div>
          <Button className="bg-blue-700 hover:bg-blue-800" disabled={!data || busy || holdsSlot || blockers.length > 0}
            aria-describedby="sync-explanation" onClick={() => void act({ action: 'start', full })}>
            Sync now
          </Button>
        </div>
        <div id="sync-explanation" className="space-y-1">
          {blockers.length > 0 ? (
            <div className="text-amber-800">
              <p className="font-medium">Sync now is unavailable.</p>
              <ul className="list-disc pl-5">{blockers.map(reason => <li key={reason}>{reason}</li>)}</ul>
              {data?.connection.configured && <p>Targeted product checks under advanced settings still work.</p>}
            </div>
          ) : data && (
            <p className="text-slate-600">
              {data.nextIsFull || full
                ? 'The next sync is full: it lists every product Schneider offers Chadwick and refreshes those in the catalogue.'
                : 'The next sync is incremental: what Schneider reports as changed since the last completed sync, and anything that failed or was edited. Only a full sync refreshes every product and price.'}
            </p>
          )}
        </div>
        {failed && <p role="alert" className="text-red-700">Status couldn’t be loaded. <button type="button" className={textLink} onClick={() => void load()}>Try again</button></p>}
        {approvals && (
          <ul className="space-y-1 text-slate-600">
            {!approvals.metadataRetention && <li>Keeping supplier data is not approved: a sync reports counts, saves nothing from Schneider and is always full.</li>}
            {approvals.metadataRetention && !approvals.metadataAutoApply && <li>Supplier changes wait in the review queue until automatic updates are approved.</li>}
            {!approvals.priceRetention && <li>Prices are not requested until price storage is approved.</li>}
          </ul>
        )}

        {job && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p role="status" className="font-medium text-slate-900">
              {job.interrupted ? 'Interrupted by a server restart' : `${job.full ? 'Full' : 'Incremental'} sync ${statuses[job.status].toLowerCase()}`}
              {job.reasonCode && !job.interrupted ? <span className="font-normal text-slate-600">. {reasons[job.reasonCode] ?? job.reasonCode}</span> : null}
              {job.waitUntil && working ? <span className="font-normal text-slate-600"> Waiting until {formatDateTime(job.waitUntil)}.</span> : null}
            </p>
            {job.phase === 'LISTING' && working ? (
              <p className="text-slate-600">Retrieving Schneider’s {job.full ? 'product list' : 'changes'}…</p>
            ) : job.phase === 'PRODUCTS' && (
              <>
                <progress aria-label="Synchronisation progress" max={job.total || 1} value={job.total ? job.processed : 1}
                  className="h-1.5 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-value]:bg-blue-600" />
                <dl className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
                  {([['Processed', job.processed], ['Remaining', Math.max(job.total - job.processed, 0)], ['Details saved', job.updated],
                    ['Prices recorded', job.priced], ['Failed', job.failed], ['New review items', job.review],
                    [job.listed ? 'New at Schneider' : 'New at Schneider (not checked)', job.discovered], ['No longer listed', job.removed],
                    ['Unchanged, not rechecked', job.skipped]] as const).map(([label, value]) => (
                    <div key={label} className="flex gap-1.5">
                      <dt className="text-slate-600">{label}</dt>
                      <dd className={cn('font-semibold', label === 'Failed' && value > 0 ? 'text-red-700' : 'text-slate-950')}>{formatNumber(value)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            {!job.listed && <p className="max-w-prose text-amber-800">{listIssues[job.listIssue ?? ''] ?? listIssues.UNREADABLE}</p>}
            {open && (
              <div className="flex flex-wrap gap-2">
                {working && <Button variant="outline" size="sm" disabled={busy} onClick={() => void act({ action: 'pause', jobId: job.id })}>Pause</Button>}
                {!working && <Button variant="outline" size="sm" disabled={busy || !data?.connection.configured} onClick={() => void act({ action: 'resume', jobId: job.id })}>Resume</Button>}
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
                  if (window.confirm('Cancel this synchronisation? Batches already saved are kept.')) void act({ action: 'cancel', jobId: job.id });
                }}>Cancel</Button>
              </div>
            )}
          </div>
        )}
        <p role="status" className="text-slate-700 empty:hidden">{message}</p>
      </section>

      <section aria-labelledby="review-heading" className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="review-heading" className="text-sm font-semibold text-slate-950">Review queue <span className="font-normal text-slate-600">({plural(reviewTotal, 'exception')}{newProducts ? `, ${plural(newProducts, 'new product')}` : ''})</span></h2>
          {reviewTotal + newProducts > 0 && (
            <select aria-label="Filter review queue" className={control} value={kind} onChange={event => setKind(event.target.value as Kind | '')}>
              <option value="">Most urgent first</option>
              {(Object.keys(kinds) as Kind[]).filter(key => data?.reviewCounts[key]).map(key => (
                <option key={key} value={key}>{kinds[key]} ({formatNumber(data!.reviewCounts[key]!)})</option>
              ))}
            </select>
          )}
        </div>
        <div className={panel}>
          {!reviews.length ? <p className="p-4 text-sm text-slate-600">Nothing needs a decision. New products, description conflicts, lifecycle changes and price approvals appear here.</p> : (
            <Table aria-label="Review queue">
              <TableHeader>
                <TableRow className="border-slate-200">
                  <TableHead scope="col" className={head}>Reference</TableHead>
                  <TableHead scope="col" className={head}>What needs a decision</TableHead>
                  <TableHead scope="col" className={head}><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reviews.map(item => (
                  <TableRow key={item.id} className="border-slate-100">
                    <TableCell className={cn(cell, 'font-mono text-xs font-semibold')}>{item.reference}</TableCell>
                    <TableCell className={cn(cell, 'w-full whitespace-normal text-slate-700')}>
                      <Badge variant="outline" className="mr-2">{kinds[item.kind]}</Badge>{item.detail}
                    </TableCell>
                    <TableCell className={cn(cell, 'text-right whitespace-nowrap')}>
                      <div className="flex flex-col items-end gap-1 sm:flex-row sm:justify-end">
                      <Button variant="outline" size="sm" onClick={() => (item.kind === 'PRICE' ? onPrice : onReview)(item.reference)}>Review</Button>
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => void act({ action: 'dismiss', ids: [item.id] })}>Dismiss</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        {reviewTotal + newProducts > (data?.reviews.length ?? 0) && <p className="text-sm text-slate-600">Showing the first {formatNumber(data!.reviews.length)}. More appear as these are cleared.</p>}
      </section>

      <section aria-labelledby="jobs-heading" className="space-y-2">
        <h2 id="jobs-heading" className="text-sm font-semibold text-slate-950">Synchronisation history</h2>
        <SyncJobHistory jobs={data?.history ?? []} onChanged={() => void load()} />
      </section>

      <Collapsible open={advanced} onOpenChange={setAdvanced} className="space-y-4">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" aria-expanded={advanced}>{advanced ? 'Hide' : 'Show'} advanced settings and targeted checks</Button>
        </CollapsibleTrigger>
        {/* Kept mounted so a preview in progress survives closing the section. */}
        <CollapsibleContent forceMount className="space-y-6 data-[state=closed]:hidden">
          {settings && (
            <form onSubmit={saveSettings} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
              <h2 className="font-semibold text-slate-950">API limits</h2>
              <p className="max-w-prose text-slate-600">These are Q2C’s own limits, not Schneider quotas. They apply to syncs, targeted checks and price checks together; a sync leaves a tenth of the day’s allowance for checks. Used today: {formatNumber(data!.requestsToday)}.</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {(Object.keys(settingLabels) as (keyof SyncSettings)[]).map(key => {
                  const [label, min, max] = settingLabels[key];
                  return (
                    <label key={key} className="grid content-between gap-1 text-slate-700">
                      {label}
                      <input type="number" required min={min} max={max} value={Number.isNaN(settings[key]) ? '' : settings[key]}
                        onChange={event => setDraft({ ...settings, [key]: event.target.valueAsNumber })} className={control} />
                    </label>
                  );
                })}
              </div>
              <label className="flex items-center gap-2 text-slate-700">
                <input type="checkbox" checked={full} onChange={event => setFull(event.target.checked)} />
                Make the next Sync now a full sync
              </label>
              <Button type="submit" variant="outline" size="sm" disabled={!draft || busy}>Save limits</Button>
            </form>
          )}
          {children}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
