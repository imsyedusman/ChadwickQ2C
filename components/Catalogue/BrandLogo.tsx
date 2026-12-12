'use client';

import { useState } from 'react';
import Image from 'next/image';
import { brandAsset, brandName } from '@/lib/catalogue-brands';
import { cn } from '@/lib/utils';

/**
 * Manufacturer name with its approved mark when one exists. A mark beside the name is decorative. A mark on its own
 * carries the manufacturer name. Brands without a reviewed asset, and failed loads, fall back to text.
 */
export function BrandLogo({ brand, logoOnly = false, className }: { brand: string | null; logoOnly?: boolean; className?: string }) {
  const name = brandName(brand);
  const asset = brandAsset(brand);
  const [failed, setFailed] = useState(false);
  const source = asset && !failed ? asset : null;

  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      {source && (
        // The optimiser cannot pass the sign-in proxy. Marks are already 32px and a few KB.
        <Image unoptimized src={source.src} alt={logoOnly ? name! : ''} width={16} height={16} loading="lazy" decoding="async"
          className="size-4 shrink-0 object-contain" onError={() => setFailed(true)} />
      )}
      {!(logoOnly && source) && <span className={cn('truncate', !name && 'text-slate-500')}>{name ?? 'No brand'}</span>}
    </span>
  );
}
