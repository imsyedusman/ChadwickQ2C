import React from 'react';
import { cn } from '@/lib/utils';
import { Compass, FileSpreadsheet } from 'lucide-react';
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
            className="flex bg-gray-100/80 p-0.5 rounded-lg border border-gray-200 shadow-inner shrink-0"
        >
            <button
                type="button"
                role="radio"
                aria-checked={presentationMode === 'standard'}
                onClick={() => setPresentationMode('standard')}
                className={cn(
                    "px-3 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 flex items-center gap-1.5",
                    presentationMode === 'standard'
                        ? "bg-white text-gray-900 shadow-sm ring-1 ring-black/5"
                        : "text-gray-600 hover:text-gray-900 hover:bg-gray-200/50"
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
                        ? "bg-white text-gray-900 shadow-sm ring-1 ring-black/5"
                        : "text-gray-600 hover:text-gray-900 hover:bg-gray-200/50"
                )}
            >
                <FileSpreadsheet
                    size={14}
                    aria-hidden="true"
                    className={presentationMode === 'estimator' ? "text-green-600" : "text-gray-500"}
                />
                Estimator
            </button>
            <button
                type="button"
                role="radio"
                aria-checked={presentationMode === 'guided'}
                onClick={() => setPresentationMode('guided')}
                className={cn(
                    "px-3 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 flex items-center gap-1.5",
                    presentationMode === 'guided'
                        ? "bg-white text-gray-900 shadow-sm ring-1 ring-black/5"
                        : "text-gray-600 hover:text-gray-900 hover:bg-gray-200/50"
                )}
            >
                <Compass
                    size={14}
                    aria-hidden="true"
                    className={presentationMode === 'guided' ? "text-[#0066CC]" : "text-gray-500"}
                />
                Guided
            </button>
        </div>
    );
}
