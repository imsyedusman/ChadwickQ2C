'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  History,
  Info,
  Pause,
  Play,
  Plug,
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatNumber, plural } from '@/lib/format';
import type { schneiderStatus } from '@/lib/suppliers/preview-service';
import type { syncStatus, SyncSettings } from '@/lib/suppliers/sync-job';
import { msToSeconds, secondsToMs, syncJobStatusLabel, syncProgress } from '@/lib/suppliers/sync-summary';
import { cn } from '@/lib/utils';
import { BrandLogo } from './BrandLogo';
import { ConfirmDialog } from './ConfirmDialog';
import { cell, head, panel, textLink } from './styles';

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
  CHANGES_UNAVAILABLE: 'Schneider’s change list could not be read. Select Full sync instead.',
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
  BULK_NOT_APPROVED: 'Bulk synchronisation has not been approved on this server.',
  SYNC_ALREADY_RUNNING: 'Another synchronisation is running or paused.',
  SYNC_STOPPING: 'The current batch is still finishing. Try again in a moment.',
  INVALID_STATE: 'The synchronisation has already moved on. The latest status is shown.',
  INVALID_SETTINGS: 'A limit is outside its allowed range.',
  INVALID_CONFIG: 'Schneider settings are missing or invalid on the server.',
};

interface LimitField {
  key: keyof SyncSettings;
  label: string;
  min: number;
  max: number;
  step: number;
  seconds?: boolean;
}

const limitFields: LimitField[] = [
  { key: 'batchSize', label: 'References per request', min: 1, max: 10, step: 1 },
  { key: 'concurrency', label: 'Requests at once', min: 1, max: 4, step: 1 },
  { key: 'intervalMs', label: 'Detail cooldown (s)', min: 0, max: 30, step: 0.05, seconds: true },
  { key: 'priceIntervalMs', label: 'Price cooldown (s)', min: 0, max: 30, step: 0.05, seconds: true },
  { key: 'requestBudget', label: 'Requests per day', min: 50, max: 200_000, step: 50 },
];

interface Props {
  active: boolean;
  /** Set when a product is to be checked individually; opens the advanced section. */
  request: { reference: string } | null;
  onReview: (reference: string) => void;
  onPrice: (reference: string) => void;
  onShowHistory?: () => void;
  /** The targeted product check. */
  children: ReactNode;
}

