import React, { useMemo, useState } from 'react';
import { ArrowRight, AlertCircle, ArrowLeftRight, ChevronDown, ChevronRight, TrendingUp } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { aggregateBoardItems, compareAggregations, ComparisonRow } from '@/lib/board-comparison';
import type { Item } from '@prisma/client';

interface BoardData {
    id: string;
    name: string;
    items: Item[];
}

interface BoardComparisonModalProps {
    isOpen: boolean;
    onClose: () => void;
    boards: BoardData[];
    initialBoardId?: string | null;
}

export default function BoardComparisonModal({ isOpen, onClose, boards, initialBoardId }: BoardComparisonModalProps) {
    const [baseBoardId, setBaseBoardId] = useState<string>(initialBoardId || (boards[0]?.id || ''));
    const [compBoardId, setCompBoardId] = useState<string>(boards.length > 1 ? boards[1].id : (boards[0]?.id || ''));

    // Section State (Default expanded - set empty means none collapsed?)
    // Actually "collapsedSections" implies if it's in the set, it is collapsed.
    // So distinct categories NOT in set are Expanded.
    // Default expanded = empty set.
    const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());

    // Memoize comparison
    const comparison = useMemo(() => {
        const baseBoard = boards.find(b => b.id === baseBoardId);
        const compBoard = boards.find(b => b.id === compBoardId);

        if (!baseBoard || !compBoard) return null;

        const baseAgg = aggregateBoardItems(baseBoard.items);
        const compAgg = aggregateBoardItems(compBoard.items);

        return compareAggregations(baseAgg, compAgg);
    }, [baseBoardId, compBoardId, boards]);

    // Formatters
    const currency = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
    const decimal = new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const percent = new Intl.NumberFormat('en-AU', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

    const toggleSection = (category: string) => {
        const newSet = new Set(collapsedSections);
        if (newSet.has(category)) {
            newSet.delete(category);
        } else {
            newSet.add(category);
        }
        setCollapsedSections(newSet);
    };

    // Calculate Percent Change
    const getPercentChange = (delta: number, baseline: number) => {
        if (baseline === 0) {
            return delta === 0 ? "0%" : "New";
        }
        // Handle -100% case explicitly for cleanliness, though math works (-B/B = -1)
        if (delta === -baseline) return "-100%";

        return percent.format(delta / baseline);
    };

    // Grouping Logic
    const groupedRows = useMemo(() => {
        if (!comparison) return {};
        const groups: Record<string, ComparisonRow[]> = {};
        for (const row of comparison.rows) {
            const cat = row.category || 'Uncategorized';
            if (!groups[cat]) groups[cat] = [];
            groups[cat].push(row);
        }
        return groups;
    }, [comparison]);

    const categories = Object.keys(groupedRows).sort();

    if (!isOpen) return null;

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="max-w-7xl max-h-[90vh] flex flex-col p-0 gap-0 bg-card">
                {/* Header */}
                <DialogHeader className="p-4 border-b border-border flex-shrink-0">
                    <div className="flex items-center justify-between">
                        <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
                            <ArrowLeftRight size={20} className="text-blue-600 dark:text-blue-400" />
                            Board Comparison
                        </DialogTitle>
                    </div>

                    <p className="text-xs text-muted-foreground mt-1">
                        This view shows how the Comparison Board differs from the Baseline Board.
                    </p>

                    {/* Controls */}
                    <div className="flex items-center gap-4 mt-4 bg-muted/50 p-3 rounded-lg border border-border">
                        <div className="flex-1">
                            <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Baseline (Board A)</label>
                            <select
                                className="w-full p-2 bg-card border border-input rounded text-sm font-medium"
                                value={baseBoardId}
                                onChange={e => setBaseBoardId(e.target.value)}
                            >
                                {boards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                            </select>
                        </div>

                        <div className="flex items-center justify-center pt-5 text-muted-foreground">
                            <ArrowRight size={20} />
                        </div>

                        <div className="flex-1">
                            <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Comparison (Board B)</label>
                            <select
                                className="w-full p-2 bg-card border border-input rounded text-sm font-medium"
                                value={compBoardId}
                                onChange={e => setCompBoardId(e.target.value)}
                            >
                                {boards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                            </select>
                        </div>
                    </div>
                </DialogHeader>

                {/* Summary Banner */}
                {comparison && (
                    <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border-b border-blue-100 dark:border-blue-800/60 flex items-center justify-between flex-shrink-0 px-6">
                        <div className="flex items-center gap-2 text-xs text-blue-700 dark:text-blue-300 font-medium">
                            <AlertCircle size={14} />
                            <span>Delta = Comparison − Baseline</span>
                        </div>

                        <div className="flex gap-8">
                            <div className="text-right">
                                <span className="block text-[10px] text-blue-600 dark:text-blue-400 uppercase font-bold tracking-wider">Material Cost Change</span>
                                <div className="flex items-baseline gap-2 justify-end">
                                    <span className={`text-lg font-bold ${comparison.summary.deltaMaterialCost > 0 ? 'text-red-600 dark:text-red-300' : (comparison.summary.deltaMaterialCost < 0 ? 'text-green-600' : 'text-foreground/85')}`}>
                                        {comparison.summary.deltaMaterialCost > 0 ? '+' : ''}{currency.format(comparison.summary.deltaMaterialCost)}
                                    </span>
                                    <span className={`text-xs font-medium ${comparison.summary.deltaMaterialCost > 0 ? 'text-red-600 dark:text-red-300' : (comparison.summary.deltaMaterialCost < 0 ? 'text-green-600' : 'text-muted-foreground')}`}>
                                        ({comparison.summary.deltaMaterialCost > 0 ? '+' : ''}{getPercentChange(comparison.summary.deltaMaterialCost, comparison.summary.baselineMaterialTotal)})
                                    </span>
                                </div>
                            </div>
                            <div className="text-right">
                                <span className="block text-[10px] text-blue-600 dark:text-blue-400 uppercase font-bold tracking-wider">Labour Hours Change</span>
                                <div className="flex items-baseline gap-2 justify-end">
                                    <span className={`text-lg font-bold ${comparison.summary.deltaLabourHours > 0 ? 'text-red-600 dark:text-red-300' : (comparison.summary.deltaLabourHours < 0 ? 'text-green-600' : 'text-foreground/85')}`}>
                                        {comparison.summary.deltaLabourHours > 0 ? '+' : ''}{decimal.format(comparison.summary.deltaLabourHours)} hrs
                                    </span>
                                    <span className={`text-xs font-medium ${comparison.summary.deltaLabourHours > 0 ? 'text-red-600 dark:text-red-300' : (comparison.summary.deltaLabourHours < 0 ? 'text-green-600' : 'text-muted-foreground')}`}>
                                        ({comparison.summary.deltaLabourHours > 0 ? '+' : ''}{getPercentChange(comparison.summary.deltaLabourHours, comparison.summary.baselineLabourTotal)})
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Scrollable Content */}
                <div className="flex-1 overflow-y-auto p-4 bg-muted/50">
                    {comparison?.summary.diffCount === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full py-20 text-muted-foreground">
                            <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mb-4">
                                <ArrowLeftRight size={32} className="opacity-20" />
                            </div>
                            <h3 className="text-lg font-medium text-muted-foreground">No differences detected</h3>
                            <p className="text-sm">The selected boards are identical in terms of content.</p>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {/* Top Drivers */}
                            {comparison && comparison.summary.topDrivers.length > 0 && (
                                <div className="bg-card rounded-lg shadow-sm border border-border p-4">
                                    <h3 className="text-sm font-bold text-foreground/85 mb-3 flex items-center gap-2">
                                        <TrendingUp size={16} className="text-muted-foreground" />
                                        Biggest Cost Increases
                                    </h3>
                                    <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                                        {comparison.summary.topDrivers.map((row) => (
                                            <div key={row.key} className="bg-muted/50 rounded p-2 border border-border">
                                                <div className="text-xs font-medium text-foreground truncate" title={row.description}>
                                                    {row.description || row.partNumber}
                                                </div>
                                                <div className="text-sm font-bold mt-1 text-red-600 dark:text-red-300">
                                                    +{currency.format(row.deltaCost)}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Grouped Table */}
                            <div className="bg-card rounded-lg shadow-sm border border-border overflow-hidden">
                                {/* Sticky Header */}
                                <div className="grid grid-cols-[180px_1fr_100px_100px_100px_140px_120px] gap-0 bg-muted border-b border-border text-xs text-muted-foreground uppercase font-bold sticky top-0 z-10 shadow-sm">
                                    <div className="px-4 py-3">Part Number</div>
                                    <div className="px-4 py-3">Description</div>
                                    <div className="px-4 py-3 text-center">Baseline Qty</div>
                                    <div className="px-4 py-3 text-center">Comparison Qty</div>
                                    <div className="px-4 py-3 text-center">Change in Quantity</div>
                                    <div className="px-4 py-3 text-right">Material Cost Change</div>
                                    <div className="px-4 py-3 text-right">Labour Hours Change</div>
                                </div>

                                {categories.map(category => {
                                    const rows = groupedRows[category];
                                    const isCollapsed = collapsedSections.has(category);

                                    // Calculate Section Subtotals
                                    const subDeltaCost = rows.reduce((sum, r) => sum + r.deltaCost, 0);
                                    const subDeltaLabour = rows.reduce((sum, r) => sum + r.deltaLabour, 0);

                                    return (
                                        <div key={category} className="border-b border-border last:border-0">
                                            {/* Section Header */}
                                            <button
                                                className="w-full flex items-center justify-between px-4 py-2 bg-muted/50 hover:bg-muted transition-colors text-left"
                                                onClick={() => toggleSection(category)}
                                            >
                                                <div className="flex items-center gap-2 font-bold text-sm text-foreground/85">
                                                    {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                                                    {category}
                                                    <span className="text-xs font-normal text-muted-foreground">({rows.length} items)</span>
                                                </div>
                                                <div className="flex gap-8 text-xs font-medium">
                                                    <div className={`w-[140px] text-right ${subDeltaCost !== 0 ? (subDeltaCost > 0 ? 'text-red-600 dark:text-red-300' : 'text-green-600') : 'text-muted-foreground'}`}>
                                                        {subDeltaCost !== 0 ? (subDeltaCost > 0 ? '+' : '') + currency.format(subDeltaCost) : '-'}
                                                    </div>
                                                    <div className={`w-[120px] text-right ${subDeltaLabour !== 0 ? (subDeltaLabour > 0 ? 'text-red-600 dark:text-red-300' : 'text-green-600') : 'text-muted-foreground'}`}>
                                                        {subDeltaLabour !== 0 ? (subDeltaLabour > 0 ? '+' : '') + decimal.format(subDeltaLabour) : '-'}
                                                    </div>
                                                </div>
                                            </button>

                                            {/* Rows */}
                                            {!isCollapsed && (
                                                <div className="divide-y divide-border">
                                                    {rows.map((row) => {
                                                        const isPos = row.deltaQty > 0;
                                                        const isNeg = row.deltaQty < 0;
                                                        const diffClass = isPos ? 'text-green-600 bg-green-50/30 dark:bg-emerald-950/40' : (isNeg ? 'text-red-500 bg-red-50/30 dark:bg-red-950/40' : 'text-gray-300');

                                                        return (
                                                            <div key={row.key} className="grid grid-cols-[180px_1fr_100px_100px_100px_140px_120px] gap-0 hover:bg-blue-50/10 dark:bg-blue-950/40 transition-colors text-sm items-center">
                                                                <div className="px-4 py-2 font-mono text-xs font-medium text-muted-foreground break-words" title={row.partNumber}>
                                                                    {row.partNumber}
                                                                </div>
                                                                <div className="px-4 py-2 text-foreground/85 truncate" title={row.description}>
                                                                    {row.description}
                                                                </div>
                                                                <div className="px-4 py-2 text-center text-muted-foreground text-xs">
                                                                    {row.qtyBase || '-'}
                                                                </div>
                                                                <div className="px-4 py-2 text-center text-muted-foreground text-xs">
                                                                    {row.qtyComp || '-'}
                                                                </div>
                                                                <div className={`px-4 py-2 text-center font-bold h-full flex items-center justify-center border-x border-gray-50 ${diffClass}`}>
                                                                    {row.deltaQty > 0 ? '+' : ''}{row.deltaQty !== 0 ? row.deltaQty : '-'}
                                                                </div>
                                                                <div className={`px-4 py-2 text-right tabular-nums ${row.deltaCost !== 0 ? (row.deltaCost > 0 ? 'text-red-600 dark:text-red-300' : 'text-green-600') : 'text-gray-300'}`}>
                                                                    {row.deltaCost !== 0 ? currency.format(row.deltaCost) : '-'}
                                                                </div>
                                                                <div className={`px-4 py-2 text-right tabular-nums ${row.deltaLabour !== 0 ? (row.deltaLabour > 0 ? 'text-red-600 dark:text-red-300' : 'text-green-600') : 'text-gray-300'}`}>
                                                                    {row.deltaLabour !== 0 ? decimal.format(row.deltaLabour) : '-'}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
