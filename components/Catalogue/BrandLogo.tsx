'use client';

import { useState } from 'react';
import Image from 'next/image';
import { brandName } from '@/lib/catalogue-brands';
import { cn } from '@/lib/utils';

const logos: Record<string, string> = {
  'Schneider Electric': '/schneider-electric-icon.png',
  'NHP': '/nhp-electrical-logo.svg',
};

export function BrandLogo({ brand, logoOnly = false, className }: { brand: string | null; logoOnly?: boolean; className?: string }) {
  const name = brandName(brand);
  const [failed, setFailed] = useState(false);
  const source = name && !failed ? logos[name] : undefined;

  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      {source && (
        <Image unoptimized src={source} alt={logoOnly ? name! : ''} width={16} height={16} className="size-4 shrink-0 object-contain" onError={() => setFailed(true)} />
      )}
      {!(logoOnly && source) && <span className={cn('truncate', !name && 'text-slate-500')}>{name ?? 'No brand'}</span>}
    </span>
  );
}
