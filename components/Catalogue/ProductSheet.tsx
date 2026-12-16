'use client';

import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { brandName } from '@/lib/catalogue-brands';
import type { Product } from '@/lib/catalogue-products';
import { formatDateTime } from '@/lib/format';
import { productChanges, productDraft, type ProductDraft } from '@/lib/product-edit';
import { cn } from '@/lib/utils';
import { control } from './styles';
import { ProductDetailsDrawer } from './ProductDetails';

interface Props {
  product: Product | null;
  categories: string[];
  onClose: () => void;
  onChanged: () => void;
  onPreview: (reference: string) => void;
}

export function ProductSheet({ product, ...props }: Props) {
  const [detailsId, setDetailsId] = useState<string | null>(null);
  return (
    <>
      <Sheet open={Boolean(product)} onOpenChange={open => { if (!open) props.onClose(); }}>
        <SheetContent className="z-[60] w-full gap-0 overflow-y-auto bg-card font-sans sm:max-w-lg">
          {product && <ProductForm key={product.id} product={product} {...props} onDetails={() => setDetailsId(product.id)} />}
        </SheetContent>
      </Sheet>
      <ProductDetailsDrawer catalogueId={detailsId} onClose={() => setDetailsId(null)} onOpenProduct={setDetailsId} />
    </>
  );
}

function ZeroCostReview({ product, onChanged }: { product: Product; onChanged: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decide = async (intentional: boolean) => {
    setBusy(true); setError(null);
    try {
      const response = await fetch('/api/admin/catalogue/zero-costs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ catalogueId: product.id, intentional, reason }) });
      if (!response.ok) throw new Error();
      toast.success(intentional ? 'Zero cost recorded as intentional' : 'Recorded as a missing cost');
      onChanged();
    } catch { setError('The decision could not be saved. Composite items and priced items cannot be marked.'); }
    finally { setBusy(false); }
  };
  return (
    <fieldset className="grid gap-2 rounded-md border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 p-3 text-sm">
      <legend className="px-1 font-medium text-amber-900 dark:text-amber-300">Zero cost</legend>
      <p className="text-foreground/85">This cost is $0. Estimating treats it as free until you say whether that is deliberate. Quote prices are not affected.</p>
      <input aria-label="Reason for the decision" placeholder="Reason, e.g. customer-supplied item" value={reason} maxLength={500} onChange={event => setReason(event.target.value)} className={cn(control, 'bg-card')} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy || !reason.trim()} onClick={() => decide(true)}>Zero is intentional</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || !reason.trim()} onClick={() => decide(false)}>Cost is missing</Button>
      </div>
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
    </fieldset>
  );
}

function ProductForm({ product, categories, onChanged, onPreview, onDetails }: Omit<Props, 'product'> & { product: Product; onDetails: () => void }) {
  const [draft, setDraft] = useState(() => productDraft(product));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { changes, error: invalid } = productChanges(product, draft);
  const dirty = Object.keys(changes).length > 0;
  const manufacturer = brandName(product.brand);

  const request = async (init: RequestInit, success: string, failure: string) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/catalog/' + product.id, init);
      if (!response.ok) throw new Error();
      toast.success(success);
      onChanged();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || !dirty) return;
    request({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) }, 'Product saved', 'The product could not be saved. Your changes are still here.');
  };
  const remove = () => {
    if (!confirm(`Delete ${product.partNumber || product.description}? This cannot be undone.`)) return;
    request({ method: 'DELETE' }, 'Product deleted', 'The product could not be deleted.');
  };

  const set = (name: keyof ProductDraft, value: string) => setDraft(current => ({ ...current, [name]: value }));
  const field = (name: keyof ProductDraft, label: string, type = 'text') => (
    <label className="grid gap-1 text-sm font-medium text-foreground/85">
      {label}
      <input type={type} step={type === 'number' ? 'any' : undefined} value={draft[name]} onChange={event => set(name, event.target.value)} className={cn(control, 'font-normal')} />
    </label>
  );

  return (
    <form onSubmit={save} noValidate className="flex min-h-full flex-col">
      <SheetHeader className="border-b border-border pr-12">
        <SheetTitle className="font-mono text-base break-all">{product.partNumber || 'No part number'}</SheetTitle>
        <SheetDescription>
          {manufacturer ?? 'No brand'}
          {product.brand && product.brand !== manufacturer ? ` (stored as “${product.brand}”)` : ''}. Updated {formatDateTime(product.updatedAt)}.
        </SheetDescription>
      </SheetHeader>
      <div className="grid gap-3 p-4">
        <label className="grid gap-1 text-sm font-medium text-foreground/85">
          Description
          <textarea rows={3} value={draft.description} onChange={event => set('description', event.target.value)} className={cn(control, 'h-auto py-2 font-normal')} />
        </label>
        <label className="grid gap-1 text-sm font-medium text-foreground/85">
          Category
          <select value={draft.category} onChange={event => set('category', event.target.value)} className={cn(control, 'font-normal')}>
            {[...new Set(['', product.category ?? '', ...categories])].map(value => <option key={value} value={value}>{value || 'None'}</option>)}
          </select>
        </label>
        {field('subcategory', 'Subcategory')}
        <div className="grid grid-cols-2 gap-3">
          {field('unitPrice', 'Unit price (AUD)', 'number')}
          {field('labourHours', 'Labour (hours)', 'number')}
        </div>
        {product.unitPrice === 0 && <ZeroCostReview product={product} onChanged={onChanged} />}
        {field('meterType', 'Meter type')}
        {field('notes', 'Notes')}
        {(invalid || error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{invalid || error}</p>}
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border p-4">
        <Button type="submit" disabled={busy || !dirty || Boolean(invalid)} className="bg-primary hover:bg-primary-hover">{busy ? 'Saving…' : 'Save changes'}</Button>
        <Button type="button" variant="outline" onClick={onDetails}>Product details</Button>
        {manufacturer === 'Schneider Electric' && product.partNumber && (
          <Button type="button" variant="outline" onClick={() => onPreview(product.partNumber!)}>Check with Schneider</Button>
        )}
        <Button type="button" variant="ghost" disabled={busy} onClick={remove} className="ml-auto text-red-700 dark:text-red-300 hover:bg-red-50 dark:bg-red-950/40 hover:text-red-800 dark:text-red-300">Delete product</Button>
      </div>
    </form>
  );
}
