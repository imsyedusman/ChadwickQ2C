import React from 'react';
import { cn } from '@/lib/utils';
import { FileSpreadsheet } from 'lucide-react';
import type { PresentationMode } from '@/lib/guided-estimator';

interface ViewModeToggleProps {
    presentationMode: PresentationMode;
    setPresentationMode: (mode: PresentationMode) => void;
}

export function ViewModeToggle({ presentationMode, setPresentationMode }: ViewModeToggleProps) {
    return (
        <div
            role="radiogroup"
            aria-label="Estimating view mode"
            className="flex bg-muted p-0.5 rounded-lg border border-border shadow-inner shrink-0"
        >
            <button
                type="button"
                role="radio"
                aria-checked={presentationMode === 'standard'}
                onClick={() => setPresentationMode('standard')}
                className={cn(
                    "px-3 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 flex items-center gap-1.5",
                    presentationMode === 'standard'
                        ? "bg-card text-foreground shadow-sm ring-1 ring-black/5"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                )}
            >
                Standard
            </button>
            <button
                type="button"
                role="radio"
                aria-checked={presentationMode === 'estimator'}
                onClick={() => setPresentationMode('estimator')}
                className={cn(
                    "px-3 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 flex items-center gap-1.5",
                    presentationMode === 'estimator'
                        ? "bg-card text-foreground shadow-sm ring-1 ring-black/5"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                )}
            >
                <FileSpreadsheet
                    size={14}
                    aria-hidden="true"
                    className={presentationMode === 'estimator' ? "text-green-600" : "text-muted-foreground"}
                />
                Estimator
            </button>
        </div>
    );
}
