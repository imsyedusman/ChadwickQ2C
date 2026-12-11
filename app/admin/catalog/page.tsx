import { CatalogueWorkspace } from '@/components/Catalogue/CatalogueWorkspace';
import { AdminPageHeader } from '@/components/Admin/AdminPrimitives';
import { catalogueViews } from '@/lib/catalogue-views';

export default async function AdminCatalogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const query = new URLSearchParams(Object.entries(params).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : [])));
  const view = catalogueViews.find(value => value === query.get('view')) ?? 'products';

  return (
    <>
      <AdminPageHeader title="External catalogues" />
      <CatalogueWorkspace initialView={view} initialQuery={query.toString()} />
    </>
  );
}
