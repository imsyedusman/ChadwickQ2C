'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/format';
import type { makePreview } from '@/lib/suppliers/reconciliation';
import type { LifecycleObservation } from '@/lib/suppliers/lifecycle-evidence';
import { control, panel } from './styles';

type Preview = ReturnType<typeof makePreview>;
type Entry = Preview['entries'][number];
type RecordRow = {
  id: string; partNumber: string; catalogueId: string | null; manufacturerDescription: string | null;
  lifecycle: LifecycleObservation['status']; lifecycleEvidence: LifecycleObservation | null; lifecycleRetrievedAt: string | null;
};
const path = '/api/admin/catalogue/supplier-sync';
const labels = { CURRENT: 'Current', DISCONTINUED: 'Discontinued', UNVERIFIED: 'Unverified' };

function Evidence({ observation }: { observation: LifecycleObservation }) {
  const { source, replacements } = observation;
  const successors = [...new Set(replacements.map(item => item.targetReference))];
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p>{[source.code, ...source.commercialStatuses.map(status => status.text)].filter(Boolean).join(' · ') || 'No explicit status supplied'}</p>
      {source.validFrom && <p>Supplier valid from {source.validFrom}</p>}
      {source.expirationDate && <p>Supplier expiry {source.expirationDate}</p>}
      <p>Retrieved {formatDateTime(observation.retrievedAt)}</p>
      {successors.length > 0 && <p>Supplier replacement references {successors.join(', ')}</p>}
    </div>
  );
}

