'use client';

import BackupManager from '@/components/Admin/BackupManager';

export default function BackupPage() {
    return (
        <div>
            <div className="max-w-5xl">
                <div className="mb-6">
                    <h1 className="text-3xl font-bold text-foreground">Backup & Restore</h1>
                    <p className="text-muted-foreground mt-2">
                        Manage full system backups for catalogue and Quotes data.
                    </p>
                </div>

                <BackupManager />
            </div>
        </div>
    );
}
