'use client';

import { useState } from 'react';
import Image from 'next/image';
import { brandAsset, brandName } from '@/lib/catalogue-brands';
import { cn } from '@/lib/utils';

/**
 * Manufacturer name with its approved mark when one exists. A mark beside the name is decorative. A mark on its own
 * carries the manufacturer name. Brands without a reviewed asset, and failed loads, fall back to text.
 * In dark mode, marks sit on a crisp subtle light plate so dark-ink manufacturer logos preserve their true brand colours.
 */
export function BrandLogo({ brand, logoOnly = false, className }: { brand: string | null; logoOnly?: boolean; className?: string }) {
  const name = brandName(brand);
  const asset = brandAsset(brand);
  const [failed, setFailed] = useState(false);
  const source = asset && !failed ? asset : null;

  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      {source && (
        <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] dark:bg-white/95 dark:p-0.5 dark:ring-1 dark:ring-white/20">
          {/* The optimiser cannot pass the sign-in proxy. Marks are already 32px and a few KB. */}
          <Image unoptimized src={source.src} alt={logoOnly ? name! : ''} width={16} height={16} loading="lazy" decoding="async"
            className="size-4 shrink-0 object-contain" onError={() => setFailed(true)} />
        </span>
      )}
      {!(logoOnly && source) && <span className={cn('truncate', !name && 'text-muted-foreground')}>{name ?? 'No brand'}</span>}
    </span>
  );
}
