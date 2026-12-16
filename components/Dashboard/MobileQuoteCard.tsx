'use client';

import {
    MoreHorizontal,
    Clock,
    Building2,
    GitBranch,
    Copy,
    Trash2,
    CornerDownRight,
} from 'lucide-react';
import { cn, formatCurrency, formatQuoteNumber } from '@/lib/utils';
import { useRouter } from 'next/navigation';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import {
    QuoteStatusBadge,
    PersonAvatar,
    formatRelativeActivity,
} from '@/components/Project/ProjectPrimitives';

interface Quote {
    id: string;
    quoteNumber: string;
    revision: number;
    clientName: string | null;
    clientCompany: string | null;
    projectRef: string | null;
    status: string;
    updatedAt: string;
    totalExGST?: number;
    total?: number;
    project?: {
        projectName: string;
    } | null;
    creator?: { name: string | null } | null;
    modifier?: { name: string | null } | null;
}

interface MobileQuoteCardProps {
    quote: Quote;
    isChild?: boolean;
    onDelete?: (id: string) => void;
    onDuplicate?: (quote: Quote) => void;
    onRevision?: (id: string) => void;
}

export default function MobileQuoteCard({
    quote,
    isChild,
    onDelete,
    onDuplicate,
    onRevision,
}: MobileQuoteCardProps) {
    const router = useRouter();
    const quoteTotal = quote.totalExGST ?? quote.total ?? 0;
    const estimatorName = quote.modifier?.name || quote.creator?.name || null;

    return (
        <div
            onClick={() => router.push(`/quote/${quote.id}`)}
            className={cn(
                'rounded-xl border border-border bg-card p-3.5 cursor-pointer transition-[border-color,background-color] duration-[var(--motion-fast)] hover:border-blue-300/80 dark:hover:border-blue-800/80',
                isChild && 'ml-4 border-dashed'
            )}
        >
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {isChild && (
                            <CornerDownRight className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                        )}
                        <span className="text-xs font-semibold text-[var(--q2c-action,#0062b8)] tabular-nums">
                            {formatQuoteNumber(quote.quoteNumber, quote.revision)}
                        </span>
                        {quote.revision > 0 && (
                            <span className="rounded border border-border bg-muted/60 px-1.5 py-0.25 text-[10px] font-medium text-muted-foreground tabular-nums">
                                Rev {quote.revision}
                            </span>
                        )}
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-foreground line-clamp-2 leading-snug">
                        {quote.project?.projectName || quote.projectRef || 'Untitled Project'}
                    </h3>
                </div>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Actions for ${formatQuoteNumber(quote.quoteNumber, quote.revision)}`}
                            className="text-muted-foreground hover:text-foreground shrink-0"
                        >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem onClick={() => onRevision?.(quote.id)}>
                            <GitBranch className="size-3.5" aria-hidden="true" />
                            Create Revision
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onDuplicate?.(quote)}>
                            <Copy className="size-3.5" aria-hidden="true" />
                            Duplicate Quote
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className="text-destructive focus:text-destructive focus:bg-destructive/10"
                            onClick={() => onDelete?.(quote.id)}
                        >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Delete Quote
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1 min-w-0">
                    <Building2 className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{quote.clientCompany || quote.clientName || 'No Client'}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1">
                        <Clock className="size-3 shrink-0" aria-hidden="true" />
                        {formatRelativeActivity(quote.updatedAt)}
                    </span>
                    {estimatorName && (
                        <PersonAvatar name={estimatorName} roleLabel="Estimator" size="xs" />
                    )}
                </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-border/70 flex items-center justify-between gap-2">
                <QuoteStatusBadge status={quote.status} />
                <span className="text-sm font-semibold text-foreground tabular-nums">
                    {formatCurrency(quoteTotal)}
                </span>
            </div>
        </div>
    );
}
