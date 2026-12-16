'use client';

import React, { useState, useEffect } from 'react';
import { 
    Dialog, 
    DialogContent, 
    DialogHeader, 
    DialogTitle, 
    DialogFooter 
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { 
    Search, 
    Check, 
    Loader2, 
    Building2, 
    Layers, 
    Calendar,
    AlertCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface QuoteSummaryItem {
    id: string;
    quoteNumber: string;
    revision: number;
    formattedQuoteNumber: string;
    clientCompany: string;
    clientName: string;
    projectRef: string;
    boardCount: number;
    status: string;
    estimator: string;
    updatedAt: string;
}

interface WorkGuruQuotePickerProps {
    isOpen: boolean;
    selectedQuoteIds: string[];
    onClose: () => void;
    onConfirmSelection: (quoteIds: string[]) => void;
}

export default function WorkGuruQuotePicker({
    isOpen,
    selectedQuoteIds,
    onClose,
    onConfirmSelection
}: WorkGuruQuotePickerProps) {
    const [quotes, setQuotes] = useState<QuoteSummaryItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [tempSelected, setTempSelected] = useState<Set<string>>(new Set(selectedQuoteIds));

    useEffect(() => {
        if (isOpen) {
            setTempSelected(new Set(selectedQuoteIds));
            fetchQuotes(searchQuery);
        }
    }, [isOpen]);

    const fetchQuotes = async (query = '') => {
        try {
            setLoading(true);
            const res = await fetch(`/api/workguru/quotes?q=${encodeURIComponent(query)}&limit=40`);
            if (res.ok) {
                const data = await res.json();
                if (data.success && Array.isArray(data.quotes)) {
                    setQuotes(data.quotes);
                }
            }
        } catch (error) {
            console.error('Error fetching quotes:', error);
        } finally {
            setLoading(false);
        }
    };

    const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setSearchQuery(val);
        const timeout = setTimeout(() => {
            fetchQuotes(val);
        }, 300);
        return () => clearTimeout(timeout);
    };

    const toggleQuote = (quote: QuoteSummaryItem) => {
        if (quote.boardCount === 0) return; // Prevent selection of zero-board quotes
        const next = new Set(tempSelected);
        if (next.has(quote.id)) {
            next.delete(quote.id);
        } else {
            next.add(quote.id);
        }
        setTempSelected(next);
    };

    const handleSave = () => {
        onConfirmSelection(Array.from(tempSelected));
        onClose();
    };

    return (
        <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
            <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col p-6 bg-card rounded-2xl shadow-2xl border border-border">
                <DialogHeader className="space-y-1.5 pb-2 border-b border-border">
                    <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
                        <span>Select Quotes</span>
                        <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60">
                            {tempSelected.size} selected
                        </span>
                    </DialogTitle>
                    <p className="text-xs text-muted-foreground">
                        Choose quotes to preview for WorkGuru. Each switchboard maps to a proposed WorkGuru project.
                    </p>
                </DialogHeader>

                {/* Search Bar */}
                <div className="relative my-3">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={handleSearchChange}
                        placeholder="Search by quote number, project name, or customer..."
                        className="w-full pl-10 pr-4 py-2 bg-muted/50 border border-border rounded-xl text-sm focus:bg-card focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all placeholder:text-muted-foreground"
                    />
                </div>

                {/* Quotes List */}
                <div className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-[300px] max-h-[420px]">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center h-48 gap-2 text-muted-foreground">
                            <Loader2 className="animate-spin text-blue-600 dark:text-blue-400" size={24} />
                            <span className="text-xs font-medium">Loading quotes...</span>
                        </div>
                    ) : quotes.length === 0 ? (
                        <div className="text-center py-12 text-muted-foreground text-xs">
                            No quotes found matching &quot;{searchQuery}&quot;
                        </div>
                    ) : (
                        quotes.map(quote => {
                            const isSelected = tempSelected.has(quote.id);
                            const hasBoards = quote.boardCount > 0;

                            return (
                                <div
                                    key={quote.id}
                                    onClick={() => toggleQuote(quote)}
                                    className={cn(
                                        "p-3 rounded-xl border transition-all flex items-center justify-between gap-4",
                                        !hasBoards && "opacity-60 bg-muted/50 border-border cursor-not-allowed",
                                        hasBoards && isSelected && "bg-blue-50/70 dark:bg-blue-950/40 border-blue-300 shadow-sm cursor-pointer",
                                        hasBoards && !isSelected && "bg-card border-border hover:border-border hover:bg-muted/60 cursor-pointer"
                                    )}
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className={cn(
                                            "w-5 h-5 rounded-md flex items-center justify-center border transition-colors flex-shrink-0",
                                            !hasBoards && "border-border bg-muted",
                                            hasBoards && isSelected && "bg-blue-600 border-blue-600 text-white",
                                            hasBoards && !isSelected && "border-input bg-card"
                                        )}>
                                            {hasBoards && isSelected && <Check size={14} strokeWidth={3} />}
                                        </div>

                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-bold text-sm text-foreground tracking-tight">
                                                    {quote.formattedQuoteNumber}
                                                </span>
                                                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                                                    {quote.status}
                                                </span>
                                                <span className="text-xs font-normal text-muted-foreground truncate">
                                                    • {quote.projectRef}
                                                </span>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground mt-1">
                                                <span className="flex items-center gap-1 font-medium text-foreground/85">
                                                    <Building2 size={12} className="text-muted-foreground" />
                                                    {quote.clientCompany}
                                                </span>
                                                <span className={cn(
                                                    "flex items-center gap-1",
                                                    hasBoards ? "text-muted-foreground font-medium" : "text-amber-700 dark:text-amber-300 font-semibold"
                                                )}>
                                                    <Layers size={12} />
                                                    {quote.boardCount} {quote.boardCount === 1 ? 'board' : 'boards'}
                                                    {!hasBoards && ' (No switchboards)'}
                                                </span>
                                                <span className="flex items-center gap-1 text-muted-foreground">
                                                    <Calendar size={12} />
                                                    {new Date(quote.updatedAt).toLocaleDateString('en-AU')}
                                                </span>
                                            </div>

                                            {!hasBoards && (
                                                <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1 flex items-center gap-1">
                                                    <AlertCircle size={11} />
                                                    Quotes must contain at least 1 switchboard to preview WorkGuru projects.
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>

                <DialogFooter className="pt-3 border-t border-border flex items-center justify-between sm:justify-between">
                    <span className="text-xs text-muted-foreground">
                        {tempSelected.size} {tempSelected.size === 1 ? 'quote' : 'quotes'} selected
                    </span>
                    <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={onClose} className="rounded-xl">
                            Cancel
                        </Button>
                        <Button 
                            size="sm" 
                            onClick={handleSave} 
                            disabled={tempSelected.size === 0} 
                            className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-medium"
                        >
                            Apply Selection ({tempSelected.size})
                        </Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