export function SyncNowView({ active, request, onReview, onPrice, onShowHistory, children }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [mode, setMode] = useState<'changes' | 'full'>('changes');
  const [kind, setKind] = useState<Kind | ''>('');
  const [draft, setDraft] = useState<SyncSettings | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [connectionCheck, setConnectionCheck] = useState<'testing' | { ok: boolean; text: string } | null>(null);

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

  async function testConnection() {
    setConnectionCheck('testing');
    try {
      const response = await fetch('/api/admin/catalogue/supplier-sync/test', { method: 'POST' });
      if (!response.ok) throw new Error();
      const body = await response.json();
      setConnectionCheck(body.ok
        ? { ok: true, text: `Credentials accepted in ${formatNumber(body.milliseconds)} ms. Buyer catalogue access is confirmed by a preview or sync.` }
        : { ok: false, text: body.message || 'Connection check failed.' });
    } catch {
      setConnectionCheck({ ok: false, text: 'The connection test could not run.' });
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
  const changesOnlyAvailable = Boolean(data && !data.nextIsFull && data.approvals.metadataRetention);
  const effectiveMode: 'changes' | 'full' = changesOnlyAvailable ? mode : 'full';

  // Why Sync now cannot be used, in plain language without exposing server variable names.
  const blockers = data ? [
    data.approvals.bulk ? null : 'Bulk synchronisation requires written approval from Schneider and must be enabled by a server administrator.',
    data.connection.configured ? null : `${plural(data.connection.missing.length, 'required Schneider server setting')} ${data.connection.missing.length === 1 ? 'is' : 'are'} missing. Ask a server administrator to complete the API configuration.`,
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
      <section aria-labelledby="sync-heading" className="space-y-4 rounded-xl border border-border bg-card p-5 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 id="sync-heading" className="flex items-center gap-2 text-base font-semibold text-foreground">
              <BrandLogo brand="Schneider Electric" />
            </h2>
            {data ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                {!data.connection.configured ? (
                  <span className="font-medium text-red-700 dark:text-red-300">
                    Not configured ({plural(data.connection.missing.length, 'server setting')} missing)
                  </span>
                ) : connectionCheck && connectionCheck !== 'testing' && connectionCheck.ok ? (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="size-3.5" />
                    Connection verified ({data.connection.environment})
                  </span>
                ) : connectionCheck && connectionCheck !== 'testing' && !connectionCheck.ok ? (
                  <span className="font-medium text-red-700 dark:text-red-300">
                    Connection check failed ({data.connection.environment})
                  </span>
                ) : (
                  <span>
                    Credentials configured ({data.connection.environment}) · Connection not yet verified
                  </span>
                )}
                <span className="text-slate-300">·</span>
                <span>
                  Last successful sync:{' '}
                  <span className="font-medium text-foreground">
                    {data.lastSuccessAt ? formatDateTime(data.lastSuccessAt) : 'never'}
                  </span>
                </span>
              </div>
            ) : !failed && <p role="status" className="text-muted-foreground">Loading synchronisation status…</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!data?.connection.configured || connectionCheck === 'testing' || working}
              onClick={() => void testConnection()}
            >
              <Plug className="size-3.5" />
              {connectionCheck === 'testing' ? 'Testing…' : 'Test connection'}
            </Button>
            <Button
              className="bg-primary hover:bg-primary-hover"
              disabled={!data || busy || holdsSlot || blockers.length > 0}
              aria-describedby="sync-explanation"
              onClick={() => void act({ action: 'start', full: effectiveMode === 'full' })}
            >
              <RefreshCw className={cn('size-4', working && 'animate-spin')} />
              Sync now
            </Button>
          </div>
        </div>

        {connectionCheck && connectionCheck !== 'testing' && (
          <p role="status" className={cn('text-xs', connectionCheck.ok ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-300')}>
            {connectionCheck.text}
          </p>
        )}

        {data?.coverage && (
          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/50 px-4 py-3 sm:grid-cols-4 tabular-nums">
            <div>
              <dt className="text-xs text-muted-foreground">Schneider products</dt>
              <dd className="text-base font-semibold text-foreground">{formatNumber(data.coverage.existing)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Synchronised</dt>
              <dd className="text-base font-semibold text-foreground">{formatNumber(data.coverage.synchronised)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Pending</dt>
              <dd className="text-base font-semibold text-foreground">{formatNumber(data.coverage.pending)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Requiring review</dt>
              <dd className={cn('text-base font-semibold', data.coverage.requiringReview > 0 ? 'text-amber-800 dark:text-amber-300' : 'text-foreground')}>
                {formatNumber(data.coverage.requiringReview)}
              </dd>
            </div>
          </dl>
        )}

        {data && blockers.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <div className="space-y-1">
              <div role="radiogroup" aria-label="Synchronisation mode" className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5">
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveMode === 'changes'}
                  disabled={!changesOnlyAvailable || holdsSlot}
                  onClick={() => setMode('changes')}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                    effectiveMode === 'changes' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                    (!changesOnlyAvailable || holdsSlot) && 'cursor-not-allowed opacity-50',
                  )}
                >
                  Changes only
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveMode === 'full'}
                  disabled={holdsSlot}
                  onClick={() => setMode('full')}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                    effectiveMode === 'full' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                    holdsSlot && 'cursor-not-allowed opacity-50',
                  )}
                >
                  Full sync
                </button>
              </div>
              <p id="sync-explanation" className="max-w-prose text-xs text-muted-foreground">
                {effectiveMode === 'full'
                  ? (data.nextIsFull
                    ? 'Full sync is required until a completed sync with metadata retention establishes a checkpoint.'
                    : 'Lists every product Schneider offers Chadwick and refreshes all matching catalogue products and prices.')
                  : 'Checks products Schneider reports as changed since the last completed sync, plus any failed or recently edited items.'}
              </p>
            </div>
            {onShowHistory && (
              <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={onShowHistory}>
                <History className="size-3.5" />
                View history &amp; rollback
              </Button>
            )}
          </div>
        )}

        <div id={blockers.length > 0 ? 'sync-explanation' : undefined} className="space-y-2">
          {blockers.length > 0 ? (
            <Alert className="border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/40 text-amber-950 [&>svg]:text-amber-700 dark:text-amber-300">
              <AlertTriangle className="size-4" />
              <AlertTitle>Sync now is unavailable</AlertTitle>
              <AlertDescription className="text-amber-900 dark:text-amber-300">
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
          ) : gateNotes.length > 0 && (
            <Alert className="border-border bg-muted/50 text-foreground [&>svg]:text-muted-foreground">
              <Info className="size-4" />
              <AlertTitle className="text-xs font-medium uppercase tracking-wide text-foreground/85">Approval gates active</AlertTitle>
              <AlertDescription className="text-muted-foreground">
                <ul className="list-disc space-y-0.5 pl-4">
                  {gateNotes.map(note => <li key={note}>{note}</li>)}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          {blockers.length > 0 && onShowHistory && data && data.history.length > 0 && (
            <div>
              <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={onShowHistory}>
                <History className="size-3.5" />
                View synchronisation history &amp; rollback
              </Button>
            </div>
          )}
        </div>

        {failed && (
          <Alert variant="destructive" className="border-red-200 dark:border-red-800/60 bg-red-50/70 dark:bg-red-950/40">
            <AlertTriangle className="size-4" />
            <AlertTitle>Status couldn’t be loaded</AlertTitle>
            <AlertDescription>
              <button type="button" className={textLink} onClick={() => void load()}>Try again</button>
            </AlertDescription>
          </Alert>
        )}

        {job && (
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                <span>
                  {job.interrupted
                    ? `${job.full ? 'Full' : 'Changes only'} sync interrupted by a server restart`
                    : `${job.full ? 'Full' : 'Changes only'} sync ${syncJobStatusLabel(job).toLowerCase()}`}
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
              <p className="max-w-prose text-muted-foreground">
                {job.reasonCode && !job.interrupted ? (reasons[job.reasonCode] ?? job.reasonCode) : null}
                {job.waitUntil && working ? ` Waiting until ${formatDateTime(job.waitUntil)}.` : null}
              </p>
            )}

            {job.phase === 'LISTING' && working ? (
              <p className="text-muted-foreground">Retrieving Schneider’s {job.full ? 'product list' : 'changes'}…</p>
            ) : job.phase === 'PRODUCTS' && progress && (
              <div className="space-y-2.5">
                <progress
                  aria-label="Synchronisation progress"
                  max={progress.max}
                  value={progress.value}
                  className="h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
                />
                <dl className="flex flex-wrap gap-x-6 gap-y-1.5 tabular-nums">
                  {metrics.map(([label, value, isError]) => (
                    <div key={label} className="flex items-baseline gap-1.5">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className={cn('font-semibold', isError ? 'text-red-700 dark:text-red-300' : 'text-foreground')}>
                        {formatNumber(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {job.phase === 'PRODUCTS' && !job.listed && (
              <Alert className="border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/40 text-amber-950 [&>svg]:text-amber-700 dark:text-amber-300">
                <AlertTriangle className="size-4" />
                <AlertDescription className="text-amber-900 dark:text-amber-300">
                  {listIssues[job.listIssue ?? ''] ?? listIssues.UNREADABLE}
                </AlertDescription>
              </Alert>
            )}
          </div>
        )}
        <p role="status" className="text-foreground/85 empty:hidden">{message}</p>
      </section>

      <section aria-labelledby="review-heading" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="review-heading" className="text-sm font-semibold text-foreground">
            Review queue{' '}
            <span className="font-normal text-muted-foreground">
              ({plural(reviewTotal, 'exception')}{newProducts ? `, ${plural(newProducts, 'new product')}` : ''})
            </span>
          </h2>
          {reviewTotal + newProducts > 0 && (
            <Select value={kind || 'ALL'} onValueChange={value => setKind(value === 'ALL' ? '' : value as Kind)}>
              <SelectTrigger aria-label="Filter review queue" size="sm" className="w-56 bg-card">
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
            <p className="p-4 text-sm text-muted-foreground">
              Nothing needs a decision. Description conflicts, lifecycle changes, price approvals and new Schneider products appear here.
            </p>
          ) : (
            <Table aria-label="Review queue">
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead scope="col" className={head}>Reference</TableHead>
                  <TableHead scope="col" className={head}>What needs a decision</TableHead>
                  <TableHead scope="col" className={head}><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reviews.map(item => (
                  <TableRow key={item.id} className="border-border">
                    <TableCell className={cn(cell, 'font-mono text-xs font-semibold text-foreground')}>{item.reference}</TableCell>
                    <TableCell className={cn(cell, 'w-full whitespace-normal text-foreground/85')}>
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
          <p className="text-sm text-muted-foreground">Showing the first {formatNumber(data!.reviews.length)}. More appear as these are cleared.</p>
        )}
      </section>

      <Collapsible open={advanced} onOpenChange={setAdvanced} className="space-y-4">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" aria-expanded={advanced} className="text-foreground/85">
            <SlidersHorizontal className="size-4" />
            {advanced ? 'Hide' : 'Show'} advanced settings and targeted checks
            {advanced ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </Button>
        </CollapsibleTrigger>
        {/* Kept mounted so a preview in progress survives closing the section. */}
        <CollapsibleContent forceMount className="space-y-6 data-[state=closed]:hidden">
          {settings && (
            <form onSubmit={saveSettings} className="space-y-4 rounded-xl border border-border bg-card p-5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold text-foreground">API limits</h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Requests used today: <span className="font-semibold text-foreground">{formatNumber(data!.requestsToday)}</span> / {formatNumber(settings.requestBudget)}
                </p>
              </div>
              <p className="max-w-prose text-muted-foreground">
                These are Q2C’s own local limits, not Schneider quotas. They apply across bulk syncs, targeted checks and price checks; a bulk sync reserves a tenth of the daily allowance for administrator checks.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {limitFields.map(field => {
                  const raw = settings[field.key];
                  const displayValue = Number.isNaN(raw) ? '' : (field.seconds ? msToSeconds(raw) : raw);
                  return (
                    <label key={field.key} className="grid content-between gap-1.5 text-xs font-medium text-foreground/85">
                      {field.label}
                      <Input
                        type="number"
                        required
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        value={displayValue}
                        onChange={event => {
                          const parsed = event.target.valueAsNumber;
                          setDraft({
                            ...settings,
                            [field.key]: Number.isNaN(parsed) ? Number.NaN : (field.seconds ? secondsToMs(parsed) : parsed),
                          });
                        }}
                        className="bg-card tabular-nums"
                      />
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end border-t border-border pt-3">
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
        description="Stops the running job. Batches already saved are kept and can still be rolled back from the History tab."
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
