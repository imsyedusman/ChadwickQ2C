'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
    ArrowUpRight,
    X,
    Pencil,
    MoreHorizontal,
    Copy,
    Trash2,
    CornerDownRight,
    Loader2,
    Boxes,
    GitBranch,
} from 'lucide-react';
import { cn, formatCurrency, formatQuoteNumber } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import {
    QuoteStatusBadge,
    PersonAvatar,
    formatRelativeActivity,
} from '@/components/Project/ProjectPrimitives';

interface QuoteRowProps {
    quote: any;
    isChild?: boolean;
    onUpdate: (id: string, diff: any) => void;
    onDuplicate: (quote: any) => void;
    onCreateRevision: (id: string) => void;
    onDelete: (id: string) => void;
}

const STATUS_OPTIONS = [
    { value: 'DRAFT', label: 'Draft' },
    { value: 'SENT', label: 'Sent' },
    { value: 'WON', label: 'Won' },
    { value: 'LOST', label: 'Lost' },
];

export default function QuoteRow({
    quote,
    isChild,
    onUpdate,
    onDuplicate,
    onCreateRevision,
    onDelete,
}: QuoteRowProps) {
    const router = useRouter();
    const [isEditingStatus, setIsEditingStatus] = useState(false);
    const [isEditingNotes, setIsEditingNotes] = useState(false);

    const [statusValue, setStatusValue] = useState(quote.status);
    const [notesValue, setNotesValue] = useState(quote.gridInternalNotes || '');
    const notesInputRef = useRef<HTMLInputElement>(null);
    const [isSavingNotes, setIsSavingNotes] = useState(false);
    const [notesError, setNotesError] = useState(false);

    const lastSavedNotes = useRef(quote.gridInternalNotes || '');

    useEffect(() => {
        setStatusValue(quote.status);
        setNotesValue(quote.gridInternalNotes || '');
        lastSavedNotes.current = quote.gridInternalNotes || '';
    }, [quote.status, quote.gridInternalNotes]);

    useEffect(() => {
        if (isEditingNotes && notesInputRef.current) {
            notesInputRef.current.focus();
        }
    }, [isEditingNotes]);

    const handleSaveStatus = async (newStatus: string) => {
        if (newStatus === quote.status) {
            setIsEditingStatus(false);
            return;
        }

        setStatusValue(newStatus);
        setIsEditingStatus(false);
        onUpdate(quote.id, { status: newStatus });

        try {
            const res = await fetch(`/api/quotes/${quote.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: newStatus }),
            });
            if (!res.ok) throw new Error('Failed to update status');
        } catch {
            setStatusValue(quote.status);
            onUpdate(quote.id, { status: quote.status });
        }
    };

    const handleSaveNotes = async () => {
        const trimmed = notesValue.trim();
        if (trimmed === lastSavedNotes.current) {
            setIsEditingNotes(false);
            return;
        }

        setIsSavingNotes(true);
        setNotesError(false);

        try {
            const res = await fetch(`/api/quotes/${quote.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ gridInternalNotes: trimmed }),
            });

            if (!res.ok) throw new Error('Failed to update notes');

            lastSavedNotes.current = trimmed;
            onUpdate(quote.id, { gridInternalNotes: trimmed });
            setIsEditingNotes(false);
        } catch {
            setNotesError(true);
            setTimeout(() => {
                setNotesValue(lastSavedNotes.current);
                setNotesError(false);
                setIsEditingNotes(false);
            }, 2000);
        } finally {
            setIsSavingNotes(false);
        }
    };

    const handleKeyDownNotes = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') handleSaveNotes();
        if (e.key === 'Escape') {
            setNotesValue(lastSavedNotes.current);
            setIsEditingNotes(false);
        }
    };

    const quoteTotal = quote.totalExGST ?? quote.total ?? 0;
    const estimatorName = quote.modifier?.name || quote.creator?.name || null;

    return (
        <tr
            onClick={() => router.push(`/quote/${quote.id}`)}
            className={cn(
                'group cursor-pointer transition-colors duration-[var(--motion-fast)] hover:bg-muted/40 border-b border-border/70 last:border-b-0',
                isChild ? 'bg-muted/15' : 'bg-card'
            )}
        >
            {/* Estimator */}
            <td className="px-4 py-2.5 w-14">
                <PersonAvatar name={estimatorName || 'System'} roleLabel="Last Modified By" size="sm" />
            </td>

            {/* Quote Number & Revision */}
            <td className="px-3 py-2.5 whitespace-nowrap">
                <div className={cn('flex items-center gap-1.5', isChild && 'pl-4')}>
                    {isChild && (
                        <CornerDownRight className="size-3.5 text-muted-foreground/60 shrink-0" aria-hidden="true" />
                    )}
                    <span
                        className={cn(
                            'text-xs font-semibold tabular-nums group-hover:text-[var(--q2c-action,#0062b8)] transition-colors',
                            isChild ? 'text-muted-foreground font-medium' : 'text-foreground'
                        )}
                    >
                        {formatQuoteNumber(quote.quoteNumber, quote.revision)}
                    </span>
                    {quote.revision > 0 && (
                        <span className="inline-flex items-center rounded border border-border bg-muted/60 px-1.5 py-0.25 text-[10px] font-medium text-muted-foreground tabular-nums">
                            Rev {quote.revision}
                        </span>
                    )}
                </div>
                <div className={cn('text-[11px] text-muted-foreground mt-0.5', isChild && 'pl-9')}>
                    {formatRelativeActivity(quote.updatedAt)}
                </div>
            </td>

            {/* Project Reference */}
            <td className="px-3 py-2.5 min-w-[180px] max-w-[260px]">
                <div className="text-xs font-medium text-foreground truncate" title={quote.projectRef || undefined}>
                    {quote.projectRef || '—'}
                </div>
            </td>

            {/* Customer (Company & Contact) */}
            <td className="px-3 py-2.5 min-w-[170px] max-w-[240px]">
                <div className="text-xs font-medium text-foreground truncate" title={quote.clientCompany || undefined}>
                    {quote.clientCompany || '—'}
                </div>
                {quote.clientName && (
                    <div className="text-[11px] text-muted-foreground truncate" title={quote.clientName}>
                        {quote.clientName}
                    </div>
                )}
            </td>

            {/* Status */}
            <td className="px-3 py-2.5 w-28" onClick={(e) => e.stopPropagation()}>
                {isEditingStatus ? (
                    <select
                        autoFocus
                        aria-label="Quote status"
                        value={statusValue}
                        onChange={(e) => handleSaveStatus(e.target.value)}
                        onBlur={() => setIsEditingStatus(false)}
                        className="h-7 w-full rounded-md border border-[var(--q2c-focus,#0062b8)] bg-background px-1.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--q2c-focus,#0062b8)]/30"
                    >
                        {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                                {opt.label}
                            </option>
                        ))}
                    </select>
                ) : (
                    <button
                        type="button"
                        onClick={() => setIsEditingStatus(true)}
                        aria-label={`Change quote status (currently ${statusValue})`}
                        className="inline-flex items-center gap-1 rounded-full group/status focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--q2c-focus,#0062b8)]"
                    >
                        <QuoteStatusBadge status={statusValue} />
                        <Pencil
                            className="size-3 text-muted-foreground opacity-0 group-hover/status:opacity-100 transition-opacity"
                            aria-hidden="true"
                        />
                    </button>
                )}
            </td>

            {/* Total (ex GST) */}
            <td className="px-3 py-2.5 text-right whitespace-nowrap w-32">
                <span className="text-xs font-semibold text-foreground tabular-nums">
                    {formatCurrency(quoteTotal)}
                </span>
            </td>

            {/* Internal Notes */}
            <td className="px-3 py-2.5 min-w-[160px] max-w-[260px]" onClick={(e) => e.stopPropagation()}>
                {isEditingNotes ? (
                    <div className="relative flex items-center">
                        <input
                            ref={notesInputRef}
                            type="text"
                            aria-label="Internal quote notes"
                            value={notesValue}
                            onChange={(e) => setNotesValue(e.target.value)}
                            onBlur={handleSaveNotes}
                            onKeyDown={handleKeyDownNotes}
                            disabled={isSavingNotes}
                            className={cn(
                                'h-7 w-full rounded-md border bg-background px-2 pr-7 text-xs text-foreground focus:outline-none focus:ring-2',
                                notesError
                                    ? 'border-destructive focus:ring-destructive/30'
                                    : 'border-[var(--q2c-focus,#0062b8)] focus:ring-[var(--q2c-focus,#0062b8)]/25'
                            )}
                            placeholder="Add internal note..."
                        />
                        {isSavingNotes && (
                            <Loader2 className="absolute right-2 size-3 animate-spin text-muted-foreground" aria-hidden="true" />
                        )}
                        {notesError && (
                            <X className="absolute right-2 size-3 text-destructive" aria-hidden="true" />
                        )}
                    </div>
                ) : (
                    <TooltipProvider delayDuration={300}>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <button
                                    type="button"
                                    onClick={() => setIsEditingNotes(true)}
                                    className="w-full text-left flex items-center gap-1.5 rounded-md px-2 py-1 -mx-2 hover:bg-muted/60 transition-colors group/notes focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--q2c-focus,#0062b8)]"
                                >
                                    <span
                                        className={cn(
                                            'text-xs line-clamp-2 flex-1 min-w-0',
                                            notesValue ? 'text-foreground/90' : 'text-muted-foreground/70'
                                        )}
                                    >
                                        {notesValue || 'Add note...'}
                                    </span>
                                    <Pencil
                                        className="size-3 text-muted-foreground opacity-0 group-hover/notes:opacity-100 transition-opacity shrink-0"
                                        aria-hidden="true"
                                    />
                                </button>
                            </TooltipTrigger>
                            {notesValue && notesValue.length > 48 && (
                                <TooltipContent side="top" className="max-w-xs text-xs leading-relaxed">
                                    {notesValue}
                                </TooltipContent>
                            )}
                        </Tooltip>
                    </TooltipProvider>
                )}
            </td>

            {/* Contextual Actions */}
            <td className="px-3 py-2.5 text-right w-14" onClick={(e) => e.stopPropagation()}>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Actions for ${formatQuoteNumber(quote.quoteNumber, quote.revision)}`}
                            className="text-muted-foreground hover:text-foreground"
                        >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={() => router.push(`/quote/${quote.id}`)}>
                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                            Open Quote
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onCreateRevision(quote.id)}>
                            <GitBranch className="size-3.5" aria-hidden="true" />
                            Create Revision
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onDuplicate(quote)}>
                            <Copy className="size-3.5" aria-hidden="true" />
                            Duplicate Quote
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => router.push(`/workguru-import?quoteId=${quote.id}`)}>
                            <Boxes className="size-3.5" aria-hidden="true" />
                            Import to WorkGuru
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className="text-destructive focus:text-destructive focus:bg-destructive/10"
                            onClick={() => onDelete(quote.id)}
                        >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Delete Quote
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </td>
        </tr>
    );
}
