'use client';

import IntegrityReport from '@/components/Admin/IntegrityReport';

export default function IntegrityPage() {
    return (
        <div>
            <div>
                <div className="mb-6 flex items-center gap-4">
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900 mb-1">Catalogue integrity</h1>
                        <p className="text-gray-500 text-sm">Run health checks on your catalogue data.</p>
                    </div>
                </div>

                <div className="max-w-4xl">
                    <IntegrityReport />
                </div>
            </div>
        </div>
    );
}
