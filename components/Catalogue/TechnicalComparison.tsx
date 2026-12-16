'use client';

import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

interface Comparison {
  products: { id: string; partNumber: string | null; attributeCount: number; deviceType: string | null; hasManufacturerData: boolean }[];
  rows: { code: string; name: string | null; values: (string | null)[]; status: 'same' | 'different' | 'partial' }[];
  note: string;
}

type Result = { key: string; comparison: Comparison } | { key: string; error: string };

/**
 * Compact side-by-side manufacturer data for two to four products. It states what differs and never whether products
 * are compatible or interchangeable. No prices are requested or shown.
 */
export function TechnicalComparison({ ids, onClose, zIndex = 70 }: { ids: string[] | null; onClose: () => void; zIndex?: number }) {
  const [result, setResult] = useState<Result | null>(null);
  const [showSame, setShowSame] = useState(false);
  const key = ids?.join(',') ?? null;

  useEffect(() => {
    if (!ids || !key) return;
    const controller = new AbortController();
    fetch('/api/catalog/technical-compare', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }), signal: controller.signal,
    })
      .then(async response => {
        if (!response.ok) throw new Error('The comparison could not be loaded.');
        setResult({ key, comparison: await response.json() });
      })
      .catch(error => { if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : 'The comparison could not be loaded.' }); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the stable identity of `ids`.
  }, [key]);

  const current = result && result.key === key ? result : null;
  const comparison = current && 'comparison' in current ? current.comparison : null;
  const rows = comparison ? comparison.rows.filter(row => showSame || row.status !== 'same') : [];
  const identical = comparison ? comparison.rows.length - comparison.rows.filter(row => row.status !== 'same').length : 0;
  const without = comparison?.products.filter(product => !product.hasManufacturerData) ?? [];

  return (
    <Sheet open={Boolean(ids)} onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent style={{ zIndex }} className="w-full gap-0 overflow-y-auto bg-card font-sans sm:max-w-2xl">
        <SheetHeader className="border-b border-border pr-12">
          <SheetTitle className="text-sm font-semibold text-foreground">Compare technical data</SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">Manufacturer data only. This does not check compatibility.</SheetDescription>
        </SheetHeader>
        <div className="px-4 py-3 text-[13px]">
          {!current && <p role="status" className="text-muted-foreground">Loading comparison…</p>}
          {current && 'error' in current && <p role="alert" className="text-red-800 dark:text-red-300">{current.error}</p>}
          {comparison && (
            <>
              {without.length > 0 && (
                <p className="mb-2 text-amber-800 dark:text-amber-300">No synchronised manufacturer data for {without.map(product => product.partNumber ?? 'a product').join(', ')}.</p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border align-bottom">
                      <th scope="col" className="py-1.5 pr-3 font-medium text-muted-foreground">Specification</th>
                      {comparison.products.map(product => (
                        <th key={product.id} scope="col" className="px-2 py-1.5 font-semibold text-foreground">
                          <span className="block break-all">{product.partNumber ?? 'No part number'}</span>
                          {product.deviceType && <span className="block text-[11px] font-normal text-muted-foreground">{product.deviceType}</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(row => (
                      <tr key={row.code} className={cn('border-b border-border', row.status === 'different' && 'bg-amber-50/60 dark:bg-amber-950/40')}>
                        <th scope="row" className="py-1.5 pr-3 font-normal text-foreground/85">{row.name ?? row.code}</th>
                        {row.values.map((value, index) => (
                          <td key={comparison.products[index].id} className={cn('px-2 py-1.5 tabular-nums', value === null ? 'text-muted-foreground' : 'text-foreground')}>
                            {value ?? 'Not stated'}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr><td colSpan={comparison.products.length + 1} className="py-3 text-muted-foreground">No differences in the data the manufacturer states.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              {identical > 0 && (
                <button type="button" onClick={() => setShowSame(value => !value)} className="mt-2 text-xs text-foreground/85 underline hover:text-foreground">
                  {showSame ? 'Hide identical rows' : `Show ${identical} identical row${identical === 1 ? '' : 's'}`}
                </button>
              )}
              <p className="mt-3 text-xs text-muted-foreground">{comparison.note}</p>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
