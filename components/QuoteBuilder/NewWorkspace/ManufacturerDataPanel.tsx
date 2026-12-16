'use client';

import { useState } from 'react';
import type { DrawingMetadata } from '@/lib/drawing-metadata';
import type { ResolvedComponentDimensions, UnresolvedConstraint } from '@/lib/drawing-placement';

const dash = 'Not stated';

function dimensionText(dims: ResolvedComponentDimensions): string {
  const parts = [dims.widthMm, dims.heightMm, dims.depthMm].map(value => (value === null ? '–' : String(value)));
  return dims.widthMm === null && dims.heightMm === null && dims.depthMm === null ? dash : `${parts.join(' × ')} mm (W × H × D)`;
}

/** Product image from the details endpoint, fetched only when the user asks. No binary is requested until then. */
function ProductImage({ catalogueId }: { catalogueId: string }) {
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'none' | 'error'; url?: string }>({ status: 'idle' });
  if (state.url) {
    // eslint-disable-next-line @next/next/no-img-element -- supplier-hosted image, shown on request only.
    return <img src={state.url} alt="Manufacturer product" loading="lazy" referrerPolicy="no-referrer" className="mt-2 max-h-40 w-auto rounded border border-border bg-card object-contain" />;
  }
  return (
    <button
      type="button"
      disabled={state.status === 'loading'}
      onClick={() => {
        setState({ status: 'loading' });
        fetch(`/api/catalog/${encodeURIComponent(catalogueId)}/details`)
          .then(response => (response.ok ? response.json() : Promise.reject(new Error('failed'))))
          .then((details: { images?: { url: string }[] }) => setState(details.images?.[0] ? { status: 'idle', url: details.images[0].url } : { status: 'none' }))
          .catch(() => setState({ status: 'error' }));
      }}
      className="mt-2 text-xs font-medium text-blue-700 dark:text-blue-300 underline underline-offset-2 hover:text-blue-800 dark:text-blue-300 disabled:opacity-60"
    >
      {state.status === 'loading' ? 'Loading image…' : state.status === 'none' ? 'No manufacturer image recorded' : state.status === 'error' ? 'Image unavailable. Try again' : 'Show manufacturer image'}
    </button>
  );
}

export function ManufacturerDataPanel({ data, dimensions, constraints }: {
  data: DrawingMetadata | null;
  dimensions: ResolvedComponentDimensions | null;
  constraints: UnresolvedConstraint[];
}) {
  const pending = data?.specifications.some(spec => spec.reviewStatus === 'pending') || dimensions?.reviewStatus === 'pending';
  const itemConstraints = constraints.filter(entry => entry.code !== 'MOUNTING_FOOTPRINT_NOT_STATED' || !data?.physical.mountingFootprint.widthModules);
  return (
    <section aria-label="Manufacturer data" className="rounded-lg border border-border overflow-hidden">
      <div className="px-3.5 py-2 bg-muted/50 border-b border-border flex items-center justify-between gap-3 text-[11px] font-medium text-muted-foreground">
        <span>Manufacturer data</span>
        {pending && <span className="text-amber-800 dark:text-amber-300">ETIM 9, mapping pending Chadwick review</span>}
      </div>
      {!data && <p className="px-3.5 py-2.5 text-xs text-muted-foreground">No verified manufacturer data for this part number. Drawing sizes are indicative.</p>}
      <dl className="divide-y divide-border text-xs tabular-nums">
        {data && (
          <>
            <div className="px-3.5 py-2 flex justify-between gap-3"><dt className="text-muted-foreground">Manufacturer</dt><dd className="text-right font-medium text-foreground">{data.manufacturer ?? dash}</dd></div>
            <div className="px-3.5 py-2 flex justify-between gap-3"><dt className="text-muted-foreground">Device type</dt><dd className="text-right text-foreground">{data.deviceType ?? dash}</dd></div>
            {data.specifications.filter(spec => !['widthMm', 'heightMm', 'depthMm'].includes(spec.key)).map(spec => (
              <div key={spec.key} className="px-3.5 py-2 flex justify-between gap-3"><dt className="text-muted-foreground">{spec.label}</dt><dd className="text-right text-foreground">{spec.value}</dd></div>
            ))}
          </>
        )}
        {dimensions && (
          <>
            <div className="px-3.5 py-2">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Product size</dt><dd className="text-right text-foreground">{dimensionText(dimensions)}</dd></div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{dimensions.basis}</p>
            </div>
            <div className="px-3.5 py-2 flex justify-between gap-3">
              <dt className="text-muted-foreground">Mounting footprint</dt>
              <dd className="text-right text-foreground">{dimensions.mountingModules === null ? dash : `${dimensions.mountingModules} module${dimensions.mountingModules === 1 ? '' : 's'} wide`}</dd>
            </div>
            <div className="px-3.5 py-2 flex justify-between gap-3"><dt className="text-muted-foreground">Installation clearances</dt><dd className="text-right text-foreground">Not stated by manufacturer</dd></div>
          </>
        )}
        {data && data.physical.packedSize.length > 0 && (
          <div className="px-3.5 py-2">
            <dt className="text-muted-foreground">Net size per order unit</dt>
            <dd className="text-foreground">{data.physical.packedSize.map(entry => `${entry.label} ${entry.value}`).join(' · ')}</dd>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Logistics data, orientation not stated. Not used for drawing sizes.</p>
          </div>
        )}
      </dl>
      {itemConstraints.length > 0 && (
        <div className="border-t border-border px-3.5 py-2 text-xs">
          <p className="font-medium text-foreground">Unresolved for this device</p>
          <ul className="mt-1 list-disc pl-4 text-foreground/85">{itemConstraints.map(entry => <li key={entry.code}>{entry.message}</li>)}</ul>
        </div>
      )}
      {data && (data.documents.length > 0 || data.catalogueId) && (
        <div className="border-t border-border px-3.5 py-2 text-xs">
          {data.documents.length > 0 && (
            <ul className="space-y-0.5">
              {data.documents.map(document => (
                <li key={document.url}>
                  <a href={document.url} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 dark:text-blue-300 underline underline-offset-2 hover:text-blue-800 dark:text-blue-300">{document.label}</a>
                  <span className="text-muted-foreground"> · opens on the manufacturer site</span>
                </li>
              ))}
            </ul>
          )}
          <ProductImage catalogueId={data.catalogueId} />
        </div>
      )}
    </section>
  );
}
