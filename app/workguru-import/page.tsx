'use client';

import React, { Suspense } from 'react';
import WorkGuruImportView from '@/components/WorkGuruImport/WorkGuruImportView';
import { Loader2 } from 'lucide-react';

export default function WorkGuruImportPage() {
    return (
        <Suspense fallback={
            <div className="q2c-projects flex h-[calc(100vh-64px)] items-center justify-center bg-background">
                <Loader2 className="animate-spin text-primary-emphasis" size={32} />
            </div>
        }>
            <WorkGuruImportView />
        </Suspense>
    );
}
