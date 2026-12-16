'use client';

import { AdminEmptyState, AdminLoadingState, AdminPageHeader } from '@/components/Admin/AdminPrimitives';

import { useState, useEffect } from 'react';
import { 
    History, 
    Search, 
    User, 
    Database, 
    ArrowRight,
    Clock,
    FileText,
    Shield,
    LogIn,
    Edit,
    PlusCircle,
    Copy,
    Trash2,

    Eye
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from '@/components/ui/dialog';

interface AuditLog {
    id: string;
    action: string;
    entityType: string;
    entityId: string;
    metadata: unknown;
    createdAt: string;
    user: {
        name: string | null;
        email: string;
        role: { name: string };
    };
}

export default function AuditLogPage() {
    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

    const fetchLogs = async () => {
        setIsLoading(true);
        try {
            const res = await fetch('/api/admin/audit');
            if (!res.ok) throw new Error('Failed to fetch logs');
            const data = await res.json();
            setLogs(data);
        } catch (error) {
            toast.error('Could not load activity logs');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchLogs();
    }, []);

    const filteredLogs = logs.filter(log => 
        log.action.toLowerCase().includes(searchQuery.toLowerCase()) ||
        log.user.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        log.user.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
        log.entityType.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const getActionIcon = (action: string) => {
        if (action.includes('LOGIN')) return <LogIn className="w-4 h-4 text-blue-500" />;
        if (action.includes('CREATE')) return <PlusCircle className="w-4 h-4 text-green-500" />;
        if (action.includes('UPDATE') || action.includes('EDIT')) return <Edit className="w-4 h-4 text-amber-500" />;
        if (action.includes('DUPLICATE')) return <Copy className="w-4 h-4 text-indigo-500" />;
        if (action.includes('DELETE') || action.includes('TRASH')) return <Trash2 className="w-4 h-4 text-red-500" />;
        return <FileText className="w-4 h-4 text-muted-foreground" />;
    };

    return (
        <div>
            <AdminPageHeader
                title="Audit log"
                description="Trace management and estimating activity across Q2C."
                actions={
                    <div className="relative w-64 max-w-full">
                        <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="search"
                            aria-label="Filter audit events"
                            placeholder="User, action or entity"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="h-10 w-full rounded-md border border-input bg-card pr-3 pl-9 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700"
                        />
                    </div>
                }
            />

            {/* Logs Area */}
            <div className="bg-card rounded-3xl border border-border shadow-xl overflow-hidden min-h-[400px]">
                {isLoading ? (
                    <div className="p-4 sm:p-6">
                        <AdminLoadingState label="Loading audit events" />
                    </div>
                ) : filteredLogs.length === 0 ? (
                    <AdminEmptyState title="No events found" description="Try adjusting your search filters or check back later." />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left">
                            <thead className="bg-muted/50 border-b border-border">
                                <tr>
                                    <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-widest">Time</th>
                                    <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-widest">User</th>
                                    <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-widest">Action</th>
                                    <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-widest">Target</th>
                                    <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-widest text-right">Details</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {filteredLogs.map((log) => (
                                    <tr key={log.id} className="hover:bg-muted/60 transition-colors group">
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="flex flex-col">
                                                <span className="text-sm font-bold text-foreground">
                                                    {format(new Date(log.createdAt), 'HH:mm:ss')}
                                                </span>
                                                <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-tighter">
                                                    {format(new Date(log.createdAt), 'MMM dd, yyyy')}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground text-[10px] font-bold">
                                                    {log.user.name?.[0] || log.user.email[0].toUpperCase()}
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="text-sm font-bold text-foreground">{log.user.name || 'Unknown'}</span>
                                                    <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-widest">{log.user.role.name}</span>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="flex items-center gap-2">
                                                <div className="p-1.5 rounded-lg bg-muted group-hover:bg-card transition-colors">
                                                    {getActionIcon(log.action)}
                                                </div>
                                                <span className="text-xs font-bold text-foreground/85 uppercase tracking-wide">
                                                    {log.action.replace(/_/g, ' ')}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="flex items-center gap-1.5">
                                                <span className="px-2 py-0.5 rounded bg-muted text-[10px] font-bold text-muted-foreground uppercase">
                                                    {log.entityType}
                                                </span>
                                                <ArrowRight className="w-3 h-3 text-gray-300" />
                                                <span className="text-xs font-mono text-muted-foreground">
                                                    {log.entityId.substring(0, 8)}...
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-right">
                                            <button 
                                                onClick={() => setSelectedLog(log)}
                                                className="inline-flex items-center justify-center p-2 rounded-xl border border-border bg-card text-muted-foreground hover:text-blue-600 dark:text-blue-400 hover:border-blue-100 dark:border-blue-800/60 hover:shadow-md transition-all"
                                            >
                                                <Eye className="w-4 h-4" />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Detail Modal */}
            {selectedLog && (
                <Dialog open={!!selectedLog} onOpenChange={() => setSelectedLog(null)}>
                    <DialogContent className="sm:max-w-2xl p-0 overflow-hidden border-none rounded-3xl shadow-2xl">
                        <div className="bg-gray-900 p-8 text-white">
                            <DialogHeader>
                                <div className="flex items-center gap-3 mb-2">
                                    <div className="p-2 rounded-xl bg-card/10 ring-1 ring-white/20">
                                        {getActionIcon(selectedLog.action)}
                                    </div>
                                    <DialogTitle className="text-xl font-bold">Event Manifest</DialogTitle>
                                </div>
                                <DialogDescription className="text-muted-foreground font-medium">
                                    {selectedLog.action.replace(/_/g, ' ')} / {selectedLog.entityType}
                                </DialogDescription>
                            </DialogHeader>
                        </div>
                        <div className="p-8 space-y-6 bg-card overflow-y-auto max-h-[70vh]">
                            <div className="grid grid-cols-2 gap-8">
                                <div className="space-y-4">
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Executor</label>
                                        <div className="flex items-center gap-2">
                                            <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                            <p className="text-sm font-bold text-foreground">{selectedLog.user.name || 'System'}</p>
                                        </div>
                                        <p className="text-xs text-muted-foreground ml-6">{selectedLog.user.email}</p>
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Timestamp</label>
                                        <div className="flex items-center gap-2">
                                            <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                            <p className="text-sm font-bold text-foreground">{format(new Date(selectedLog.createdAt), 'PPpp')}</p>
                                        </div>
                                    </div>
                                </div>
                                <div className="space-y-4">
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Entity Target</label>
                                        <div className="flex items-center gap-2">
                                            <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                            <p className="text-sm font-bold text-foreground">{selectedLog.entityType}</p>
                                        </div>
                                        <p className="text-[10px] font-mono text-muted-foreground ml-6">{selectedLog.entityId}</p>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-3">
                                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Trace Metadata</label>
                                <div className="bg-muted/50 rounded-2xl p-4 border border-border">
                                    <pre className="text-xs font-mono text-foreground/85 whitespace-pre-wrap">
                                        {JSON.stringify(selectedLog.metadata, null, 2)}
                                    </pre>
                                </div>
                            </div>

                            <button
                                onClick={() => setSelectedLog(null)}
                                className="w-full bg-gray-900 text-white font-bold py-3 rounded-2xl hover:bg-gray-800 transition-colors"
                            >
                                Close Activity
                            </button>
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
}
