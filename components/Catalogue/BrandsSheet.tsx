'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { BrandGroup } from '@/lib/catalogue-brands';
import { formatNumber, plural } from '@/lib/format';
import { BrandLogo } from './BrandLogo';
import { downloadExport } from './download';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brands: BrandGroup[];
  onChanged: () => void;
}

export function BrandsSheet({ open, onOpenChange, brands, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, url: string, method: 'DELETE' | 'PATCH', failure: string) => {
    setBusy(key);
    try {
      const response = await fetch(url, { method });
      if (!response.ok) throw new Error();
      const body = await response.json();
      toast.success(body.message ?? `Deleted ${plural(body.count ?? 0, 'product')}`);
      onChanged();
    } catch {
      toast.error(failure);
    } finally {
      setBusy(null);
    }
  };

  const remove = (stored: string | null, count: number) => {
    const described = stored ? `stored as “${stored}”` : 'with no brand';
    if (!confirm(`Delete all ${plural(count, 'product')} ${described}? This cannot be undone.`)) return;
    run('delete:' + stored, '/api/catalog?brand=' + encodeURIComponent(stored || 'null'), 'DELETE', 'The brand could not be deleted');
  };
  const standardise = () => {
    if (!confirm('This will update all catalogue items to follow the new hierarchy (for example, adding a "Miscellaneous >" prefix). This is required for navigation to work correctly. Proceed?')) return;
    run('standardise', '/api/catalog?action=standardize_categories', 'PATCH', 'The categories could not be standardised');
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="z-[60] w-full gap-0 overflow-y-auto bg-card font-sans sm:max-w-lg">
        <SheetHeader className="border-b border-border pr-12">
          <SheetTitle>Manage brands</SheetTitle>
          <SheetDescription>Export a manufacturer’s price list, or remove the products stored under one spelling.</SheetDescription>
        </SheetHeader>
        <ul className="divide-y divide-border px-4">
          {brands.map(group => (
            <li key={group.name ?? ''} className="py-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <BrandLogo brand={group.name} className="font-semibold text-foreground" />
                {group.name && (
                  <Button variant="outline" size="sm" aria-label={`Export ${group.name}`} onClick={() => downloadExport({ manufacturer: group.name! }).catch(() => toast.error('The export could not be downloaded'))}>
                    Export
                  </Button>
                )}
              </div>
              <ul className="mt-1">
                {group.spellings.map(spelling => (
                  <li key={spelling.brand ?? 'null'} className="flex min-h-9 items-center justify-between gap-3 text-muted-foreground">
                    <span className="min-w-0 truncate tabular-nums">
                      {spelling.brand ? `Stored as “${spelling.brand}”` : 'No brand stored'} · {formatNumber(spelling.count)}
                    </span>
                    <Button variant="ghost" size="sm" aria-label={`Delete products stored as ${spelling.brand || 'no brand'}`} disabled={busy !== null} onClick={() => remove(spelling.brand, spelling.count)} className="text-red-700 dark:text-red-300 hover:bg-red-50 dark:bg-red-950/40 hover:text-red-800 dark:text-red-300">
                      {busy === 'delete:' + spelling.brand ? 'Deleting…' : 'Delete'}
                    </Button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <section aria-labelledby="maintenance-heading" className="border-t border-border p-4 text-sm">
          <h3 id="maintenance-heading" className="font-semibold text-foreground">Maintenance</h3>
          <p className="mt-1 text-muted-foreground">These update products across the whole catalogue.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={standardise}>
              {busy === 'standardise' ? 'Standardising…' : 'Standardise category hierarchy'}
            </Button>
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => run('reclassify', '/api/catalog?action=reclassify', 'PATCH', 'The catalogue could not be re-classified')}>
              {busy === 'reclassify' ? 'Re-classifying…' : 'Re-classify missing metadata'}
            </Button>
          </div>
        </section>
      </SheetContent>
    </Sheet>
  );
}
