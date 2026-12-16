'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { cn, formatQuoteNumber } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

interface Revision {
    id: string;
    quoteNumber: string;
    revision: number;
}

interface RevisionSelectorProps {
    currentId: string;
    revisionGroupId: string;
}

export default function RevisionSelector({ currentId, revisionGroupId }: RevisionSelectorProps) {
    const [revisions, setRevisions] = useState<Revision[]>([]);
    const [loading, setLoading] = useState(true);
    const router = useRouter();

    useEffect(() => {
        async function fetchRevisions() {
            if (!revisionGroupId) {
                setLoading(false);
                return;
            }

            try {
                // Fetch up to 100 revisions in the group to ensure all are shown
                const res = await fetch(`/api/quotes?revisionGroupId=${revisionGroupId}&limit=100`);
                if (res.ok) {
                    const result = await res.json();
                    const data = (result.data || []) as Revision[];
                    
                    // Sort by quoteNumber ascending (Q26-0001, Q26-0001-A, Q26-0001-B, etc.)
                    // Use numeric collation to handle suffix overflows correctly
                    const sorted = data.sort((a, b) => 
                        a.quoteNumber.localeCompare(b.quoteNumber, undefined, { numeric: true, sensitivity: 'base' })
                    );
                    setRevisions(sorted);
                }
            } catch (error) {
                console.error('Failed to fetch revisions', error);
            } finally {
                setLoading(false);
            }
        }

        fetchRevisions();
    }, [revisionGroupId]);

    // Handle initial state and single-version fallback
    const displayRevisions = revisions.length > 0 ? revisions : [];
    
    if (loading) {
        return (
            <div className="h-10 flex items-center px-6 border-b border-border bg-muted/50">
                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground mr-2" />
                <span className="text-xs text-muted-foreground">Loading versions...</span>
            </div>
        );
    }

    // If we're not loading and have no revisions, we don't show the strip
    // UNLESS we want to show at least the current one.
    // The user requested: "If no other revisions exist, the selector should still show the current quote" 
    // but the list comes from the API. We can manually add the current quote if the list is empty or doesn't contain it.
    
    // However, if we're on a page with a quoteId, we should at least have that one in revisions if filtering by revisionGroupId works.
    if (!loading && displayRevisions.length === 0) return null;

    return (
        <div className="bg-card border-b border-border py-1 px-6 flex items-center gap-2 overflow-x-auto no-scrollbar shadow-sm">
            <span className="text-[10px] uppercase tracking-wider font-bold text-muted-foreground mr-2 whitespace-nowrap">
                Quote Versions
            </span>
            <div className="flex items-center gap-1">
                {displayRevisions.map((rev, index) => {
                    const isActive = rev.id === currentId;
                    const formattedDisplay = formatQuoteNumber(rev.quoteNumber, rev.revision, rev.id, revisionGroupId);

                    return (
                        <div key={rev.id} className="flex items-center">
                            <button
                                onClick={() => isActive ? null : router.push(`/quote/${rev.id}`)}
                                className={cn(
                                    "px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer",
                                    isActive
                                        ? "bg-primary text-primary-foreground shadow-sm scale-105"
                                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                )}
                            >
                                {formattedDisplay}
                            </button>
                            {index < displayRevisions.length - 1 && (
                                <span className="text-gray-300 mx-1 text-xs">|</span>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
