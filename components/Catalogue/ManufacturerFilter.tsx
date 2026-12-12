'use client';

import { cn } from '@/lib/utils';
import { BrandLogo } from './BrandLogo';

export interface ManufacturerOption { name: string; count: number }

/** Compact manufacturer chips. The caller owns the selected value; 'All' means no filter. */
export function ManufacturerFilter({ options, value, onChange, className }: {
  options: readonly ManufacturerOption[]; value: string; onChange: (value: string) => void; className?: string;
}) {
  const chip = 'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700';
  return (
    <div role="group" aria-label="Manufacturer" className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <button type="button" aria-pressed={value === 'All'} onClick={() => onChange('All')}
        className={cn(chip, value === 'All' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>
        All manufacturers
      </button>
      {options.map(option => (
        <button key={option.name} type="button" aria-pressed={value === option.name} onClick={() => onChange(value === option.name ? 'All' : option.name)}
          className={cn(chip, value === option.name ? 'border-slate-900 bg-slate-100 text-slate-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>
          <BrandLogo brand={option.name} />
          <span className="tabular-nums text-slate-500">{option.count}</span>
        </button>
      ))}
    </div>
  );
}
