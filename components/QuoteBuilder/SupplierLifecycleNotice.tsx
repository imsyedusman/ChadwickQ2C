'use client';

import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { CatalogueLifecycleNotice } from '@/lib/catalogue-lifecycle';

export function SupplierLifecycleNotice({ notice }: { notice?: CatalogueLifecycleNotice }) {
  if (!notice) return null;
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 text-xs text-amber-800 dark:text-amber-300">
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="font-medium">Discontinued</span>
      {notice.replacements.length > 0 && <span className="break-words">Supplier suggests {notice.replacements.join(', ')}</span>}
    </span>
  );
}

export function BoardSupplierWarnings({ items }: { items: readonly { partNumber?: string | null }[] }) {
  const key = JSON.stringify([...new Set(items.flatMap(item => item.partNumber?.trim() ? [item.partNumber] : []))].sort());
  const [data, setData] = useState<{ key: string; notices: CatalogueLifecycleNotice[] } | null>(null);
  useEffect(() => {
    const refs: string[] = JSON.parse(key);
    if (!refs.length) return;
    const abort = new AbortController();
    const read = async () => {
      const notices: CatalogueLifecycleNotice[] = [];
      for (let offset = 0; offset < refs.length; offset += 40) {
        const params = new URLSearchParams({ mode: 'lifecycle' });
        for (const ref of refs.slice(offset, offset + 40)) params.append('ref', ref);
        const response = await fetch('/api/catalog?' + params, { signal: abort.signal });
        if (!response.ok) return;
        notices.push(...await response.json());
      }
      setData({ key, notices });
    };
    void read().catch(() => {});
    return () => abort.abort();
  }, [key]);
  if (data?.key !== key || !data.notices.length) return null;
  return (
    <details className="rounded-md border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-sm text-amber-900 dark:text-amber-300">
      <summary className="cursor-pointer font-medium">{data.notices.length} discontinued {data.notices.length === 1 ? 'product' : 'products'} on this board</summary>
      <ul className="mt-2 space-y-1">
        {data.notices.map(notice => <li key={notice.reference} className="flex flex-wrap gap-x-2">
          <span className="font-medium">{notice.reference}</span><SupplierLifecycleNotice notice={notice} />
        </li>)}
      </ul>
    </details>
  );
}
