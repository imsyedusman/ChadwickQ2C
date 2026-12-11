'use client';

import { AdminPageHeader } from '@/components/Admin/AdminPrimitives';
import CatalogManager from '@/components/Admin/CatalogManager';

export default function ManageBasicsPage() {
    return (
        <>
            <AdminPageHeader title="Basic items" description="Manage internal catalogue items and default hardware." />
            <CatalogManager
                category="Basics"
                title="Basic Items Catalog"
                description="Manage core system items like Tiers, Base, Hardware, etc."
            />
        </>
    );
}
