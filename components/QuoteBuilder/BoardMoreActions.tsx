import React from 'react';
import { MoreHorizontal, FileText, RefreshCw } from 'lucide-react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface BoardMoreActionsProps {
    onOpenDocxDescription?: () => void;
    onRefreshPrices?: () => void;
}

export function BoardMoreActions({ onOpenDocxDescription, onRefreshPrices }: BoardMoreActionsProps) {
    if (!onOpenDocxDescription && !onRefreshPrices) return null;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    className="text-muted-foreground hover:text-foreground hover:bg-muted p-1.5 rounded transition-colors outline-none focus:ring-2 focus:ring-border"
                    title="More actions"
                >
                    <MoreHorizontal size={16} />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 bg-card shadow-lg border border-border p-1">
                {onOpenDocxDescription && (
                    <DropdownMenuItem
                        onClick={() => onOpenDocxDescription()}
                        className="gap-2 cursor-pointer focus:bg-muted/50 rounded-sm px-2 py-1.5 outline-none"
                    >
                        <FileText size={14} className="text-blue-600 dark:text-blue-400" />
                        <div className="flex flex-col">
                            <span className="text-sm font-medium text-foreground/85">DOCX Description</span>
                            <span className="text-[10px] text-muted-foreground">Edit proposal bullets</span>
                        </div>
                    </DropdownMenuItem>
                )}
                {onRefreshPrices && (
                    <DropdownMenuItem
                        onClick={() => onRefreshPrices()}
                        className="gap-2 cursor-pointer focus:bg-muted/50 rounded-sm px-2 py-1.5 outline-none"
                    >
                        <RefreshCw size={14} className="text-muted-foreground" />
                        <div className="flex flex-col">
                            <span className="text-sm font-medium text-foreground/85">Refresh Prices</span>
                            <span className="text-[10px] text-muted-foreground">Update from catalog</span>
                        </div>
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
