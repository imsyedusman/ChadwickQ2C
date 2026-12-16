'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Search, Settings2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '@/components/Admin/AdminPrimitives';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Product, ProductList } from '@/lib/catalogue-products';
import { catalogueSearchParams, noBrand, type CatalogueQuery, type SortField } from '@/lib/catalogue-query';
import { formatMoney, formatNumber, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BrandLogo } from './BrandLogo';
import { BrandsSheet } from './BrandsSheet';
import { downloadExport } from './download';
import { ProductSheet } from './ProductSheet';
import { cell, control, head, panel, textLink } from './styles';

interface Props {
  query: CatalogueQuery;
  onQuery: (query: CatalogueQuery) => void;
  onPreview: (reference: string) => void;
}

export function ProductsView({ query, onQuery, onPreview }: Props) {
  const [data, setData] = useState<ProductList | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [search, setSearch] = useState(query.search);
  const [selected, setSelected] = useState<Product | null>(null);
  const [managing, setManaging] = useState(false);
  const key = catalogueSearchParams(query).toString();

  // The latest query and callback, so the debounce does not restart on every render.
  const latest = useRef({ query, onQuery });
  useEffect(() => { latest.current = { query, onQuery }; });
  useEffect(() => {
    if (search.trim() === latest.current.query.search) return;
    const timer = setTimeout(() => latest.current.onQuery({ ...latest.current.query, search: search.trim(), page: 1 }), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch('/api/admin/catalogue/products?' + key, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(String(response.status));
        setData(await response.json());
        setFailed(false);
        setLoading(false);
      })
      .catch(error => {
        if (error.name === 'AbortError') return;
        setFailed(true);
        setLoading(false);
      });
    return () => controller.abort();
  }, [key, version]);

  const reload = useCallback(() => setVersion(value => value + 1), []);
  const filter = (changes: Partial<CatalogueQuery>) => onQuery({ ...query, search: search.trim(), ...changes, page: 1 });
  const filtered = Boolean(query.search || query.brand || query.category || query.subcategory);
  const sortBy = (sort: SortField) =>
    filter({ sort, direction: query.sort === sort && query.direction === 'asc' ? 'desc' : 'asc' });

  const column = (field: SortField, label: string, className?: string) => {
    const active = query.sort === field;
    const Arrow = query.direction === 'asc' ? ArrowUp : ArrowDown;
    return (
      <TableHead scope="col" className={cn(head, className)} aria-sort={active ? (query.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
        <button type="button" onClick={() => sortBy(field)} className={cn('inline-flex items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700', active && 'text-blue-700 dark:text-blue-300')}>
          {label}
          {active && <Arrow aria-hidden="true" className="size-3" />}
        </button>
      </TableHead>
    );
  };

  if (failed && !data) {
    return <AdminErrorState title="Products couldn’t load" description="Check your connection and try again." action={<Button variant="outline" size="sm" className="mt-2" onClick={reload}>Try again</Button>} />;
  }
  if (!data) return <AdminLoadingState label="Loading products" />;

  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const first = data.total ? (data.page - 1) * data.pageSize + 1 : 0;
  const exportAll = !query.brand || query.brand === noBrand;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground tabular-nums">
          {plural(data.summary.products, 'product')} from {plural(data.summary.manufacturers, 'manufacturer')}
          {filtered && <span className="font-semibold text-foreground"> · {formatNumber(data.total)} matching</span>}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => downloadExport(exportAll ? {} : { manufacturer: query.brand }).catch(() => toast.error('The export could not be downloaded'))}>
            <Download aria-hidden="true" />
            {exportAll ? 'Export all' : `Export ${query.brand}`}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setManaging(true)}>
            <Settings2 aria-hidden="true" />
            Manage brands
          </Button>
        </div>
      </div>

      <div role="search" className="grid gap-2 sm:grid-cols-3">
        <label className="relative sm:col-span-3">
          <span className="sr-only">Search products</span>
          <Search aria-hidden="true" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search part number or description" className={cn(control, 'w-full pl-9')} />
        </label>
        <select aria-label="Brand" value={query.brand} onChange={event => filter({ brand: event.target.value })} className={control}>
          <option value="">All brands</option>
          {data.brands.map(group => (
            <option key={group.name ?? noBrand} value={group.name ?? noBrand}>{group.name ?? 'No brand'} ({formatNumber(group.count)})</option>
          ))}
        </select>
        <select aria-label="Category" value={query.category} onChange={event => filter({ category: event.target.value, subcategory: '' })} className={control}>
          <option value="">All categories</option>
          {data.categories.map(option => <option key={option.value} value={option.value}>{option.value} ({formatNumber(option.count)})</option>)}
        </select>
        <select aria-label="Subcategory" value={query.subcategory} onChange={event => filter({ subcategory: event.target.value })} className={control}>
          <option value="">All subcategories</option>
          {data.subcategories.map(option => <option key={option.value} value={option.value}>{option.value} ({formatNumber(option.count)})</option>)}
        </select>
      </div>

      {filtered && (
        <button type="button" className={cn(textLink, 'text-sm')} onClick={() => { setSearch(''); onQuery({ ...query, search: '', brand: '', category: '', subcategory: '', page: 1 }); }}>
          Clear filters
        </button>
      )}
      {failed && <p role="alert" className="text-sm text-red-700 dark:text-red-300">The latest search failed. Showing the previous results. <button type="button" className={textLink} onClick={reload}>Try again</button></p>}

      <div className={cn(panel, loading && 'opacity-60')} aria-busy={loading}>
        {data.items.length === 0 ? (
          <AdminEmptyState title={filtered ? 'No products match' : 'No products yet'} description={filtered ? 'Try a shorter search or clear a filter.' : 'Import a price list from Excel imports.'} />
        ) : (
          <Table aria-label="Products">
            <TableHeader>
              <TableRow className="border-border">
                {column('partNumber', 'Product')}
                {column('brand', 'Brand', 'hidden md:table-cell')}
                {column('category', 'Category', 'hidden xl:table-cell')}
                {column('unitPrice', 'Unit price', 'text-right')}
                {column('labourHours', 'Labour', 'hidden text-right sm:table-cell')}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map(item => (
                <TableRow key={item.id} className="border-border">
                  <TableCell className={cn(cell, 'w-full max-w-0 whitespace-normal')}>
                    <button type="button" onClick={() => setSelected(item)} className={cn(textLink, 'max-w-full text-left font-mono text-xs break-all')}>
                      {item.partNumber || 'No part number'}
                    </button>
                    <span className="line-clamp-2 text-foreground/85">{item.description}</span>
                    <BrandLogo brand={item.brand} className="mt-1 flex text-xs text-muted-foreground md:hidden" />
                  </TableCell>
                  <TableCell className={cn(cell, 'hidden text-foreground/85 md:table-cell')}><BrandLogo brand={item.brand} /></TableCell>
                  <TableCell className={cn(cell, 'hidden max-w-52 text-muted-foreground xl:table-cell')}>
                    <span className="block truncate">{item.category}</span>
                    <span className="block truncate text-xs" title={item.subcategory ?? undefined}>{item.subcategory}</span>
                  </TableCell>
                  <TableCell className={cn(cell, 'text-right tabular-nums')}>{formatMoney(item.unitPrice)}</TableCell>
                  <TableCell className={cn(cell, 'hidden text-right text-muted-foreground tabular-nums sm:table-cell')}>{item.labourHours} h</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <nav aria-label="Product pages" className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <p role="status" className="tabular-nums">{formatNumber(first)}–{formatNumber(first ? first + data.items.length - 1 : 0)} of {formatNumber(data.total)}</p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={loading || data.page <= 1} onClick={() => onQuery({ ...query, page: data.page - 1 })}>Previous</Button>
          <span className="tabular-nums">Page {formatNumber(data.page)} of {formatNumber(pages)}</span>
          <Button variant="outline" size="sm" disabled={loading || data.page >= pages} onClick={() => onQuery({ ...query, page: data.page + 1 })}>Next</Button>
        </div>
      </nav>

      <ProductSheet product={selected} categories={data.categories.map(option => option.value)} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); reload(); }} onPreview={onPreview} />
      <BrandsSheet open={managing} onOpenChange={setManaging} brands={data.catalogue} onChanged={reload} />
    </div>
  );
}
