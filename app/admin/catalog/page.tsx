import CatalogManager from '@/components/Catalog/CatalogManager';
import { AdminPageHeader } from '@/components/Admin/AdminPrimitives';

export default function AdminCatalogPage() {
  return (
    <>
      <AdminPageHeader title="External catalogues" description="Search supplier products, compare Excel price lists and export catalogue data." />
      <CatalogManager />
    </>
  );
}
