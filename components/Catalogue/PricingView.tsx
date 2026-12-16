'use client';

import { supplierPriceState } from '@/lib/catalogue-cost';
import { verificationGate } from '@/lib/suppliers/pricing';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '@/components/Admin/AdminPrimitives';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatMoney, plural } from '@/lib/format';
import { actionLabels, blockerLabels, errorMessages, freshnessLabels } from '@/lib/suppliers/pricing-labels';
import { parseReferences } from '@/lib/suppliers/references';
import { cn } from '@/lib/utils';
import { cell, control, head, panel } from './styles';

interface Row {
  catalogueId: string; reference: string; description: string; approvedCost: number | null; approvedAt: string | null;
  policy: { mode: string; manualException: boolean; maxPercent: number | null; maxAbsolute: number | null; revision: number } | null;
  latest: null | { id: string; netAmount: number | null; currency: string; retrievedAt: string; sourcePriceDate: string | null; source: string };
  comparison: null | { comparable: boolean; noApprovedCost: boolean; delta: number | null; percent: number | null; direction: string };
  blockers: null | { hard: string[]; unverified: string[] }; action: string | null;
  freshness: { level: keyof typeof freshnessLabels; ageHours: number | null }; catalogueUpdatedAt: string;
}
interface Listing { rows: Row[]; ready: boolean; retentionApproved: boolean; automaticEnabled: boolean; configured: boolean; missing: string[]; environment: string }
interface Check { reference: string; status: string; code?: string; stored: boolean; netAmount?: number; comparison?: Row['comparison']; blockers?: Row['blockers'] }

const filters = [['all', 'All'], ['changed', 'Changed'], ['approval', 'Needs approval'], ['stale', 'Stale'], ['blocked', 'Blocked']] as const;
const freshnessStyle = { fresh: 'text-emerald-800 dark:text-emerald-300', aging: 'text-amber-800 dark:text-amber-300', stale: 'text-red-800 dark:text-red-300', unknown: 'text-muted-foreground' };
const sign = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '') ;

export function SupplierPrice({ amount }: { amount: number | null | undefined }) {
  const state = supplierPriceState(amount);
  if (state === 'missing') return <span className="text-muted-foreground">No price returned</span>;
  if (state === 'zero') return <span className="text-amber-800 dark:text-amber-300">Supplier quoted $0.00</span>;
  return <>{formatMoney(amount!)}</>;
}

export function ChangeIndicator({ comparison }: { comparison: Row['comparison'] }) {
  if (!comparison?.comparable) return <span className="text-muted-foreground">Not comparable</span>;
  if (comparison.noApprovedCost || comparison.delta === null || comparison.percent === null) return <span className="text-muted-foreground">No approved cost</span>;
  if (comparison.direction === 'same') return <span className="text-muted-foreground">No change</span>;
  const up = comparison.direction === 'up';
  return (
    <span className={cn('tabular-nums', up ? 'text-red-800 dark:text-red-300' : 'text-emerald-800 dark:text-emerald-300')}>
      <span aria-hidden="true">{up ? '▲' : '▼'} </span>
      {sign(comparison.delta)}{formatMoney(Math.abs(comparison.delta))}
      <span className="text-muted-foreground"> ({sign(comparison.percent)}{Math.abs(comparison.percent).toFixed(2)}%)</span>
      <span className="sr-only">{up ? ' increase' : ' decrease'}</span>
    </span>
  );
}

