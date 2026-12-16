'use client';

import { FileText } from 'lucide-react';
import QuoteRow from '@/components/Project/QuoteRow';
import MobileQuoteCard from '@/components/Dashboard/MobileQuoteCard';
import { ProjectEmptyState } from '@/components/Project/ProjectPrimitives';

interface ProjectQuotesTableProps {
    quotes: any[];
    currentSort: string;
    currentDir: 'asc' | 'desc';
    toggleSort: (column: string) => void;
    renderSortIcon: (column: string) => React.ReactNode;
    onUpdate: (id: string, diff: any) => void;
    onDuplicate: (quote: any) => void;
    onCreateRevision: (id: string) => void;
    onDelete: (id: string) => void;
}

export default function ProjectQuotesTable({
    quotes,
    currentSort,
    currentDir,
    toggleSort,
    renderSortIcon,
    onUpdate,
    onDuplicate,
    onCreateRevision,
    onDelete,
}: ProjectQuotesTableProps) {
    const parseQuoteNumberForSort = (quoteNumber: string) => {
        const match = (quoteNumber || '').match(/Q(\d+)-(\d+)/);
        if (match) {
            return parseInt(match[1], 10) * 1000000 + parseInt(match[2], 10);
        }
        return 0;
    };

    const sortedQuotes = (() => {
        const sorted = [...quotes].sort((a: any, b: any) => {
            let aVal: string | number;
            let bVal: string | number;

            switch (currentSort) {
                case 'total':
                    aVal = a.totalExGST ?? a.total ?? 0;
                    bVal = b.totalExGST ?? b.total ?? 0;
                    break;
                case 'status':
                    aVal = a.status || '';
                    bVal = b.status || '';
                    break;
                case 'estimator':
                    aVal = a.modifier?.name || '';
                    bVal = b.modifier?.name || '';
                    break;
                case 'quoteNumber':
                    aVal = parseQuoteNumberForSort(a.quoteNumber);
                    bVal = parseQuoteNumberForSort(b.quoteNumber);
                    break;
                case 'updatedAt':
                default:
                    aVal = new Date(a.updatedAt).getTime();
                    bVal = new Date(b.updatedAt).getTime();
            }

            if (aVal < bVal) return currentDir === 'asc' ? -1 : 1;
            if (aVal > bVal) return currentDir === 'asc' ? 1 : -1;
            return 0;
        });

        // Revision grouping logic
        const groups = sorted.reduce((acc, quote) => {
            const groupId = quote.revisionGroupId || quote.id;
            if (!acc[groupId]) acc[groupId] = [];
            acc[groupId].push(quote);
            return acc;
        }, {} as Record<string, any[]>);

        const flat: any[] = [];
        const processedGroups = new Set<string>();

        for (const quote of sorted) {
            const groupId = quote.revisionGroupId || quote.id;
            if (processedGroups.has(groupId)) continue;
            processedGroups.add(groupId);

            const group = groups[groupId];
            group.sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

            if (group.length > 0) {
                flat.push({ ...group[0], _isChild: false });
                for (let i = 1; i < group.length; i++) {
                    flat.push({ ...group[i], _isChild: true });
                }
            }
        }
        return flat;
    })();

    if (quotes.length === 0) {
        return (
            <ProjectEmptyState
                icon={<FileText className="size-5" aria-hidden="true" />}
                title="No quotations yet"
                description="Create a new quotation for this project to begin estimating."
            />
        );
    }

    return (
        <div>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                    <thead>
                        <tr className="border-b border-border bg-muted/30 text-xs font-medium text-muted-foreground">
                            <th className="px-4 py-2.5 w-14">Est.</th>
                            <th className="px-3 py-2.5 min-w-[160px] whitespace-nowrap">
                                <button
                                    type="button"
                                    onClick={() => toggleSort('quoteNumber')}
                                    className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
                                >
                                    <span>Quote / Revision</span>
                                    {renderSortIcon('quoteNumber')}
                                </button>
                            </th>
                            <th className="px-3 py-2.5 min-w-[180px]">Reference</th>
                            <th className="px-3 py-2.5 min-w-[170px]">Customer</th>
                            <th className="px-3 py-2.5 w-28">
                                <button
                                    type="button"
                                    onClick={() => toggleSort('status')}
                                    className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
                                >
                                    <span>Status</span>
                                    {renderSortIcon('status')}
                                </button>
                            </th>
                            <th className="px-3 py-2.5 text-right min-w-[130px] whitespace-nowrap">
                                <button
                                    type="button"
                                    onClick={() => toggleSort('total')}
                                    className="inline-flex items-center justify-end gap-1.5 hover:text-foreground transition-colors ml-auto"
                                >
                                    <span>Total (ex GST)</span>
                                    {renderSortIcon('total')}
                                </button>
                            </th>
                            <th className="px-3 py-2.5">Internal Notes</th>
                            <th className="px-3 py-2.5 text-right w-14">
                                <span className="sr-only">Actions</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {sortedQuotes.map((quote: any) => (
                            <QuoteRow
                                key={quote.id}
                                quote={quote}
                                isChild={quote._isChild}
                                onUpdate={onUpdate}
                                onDuplicate={onDuplicate}
                                onCreateRevision={onCreateRevision}
                                onDelete={onDelete}
                            />
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Mobile & Tablet Cards */}
            <div className="lg:hidden p-3 space-y-2.5 bg-muted/15">
                {sortedQuotes.map((quote: any) => (
                    <MobileQuoteCard
                        key={quote.id}
                        quote={quote}
                        isChild={quote._isChild}
                        onDelete={onDelete}
                        onDuplicate={onDuplicate}
                        onRevision={onCreateRevision}
                    />
                ))}
            </div>
        </div>
    );
}
