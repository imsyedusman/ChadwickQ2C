'use client';

import type { ReactNode } from 'react';
import { format, parseISO, differenceInDays, formatDistanceToNow } from 'date-fns';
import { CircleAlert, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { adminContainer } from '@/lib/admin-layout';
import {
    getProjectStatusDisplay,
    getDealStatusDisplay,
    getQuoteStatusDisplay,
} from '@/lib/project-utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';

/** Primary accessible Chadwick blue action button classes (matches Review & Export and DESIGN.md). */
export const projectPrimaryButton =
    'bg-[var(--q2c-action,#0062b8)] text-[var(--q2c-action-text,#ffffff)] hover:bg-[var(--q2c-action-hover,#00549f)] focus-visible:ring-2 focus-visible:ring-[var(--q2c-focus,#0062b8)]/40';

/** Uniform h-9 form control classes matching Catalogue & Admin workspaces. */
export const projectControl =
    'h-9 min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground transition-[border-color,box-shadow,background-color] duration-[var(--motion-fast)] ease-[var(--motion-ease)] focus-visible:outline-none focus-visible:border-[var(--q2c-focus,#0062b8)] focus-visible:ring-2 focus-visible:ring-[var(--q2c-focus,#0062b8)]/25 disabled:cursor-not-allowed disabled:opacity-50';

export function ProjectPageShell({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div className="q2c-projects min-h-[calc(100dvh-4rem)] bg-slate-50/80 dark:bg-background font-sans text-foreground selection:bg-blue-100 selection:text-blue-950 dark:selection:bg-blue-900/50 dark:selection:text-blue-100">
            <div className={cn(adminContainer, 'py-5 sm:py-6', className)}>
                {children}
            </div>
        </div>
    );
}

export function ProjectStatusBadge({ status, className }: { status: string; className?: string }) {
    const info = getProjectStatusDisplay(status);
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
                info.className,
                className
            )}
        >
            <span className={cn('size-1.5 rounded-full shrink-0', info.dotClassName)} aria-hidden="true" />
            {info.label}
        </span>
    );
}

export function DealStatusBadge({ status, className }: { status: string | null | undefined; className?: string }) {
    const info = getDealStatusDisplay(status);
    if (!info) return null;
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
                info.className,
                className
            )}
        >
            <span className={cn('size-1.5 rounded-full shrink-0', info.dotClassName)} aria-hidden="true" />
            {info.label}
        </span>
    );
}

export function QuoteStatusBadge({ status, className }: { status: string; className?: string }) {
    const info = getQuoteStatusDisplay(status);
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                info.className,
                className
            )}
        >
            <span className={cn('size-1.5 rounded-full shrink-0', info.dotClassName)} aria-hidden="true" />
            {info.label}
        </span>
    );
}

export function getPersonInitials(name: string | null | undefined): string {
    if (!name) return '?';
    const trimmed = name.trim();
    if (!trimmed) return '?';
    const upper = trimmed.toUpperCase();
    if (upper.includes('CHRISF@') || upper.includes('CHRIS F')) return 'CF';
    const parts = trimmed.split(/\s+/);
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + (parts[parts.length - 1]?.[0] || '')).toUpperCase();
}

const AVATAR_TONES = [
    'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70',
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
    'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
    'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70',
    'bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
];

