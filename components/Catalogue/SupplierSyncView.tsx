'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatNumber, plural } from '@/lib/format';
import { readEvents } from '@/lib/suppliers/read-events';
import type { makePreview } from '@/lib/suppliers/reconciliation';
import { maxPreviewReferences, parseReferences } from '@/lib/suppliers/references';
import type { schneiderStatus } from '@/lib/suppliers/preview-service';
import { metadataGroups, type MetadataGroup } from '@/lib/suppliers/sync-metadata';
import { cn } from '@/lib/utils';
import { LifecycleRegister, LifecycleReview } from './LifecycleReview';
import { BrandLogo } from './BrandLogo';
import { cell, control, head, panel, textLink } from './styles';

type Preview = ReturnType<typeof makePreview>;
type Entry = Preview['entries'][number];
type FieldName = keyof Entry['fields'];
type Status = ReturnType<typeof schneiderStatus> & { foundation: boolean | null };
type Failure = { code: string; status?: number; message: string };
type Metadata = { reference: string; groups: Record<MetadataGroup, unknown> }[];
type Run =
  | { state: 'idle' }
  | { state: 'running'; attempted: number; planned: number }
  | { state: 'cancelled' }
  | { state: 'failed'; failure: Failure }
  | { state: 'done'; preview: Preview; at: string; ticket?: string; metadata?: Metadata };

const entryStatus: Record<Entry['status'], string> = {
  matched: 'Matched', 'new-candidate': 'Not in catalogue', duplicate: 'Duplicated by Schneider', ambiguous: 'Ambiguous match',
  composite: 'Composite item', 'unverified-manufacturer': 'Unverified manufacturer', unreturned: 'Not returned',
  unavailable: 'Request failed', 'not-attempted': 'Not checked',
};
const entryExplanation: Partial<Record<Entry['status'], string>> = {
  duplicate: 'The response listed this reference more than once, so none of it was used.',
  ambiguous: 'More than one catalogue product or saved link could be this reference. Review the identity first.',
  composite: 'This product is built from components and is not compared.',
  'unverified-manufacturer': 'The returned manufacturer name is not a reviewed Schneider alias.',
  unreturned: 'Schneider returned nothing for this reference.',
  unavailable: 'The request for this batch failed.',
  'not-attempted': 'The preview stopped before reaching this reference.',
};
const fieldAction: Record<NonNullable<Entry['fields'][FieldName]>['action'], string> = {
  'new-field': 'New value', 'supplier-managed-candidate': 'Already matches', review: 'Differs',
  'protected-override': 'Protected override', 'propose-update': 'Update proposed', unchanged: 'Unchanged', 'no-evidence': 'No Schneider value',
};
const fieldLabels: Record<FieldName, string> = { NAME: 'Manufacturer name', DESCRIPTION: 'Description' };
const stopReasons = {
  cancelled: 'It was cancelled part way.',
  'rate-limited': 'Schneider rate limited the requests.',
  'allowance-spent': 'Q2C’s daily Schneider request allowance is used up.',
  'access-denied': 'Schneider refused access.',
};

const unreachable: Failure = { code: 'NETWORK_ERROR', message: 'The preview could not reach the Q2C server. Nothing was changed.' };

interface Props {
  /** A new object each time a product asks to be checked. */
  request: { reference: string } | null;
  active: boolean;
  /** When embedded inside SyncNowView, the connection card is consolidated above. */
  embedded?: boolean;
  onShowProduct: (reference: string) => void;
}

