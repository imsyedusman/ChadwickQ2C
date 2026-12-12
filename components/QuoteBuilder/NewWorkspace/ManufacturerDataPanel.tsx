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
    return <img src={state.url} alt="Manufacturer product" loading="lazy" referrerPolicy="no-referrer" className="mt-2 max-h-40 w-auto rounded border border-slate-200 bg-white object-contain" />;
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
      className="mt-2 text-xs font-medium text-blue-700 underline underline-offset-2 hover:text-blue-800 disabled:opacity-60"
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
    <section aria-label="Manufacturer data" className="rounded-lg border border-slate-200 overflow-hidden">
      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-[11px] font-medium text-slate-600">
        <span>Manufacturer data</span>
        {pending && <span className="text-amber-800">ETIM 9, mapping pending Chadwick review</span>}
      </div>
      {!data && <p className="px-3.5 py-2.5 text-xs text-slate-600">No verified manufacturer data for this part number. Drawing sizes are indicative.</p>}
      <dl className="divide-y divide-slate-100 text-xs tabular-nums">
        {data && (
          <>
            <div className="px-3.5 py-2 flex justify-between gap-3"><dt className="text-slate-600">Manufacturer</dt><dd className="text-right font-medium text-slate-900">{data.manufacturer ?? dash}</dd></div>
            <div className="px-3.5 py-2 flex justify-between gap-3"><dt className="text-slate-600">Device type</dt><dd className="text-right text-slate-900">{data.deviceType ?? dash}</dd></div>
            {data.specifications.filter(spec => !['widthMm', 'heightMm', 'depthMm'].includes(spec.key)).map(spec => (
              <div key={spec.key} className="px-3.5 py-2 flex justify-between gap-3"><dt className="text-slate-600">{spec.label}</dt><dd className="text-right text-slate-900">{spec.value}</dd></div>
            ))}
          </>
        )}
        {dimensions && (
          <>
            <div className="px-3.5 py-2">
              <div className="flex justify-between gap-3"><dt className="text-slate-600">Product size</dt><dd className="text-right text-slate-900">{dimensionText(dimensions)}</dd></div>
              <p className="mt-0.5 text-[11px] text-slate-600">{dimensions.basis}</p>
            </div>
            <div className="px-3.5 py-2 flex justify-between gap-3">
              <dt className="text-slate-600">Mounting footprint</dt>
              <dd className="text-right text-slate-900">{dimensions.mountingModules === null ? dash : `${dimensions.mountingModules} module${dimensions.mountingModules === 1 ? '' : 's'} wide`}</dd>
            </div>
            <div className="px-3.5 py-2 flex justify-between gap-3"><dt className="text-slate-600">Installation clearances</dt><dd className="text-right text-slate-900">Not stated by manufacturer</dd></div>
          </>
        )}
        {data && data.physical.packedSize.length > 0 && (
          <div className="px-3.5 py-2">
            <dt className="text-slate-600">Net size per order unit</dt>
            <dd className="text-slate-900">{data.physical.packedSize.map(entry => `${entry.label} ${entry.value}`).join(' · ')}</dd>
            <p className="mt-0.5 text-[11px] text-slate-600">Logistics data, orientation not stated. Not used for drawing sizes.</p>
          </div>
        )}
      </dl>
      {itemConstraints.length > 0 && (
        <div className="border-t border-slate-100 px-3.5 py-2 text-xs">
          <p className="font-medium text-slate-900">Unresolved for this device</p>
          <ul className="mt-1 list-disc pl-4 text-slate-700">{itemConstraints.map(entry => <li key={entry.code}>{entry.message}</li>)}</ul>
        </div>
      )}
      {data && (data.documents.length > 0 || data.catalogueId) && (
        <div className="border-t border-slate-100 px-3.5 py-2 text-xs">
          {data.documents.length > 0 && (
            <ul className="space-y-0.5">
              {data.documents.map(document => (
                <li key={document.url}>
                  <a href={document.url} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 underline underline-offset-2 hover:text-blue-800">{document.label}</a>
                  <span className="text-slate-600"> · opens on the manufacturer site</span>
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
