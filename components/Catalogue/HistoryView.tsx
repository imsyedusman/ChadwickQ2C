'use client';

import { useEffect, useState } from 'react';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '@/components/Admin/AdminPrimitives';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { brandName } from '@/lib/catalogue-brands';
import { formatDateTime, formatNumber, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { cell, head, panel } from './styles';

interface History {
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
};

function describe(metadata: History['activity'][number]['metadata']): string {
  if (!metadata || typeof metadata === 'string') return metadata ?? '';
  const { partNumber, fields, brand, deleted, updated, supplier, requested, matched } = metadata as Record<string, never>;
  if (supplier) return `${supplier}: ${plural(requested, 'reference')} checked, ${formatNumber(matched)} matched`;
  if (deleted !== undefined) return `${brand ?? 'No brand'}: ${plural(deleted, 'product')}`;
  if (updated !== undefined) return `${plural(updated, 'product')} updated`;
  return [partNumber, Array.isArray(fields) ? (fields as string[]).join(', ') : null].filter(Boolean).join(': ');
}

const person = (user: { name: string | null; email: string | null } | null) => user?.name || user?.email || 'Unknown';

export function HistoryView() {
  const [data, setData] = useState<History | null>(null);
  const [failed, setFailed] = useState(false);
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

  if (failed) {
    return <AdminErrorState title="History couldn’t load" description="Check your connection and try again." action={<Button variant="outline" size="sm" className="mt-2" onClick={() => { setFailed(false); setVersion(value => value + 1); }}>Try again</Button>} />;
  }
  if (!data) return <AdminLoadingState label="Loading history" />;

  return (
    <div className="space-y-6">
      <section aria-labelledby="imports-heading" className="space-y-2">
        <h2 id="imports-heading" className="text-sm font-semibold text-slate-950">Excel imports</h2>
        <div className={panel}>
          {data.imports.length === 0 ? <AdminEmptyState title="No imports yet" description="Imported price lists are listed here." /> : (
            <Table aria-label="Excel imports">
              <TableHeader>
                <TableRow className="border-slate-200">
                  <TableHead scope="col" className={head}>File</TableHead>
                  <TableHead scope="col" className={cn(head, 'text-right')}>New</TableHead>
                  <TableHead scope="col" className={cn(head, 'text-right')}>Updated</TableHead>
                  <TableHead scope="col" className={cn(head, 'hidden md:table-cell')}>Imported by</TableHead>
                  <TableHead scope="col" className={cn(head, 'hidden sm:table-cell')}>When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.imports.map(entry => (
                  <TableRow key={entry.id} className="border-slate-100">
                    <TableCell className={cn(cell, 'w-full max-w-0 whitespace-normal')}>
                      <span className="block break-words font-medium text-slate-900">{entry.filename}</span>
                      <span className="block text-xs text-slate-600">
                        {brandName(entry.brand) ?? 'No brand'}
                        {entry.batches > 1 ? ` · ${entry.batches} batches` : ''}
                        {entry.status !== 'SUCCESS' && <span className="font-semibold text-red-700"> · {entry.status.toLowerCase()}</span>}
                        <span className="sm:hidden"> · {formatDateTime(entry.timestamp)}</span>
                      </span>
                    </TableCell>
                    <TableCell className={cn(cell, 'text-right tabular-nums')}>{formatNumber(entry.itemsCreated)}</TableCell>
                    <TableCell className={cn(cell, 'text-right tabular-nums')}>{formatNumber(entry.itemsUpdated)}</TableCell>
                    <TableCell className={cn(cell, 'hidden text-slate-600 md:table-cell')}>{person(entry.user)}</TableCell>
                    <TableCell className={cn(cell, 'hidden text-slate-600 sm:table-cell')}>{formatDateTime(entry.timestamp)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </section>

      <section aria-labelledby="activity-heading" className="space-y-2">
        <h2 id="activity-heading" className="text-sm font-semibold text-slate-950">Catalogue changes</h2>
        <div className={panel}>
          {data.activity.length === 0 ? <AdminEmptyState title="No changes recorded yet" description="Product edits, deletions, maintenance and supplier previews are recorded from now on." /> : (
            <ul className="divide-y divide-slate-100">
              {data.activity.map(entry => (
                <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-3 py-2 text-sm">
                  <p className="min-w-0 break-words">
                    <span className="font-medium text-slate-900">{actions[entry.action] ?? entry.action}</span>
                    <span className="text-slate-600"> {describe(entry.metadata)}</span>
                  </p>
                  <p className="text-xs text-slate-600">{person(entry.user)} · {formatDateTime(entry.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
