'use client';

import { useEffect, useState } from 'react';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '@/components/Admin/AdminPrimitives';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { brandName } from '@/lib/catalogue-brands';
import { formatDateTime, formatNumber, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { cell, head, panel } from './styles';
import { ConfirmDialog } from './ConfirmDialog';
import { SyncJobHistory, type SyncJobSummary } from './SyncJobHistory';

interface History {
  sync: {
    id: string; createdAt: string; status: string; revertsRunId: string | null; reversals: { id: string }[];
    changes: { entityType: string; entityId: string; before: unknown; after: { reference?: string } | null }[];
  }[];
  imports: {
    id: string; filename: string; brand: string | null; timestamp: string; status: string; batches: number;
    itemsCreated: number; itemsUpdated: number; fieldsChangedCount: number;
    user: { name: string | null; email: string | null } | null;
  }[];
  activity: {
    id: string; action: string; createdAt: string; metadata: Record<string, unknown> | string | null;
    user: { name: string | null; email: string | null } | null;
  }[];
}

const actions: Record<string, string> = {
  CATALOGUE_ITEM_UPDATE: 'Product edited',
  CATALOGUE_ITEM_DELETE: 'Product deleted',
  CATALOGUE_BRAND_DELETE: 'Brand deleted',
  CATALOGUE_STANDARDISE: 'Categories standardised',
  CATALOGUE_RECLASSIFY: 'Catalogue re-classified',
  SUPPLIER_PREVIEW: 'Supplier preview run',
  SUPPLIER_SYNC_START: 'Supplier sync started',
  SUPPLIER_SYNC_PAUSE: 'Supplier sync paused',
  SUPPLIER_SYNC_RESUME: 'Supplier sync resumed',
  SUPPLIER_SYNC_CANCEL: 'Supplier sync cancelled',
  SUPPLIER_SYNC_SETTINGS: 'Supplier sync limits changed',
  SUPPLIER_SYNC_DISMISS: 'Supplier review items dismissed',
  SUPPLIER_SYNC_ROLLBACK_JOB: 'Supplier sync rolled back',
};

function describe(metadata: History['activity'][number]['metadata']): string {
  if (!metadata || typeof metadata === 'string') return metadata ?? '';
  const { partNumber, fields, brand, deleted, updated, supplier, requested, matched, total } = metadata as Record<string, never>;
  if (total !== undefined) return plural(total, 'product');
  if (supplier) return `${supplier}: ${plural(requested, 'reference')} checked, ${formatNumber(matched)} matched`;
  if (deleted !== undefined) return `${brand ?? 'No brand'}: ${plural(deleted, 'product')}`;
  if (updated !== undefined) return `${plural(updated, 'product')} updated`;
  return [partNumber, Array.isArray(fields) ? (fields as string[]).join(', ') : null].filter(Boolean).join(': ');
}

const person = (user: { name: string | null; email: string | null } | null) => user?.name || user?.email || 'Unknown';

export function HistoryView() {
  const [data, setData] = useState<History | null>(null);
  const [jobs, setJobs] = useState<SyncJobSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [rollback, setRollback] = useState<{ id: string; message: string } | null>(null);
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/catalogue/history', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        setData(await response.json());
        setFailed(false);
      })
      .catch(error => { if (error.name !== 'AbortError') setFailed(true); });
    return () => controller.abort();
  }, [version]);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/catalogue/schneider-sync', { signal: controller.signal })
      .then(async response => { if (response.ok) setJobs((await response.json()).history); })
      .catch(() => {});
    return () => controller.abort();
  }, [version]);

  async function revert(id: string) {
    setRollback({ id, message: 'Rolling back…' });
    try {
      const response = await fetch('/api/admin/catalogue/supplier-sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'rollback', runId: id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code === 'ROLLBACK_CONFLICT'
        ? 'A product or cost has changed since this run. The rollback was cancelled.' : 'The rollback could not be completed.');
      setRollback(null);
      setVersion(value => value + 1);
    } catch (error) {
      setRollback({ id, message: error instanceof Error ? error.message : 'Rollback failed.' });
    }
  }

  if (failed) {
    return <AdminErrorState title="History couldn’t load" description="Check your connection and try again." action={<Button variant="outline" size="sm" className="mt-2" onClick={() => { setFailed(false); setVersion(value => value + 1); }}>Try again</Button>} />;
  }
  if (!data) return <AdminLoadingState label="Loading history" />;

  return (
    <div className="space-y-6">
      <section aria-labelledby="sync-history-heading" className="space-y-2">
        <h2 id="sync-history-heading" className="text-sm font-semibold">Supplier synchronisation</h2>
        <SyncJobHistory jobs={jobs} onChanged={() => setVersion(value => value + 1)} />
        {data.sync.length > 0 && <h3 className="pt-2 text-sm font-medium text-foreground">Targeted changes and price approvals</h3>}
        {data.sync.map(run => (
          <details key={run.id} className={cn(panel, 'p-3 text-sm')}>
            <summary>{formatDateTime(run.createdAt)} · {run.reversals.length || run.revertsRunId ? 'Rolled back' : run.status.toLowerCase()}</summary>
            <ul className="my-2 space-y-1">
              {run.changes.map((change, index) => (
                <li key={index}>{change.after?.reference ?? change.entityId} · {({ PRODUCT_METADATA: 'Metadata applied', PRODUCT_ACTIVATION: 'Product activated', PRODUCT_LIFECYCLE: 'Lifecycle reviewed', CATALOGUE_COST: 'Catalogue cost approved', ROLLED_BACK: 'Rolled back' }[change.entityType] ?? change.entityType.toLowerCase())}</li>
              ))}
            </ul>
            {run.status === 'APPLIED' && !run.reversals.length && !run.revertsRunId && (
              <Button variant="outline" size="sm" disabled={rollback?.message === 'Rolling back…'} onClick={() => setConfirmRollbackId(run.id)}>
                Roll back
              </Button>
            )}
            {rollback?.id === run.id && <p role="status">{rollback.message}</p>}
          </details>
        ))}
        <ConfirmDialog
          open={confirmRollbackId !== null}
          onOpenChange={isOpen => { if (!isOpen) setConfirmRollbackId(null); }}
          title="Roll back synchronisation changes?"
          description="Reverses the changes recorded in this run. If any product or cost has been edited since, the rollback will be cancelled."
          confirmLabel="Roll back"
          destructive
          busy={rollback?.message === 'Rolling back…'}
          onConfirm={() => {
            if (confirmRollbackId) void revert(confirmRollbackId);
          }}
        />
      </section>
      <section aria-labelledby="imports-heading" className="space-y-2">
        <h2 id="imports-heading" className="text-sm font-semibold text-foreground">Excel imports</h2>
        <div className={panel}>
          {data.imports.length === 0 ? <AdminEmptyState title="No imports yet" description="Imported price lists are listed here." /> : (
            <Table aria-label="Excel imports">
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead scope="col" className={head}>File</TableHead>
                  <TableHead scope="col" className={cn(head, 'text-right')}>New</TableHead>
                  <TableHead scope="col" className={cn(head, 'text-right')}>Updated</TableHead>
                  <TableHead scope="col" className={cn(head, 'hidden md:table-cell')}>Imported by</TableHead>
                  <TableHead scope="col" className={cn(head, 'hidden sm:table-cell')}>When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.imports.map(entry => (
                  <TableRow key={entry.id} className="border-border">
                    <TableCell className={cn(cell, 'w-full max-w-0 whitespace-normal')}>
                      <span className="block break-words font-medium text-foreground">{entry.filename}</span>
                      <span className="block text-xs text-muted-foreground">
                        {brandName(entry.brand) ?? 'No brand'}
                        {entry.batches > 1 ? ` · ${entry.batches} batches` : ''}
                        {entry.status !== 'SUCCESS' && <span className="font-semibold text-red-700 dark:text-red-300"> · {entry.status.toLowerCase()}</span>}
                        <span className="sm:hidden"> · {formatDateTime(entry.timestamp)}</span>
                      </span>
                    </TableCell>
                    <TableCell className={cn(cell, 'text-right tabular-nums')}>{formatNumber(entry.itemsCreated)}</TableCell>
                    <TableCell className={cn(cell, 'text-right tabular-nums')}>{formatNumber(entry.itemsUpdated)}</TableCell>
                    <TableCell className={cn(cell, 'hidden text-muted-foreground md:table-cell')}>{person(entry.user)}</TableCell>
                    <TableCell className={cn(cell, 'hidden text-muted-foreground sm:table-cell')}>{formatDateTime(entry.timestamp)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </section>

      <section aria-labelledby="activity-heading" className="space-y-2">
        <h2 id="activity-heading" className="text-sm font-semibold text-foreground">Catalogue changes</h2>
        <div className={panel}>
          {data.activity.length === 0 ? <AdminEmptyState title="No changes recorded yet" description="Product edits, deletions, maintenance and supplier previews are recorded from now on." /> : (
            <ul className="divide-y divide-border">
              {data.activity.map(entry => (
                <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-3 py-2 text-sm">
                  <p className="min-w-0 break-words">
                    <span className="font-medium text-foreground">{actions[entry.action] ?? entry.action}</span>
                    <span className="text-muted-foreground"> {describe(entry.metadata)}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">{person(entry.user)} · {formatDateTime(entry.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
