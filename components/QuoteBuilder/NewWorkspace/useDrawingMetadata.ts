'use client';

import { useEffect, useMemo, useState } from 'react';
import type { DrawingPlacementOptions } from '@/lib/drawing-placement';
import { toPlacementDimensions, type DrawingMetadata } from '@/lib/drawing-metadata';

const batchSize = 60;

/**
 * Loads manufacturer data for a board's part numbers once each, and turns it into drawing placement options. It is a
 * runtime overlay: nothing is written to the board, so quotation snapshots and estimating are untouched. A part number
 * with no verified manufacturer data is remembered as unresolved and not requested again.
 */
export function useDrawingMetadata(items: readonly { partNumber?: string | null }[] | undefined): Pick<DrawingPlacementOptions, 'componentDimensionsByPartNumber' | 'manufacturerData'> {
  const [known, setKnown] = useState<Record<string, DrawingMetadata | null>>({});
  const wanted = useMemo(() => [...new Set((items ?? []).map(item => item.partNumber?.trim()).filter((value): value is string => Boolean(value)))].sort(), [items]);
  const missing = useMemo(() => wanted.filter(partNumber => !(partNumber in known)), [wanted, known]);

  useEffect(() => {
    if (!missing.length) return;
    const controller = new AbortController();
    (async () => {
      for (let index = 0; index < missing.length; index += batchSize) {
        const batch = missing.slice(index, index + batchSize);
        try {
          const response = await fetch('/api/catalog/drawing-metadata', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ partNumbers: batch }), signal: controller.signal,
          });
          if (!response.ok) continue;
          const { products } = await response.json() as { products: Record<string, DrawingMetadata> };
          setKnown(current => ({ ...current, ...Object.fromEntries(batch.map(partNumber => [partNumber, products[partNumber] ?? null])) }));
        } catch { /* Drawings keep working without manufacturer data; it is retried on the next change. */ }
      }
    })();
    return () => controller.abort();
  }, [missing]);

  return useMemo(() => {
    const manufacturerData = Object.fromEntries(Object.entries(known).flatMap(([partNumber, data]) => (data ? [[partNumber, data]] : [])));
    return {
      manufacturerData,
      componentDimensionsByPartNumber: Object.fromEntries(Object.entries(manufacturerData).map(([partNumber, data]) => [partNumber, toPlacementDimensions(data)])),
    };
  }, [known]);
}