export function SupplierSyncView({ request, active, embedded = false, onShowProduct }: Props) {
  const [lifecycleRevision, setLifecycleRevision] = useState(0);
  const [status, setStatus] = useState<Status | 'failed' | null>(null);
  const [connection, setConnection] = useState<'testing' | { ok: boolean; text: string } | null>(null);
  const [input, setInput] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  const [run, setRun] = useState<Run>({ state: 'idle' });
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Record<string, MetadataGroup[]>>({});
  const [reason, setReason] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyMessage, setApplyMessage] = useState('');
  const [applied, setApplied] = useState(false);
  const applyController = useRef<AbortController | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => {
    controller.current?.abort();
    applyController.current?.abort();
  }, []);
  useEffect(() => {
    if (request) {
      setInput(request.reference);
      setInvalid(null);
    }
  }, [request]);

  const loadStatus = async () => {
    setStatus(null);
    try {
      const response = await fetch('/api/admin/catalogue/supplier-sync');
      if (!response.ok) throw new Error();
      setStatus(await response.json());
    } catch {
      setStatus('failed');
    }
  };
  const requested = useRef(false);
  useEffect(() => {
    if (!active || requested.current) return;
    requested.current = true;
    loadStatus();
  }, [active]);

  const testConnection = async () => {
    setConnection('testing');
    try {
      const response = await fetch('/api/admin/catalogue/supplier-sync/test', { method: 'POST' });
      if (!response.ok) throw new Error();
      const body = await response.json();
      setConnection(body.ok
        ? { ok: true, text: `Schneider accepted the credentials in ${formatNumber(body.milliseconds)} ms. Buyer access is confirmed only by a preview.` }
        : { ok: false, text: `${body.message} (${body.code}${body.status ? ` ${body.status}` : ''})` });
    } catch {
      setConnection({ ok: false, text: 'The connection test could not run.' });
    }
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    const { references, error } = parseReferences(input);
    setInvalid(error);
    if (error) return;
    const abort = new AbortController();
    controller.current = abort;
    setDecisions({});
    setSelected({});
    setApplied(false);
    setApplyMessage('');
    setRun({ state: 'running', attempted: 0, planned: 0 });
    try {
      const response = await fetch('/api/admin/catalogue/supplier-sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ references }), signal: abort.signal,
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        setRun({ state: 'failed', failure: body?.message ? body : unreachable });
        return;
      }
      let finished = false;
      await readEvents(response.body, raw => {
        const message = raw as { type: string; attempted: number; planned: number; preview: Preview; ticket?: string; metadata?: Metadata } & Failure;
        if (message.type === 'progress') setRun({ state: 'running', attempted: message.attempted, planned: message.planned });
        else {
          finished = true;
          setRun(message.type === 'result'
            ? { state: 'done', preview: message.preview, ticket: message.ticket, metadata: message.metadata, at: new Date().toISOString() }
            : { state: 'failed', failure: message });
        }
      });
      if (!finished) setRun({ state: 'failed', failure: unreachable });
    } catch {
      setRun(abort.signal.aborted ? { state: 'cancelled' } : { state: 'failed', failure: unreachable });
    }
  };

  const ready = status !== null && status !== 'failed' && status.configured;
  const running = run.state === 'running';

  async function apply() {
    if (run.state !== 'done' || !run.ticket || applying || applied || !reason.trim()) return;
    const choices = run.preview.entries.filter(entry => entry.status === 'matched').flatMap(({ reference }) => {
      const groups = selected[reference] ?? [];
      const name = decisions[reference + ':NAME'] || undefined;
      const description = decisions[reference + ':DESCRIPTION'] || undefined;
      return groups.length || name || description ? [{ reference, groups, name, description }] : [];
    });
    if (!choices.length) {
      setApplyMessage('Select at least one metadata group or text decision.');
      return;
    }
    const abort = new AbortController();
    applyController.current = abort;
    setApplying(true);
    setApplyMessage('');
    try {
      const response = await fetch('/api/admin/catalogue/supplier-sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'apply', ticket: run.ticket, choices, reason }), signal: abort.signal,
      });
      const result = await response.json();
      if (!response.ok || result.status !== 'APPLIED') {
        setApplyMessage(result.code === 'CANCELLED' ? 'Synchronisation cancelled.'
          : 'Synchronisation did not complete. Check History and refresh the preview before retrying.');
        return;
      }
      setApplied(true);
      setApplyMessage('Selected changes applied. See History for details.');
    } catch {
      setApplyMessage(abort.signal.aborted
        ? 'Cancellation requested. Check History to confirm the result.'
        : 'The result could not be confirmed. Check History or retry this request.');
    } finally {
      setApplying(false);
      applyController.current = null;
    }
  }

  function cancelApply(ticket: string) {
    setApplyMessage('Cancellation requested.');
    void fetch('/api/admin/catalogue/supplier-sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel', ticket }),
    }).then(response => {
      if (!response.ok && applyController.current) applyController.current.abort();
    }).catch(() => applyController.current?.abort());
  }

  return (
    <div className="space-y-5">
      {!embedded && (
        <section aria-labelledby="connection-heading" className="rounded-xl border border-border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="connection-heading" className="flex items-center gap-2 font-semibold text-foreground">
              <BrandLogo brand="Schneider Electric" />
            </h2>
            <Button variant="outline" size="sm" disabled={!ready || connection === 'testing' || running} onClick={testConnection}>
              {connection === 'testing' ? 'Testing…' : 'Test connection'}
            </Button>
          </div>
          {status === null && <p role="status" className="mt-2 text-muted-foreground">Checking settings…</p>}
          {status === 'failed' && <p role="alert" className="mt-2 text-red-700 dark:text-red-300">Settings couldn’t be checked. <button type="button" className={textLink} onClick={loadStatus}>Try again</button></p>}
          {status && status !== 'failed' && (
            <div className="mt-2 space-y-1 text-muted-foreground">
              <p>
                {status.configured
                  ? <>Credentials configured ({status.environment}). Connection not yet verified.</>
                  : <span className="text-red-700 dark:text-red-300">Not configured. {plural(status.missing.length, 'required server setting')} missing.</span>}
              </p>
              {status.foundation === false && <p>Supplier tables aren’t installed in this database, so previews have no saved links or overrides to compare against.</p>}
            </div>
          )}
          {connection && connection !== 'testing' && (
            <p role="status" className={cn('mt-2', connection.ok ? 'text-green-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-300')}>{connection.text}</p>
          )}
        </section>
      )}
      {embedded && status && status !== 'failed' && status.foundation === false && (
        <p className="text-sm text-muted-foreground">Supplier tables aren’t installed in this database, so previews have no saved links or overrides to compare against.</p>
      )}

      <form onSubmit={start} className="space-y-2">
        <label className="grid gap-1 text-sm font-medium text-foreground/85">
          Product references
          <textarea rows={3} value={input} onChange={event => setInput(event.target.value)} disabled={running || applying} aria-invalid={Boolean(invalid)} aria-describedby="references-help" placeholder="A9F74210, LV429630" className={cn(control, 'h-auto py-2 font-mono font-normal')} />
        </label>
        <p id="references-help" className="text-sm text-muted-foreground">Up to {maxPreviewReferences}, separated by spaces, commas or new lines. A preview only reads: no products or prices are changed.</p>
        {invalid && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{invalid}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" disabled={!ready || running || applying}>Preview changes</Button>
          {running && <Button type="button" variant="outline" onClick={() => controller.current?.abort()}>Cancel</Button>}
        </div>
      </form>

      {run.state === 'running' && (
        <div className="space-y-1 text-sm text-muted-foreground">
          <p role="status">{run.planned ? `Checked batch ${run.attempted} of ${run.planned}` : 'Starting'}…</p>
          <progress aria-label="Preview progress" max={run.planned || 1} value={run.attempted} className="h-1.5 w-full max-w-md overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-blue-600" />
        </div>
      )}
      {run.state === 'cancelled' && <p role="status" className="text-sm text-muted-foreground">Preview cancelled. Nothing was changed.</p>}
      {run.state === 'failed' && (
        <p role="alert" className="rounded-lg border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-800 dark:text-red-300">
          {run.failure.message} <span className="font-mono text-xs">{run.failure.code}{run.failure.status ? ` ${run.failure.status}` : ''}</span>
        </p>
      )}

      {run.state === 'done' && (
        <section aria-labelledby="results-heading" className="space-y-3">
          <div className="text-sm">
            <h2 id="results-heading" className="font-semibold text-foreground">
              {formatNumber(run.preview.summary.returned)} of {plural(run.preview.summary.requested, 'reference')} returned, {formatNumber(run.preview.summary.matched)} matched
            </h2>
            <p className="text-muted-foreground">
              {formatDateTime(run.at)}. {run.preview.entries.filter(entry => entry.lifecycle === 'DISCONTINUED').length} reported discontinued, {run.preview.summary.estimatedChanges.replacementReviews} with a replacement.
            </p>
            {!run.preview.summary.complete && (
              <p className="font-medium text-amber-800 dark:text-amber-300">
                Incomplete preview. {run.preview.summary.stopReason ? stopReasons[run.preview.summary.stopReason] : 'Some references were not returned or failed.'}
              </p>
            )}
          </div>

          <LifecycleReview key={run.at} preview={run.preview} ticket={run.ticket} onSaved={() => setLifecycleRevision(value => value + 1)} />
          <ul className="space-y-3">
            {run.preview.entries.map(entry => (
              <li key={entry.reference} className={panel}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm">
                  <p className="min-w-0">
                    <span className="font-mono text-xs font-semibold break-all text-foreground">{entry.reference}</span>
                    <span className={cn('ml-2 font-medium', entry.status === 'matched' ? 'text-green-800 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300')}>{entryStatus[entry.status]}</span>
                  </p>
                  {entry.catalogueIds.length > 0 && <button type="button" className={textLink} onClick={() => onShowProduct(entry.reference)}>Show in products</button>}
                </div>
                {entryExplanation[entry.status] && <p className="px-3 pb-2 text-sm text-muted-foreground">{entryExplanation[entry.status]}</p>}
                {(entry.lifecycle === 'DISCONTINUED' || entry.replacements.length > 0) && (
                  <div className="border-t border-border bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-sm text-amber-900 dark:text-amber-300">
                    {entry.lifecycle === 'DISCONTINUED' && <p>Schneider reports this product as discontinued{entry.sourceExpirationDate ? ` (source expiry date ${entry.sourceExpirationDate})` : ''}.</p>}
                    {entry.replacements.map((replacement, index) => (
                      <p key={replacement.targetReference + ':' + index}>
                        {replacement.kind === 'followup' ? 'Follow-on' : 'Replacement'}: <span className="font-mono text-xs break-all">{replacement.targetReference}</span>
                      </p>
                    ))}
                  </div>
                )}
                {run.metadata?.filter(item => item.reference === entry.reference).map(item => (
                  <details key={item.reference} className="border-t border-border px-3 py-2 text-sm">
                    <summary>Supplier metadata</summary>
                    {metadataGroups.filter(group => Object.keys(item.groups[group] ?? {}).length > 0).map(group => (
                      <div key={group} className="my-2">
                        <label className="flex items-center gap-2 capitalize">
                          {run.ticket && <input type="checkbox" disabled={applying || applied}
                            checked={selected[entry.reference]?.includes(group) ?? false}
                            onChange={event => {
                              const checked = event.target.checked;
                              setSelected(previous => ({ ...previous, [entry.reference]: checked
                                ? [...(previous[entry.reference] ?? []), group]
                                : previous[entry.reference]?.filter(value => value !== group) ?? [] }));
                            }} />}
                          {group}
                        </label>
                        {Boolean((entry.sourceMetadata as Partial<Record<MetadataGroup, unknown>> | undefined)?.[group]) && (
                          <>
                            <p className="font-medium">Current</p>
                            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs">
                              {JSON.stringify((entry.sourceMetadata as Partial<Record<MetadataGroup, unknown>>)[group], null, 2)}
                            </pre>
                          </>
                        )}
                        <p className="font-medium">Schneider</p>
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(item.groups[group], null, 2)}</pre>
                      </div>
                    ))}
                  </details>
                ))}
                {Object.keys(entry.fields).length > 0 && (
                  <table className="w-full table-fixed border-t border-border text-sm max-sm:block">
                    <caption className="sr-only">Field comparison for {entry.reference}</caption>
                    <thead className="max-sm:sr-only">
                      <tr className="text-left">
                        <th scope="col" className={cn(head, 'w-44')}>Field</th>
                        <th scope="col" className={head}>Catalogue</th>
                        <th scope="col" className={head}>Schneider</th>
                        <th scope="col" className={cn(head, 'w-48')}>Decision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border max-sm:block">
                      {(Object.keys(entry.fields) as FieldName[]).map(name => {
                        const field = entry.fields[name]!;
                        const choices = field.upstreamChoices ?? (field.upstream ? [field.upstream] : []);
                        const decidable = Boolean(run.ticket) && entry.status === 'matched' && (field.current !== null || choices.length > 0);
                        const key = entry.reference + ':' + name;
                        return (
                          <tr key={name} className="max-sm:block max-sm:py-1">
                            <th scope="row" className={cn(cell, 'text-left font-medium text-foreground max-sm:block max-sm:py-1')}>
                              {fieldLabels[name]}
                              <span className="block text-xs font-normal text-muted-foreground">{fieldAction[field.action]}</span>
                            </th>
                            <td className={cn(cell, 'break-words text-foreground/85 max-sm:block max-sm:py-1')}>
                              <span aria-hidden="true" className="block text-xs font-semibold text-muted-foreground sm:hidden">Catalogue</span>
                              {field.current ?? 'None'}
                            </td>
                            <td className={cn(cell, 'break-words text-foreground/85 max-sm:block max-sm:py-1')}>
                              <span aria-hidden="true" className="block text-xs font-semibold text-muted-foreground sm:hidden">Schneider</span>
                              {choices.length ? choices.map(choice => <span key={choice} className="block">{choice}</span>) : 'None'}</td>
                            <td className={cn(cell, 'max-sm:block max-sm:py-1')}>
                              {decidable ? (
                                <select disabled={applying || applied} aria-label={`Decision for ${fieldLabels[name]} of ${entry.reference}`} value={decisions[key] ?? ''} onChange={event => setDecisions(previous => ({ ...previous, [key]: event.target.value }))} className={cn(control, 'w-full px-2')}>
                                  <option value="">Undecided</option>
                                  {field.current !== null && <option value="keep">Keep as override</option>}
                                  {choices.map((choice, index) => <option key={choice} value={'use:' + index}>{choices.length > 1 ? `Use Schneider ${index + 1}` : 'Use Schneider'}</option>)}
                                </select>
                              ) : <span className="text-muted-foreground">{field.action === 'protected-override' ? 'Override kept' : 'None needed'}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </li>
            ))}
          </ul>
          {run.ticket ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-sm">
                Reason for changes
                <input className={control} value={reason} maxLength={500} disabled={applying || applied} onChange={event => setReason(event.target.value)} />
              </label>
              <Button type="button" disabled={!reason.trim() || applying || applied} onClick={() => void apply()}>
                {applying ? 'Applying…' : 'Apply selected changes'}
              </Button>
              {applying && <Button type="button" variant="outline" onClick={() => cancelApply(run.ticket!)}>Cancel request</Button>}
              <p role="status" className="text-sm">{applyMessage}</p>
            </div>
          ) : <p className="text-sm text-muted-foreground">Applying changes requires retention approval and a complete preview with matched products.</p>}
        </section>
      )}
      <LifecycleRegister active={active} revision={lifecycleRevision} onReview={reference => { setInput(reference); setInvalid(null); }} />
    </div>
  );
}
