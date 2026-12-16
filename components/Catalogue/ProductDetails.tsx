'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { ProductDetails } from '@/lib/catalogue-details';
import { formatDateTime, formatMoney } from '@/lib/format';
import { supplierPriceState } from '@/lib/catalogue-cost';
import { freshnessLabels } from '@/lib/suppliers/pricing-labels';
import { cn } from '@/lib/utils';
import { BrandLogo } from './BrandLogo';

const lifecycleText = { CURRENT: 'Current', DISCONTINUED: 'Discontinued', UNVERIFIED: 'Status not verified' } as const;
const lifecycleStyle = { CURRENT: 'text-emerald-800 dark:text-emerald-300', DISCONTINUED: 'text-red-800 dark:text-red-300', UNVERIFIED: 'text-muted-foreground' } as const;
const relationshipText: Record<string, string> = {
  ACCESSORY: 'Accessory', REPLACEMENT: 'Replacement', SPARE_PART: 'Spare part', REQUIRED: 'Required', COMPONENT: 'Component', ALTERNATIVE: 'Alternative', RELATED: 'Related',
};
const costFreshnessStyle = { current: 'text-emerald-800 dark:text-emerald-300', review: 'text-amber-800 dark:text-amber-300', unrecorded: 'text-muted-foreground' } as const;
const priceFreshnessStyle = { fresh: 'text-emerald-800 dark:text-emerald-300', aging: 'text-amber-800 dark:text-amber-300', stale: 'text-red-800 dark:text-red-300', unknown: 'text-muted-foreground' } as const;

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="border-b border-border px-4 py-3">
      <h3 className="mb-1.5 flex items-baseline justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}{note && <span className="font-normal normal-case tracking-normal">{note}</span>}
      </h3>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-3 gap-y-1 text-[13px]">
      {rows.map(row => (
        <div key={row.label} className="contents">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="min-w-0 break-words text-foreground">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const descriptionSource = {
  'chadwick-override': 'Chadwick’s own wording. It replaces the manufacturer’s for quoting.',
  manufacturer: 'Matches the manufacturer’s wording.',
  chadwick: 'Chadwick’s wording. No manufacturer text is recorded to compare.',
} as const;

/** Presentational and data-driven. Images load only when the user asks, so opening a product costs no media requests. */
export function ProductDetailsView({ details, onOpenProduct }: { details: ProductDetails; onOpenProduct: (catalogueId: string) => void }) {
  const [showImages, setShowImages] = useState(false);
  const { cost, supplierPricing } = details;
  const amount = cost.amount;

  return (
    <div className="text-foreground">
      <Section title="Status and cost">
        <Facts rows={[
          { label: 'Lifecycle', value: <span className={cn('font-medium', lifecycleStyle[details.lifecycle.status])}>{lifecycleText[details.lifecycle.status]}
            {details.lifecycle.retrievedAt && <span className="font-normal text-muted-foreground"> · checked {formatDateTime(details.lifecycle.retrievedAt)}</span>}</span> },
          { label: 'Catalogue cost', value: cost.state === 'priced' ? <span className="font-medium tabular-nums">{formatMoney(amount!)}</span>
            : cost.state === 'zero-by-design' ? <span className="font-medium">Zero cost by design <span className="font-normal text-muted-foreground">· priced from components or approved at $0</span></span>
              : <span className="font-medium text-amber-800 dark:text-amber-300">No cost set</span> },
          { label: 'Cost currency', value: <span className={costFreshnessStyle[cost.freshness.level]}>{cost.freshness.label}</span> },
          ...(supplierPricing ? [{ label: 'Supplier price', value: (
            <span>
              {supplierPriceState(supplierPricing.netAmount) === 'priced' ? <span className="tabular-nums">{formatMoney(supplierPricing.netAmount!)} {supplierPricing.currency}</span>
                : supplierPricing.state === 'zero' ? <span className="text-amber-800 dark:text-amber-300">Supplier quoted $0.00</span> : <span className="text-muted-foreground">No price returned</span>}
              <span className={priceFreshnessStyle[supplierPricing.freshness.level]}> · {freshnessLabels[supplierPricing.freshness.level]}</span>
              <span className="block text-xs text-muted-foreground">Evidence only. It is not the catalogue cost until approved. GST {supplierPricing.taxTreatment === 'UNVERIFIED' ? 'unconfirmed' : supplierPricing.taxTreatment.replace('_', ' ').toLowerCase()}.</span>
            </span>) }] : []),
        ]} />
      </Section>

      <Section title="Descriptions">
        <div className="space-y-2.5 text-[13px]">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Chadwick description</div>
            <p className="whitespace-pre-wrap">{details.descriptions.chadwick}</p>
            <p className="text-xs text-muted-foreground">{descriptionSource[details.descriptions.source]}</p>
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground">Manufacturer description{details.descriptions.locale ? ` (${details.descriptions.locale})` : ''}</div>
            {details.descriptions.manufacturer ? <p className="whitespace-pre-wrap">{details.descriptions.manufacturer}</p>
              : <p className="text-muted-foreground">None recorded for this product.</p>}
          </div>
        </div>
      </Section>

      {details.specifications.length > 0 && (
        <Section title="Technical specifications" note={`${details.deviceType ? details.deviceType + ' · ' : ''}${details.specifications.length} · ${details.specifications[0].system} ${details.specifications[0].version}`.trim()}>
          <Facts rows={details.specifications.map(spec => ({ label: spec.name, value: spec.value }))} />
        </Section>
      )}

      {details.dimensions.length > 0 && (
        <Section title="Dimensions" note="Net product measures">
          <Facts rows={details.dimensions.map(item => ({ label: item.label, value: item.value }))} />
        </Section>
      )}

      {(details.relationships.length > 0 || details.unverifiedRelationships > 0) && (
        <Section title="Related products" note="Verified in this catalogue">
          <ul className="divide-y divide-border text-[13px]">
            {details.relationships.map(item => (
              <li key={item.kind + item.partNumber} className="flex items-baseline justify-between gap-3 py-1">
                <button type="button" onClick={() => onOpenProduct(item.catalogueId)} className="min-w-0 text-left hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700">
                  <span className="font-mono font-medium">{item.partNumber}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.description}</span>
                </button>
                <span className="shrink-0 text-xs text-muted-foreground">{relationshipText[item.kind] ?? item.kind}{item.quantity ? ` × ${item.quantity}` : ''}</span>
              </li>
            ))}
          </ul>
          {details.unverifiedRelationships > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">{details.unverifiedRelationships} more not shown. They are not confirmed products in this catalogue.</p>
          )}
        </Section>
      )}

      {details.images.length > 0 && (
        <Section title="Images" note="Hosted by the manufacturer">
          {showImages ? (
            <ul className="grid grid-cols-3 gap-2">
              {details.images.slice(0, 6).map(image => (
                <li key={image.url}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.url} alt={`${details.partNumber ?? 'Product'}: ${image.label}`} loading="lazy" decoding="async" referrerPolicy="no-referrer"
                    className="aspect-square w-full rounded border border-border bg-card object-contain" />
                </li>
              ))}
            </ul>
          ) : (
            <button type="button" onClick={() => setShowImages(true)} className="text-[13px] font-medium text-blue-800 dark:text-blue-300 underline underline-offset-2 hover:text-blue-900 dark:text-blue-300">
              Show images ({details.images.length})
            </button>
          )}
        </Section>
      )}

      {details.documents.length > 0 && (
        <Section title="Datasheets and documents" note="Opens on the manufacturer’s site">
          <ul className="space-y-1 text-[13px]">
            {details.documents.map(doc => (
              <li key={doc.url}>
                <a href={doc.url} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-800 dark:text-blue-300 underline underline-offset-2 hover:text-blue-900 dark:text-blue-300">
                  {doc.label}<span className="sr-only"> (opens in a new tab)</span>
                </a>
                {doc.locale && <span className="text-xs text-muted-foreground"> · {doc.locale}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

type Result = { id: string; error: string } | { id: string; details: ProductDetails };

/** Fetches one product's detail when opened. Estimating and catalogue administration both use this drawer. */
export function ProductDetailsDrawer({ catalogueId, onClose, onOpenProduct, zIndex = 70 }: {
  catalogueId: string | null; onClose: () => void; onOpenProduct?: (catalogueId: string) => void; zIndex?: number;
}) {
  // A result belongs to one product. Any other product is loading until its own result arrives.
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    if (!catalogueId) return;
    const controller = new AbortController();
    fetch(`/api/catalog/${encodeURIComponent(catalogueId)}/details`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(response.status === 404 ? 'This product is no longer in the catalogue.' : 'The product details could not be loaded.');
        setResult({ id: catalogueId, details: await response.json() });
      })
      .catch(error => { if (!controller.signal.aborted) setResult({ id: catalogueId, error: error instanceof Error ? error.message : 'The product details could not be loaded.' }); });
    return () => controller.abort();
  }, [catalogueId]);

  const current = result && result.id === catalogueId ? result : null;
  const state = !current ? { status: 'loading' as const } : 'details' in current ? { status: 'ready' as const, details: current.details } : { status: 'error' as const, message: current.error };
  const details = state.status === 'ready' ? state.details : null;
  return (
    <Sheet open={Boolean(catalogueId)} onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent style={{ zIndex }} className="w-full gap-0 overflow-y-auto bg-card font-sans sm:max-w-md">
        <SheetHeader className="border-b border-border pr-12">
          <SheetTitle className="break-all font-mono text-base">{details?.partNumber ?? 'Product details'}</SheetTitle>
          <SheetDescription asChild>
            <div className="text-[13px] text-muted-foreground">{details ? <BrandLogo brand={details.manufacturer} /> : 'Loading manufacturer data on demand.'}</div>
          </SheetDescription>
        </SheetHeader>
        <div aria-live="polite">
          {state.status === 'loading' && <p className="p-4 text-sm text-muted-foreground">Loading…</p>}
          {state.status === 'error' && <p role="alert" className="p-4 text-sm text-red-800 dark:text-red-300">{state.message}</p>}
          {details && <ProductDetailsView details={details} onOpenProduct={id => onOpenProduct?.(id)} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}