export function PricingView({ request }: { request: { reference: string } | null }) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<Listing | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [notice, setNotice] = useState('');
  const [approving, setApproving] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);

  useEffect(() => { if (request?.reference) setInput(request.reference); }, [request]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/catalogue/pricing?' + new URLSearchParams({ filter, search }), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        setData(await response.json());
        setFailed(false);
      })
      .catch(error => { if (error.name !== 'AbortError') setFailed(true); });
    return () => controller.abort();
  }, [filter, search, version]);

  const reload = useCallback(() => { setSelected(new Set()); setVersion(value => value + 1); }, []);

  async function post(body: unknown) {
    const response = await fetch('/api/admin/catalogue/pricing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorMessages[result.code] ?? result.message ?? 'The request could not be completed.');
    return result;
  }

  async function runCheck() {
    const parsed = parseReferences(input);
    if (parsed.error) { setNotice(parsed.error); return; }
    setBusy(true); setNotice(''); setChecks(null);
    try {
      const result = await post({ action: 'check', references: parsed.references });
      setChecks(result.results);
      setNotice(result.stored ? '' : 'Prices were checked but not stored, so they cannot be approved yet.');
      if (result.stored) reload();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'The check failed.'); }
    finally { setBusy(false); }
  }

  const rows = data?.rows ?? [];
  const chosen = useMemo(() => rows.filter(row => selected.has(row.catalogueId)), [rows, selected]);
  const approvable = (row: Row) => Boolean(row.latest && row.comparison?.comparable && row.comparison.direction !== 'same' && !row.blockers?.hard.length);

  if (failed) return <AdminErrorState title="Pricing couldn’t load" description="Check your connection and try again." action={<Button variant="outline" size="sm" className="mt-2" onClick={() => { setFailed(false); setVersion(value => value + 1); }}>Try again</Button>} />;
  if (!data) return <AdminLoadingState label="Loading supplier pricing" />;

  return (
    <div className="space-y-5">
      <section aria-labelledby="price-check-heading" className="space-y-2">
        <h2 id="price-check-heading" className="text-sm font-semibold text-foreground">Check Schneider net prices</h2>
        <p className="max-w-prose text-sm text-muted-foreground">
          Reads the net price for up to 20 exact part numbers at quantity one. Nothing changes in the catalogue until you approve it.
          {!data.retentionApproved && ' Storing prices is off on this server, so results are shown once and cannot be approved.'}
          {!data.configured && ' Schneider settings are missing on the server.'}
        </p>
        <div className="flex flex-wrap items-start gap-2">
          <label className="sr-only" htmlFor="price-references">Part numbers</label>
          <textarea id="price-references" value={input} onChange={event => setInput(event.target.value)} rows={2} placeholder="LC1D09M7 TPRST025"
            className={cn(control, 'h-auto min-h-16 w-full max-w-md py-2 font-mono')} />
          <Button size="sm" disabled={busy || !input.trim() || !data.configured} onClick={runCheck}>{busy ? 'Checking…' : 'Check prices'}</Button>
        </div>
        {notice && <p role="status" className="text-sm text-foreground/85">{notice}</p>}
        {checks && (
          <ul className={cn(panel, 'divide-y divide-border text-sm')} aria-label="Check results">
            {checks.map(check => (
              <li key={check.reference} className="flex flex-wrap items-baseline justify-between gap-x-4 px-3 py-2">
                <span className="font-mono">{check.reference}</span>
                <span className="text-foreground/85">
                  {check.status === 'checked' ? <><SupplierPrice amount={check.netAmount} /> · <ChangeIndicator comparison={check.comparison ?? null} /></>
                    : check.status === 'unmatched' ? 'Not in the catalogue as an exact Schneider part number'
                      : check.status === 'unstarted' ? 'Not checked because an earlier request stopped the run'
                        : errorMessages[check.code ?? ''] ?? `Check failed (${check.code ?? 'unknown'})`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="price-review-heading" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="price-review-heading" className="text-sm font-semibold text-foreground">Approved cost and latest supplier price</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Filter" className="flex flex-wrap gap-1">
              {filters.map(([value, label]) => (
                <Button key={value} size="sm" variant={filter === value ? 'default' : 'outline'} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</Button>
              ))}
            </div>
            <label className="sr-only" htmlFor="price-search">Search part numbers</label>
            <input id="price-search" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search part number" className={cn(control, 'w-44')} />
          </div>
        </div>
        <div className={panel}>
          {!rows.length ? (
            <AdminEmptyState title={data.ready ? 'No stored supplier prices' : 'Pricing tables are not installed'}
              description={data.ready ? 'Check prices above. Stored observations appear here once price storage is approved.' : 'Apply the latest database migration to enable supplier pricing.'} />
          ) : (
            <Table aria-label="Supplier pricing">
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead scope="col" className={cn(head, 'w-8')}><span className="sr-only">Select</span></TableHead>
                  <TableHead scope="col" className={head}>Part number</TableHead>
                  <TableHead scope="col" className={cn(head, 'text-right')}>Approved cost</TableHead>
                  <TableHead scope="col" className={cn(head, 'text-right')}>Supplier net</TableHead>
                  <TableHead scope="col" className={head}>Change</TableHead>
                  <TableHead scope="col" className={head}>Freshness</TableHead>
                  <TableHead scope="col" className={head}>Status</TableHead>
                  <TableHead scope="col" className={head}><span className="sr-only">Policy</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(row => (
                  <TableRow key={row.catalogueId} className="border-border">
                    <TableCell className={cell}>
                      <input type="checkbox" aria-label={`Select ${row.reference}`} className="accent-blue-700" disabled={!approvable(row)} checked={selected.has(row.catalogueId)}
                        onChange={event => setSelected(prev => { const next = new Set(prev); if (event.target.checked) next.add(row.catalogueId); else next.delete(row.catalogueId); return next; })} />
                    </TableCell>
                    <TableCell className={cn(cell, 'max-w-0 whitespace-normal')}>
                      <span className="block font-mono font-medium text-foreground">{row.reference}</span>
                      <span className="block truncate text-xs text-muted-foreground">{row.description}</span>
                    </TableCell>
                    <TableCell className={cn(cell, 'text-right tabular-nums')}>
                      {row.approvedCost === null ? <span className="text-muted-foreground">No cost set</span> : row.approvedCost === 0 ? <span title="Priced from its components or approved at zero">Zero by design</span> : formatMoney(row.approvedCost)}
                      {row.approvedAt && <span className="block text-xs text-muted-foreground">since {formatDateTime(row.approvedAt)}</span>}
                    </TableCell>
                    <TableCell className={cn(cell, 'text-right tabular-nums')}>{row.latest ? <SupplierPrice amount={row.latest.netAmount} /> : '—'}</TableCell>
                    <TableCell className={cell}><ChangeIndicator comparison={row.comparison} /></TableCell>
                    <TableCell className={cell}>
                      <span className={cn('font-medium', freshnessStyle[row.freshness.level])}>{freshnessLabels[row.freshness.level]}</span>
                      {row.latest && <span className="block text-xs text-muted-foreground" title="Retrieved from Schneider">
                        Retrieved {formatDateTime(row.latest.retrievedAt)}{row.latest.sourcePriceDate ? ` · priced ${formatDateTime(row.latest.sourcePriceDate)}` : ''}
                      </span>}
                    </TableCell>
                    <TableCell className={cn(cell, 'max-w-56 whitespace-normal text-xs')}>
                      <span className="font-medium text-foreground">{row.action ? actionLabels[row.action] : 'No price stored'}</span>
                      {[...(row.blockers?.hard ?? []), ...(row.blockers?.unverified ?? [])].map(code => <span key={code} className="block text-muted-foreground">{blockerLabels[code]}</span>)}
                    </TableCell>
                    <TableCell className={cell}><Button size="sm" variant="ghost" onClick={() => setEditing(row)}>Policy<span className="sr-only"> for {row.reference}</span></Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        {chosen.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 px-3 py-2 text-sm">
            <span>{plural(chosen.length, 'price')} selected</span>
            <Button size="sm" onClick={() => setApproving(true)}>Review and approve</Button>
          </div>
        )}
      </section>

      {approving && <ApproveDialog rows={chosen} post={post} onClose={() => setApproving(false)} onDone={() => { setApproving(false); reload(); }} />}
      {editing && <PolicyDialog row={editing} post={post} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} defaults={data.automaticEnabled} />}
    </div>
  );
}

function ApproveDialog({ rows, post, onClose, onDone }: { rows: Row[]; post: (body: unknown) => Promise<any>; onClose: () => void; onDone: () => void }) {
  const unverified = [...new Set(rows.flatMap(row => row.blockers?.unverified ?? []))];
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('');
  const [verification, setVerification] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const total = rows.reduce((sum, row) => sum + (row.comparison?.delta ?? 0), 0);
  const ready = reason.trim().length > 0 && unverified.every(code => confirmed.has(code)) && verificationGate(unverified, { acknowledge: unverified, verification: { reference: verification } }).ok;

  async function submit() {
    setBusy(true); setError('');
    try {
      await post({ action: 'approve', key, reason, items: rows.map(row => ({
        observationId: row.latest!.id, expectedCost: row.approvedCost ?? 0, expectedUpdatedAt: row.catalogueUpdatedAt, acknowledge: row.blockers?.unverified ?? [], ...(unverified.length ? { verification: { reference: verification.trim() } } : {}) })) });
      onDone();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Approval failed.'); setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Approve {plural(rows.length, 'catalogue cost')}</DialogTitle>
          <DialogDescription>Future selections use the new cost. Existing quote lines keep their saved prices. You can roll the run back from History.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-48 divide-y divide-border overflow-y-auto text-sm">
          {rows.map(row => (
            <li key={row.catalogueId} className="flex items-baseline justify-between gap-3 py-1.5">
              <span className="font-mono">{row.reference}</span>
              <span className="tabular-nums text-foreground/85">{row.approvedCost === null ? 'No cost set' : formatMoney(row.approvedCost)} → <SupplierPrice amount={row.latest!.netAmount} /></span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-foreground/85">Net change in catalogue cost per unit: <span className="font-medium tabular-nums">{sign(total)}{formatMoney(Math.abs(total))}</span></p>
        {unverified.length > 0 && (
          <fieldset className="space-y-1 text-sm">
            <legend className="font-medium text-foreground">Not confirmed by Schneider</legend>
            {unverified.map(code => (
              <label key={code} className="flex items-start gap-2">
                <input type="checkbox" className="mt-1 accent-blue-700" checked={confirmed.has(code)}
                  onChange={event => setConfirmed(prev => { const next = new Set(prev); if (event.target.checked) next.add(code); else next.delete(code); return next; })} />
                <span>{blockerLabels[code]}. I accept this for these prices.</span>
              </label>
            ))}
          </fieldset>
        )}
        {unverified.length > 0 && (
          <div className="space-y-1 text-sm">
            <label className="block font-medium text-foreground" htmlFor="approval-verification">Documented verification</label>
            <input id="approval-verification" className={cn(control, 'w-full')} value={verification} maxLength={300} onChange={event => setVerification(event.target.value)}
              placeholder="e.g. Schneider email 10 Dec 2026 confirming AU prices exclude GST, per each" aria-describedby="approval-verification-help" />
            <p id="approval-verification-help" className="text-xs text-muted-foreground">Cite the written confirmation. A tick box alone is not accepted.</p>
          </div>
        )}
        <label className="block text-sm font-medium text-foreground" htmlFor="approval-reason">Reason</label>
        <input id="approval-reason" className={cn(control, 'w-full')} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
        {error && <p role="alert" className="text-sm font-medium text-red-800 dark:text-red-300">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={!ready || busy}>{busy ? 'Approving…' : 'Approve costs'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PolicyDialog({ row, post, onClose, onDone, defaults }: { row: Row; post: (body: unknown) => Promise<any>; onClose: () => void; onDone: () => void; defaults: boolean }) {
  const [mode, setMode] = useState(row.policy?.mode ?? 'APPROVAL_REQUIRED');
  const [percent, setPercent] = useState(row.policy?.maxPercent?.toString() ?? '');
  const [absolute, setAbsolute] = useState(row.policy?.maxAbsolute?.toString() ?? '');
  const [exception, setException] = useState(row.policy?.manualException ?? false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ id: string; netAmount: number | null; currency: string; quantity: number; retrievedAt: string; taxTreatment: string; unitOfMeasure: string | null }[]>([]);

  useEffect(() => {
    fetch('/api/admin/catalogue/pricing?history=' + encodeURIComponent(row.catalogueId)).then(r => r.json()).then(r => setHistory(r.history ?? [])).catch(() => undefined);
  }, [row.catalogueId]);

  async function submit() {
    setBusy(true); setError('');
    try {
      await post({ action: 'policy', catalogueId: row.catalogueId, mode, reason, manualException: exception, expectedRevision: row.policy?.revision ?? null,
        maxPercent: percent === '' ? null : Number(percent), maxAbsolute: absolute === '' ? null : Number(absolute) });
      onDone();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Saving failed.'); setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Pricing policy for {row.reference}</DialogTitle>
          <DialogDescription>Automatic updates stay off until the server is explicitly approved to apply them{defaults ? '.' : ' (currently off).'}</DialogDescription>
        </DialogHeader>
        <label className="block text-sm font-medium" htmlFor="policy-mode">Policy</label>
        <select id="policy-mode" className={cn(control, 'w-full')} value={mode} onChange={event => setMode(event.target.value)}>
          <option value="MANUAL">Manual: show supplier prices only</option>
          <option value="APPROVAL_REQUIRED">Approval required</option>
          <option value="AUTOMATIC">Automatic within thresholds</option>
        </select>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-medium">Maximum change (%)
            <input className={cn(control, 'mt-1 w-full')} inputMode="decimal" value={percent} onChange={event => setPercent(event.target.value)} /></label>
          <label className="text-sm font-medium">Maximum change (AUD)
            <input className={cn(control, 'mt-1 w-full')} inputMode="decimal" value={absolute} onChange={event => setAbsolute(event.target.value)} /></label>
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-blue-700" checked={exception} onChange={event => setException(event.target.checked)} />
          <span>Manual exception: never update this product automatically</span></label>
        <label className="block text-sm font-medium" htmlFor="policy-reason">Reason</label>
        <input id="policy-reason" className={cn(control, 'w-full')} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
        {history.length > 0 && (
          <details className="text-sm"><summary className="cursor-pointer font-medium">Price history ({history.length})</summary>
            <ul className="mt-1 max-h-40 divide-y divide-border overflow-y-auto">
              {history.map(item => (
                <li key={item.id} className="flex justify-between gap-3 py-1 tabular-nums">
                  <span>{formatDateTime(item.retrievedAt)}</span>
                  <span><SupplierPrice amount={item.netAmount} /> · qty {item.quantity} · {item.currency} · {item.taxTreatment === 'UNVERIFIED' ? 'GST unconfirmed' : item.taxTreatment.replace('_', ' ').toLowerCase()}</span>
                </li>
              ))}
            </ul></details>
        )}
        {error && <p role="alert" className="text-sm font-medium text-red-800 dark:text-red-300">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !reason.trim()}>{busy ? 'Saving…' : 'Save policy'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
