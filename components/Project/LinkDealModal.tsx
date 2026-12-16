'use client';

import { useState } from 'react';
import {
    Search,
    Loader2,
    Briefcase,
    Building2,
    User,
    Link as LinkIcon,
} from 'lucide-react';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { DealStatusBadge, projectPrimaryButton } from '@/components/Project/ProjectPrimitives';

interface PipedriveDeal {
    id: number;
    title: string;
    organization_name?: string;
    organization_id?: number;
    person_name?: string;
    person_id?: number;
    status: string;
    value: number;
    currency: string;
}

interface LinkDealModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSelect: (deal: PipedriveDeal) => void;
}

export default function LinkDealModal({ isOpen, onClose, onSelect }: LinkDealModalProps) {
    const [searchTerm, setSearchTerm] = useState('');
    const [deals, setDeals] = useState<PipedriveDeal[]>([]);
    const [loading, setLoading] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);

    const handleSearch = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!searchTerm.trim()) return;

        setLoading(true);
        setHasSearched(true);
        try {
            const res = await fetch(`/api/pipedrive/search?term=${encodeURIComponent(searchTerm.trim())}`);
            if (res.ok) {
                const data = await res.json();
                setDeals(data.deals || []);
            } else {
                toast.error('Failed to search Pipedrive deals');
            }
        } catch (error) {
            console.error('Search error:', error);
            toast.error('Error searching Pipedrive deals');
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-[580px] max-h-[88vh] p-0 gap-0 flex flex-col overflow-hidden">
                <DialogHeader className="px-6 pt-5 pb-4 border-b border-border shrink-0">
                    <DialogTitle className="text-base font-semibold text-foreground flex items-center gap-2">
                        <LinkIcon className="size-4 text-[var(--q2c-action,#0062b8)]" aria-hidden="true" />
                        Link Pipedrive Deal
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">
                        Search and select a Pipedrive deal to connect its value, contacts, and folder to this project.
                    </DialogDescription>
                </DialogHeader>

                <div className="px-6 py-4 space-y-4 flex flex-col min-h-0 flex-1">
                    <form onSubmit={handleSearch} className="flex items-center gap-2 shrink-0">
                        <div className="relative flex-1">
                            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" aria-hidden="true" />
                            <Input
                                type="text"
                                placeholder="Search by deal title or Pipedrive ID..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="pl-9 h-9"
                                autoFocus
                            />
                        </div>
                        <Button
                            type="submit"
                            size="sm"
                            disabled={loading || !searchTerm.trim()}
                            className={projectPrimaryButton}
                        >
                            {loading ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : 'Search'}
                        </Button>
                    </form>

                    <div className="min-h-0 flex-1 overflow-y-auto space-y-2 pr-1">
                        {loading ? (
                            <div role="status" aria-busy="true" className="space-y-2 py-2">
                                <span className="sr-only">Searching Pipedrive deals</span>
                                {[1, 2, 3].map((i) => (
                                    <div key={i} className="rounded-lg border border-border p-3.5 space-y-2">
                                        <div className="h-4 w-3/5 rounded bg-muted motion-safe:animate-pulse" />
                                        <div className="h-3 w-2/5 rounded bg-muted/70 motion-safe:animate-pulse" />
                                    </div>
                                ))}
                            </div>
                        ) : deals.length > 0 ? (
                            deals.map((deal) => (
                                <button
                                    key={deal.id}
                                    type="button"
                                    onClick={() => onSelect(deal)}
                                    className="w-full text-left p-3.5 bg-card border border-border rounded-lg hover:border-[var(--q2c-focus,#0062b8)]/50 hover:bg-accent/40 transition-[border-color,background-color] duration-[var(--motion-fast)] ease-[var(--motion-ease)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--q2c-focus,#0062b8)] group"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 flex items-start gap-2.5">
                                            <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                                                <Briefcase className="size-3.5" aria-hidden="true" />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold text-foreground leading-snug group-hover:text-[var(--q2c-action,#0062b8)] transition-colors">
                                                    {deal.title}
                                                </p>
                                                <p className="text-xs text-muted-foreground font-mono tabular-nums mt-0.5">
                                                    Deal #{deal.id}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                            <span className="text-sm font-semibold text-foreground tabular-nums">
                                                ${Number(deal.value || 0).toLocaleString()}
                                            </span>
                                            <DealStatusBadge status={deal.status} />
                                        </div>
                                    </div>

                                    <div className="mt-3 pt-2.5 border-t border-border/60 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                        <span className="inline-flex items-center gap-1.5 min-w-0">
                                            <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
                                            <span className="truncate">{deal.organization_name || 'No company'}</span>
                                        </span>
                                        <span className="inline-flex items-center gap-1.5 min-w-0">
                                            <User className="size-3.5 shrink-0" aria-hidden="true" />
                                            <span className="truncate">{deal.person_name || 'No contact'}</span>
                                        </span>
                                    </div>
                                </button>
                            ))
                        ) : hasSearched ? (
                            <div className="py-12 text-center rounded-lg border border-dashed border-border bg-muted/20">
                                <Search className="mx-auto size-6 text-muted-foreground mb-2" aria-hidden="true" />
                                <p className="text-sm font-medium text-foreground">No matching deals found</p>
                                <p className="text-xs text-muted-foreground mt-1">
                                    No Pipedrive deals matched &ldquo;{searchTerm}&rdquo;. Try a different title or deal ID.
                                </p>
                            </div>
                        ) : (
                            <div className="py-12 text-center">
                                <div className="mx-auto mb-2.5 flex size-10 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground">
                                    <LinkIcon className="size-4" aria-hidden="true" />
                                </div>
                                <p className="text-sm font-medium text-foreground">Search Pipedrive deals</p>
                                <p className="text-xs text-muted-foreground mt-1">
                                    Enter a deal name or ID above to find and link a deal.
                                </p>
                            </div>
                        )}
                    </div>
                </div>

                <DialogFooter className="px-6 py-3.5 border-t border-border bg-muted/30 shrink-0">
                    <Button type="button" variant="outline" size="sm" onClick={onClose}>
                        Cancel
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