function getAvatarTone(seed: string) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
        hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    }
    return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export function PersonAvatar({
    name,
    subtitle,
    roleLabel,
    size = 'sm',
}: {
    name: string | null | undefined;
    subtitle?: string | null;
    roleLabel?: string;
    size?: 'xs' | 'sm';
}) {
    if (!name) {
        return <span className="text-xs text-muted-foreground">—</span>;
    }

    const sizeClasses = size === 'xs' ? 'size-6 text-[10px]' : 'size-7 text-[11px]';

    return (
        <TooltipProvider delayDuration={200}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <span
                        tabIndex={0}
                        aria-label={roleLabel ? `${roleLabel}: ${name}` : name}
                        className={cn(
                            'inline-flex items-center justify-center rounded-full border font-semibold shrink-0 cursor-default select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--q2c-focus,#0062b8)]',
                            sizeClasses,
                            getAvatarTone(name)
                        )}
                    >
                        {getPersonInitials(name)}
                    </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                    <p className="font-semibold">{name}</p>
                    {subtitle && <p className="text-muted-foreground">{subtitle}</p>}
                    {roleLabel && <p className="text-[11px] opacity-80">{roleLabel}</p>}
                </TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}

export function CloseDateDisplay({
    date,
    align = 'right',
    showUrgency = true,
}: {
    date: Date | string | null | undefined;
    align?: 'left' | 'right';
    showUrgency?: boolean;
}) {
    if (!date) {
        return <span className="text-xs text-muted-foreground tabular-nums">—</span>;
    }

    const parsed = typeof date === 'string' ? parseISO(date) : date;
    if (Number.isNaN(parsed.getTime())) {
        return <span className="text-xs text-muted-foreground">—</span>;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = differenceInDays(parsed, today);
    const absDiff = Math.abs(diff);

    let urgencyText = '';
    let urgencyClass = 'text-muted-foreground';

    if (showUrgency) {
        if (diff < 0) {
            urgencyText = absDiff === 1 ? '1d overdue' : `${absDiff}d overdue`;
            urgencyClass = 'text-rose-700 dark:text-rose-400';
        } else if (diff === 0) {
            urgencyText = 'Due today';
            urgencyClass = 'text-amber-700 dark:text-amber-400';
        } else if (diff <= 7) {
            urgencyText = `In ${diff}d`;
            urgencyClass = 'text-amber-700 dark:text-amber-400';
        } else if (diff <= 30) {
            urgencyText = `In ${diff}d`;
            urgencyClass = 'text-muted-foreground';
        }
    }

    return (
        <div className={cn('flex flex-col tabular-nums', align === 'right' ? 'items-end' : 'items-start')}>
            <span className="text-xs font-medium text-foreground whitespace-nowrap">
                {format(parsed, 'dd MMM yyyy')}
            </span>
            {urgencyText && (
                <span className={cn('text-[11px] leading-tight whitespace-nowrap', urgencyClass)}>
                    {urgencyText}
                </span>
            )}
        </div>
    );
}

export function formatRelativeActivity(date: Date | string | null | undefined): string {
    if (!date) return 'No activity';
    const parsed = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() === 0) return 'No activity';
    return formatDistanceToNow(parsed, { addSuffix: true }).replace(/^about /, '');
}

export function ProjectsTableSkeleton({ rows = 8 }: { rows?: number }) {
    return (
        <div role="status" aria-busy="true" className="divide-y divide-border">
            <span className="sr-only">Loading projects</span>
            {Array.from({ length: rows }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 px-4 py-3">
                    <div aria-hidden="true" className="size-4 rounded bg-muted motion-safe:animate-pulse shrink-0" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                        <div aria-hidden="true" className="h-4 w-2/5 max-w-xs rounded bg-muted motion-safe:animate-pulse" />
                        <div aria-hidden="true" className="h-3 w-1/3 max-w-60 rounded bg-muted/70 motion-safe:animate-pulse" />
                    </div>
                    <div aria-hidden="true" className="hidden sm:block size-7 rounded-full bg-muted motion-safe:animate-pulse shrink-0" />
                    <div aria-hidden="true" className="hidden md:block h-5 w-16 rounded-full bg-muted motion-safe:animate-pulse shrink-0" />
                    <div aria-hidden="true" className="hidden lg:block h-5 w-16 rounded-full bg-muted motion-safe:animate-pulse shrink-0" />
                    <div aria-hidden="true" className="h-4 w-20 rounded bg-muted motion-safe:animate-pulse shrink-0" />
                </div>
            ))}
        </div>
    );
}

export function ProjectDetailSkeleton() {
    return (
        <ProjectPageShell>
            <div role="status" aria-busy="true" className="space-y-5">
                <span className="sr-only">Loading project details</span>
                <div className="space-y-2">
                    <div aria-hidden="true" className="h-4 w-28 rounded bg-muted motion-safe:animate-pulse" />
                    <div aria-hidden="true" className="h-8 w-72 max-w-full rounded bg-muted motion-safe:animate-pulse" />
                </div>
                <div aria-hidden="true" className="h-20 rounded-xl border border-border bg-card motion-safe:animate-pulse" />
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                    <div aria-hidden="true" className="h-12 border-b border-border bg-muted/30" />
                    <ProjectsTableSkeleton rows={5} />
                </div>
            </div>
        </ProjectPageShell>
    );
}

export function ProjectEmptyState({
    icon,
    title,
    description,
    action,
}: {
    icon?: ReactNode;
    title: string;
    description?: string;
    action?: ReactNode;
}) {
    return (
        <div className="px-4 py-12 text-center">
            {icon && (
                <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground">
                    {icon}
                </div>
            )}
            <p className="text-sm font-semibold text-foreground">{title}</p>
            {description && (
                <p className="mx-auto mt-1 max-w-md text-sm leading-5 text-muted-foreground">{description}</p>
            )}
            {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
        </div>
    );
}

export function ProjectErrorState({
    title = 'Unable to load projects',
    description,
    onRetry,
}: {
    title?: string;
    description: string;
    onRetry?: () => void;
}) {
    return (
        <div className="p-4 sm:p-6">
            <Alert variant="destructive" className="max-w-xl">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>{title}</AlertTitle>
                <AlertDescription>
                    <p>{description}</p>
                    {onRetry && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={onRetry}
                            className="mt-3"
                        >
                            Try again
                        </Button>
                    )}
                </AlertDescription>
            </Alert>
        </div>
    );
}

export function ConfirmActionDialog({
    open,
    onOpenChange,
    title,
    description,
    confirmLabel,
    cancelLabel = 'Cancel',
    destructive = false,
    busy = false,
    onConfirm,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description: ReactNode;
    confirmLabel: string;
    cancelLabel?: string;
    destructive?: boolean;
    busy?: boolean;
    onConfirm: () => void;
}) {
    return (
        <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
            <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription asChild>
                        <div className="text-sm text-muted-foreground">{description}</div>
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter className="gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => onOpenChange(false)}
                    >
                        {cancelLabel}
                    </Button>
                    <Button
                        type="button"
                        variant={destructive ? 'destructive' : 'default'}
                        size="sm"
                        disabled={busy}
                        className={cn(!destructive && projectPrimaryButton)}
                        onClick={onConfirm}
                    >
                        {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                        {confirmLabel}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