export function LifecycleRegister({ active, revision, onReview }: { active: boolean; revision: number; onReview: (reference: string) => void }) {
  const [filter, setFilter] = useState({ search: '', status: '' });
  const [query, setQuery] = useState(filter);
  const [rows, setRows] = useState<RecordRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    fetch(path + '?' + new URLSearchParams({ view: 'lifecycle', ...query }), { signal: abort.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        setRows(await response.json());
        setFailed(false);
      })
      .catch(error => { if (error.name !== 'AbortError') setFailed(true); });
    return () => abort.abort();
  }, [active, query, revision]);
  return (
    <section aria-labelledby="lifecycle-register" className="space-y-3 border-t border-border pt-4">
      <h2 id="lifecycle-register" className="text-sm font-semibold">Reviewed supplier products</h2>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setQuery({ ...filter }); }}>
        <label className="grid gap-1 text-sm">Reference or description
          <Input value={filter.search} onChange={event => setFilter({ ...filter, search: event.target.value })} maxLength={128} />
        </label>
        <label className="grid gap-1 text-sm">Lifecycle
          <select className={control} value={filter.status} onChange={event => setFilter({ ...filter, status: event.target.value })}>
            <option value="">All statuses</option><option value="CANDIDATE">Candidates</option>
            {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <Button type="submit" size="sm" variant="outline">Filter</Button>
      </form>
      {failed ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">Supplier history couldn’t load. Retry the filter.</p> :
        rows === null ? <p role="status" className="text-sm text-muted-foreground">Loading supplier products…</p> :
        rows.length === 0 ? <p className="text-sm text-muted-foreground">No reviewed products match these filters.</p> : (
          <ul className={panel + ' divide-y divide-border'}>
            {rows.map(row => (
              <li key={row.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                <div className="min-w-0 space-y-1">
                  <p className="break-words"><strong>{row.partNumber}</strong> · {labels[row.lifecycle]}{row.catalogueId ? '' : ' · Candidate'}</p>
                  {row.manufacturerDescription && <p>{row.manufacturerDescription}</p>}
                  {row.lifecycleEvidence && <Evidence observation={row.lifecycleEvidence} />}
                </div>
                <Button variant="outline" size="sm" onClick={() => onReview(row.partNumber)}>Prepare preview</Button>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

function ActivationForm({ entry, disabled, submit }: {
  entry: Entry; disabled: boolean; submit: (choices: unknown[], reason: string) => void;
}) {
  const descriptions = entry.fields.DESCRIPTION?.upstreamChoices;
  function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const optional = (name: string) => String(data.get(name) ?? '').trim() || undefined;
    submit([{
      reference: entry.reference,
      descriptionChoice: optional('descriptionChoice') === undefined ? undefined : Number(data.get('descriptionChoice')),
      activation: {
        category: data.get('category'), subcategory: data.get('subcategory'), unitPrice: Number(data.get('unitPrice')),
        labourHours: Number(data.get('labourHours')), configuration: data.get('configuration'),
        approvedCost: data.get('approvedCost') === 'on', meterType: optional('meterType'),
        nameOverride: optional('nameOverride'), descriptionOverride: optional('descriptionOverride'),
      },
    }], String(data.get('reason') ?? ''));
  }
  return (
    <details className="mt-2">
      <summary className="w-fit cursor-pointer font-medium text-blue-700 dark:text-blue-300">Configure activation</summary>
      <form onSubmit={activate} className="mt-3 space-y-3">
        <fieldset disabled={disabled} className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1">Category
            <select name="category" className={control} required defaultValue="">
              <option value="" disabled>Select category</option>
              <option>Switchboard</option><option>Basics</option><option>Busbar</option>
            </select>
          </label>
          <label className="grid gap-1">Subcategory<Input name="subcategory" maxLength={200} required /></label>
          <label className="grid gap-1">Labour hours<Input name="labourHours" type="number" min="0" step="any" required /></label>
          <label className="grid gap-1">Approved material cost (AUD)<Input name="unitPrice" type="number" min="0" step="any" required /></label>
          <label className="grid gap-1">Configuration
            <select name="configuration" className={control} defaultValue="" required>
              <option value="" disabled>Select configuration</option><option value="STANDARD">Standalone, manually estimated</option>
            </select>
          </label>
          <label className="grid gap-1">Meter type
            <select name="meterType" className={control} defaultValue="">
              <option value="">Not applicable</option>{['Direct', 'CT', 'NMI', 'NMI / Special', 'Special'].map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          {descriptions && <label className="grid gap-1 sm:col-span-2">Schneider description
            <select name="descriptionChoice" className={control} defaultValue="">
              <option value="">Select supplier text or enter an override</option>
              {descriptions.map((text, index) => <option key={text} value={index}>{text}</option>)}
            </select>
          </label>}
          <label className="grid gap-1">Chadwick name override<Input name="nameOverride" placeholder="Use Schneider name" maxLength={200} /></label>
          <label className="grid gap-1">Chadwick description override<Input name="descriptionOverride" placeholder="Use Schneider description" maxLength={2000} /></label>
          <label className="grid gap-1 sm:col-span-2">Approval reason<Input name="reason" required maxLength={500} /></label>
          <label className="flex items-center gap-2 sm:col-span-2">
            <input name="approvedCost" type="checkbox" required /> I approve this material cost for future estimates
          </label>
        </fieldset>
        <Button size="sm" type="submit" disabled={disabled}>Activate product</Button>
      </form>
    </details>
  );
}

export function LifecycleReview({ preview, ticket, onSaved }: { preview: Preview; ticket?: string; onSaved: () => void }) {
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [saved, setSaved] = useState(false);
  const entries = preview.entries.filter(entry => entry.observation && (entry.status === 'matched' || entry.status === 'new-candidate'));
  const visible = entries.filter(entry => [entry.reference, entry.fields.DESCRIPTION?.upstream,
    ...(entry.fields.DESCRIPTION?.upstreamChoices ?? [])]
    .some(text => text?.toLowerCase().includes(filter.trim().toLowerCase())));
  async function submit(choices: unknown[], approval: string) {
    if (busy || !ticket || !approval.trim()) return;
    setBusy(true);
    setResult('');
    try {
      const response = await fetch(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'lifecycle', ticket, choices, reason: approval }),
      });
      const body = await response.json();
      if (!response.ok) {
        setResult(body.code === 'CONFIGURATION_REQUIRED' ? 'This product needs estimating configuration beyond the selected standalone settings.'
          : body.code === 'INVALID_SELECTION' ? 'Check the required settings and choose supplier text or enter an override.'
          : 'Changes could not be saved. Run a fresh preview and review the results.');
        return;
      }
      setSaved(true);
      setResult('Saved to supplier history. Run a fresh preview to make more changes.');
      onSaved();
    } catch {
      setResult('The result could not be confirmed. Check History before retrying.');
    } finally {
      setBusy(false);
    }
  }
  if (!entries.length) return null;
  return (
    <section className="space-y-3" aria-labelledby="discovery-results">
      <h3 id="discovery-results" className="text-sm font-semibold">Discovery and lifecycle review</h3>
      <Input aria-label="Search preview by reference or description" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Search preview by reference or description" className="max-w-sm" />
      <ul className={panel + ' divide-y divide-border'}>
        {visible.map(entry => (
          <li key={entry.reference} className="space-y-1 p-3 text-sm">
            <div className="flex items-start gap-2">
              {ticket && <input type="checkbox" className="mt-1 accent-blue-700" disabled={busy || saved}
                checked={selected.includes(entry.reference)} aria-label={'Review ' + entry.reference}
                onChange={event => {
                  const checked = event.target.checked;
                  setSelected(previous => checked ? [...previous, entry.reference] : previous.filter(ref => ref !== entry.reference));
                }} />}
              <p className="break-words"><strong>{entry.reference}</strong> · {entry.status === 'new-candidate' ? 'Candidate' : 'In catalogue'} · {labels[entry.lifecycle]}</p>
            </div>
            {entry.fields.DESCRIPTION?.upstream && <p>{entry.fields.DESCRIPTION.upstream}</p>}
            <Evidence observation={entry.observation!} />
            {ticket && entry.status === 'new-candidate' && entry.lifecycle === 'CURRENT' && <ActivationForm entry={entry} disabled={busy || saved} submit={(choices, approval) => void submit(choices, approval)} />}
          </li>
        ))}
      </ul>
      {!visible.length && <p className="text-sm text-muted-foreground">No preview results match your search.</p>}
      {ticket && <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">Bulk review reason<Input value={reason} maxLength={500} onChange={event => setReason(event.target.value)} disabled={busy || saved} /></label>
        <Button type="button" size="sm" variant="outline" disabled={!selected.length || !reason.trim() || busy || saved}
          onClick={() => void submit(selected.map(reference => ({ reference })), reason)}>Save review{selected.length ? ' (' + selected.length + ')' : ''}</Button>
      </div>}
      <p role="status" className="text-sm">{result}</p>
    </section>
  );
}
