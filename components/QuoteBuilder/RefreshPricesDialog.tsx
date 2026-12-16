'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatMoney, plural } from '@/lib/format';
import type { RefreshLine } from '@/lib/catalog-refresh';

type Totals = { materialCost: number; labourHours: number; labourCost: number; totalCost: number; sellPrice: number; sellPriceRounded: number };
interface Preview {
  digest: string; lines: RefreshLine[]; metadataCount: number;
  impact: { board: { before: Totals; after: Totals }; quote: { before: Totals; after: Totals } };
}

const signed = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '') + formatMoney(Math.abs(value));
const impactRows: [keyof Totals, string][] = [['materialCost', 'Material cost'], ['labourCost', 'Labour cost'], ['totalCost', 'Total cost'], ['sellPriceRounded', 'Sell price (ex GST)']];

/** Previews Refresh Catalogue Prices with its effect on the board and quote, and applies exactly what was shown. */
export function RefreshPricesDialog({ boardId, open, onClose, onApplied }: {
  boardId: string; open: boolean; onClose: () => void; onApplied: (message: string) => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (body: object) => {
    const response = await fetch(`/api/boards/${boardId}/refresh-catalog`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(result.error || 'Could not refresh catalogue prices.'), { code: result.code });
    return result;
  }, [boardId]);

  const load = useCallback(async () => {
    setPreview(null); setError('');
    try { setPreview(await call({ mode: 'preview' })); } catch (failure) { setError((failure as Error).message); }
  }, [call]);

  useEffect(() => { if (open) void load(); }, [open, load]);

  async function apply() {
    if (!preview) return;
    setBusy(true); setError('');
    try {
      const result = await call({ mode: 'apply', digest: preview.digest });
      onApplied(result.message);
    } catch (failure) {
      setError((failure as Error).message);
      if ((failure as { code?: string }).code === 'STALE_PREVIEW') void load();
    } finally { setBusy(false); }
  }

  const held = preview?.lines.filter(line => line.held).length ?? 0;
  const applicable = preview ? preview.lines.length + preview.metadataCount : 0;

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Refresh catalogue prices</DialogTitle>
          <DialogDescription>Review the changes and their effect on this quote. Nothing is saved until you confirm.</DialogDescription>
        </DialogHeader>
        {!preview && !error && <p role="status" className="text-sm text-muted-foreground">Calculating the effect on this quote…</p>}
        {error && <p role="alert" className="text-sm font-medium text-red-800 dark:text-red-300">{error}</p>}
        {preview && (
          <div className="space-y-4 text-sm">
            <table className="w-full text-left" aria-label="Quote impact">
              <thead><tr className="text-xs text-muted-foreground"><th scope="col" className="py-1 font-semibold">Quote total</th><th scope="col" className="py-1 text-right font-semibold">Now</th>
                <th scope="col" className="py-1 text-right font-semibold">After refresh</th><th scope="col" className="py-1 text-right font-semibold">Change</th></tr></thead>
              <tbody>
                {impactRows.map(([key, label]) => {
                  const before = preview.impact.quote.before[key], after = preview.impact.quote.after[key];
                  return (
                    <tr key={key} className="border-t border-border tabular-nums">
                      <th scope="row" className="py-1 font-medium">{label}</th><td className="py-1 text-right">{formatMoney(before)}</td>
                      <td className="py-1 text-right">{formatMoney(after)}</td>
                      <td className={`py-1 text-right font-medium ${after > before ? 'text-red-800' : after < before ? 'text-emerald-800 dark:text-emerald-300' : 'text-muted-foreground'}`}>{signed(after - before)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!applicable ? <p className="text-foreground/85">Every line already matches the catalogue.</p> : (
              <div className="max-h-64 overflow-auto rounded-lg border border-border">
                <table className="w-full text-left" aria-label="Line changes">
                  <thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr>
                    <th scope="col" className="px-2 py-1.5 font-semibold">Item</th><th scope="col" className="px-2 py-1.5 text-right font-semibold">Qty</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-semibold">Unit price</th><th scope="col" className="px-2 py-1.5 text-right font-semibold">Material change</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-semibold">Labour hours</th></tr></thead>
                  <tbody>
                    {preview.lines.map(line => (
                      <tr key={line.itemId} className="border-t border-border tabular-nums">
                        <th scope="row" className="px-2 py-1.5 font-mono font-medium">{line.name}
                          {line.held && <span className="block font-sans text-xs font-normal text-amber-800 dark:text-amber-300">Catalogue has no price. Keeps its current price.</span>}</th>
                        <td className="px-2 py-1.5 text-right">{line.quantity}</td>
                        <td className="px-2 py-1.5 text-right">{formatMoney(line.oldUnitPrice)} → {formatMoney(line.newUnitPrice)}</td>
                        <td className="px-2 py-1.5 text-right">{signed(line.materialDelta)}</td>
                        <td className="px-2 py-1.5 text-right">{line.oldLabourHours} → {line.newLabourHours}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {preview.metadataCount > 0 && <p className="text-muted-foreground">{plural(preview.metadataCount, 'formula item')} will only have its description and subcategory synced. Their prices are unchanged.</p>}
            {held > 0 && <p className="text-amber-800 dark:text-amber-300">{plural(held, 'item')} will keep the saved price because the catalogue has none.</p>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={apply} disabled={!preview || !applicable || busy}>{busy ? 'Applying…' : `Apply ${plural(applicable, 'change')}`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
