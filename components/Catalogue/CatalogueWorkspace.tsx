'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { catalogueSearchParams, parseCatalogueQuery } from '@/lib/catalogue-query';
import { catalogueViews, type CatalogueView } from '@/lib/catalogue-views';
import { ExcelImportView } from './ExcelImportView';
import { HistoryView } from './HistoryView';
import { PricingView } from './PricingView';
import { ProductsView } from './ProductsView';
import { SupplierSyncView } from './SupplierSyncView';
import { SyncNowView } from './SyncNowView';

const labels: Record<CatalogueView, string> = { products: 'Products', sync: 'Supplier sync', pricing: 'Pricing', imports: 'Excel imports', history: 'History' };

export function CatalogueWorkspace({ initialView, initialQuery }: { initialView: CatalogueView; initialQuery: string }) {
  const [view, setView] = useState(initialView);
  const [query, setQuery] = useState(() => parseCatalogueQuery(new URLSearchParams(initialQuery)));
  const [check, setCheck] = useState<{ reference: string } | null>(null);

  const address = (nextView: CatalogueView, nextQuery = query) => {
    const params = nextView === 'products' ? catalogueSearchParams(nextQuery) : new URLSearchParams({ view: nextView });
    window.history.replaceState(null, '', '/admin/catalog' + (params.size ? '?' + params : ''));
  };
  const show = (next: string) => {
    setView(next as CatalogueView);
    address(next as CatalogueView);
  };

  return (
    <Tabs value={view} onValueChange={show} className="gap-4">
      <div className="border-b border-border pb-1">
        <TabsList variant="line" aria-label="Catalogue views" className="h-auto! w-full flex-wrap justify-start gap-x-5 gap-y-2 p-0">
          {catalogueViews.map(value => (
            <TabsTrigger key={value} value={value} className="h-8 flex-none px-0.5 text-[13px] after:bg-blue-600 data-[state=active]:font-semibold data-[state=active]:text-blue-700 dark:text-blue-300">
              {labels[value]}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value="products">
        <ProductsView
          query={query}
          onQuery={next => { setQuery(next); address('products', next); }}
          onPreview={reference => { setCheck({ reference }); show('sync'); }}
        />
      </TabsContent>
      {/* Kept mounted so a mapping or a review in progress survives switching tabs. */}
      <TabsContent value="sync" forceMount className="data-[state=inactive]:hidden">
        <SyncNowView
          active={view === 'sync'}
          request={check}
          onReview={reference => setCheck({ reference })}
          onPrice={reference => { setCheck({ reference }); show('pricing'); }}
          onShowHistory={() => show('history')}
        >
          <SupplierSyncView
            request={check}
            active={view === 'sync'}
            embedded
            onShowProduct={reference => {
              const next = { ...parseCatalogueQuery(new URLSearchParams()), search: reference };
              setQuery(next);
              setView('products');
              address('products', next);
            }}
          />
        </SyncNowView>
      </TabsContent>
      <TabsContent value="pricing" forceMount className="data-[state=inactive]:hidden">
        <PricingView request={check} />
      </TabsContent>
      <TabsContent value="imports" forceMount className="data-[state=inactive]:hidden">
        <ExcelImportView />
      </TabsContent>
      <TabsContent value="history">
        <HistoryView />
      </TabsContent>
    </Tabs>
  );
}
