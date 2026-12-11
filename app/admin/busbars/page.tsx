'use client';

import { AdminPageHeader } from '@/components/Admin/AdminPrimitives';
import CatalogManager from '@/components/Admin/CatalogManager';

export default function ManageBusbarsPage() {
    return (
        <>
            <AdminPageHeader title="Busbars" description="Manage busbar components, copper and labour rates." />
            <CatalogManager
                category="Busbar"
                title="Busbar Catalog"
                description="Manage busbar part numbers, copper pricing, and standard labour hours."
            />
        </>
    );
}
