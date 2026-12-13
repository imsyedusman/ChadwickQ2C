'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Info,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatNumber, plural } from '@/lib/format';
import type { schneiderStatus } from '@/lib/suppliers/preview-service';
import type { syncStatus, SyncSettings } from '@/lib/suppliers/sync-job';
import { syncJobStatusLabel, syncProgress } from '@/lib/suppliers/sync-summary';
import { cn } from '@/lib/utils';
import { BrandLogo } from './BrandLogo';
import { ConfirmDialog } from './ConfirmDialog';
import { cell, head, panel, textLink } from './styles';
import { SyncJobHistory } from './SyncJobHistory';

type Loaded = Awaited<ReturnType<typeof syncStatus>> & { connection: ReturnType<typeof schneiderStatus> };
type Kind = Loaded['reviews'][number]['kind'];

const endpoint = '/api/admin/catalogue/schneider-sync';
const kinds: Record<Kind, string> = {
  NEW_PRODUCT: 'New product', REMOVED: 'No longer listed', METADATA: 'Supplier details', TEXT: 'Description conflict',
  LIFECYCLE: 'Lifecycle change', IDENTITY: 'Identity', PRICE: 'Price approval',
};
const reasons: Record<string, string> = {
  BY_ADMINISTRATOR: 'Paused by an administrator.',
  BUDGET: 'Today’s Schneider request allowance is used up. Resume tomorrow, or raise the daily allowance in advanced settings.',
  CHANGES_UNAVAILABLE: 'Schneider’s change list could not be read. Run a full sync from advanced settings instead.',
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
  const [confirmCancel, setConfirmCancel] = useState(false);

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
    data.approvals.bulk ? null : 'Bulk synchronisation is gated until Schneider approves bulk requests in writing (SCHNEIDER_BULK_SYNC_APPROVED=true).',
    data.connection.configured ? null : `Server settings are missing: ${data.connection.missing.join(', ')}.`,
  ].filter((item): item is string => item !== null) : [];

  const gateNotes = approvals && blockers.length === 0 ? [
    !approvals.metadataRetention ? 'Metadata retention is off: this run counts changes, saves nothing from Schneider, and always runs as a full sync.' : null,
    approvals.metadataRetention && !approvals.metadataAutoApply ? 'Automatic metadata updates are off: routine supplier details wait in the review queue.' : null,
    !approvals.priceRetention ? 'Price retention is off: NetPrice requests are skipped.' : null,
    approvals.priceRetention && !approvals.priceAutoApply ? 'Automatic price application is off: price differences require approval in Pricing.' : null,
  ].filter((item): item is string => item !== null) : [];

  // New products are a discovery list, not an exception, and can run to thousands.
  const newProducts = data?.reviewCounts.NEW_PRODUCT ?? 0;
  const reviewTotal = Object.values(data?.reviewCounts ?? {}).reduce((sum, count) => sum + (count ?? 0), 0) - newProducts;
  const settings = draft ?? data?.settings;
  const progress = job ? syncProgress(job) : null;

  const metrics: Array<[string, number, boolean?]> = job && job.phase === 'PRODUCTS' ? [
    ['Checked', job.processed],
    ['Remaining', Math.max(job.total - job.processed, 0)],
    ['Details saved', job.updated],
    ...(job.priced > 0 || approvals?.priceRetention ? [['Prices recorded', job.priced] as [string, number]] : []),
    ...(job.costsApplied > 0 ? [['Costs updated', job.costsApplied] as [string, number]] : []),
    ...(job.failed > 0 ? [['Failed', job.failed, true] as [string, number, boolean]] : []),
    ['New review items', job.review],
    ...(job.listed ? [['New at Schneider', job.discovered] as [string, number]] : []),
    ...(job.listed && job.removed > 0 ? [['No longer listed', job.removed] as [string, number]] : []),
    ...(job.skipped > 0 ? [['Unchanged', job.skipped] as [string, number]] : []),
  ] : [];

  return (
    <div className="space-y-6">
      <section aria-labelledby="sync-heading" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 id="sync-heading" className="flex items-center gap-2 text-base font-semibold text-slate-950">
              <BrandLogo brand="Schneider Electric" />
            </h2>
            {data ? (
              <p className="text-slate-600">
                {data.connection.configured
                  ? `Connected (${data.connection.environment})`
                  : <span className="font-medium text-red-700">Not configured ({plural(data.connection.missing.length, 'server setting')} missing)</span>}
                <span className="mx-1.5 text-slate-300">·</span>
                Last successful sync: <span className="font-medium text-slate-800">{data.lastSuccessAt ? formatDateTime(data.lastSuccessAt) : 'never'}</span>
              </p>
            ) : !failed && <p role="status" className="text-slate-600">Loading synchronisation status…</p>}
          </div>
          <Button
            className="bg-blue-700 hover:bg-blue-800"
            disabled={!data || busy || holdsSlot || blockers.length > 0}
            aria-describedby="sync-explanation"
            onClick={() => void act({ action: 'start', full })}
          >
            <RefreshCw className={cn('size-4', working && 'animate-spin')} />
            Sync now
          </Button>
        </div>

        <div id="sync-explanation" className="space-y-3">
          {blockers.length > 0 ? (
            <Alert className="border-amber-200 bg-amber-50/70 text-amber-950 [&>svg]:text-amber-700">
              <AlertTriangle className="size-4" />
              <AlertTitle>Sync now is unavailable</AlertTitle>
              <AlertDescription className="text-amber-900">
                <ul className="list-disc space-y-1 pl-4">
                  {blockers.map(reason => <li key={reason}>{reason}</li>)}
                </ul>
                {data?.connection.configured && (
                  <p className="mt-1 text-amber-950">
                    Targeted product checks (up to 20 references) under advanced settings remain available.
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : data && (
            <div className="space-y-2">
              <p className="max-w-prose text-slate-600">
                {data.nextIsFull || full
                  ? 'Next run: full sync. Lists every product Schneider offers Chadwick and refreshes all matching catalogue products.'
                  : 'Next run: incremental sync. Checks products Schneider reports as changed since the last completed sync, plus any failed or recently edited items. Choose a full sync in advanced settings to refresh every product and price.'}
              </p>
              {gateNotes.length > 0 && (
                <Alert className="border-slate-200 bg-slate-50/80 text-slate-800 [&>svg]:text-slate-500">
                  <Info className="size-4" />
                  <AlertTitle className="text-xs font-medium uppercase tracking-wide text-slate-700">Approval gates active</AlertTitle>
                  <AlertDescription className="text-slate-600">
                    <ul className="list-disc space-y-0.5 pl-4">
                      {gateNotes.map(note => <li key={note}>{note}</li>)}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </div>

        {failed && (
          <Alert variant="destructive" className="border-red-200 bg-red-50/70">
            <AlertTriangle className="size-4" />
            <AlertTitle>Status couldn’t be loaded</AlertTitle>
            <AlertDescription>
              <button type="button" className={textLink} onClick={() => void load()}>Try again</button>
            </AlertDescription>
          </Alert>
        )}

        {job && (
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                <span>
                  {job.interrupted
                    ? `${job.full ? 'Full' : 'Incremental'} sync interrupted by a server restart`
                    : `${job.full ? 'Full' : 'Incremental'} sync ${syncJobStatusLabel(job).toLowerCase()}`}
                </span>
                {job.phase === 'PRODUCTS' && progress && (
                  <Badge variant="secondary" className="tabular-nums font-medium">
                    {progress.percent}%
                  </Badge>
                )}
              </p>
              {open && (
                <div className="flex flex-wrap items-center gap-2">
                  {working && (
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => void act({ action: 'pause', jobId: job.id })}>
                      <Pause className="size-3.5" />
                      Pause
                    </Button>
                  )}
                  {!working && (
                    <Button variant="outline" size="sm" disabled={busy || !data?.connection.configured} onClick={() => void act({ action: 'resume', jobId: job.id })}>
                      <Play className="size-3.5" />
                      Resume
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmCancel(true)}>
                    <X className="size-3.5" />
                    Cancel
                  </Button>
                </div>
              )}
            </div>

            {((job.reasonCode && !job.interrupted) || (job.waitUntil && working)) && (
              <p className="max-w-prose text-slate-600">
                {job.reasonCode && !job.interrupted ? (reasons[job.reasonCode] ?? job.reasonCode) : null}
                {job.waitUntil && working ? ` Waiting until ${formatDateTime(job.waitUntil)}.` : null}
              </p>
            )}

            {job.phase === 'LISTING' && working ? (
              <p className="text-slate-600">Retrieving Schneider’s {job.full ? 'product list' : 'changes'}…</p>
            ) : job.phase === 'PRODUCTS' && progress && (
              <div className="space-y-2.5">
                <progress
                  aria-label="Synchronisation progress"
                  max={progress.max}
                  value={progress.value}
                  className="h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-value]:bg-blue-600"
                />
                <dl className="flex flex-wrap gap-x-6 gap-y-1.5 tabular-nums">
                  {metrics.map(([label, value, isError]) => (
                    <div key={label} className="flex items-baseline gap-1.5">
                      <dt className="text-slate-600">{label}</dt>
                      <dd className={cn('font-semibold', isError ? 'text-red-700' : 'text-slate-950')}>
                        {formatNumber(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {job.phase === 'PRODUCTS' && !job.listed && (
              <Alert className="border-amber-200 bg-amber-50/70 text-amber-950 [&>svg]:text-amber-700">
                <AlertTriangle className="size-4" />
                <AlertDescription className="text-amber-900">
                  {listIssues[job.listIssue ?? ''] ?? listIssues.UNREADABLE}
                </AlertDescription>
              </Alert>
            )}
          </div>
        )}
        <p role="status" className="text-slate-700 empty:hidden">{message}</p>
      </section>

      <section aria-labelledby="review-heading" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="review-heading" className="text-sm font-semibold text-slate-950">
            Review queue{' '}
            <span className="font-normal text-slate-600">
              ({plural(reviewTotal, 'exception')}{newProducts ? `, ${plural(newProducts, 'new product')}` : ''})
            </span>
          </h2>
          {reviewTotal + newProducts > 0 && (
            <Select value={kind || 'ALL'} onValueChange={value => setKind(value === 'ALL' ? '' : value as Kind)}>
              <SelectTrigger aria-label="Filter review queue" size="sm" className="w-56 bg-white">
                <SelectValue placeholder="Most urgent first" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Most urgent first</SelectItem>
                {(Object.keys(kinds) as Kind[]).filter(key => data?.reviewCounts[key]).map(key => (
                  <SelectItem key={key} value={key}>
                    {kinds[key]} ({formatNumber(data!.reviewCounts[key]!)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <div className={panel}>
          {!reviews.length ? (
            <p className="p-4 text-sm text-slate-600">
              Nothing needs a decision. Description conflicts, lifecycle changes, price approvals and new Schneider products appear here.
            </p>
          ) : (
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
                    <TableCell className={cn(cell, 'font-mono text-xs font-semibold text-slate-900')}>{item.reference}</TableCell>
                    <TableCell className={cn(cell, 'w-full whitespace-normal text-slate-700')}>
                      <Badge variant="outline" className="mr-2 font-medium">{kinds[item.kind]}</Badge>
                      {item.detail}
                    </TableCell>
                    <TableCell className={cn(cell, 'text-right whitespace-nowrap')}>
                      <div className="flex flex-col items-end gap-1 sm:flex-row sm:justify-end">
                        <Button variant="outline" size="sm" onClick={() => (item.kind === 'PRICE' ? onPrice : onReview)(item.reference)}>
                          Review
                        </Button>
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void act({ action: 'dismiss', ids: [item.id] })}>
                          Dismiss
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        {reviewTotal + newProducts > (data?.reviews.length ?? 0) && (
          <p className="text-sm text-slate-600">Showing the first {formatNumber(data!.reviews.length)}. More appear as these are cleared.</p>
        )}
      </section>

      <section aria-labelledby="jobs-heading" className="space-y-2">
        <h2 id="jobs-heading" className="text-sm font-semibold text-slate-950">Synchronisation history</h2>
        <SyncJobHistory jobs={data?.history ?? []} onChanged={() => void load()} />
      </section>

      <Collapsible open={advanced} onOpenChange={setAdvanced} className="space-y-4">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" aria-expanded={advanced} className="text-slate-700">
            <SlidersHorizontal className="size-4" />
            {advanced ? 'Hide' : 'Show'} advanced settings and targeted checks
            {advanced ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </Button>
        </CollapsibleTrigger>
        {/* Kept mounted so a preview in progress survives closing the section. */}
        <CollapsibleContent forceMount className="space-y-6 data-[state=closed]:hidden">
          {settings && (
            <form onSubmit={saveSettings} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold text-slate-950">Sync options &amp; API limits</h2>
                <p className="text-xs text-slate-600 tabular-nums">
                  Requests used today: <span className="font-semibold text-slate-900">{formatNumber(data!.requestsToday)}</span> / {formatNumber(settings.requestBudget)}
                </p>
              </div>
              <p className="max-w-prose text-slate-600">
                These are Q2C’s own local limits, not Schneider quotas. They apply across bulk syncs, targeted checks and price checks; a bulk sync reserves a tenth of the daily allowance for administrator checks.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {(Object.keys(settingLabels) as (keyof SyncSettings)[]).map(key => {
                  const [label, min, max] = settingLabels[key];
                  return (
                    <label key={key} className="grid content-between gap-1.5 text-xs font-medium text-slate-700">
                      {label}
                      <Input
                        type="number"
                        required
                        min={min}
                        max={max}
                        value={Number.isNaN(settings[key]) ? '' : settings[key]}
                        onChange={event => setDraft({ ...settings, [key]: event.target.valueAsNumber })}
                        className="bg-white tabular-nums"
                      />
                    </label>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <label className="flex cursor-pointer items-center gap-2.5 text-slate-700">
                  <Switch checked={full} onCheckedChange={setFull} />
                  <span>Make the next Sync now a full sync</span>
                </label>
                <Button type="submit" variant="outline" size="sm" disabled={!draft || busy}>
                  Save limits
                </Button>
              </div>
            </form>
          )}
          {children}
        </CollapsibleContent>
      </Collapsible>

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this synchronisation?"
        description="Stops the running job. Batches already saved are kept and can still be rolled back from history."
        confirmLabel="Cancel sync"
        destructive
        busy={busy}
        onConfirm={() => {
          if (job) void act({ action: 'cancel', jobId: job.id });
        }}
      />
    </div>
  );
}
