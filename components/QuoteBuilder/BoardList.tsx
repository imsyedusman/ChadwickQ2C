'use client';

import { useState } from 'react';
import { Plus, Trash2, Settings, AlertCircle, Copy, ArrowLeftRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import PreSelectionWizard from './PreSelectionWizard';
import BoardComparisonModal from './BoardComparisonModal';
import type { BoardConfig } from '@/lib/board-item-service';
import { useQuote } from '@/context/QuoteContext';

interface Board {
    id: string;
    name: string;
    type: string | null;
    order: number;
    items?: any[];
    config?: any; // Object or JSON string
}

interface BoardListProps {
    boards: Board[];
    selectedBoardId: string | null;
    onSelectBoard: (id: string) => void;
    quoteId: string;
    onUpdate: () => void;
}

export default function BoardList({ boards, selectedBoardId, onSelectBoard, quoteId, onUpdate, collapsed = false }: BoardListProps & { collapsed?: boolean }) {
    const { addBoard, allBoardTotals } = useQuote();
    const [isWizardOpen, setIsWizardOpen] = useState(false);
    const [isComparisonOpen, setIsComparisonOpen] = useState(false);
    const [editingBoard, setEditingBoard] = useState<Board | null>(null);

    const handleCreateBoard = async (config: BoardConfig) => {
        try {
            if (editingBoard) {
                // Update existing board
                await fetch(`/api/quotes/${quoteId}/boards/${editingBoard.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name: config.name,
                        type: config.type,
                        description: config.description, // Added description if present
                        internalNotes: config.internalNotes,
                        config: config
                    }),
                });
                setEditingBoard(null);
            } else {
                // Create new board
                await addBoard({
                    name: config.name,
                    type: config.type,
                    internalNotes: config.internalNotes,
                    config: config // Store full config
                });
            }
            onUpdate();
        } catch (error) {
            console.error('Failed to save board', error);
        }
    };

    const handleEditBoard = (e: React.MouseEvent, board: Board) => {
        e.stopPropagation();
        setEditingBoard(board);
        setIsWizardOpen(true);
    };

    const handleCloseWizard = () => {
        setIsWizardOpen(false);
        setEditingBoard(null);
    };

    const handleDeleteBoard = async (e: React.MouseEvent, boardId: string) => {
        e.stopPropagation();
        if (!confirm('Delete this board and all its items?')) return;

        try {
            await fetch(`/api/quotes/${quoteId}/boards/${boardId}`, { method: 'DELETE' });

            // Smart Fallback if we deleted the selected board
            if (selectedBoardId === boardId) {
                const remaining = boards.filter(b => b.id !== boardId);
                if (remaining.length > 0) {
                    // Try to select the previous one, or the first one
                    const deletedIndex = boards.findIndex(b => b.id === boardId);
                    const fallback = remaining[Math.max(0, deletedIndex - 1)];
                    onSelectBoard(fallback.id);
                } else {
                    onSelectBoard('');
                }
            }
            onUpdate();
        } catch (error) {
            console.error('Failed to delete board', error);
        }
    };

    const handleDuplicateBoard = async (e: React.MouseEvent, boardId: string) => {
        e.stopPropagation();
        if (!confirm('Duplicate this board?')) return;

        try {
            const res = await fetch(`/api/quotes/${quoteId}/boards/${boardId}/duplicate`, {
                method: 'POST'
            });

            const data = await res.json();

            if (!res.ok || !data.success) {
                throw new Error(data.error || 'Failed to duplicate');
            }

            onUpdate();
            // Optionally select the new board?
            // if (data.board) onSelectBoard(data.board.id); 
        } catch (error) {
            console.error('Failed to duplicate board', error);
            alert('Failed to duplicate board');
        }
    };

    const getBoardStatus = (board: Board) => {
        const itemCount = board.items?.length || 0;

        // Gray: Empty
        if (itemCount === 0) return 'gray';

        // Orange: Known Warnings
        // 1. Width > 4m
        const config = typeof board.config === 'string' ? JSON.parse(board.config) : (board.config || {});
        if ((config.boardWidth || 0) > 4000 && (config.shippingSections || 1) <= 1) return 'orange';

        // Green: Good
        return 'green';
    };



    // Helper to get initials from board name
    const getInitials = (name: string) => {
        return name
            .split(' ')
            .map(n => n[0])
            .join('')
            .toUpperCase()
            .slice(0, 2);
    };

    return (
        <div className="flex flex-col h-full w-full">
            {/* Header */}
            {!collapsed ? (
                <div className="p-4 border-b border-border flex items-center justify-between bg-muted/50 shrink-0 h-[60px] pr-14">
                    <h2 className="font-semibold text-foreground/85">Switchboards</h2>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => setIsComparisonOpen(true)}
                            className="p-1.5 hover:bg-muted rounded-md text-muted-foreground transition-colors"
                            title="Compare Boards"
                            disabled={boards.length < 2}
                        >
                            <ArrowLeftRight size={18} className={boards.length < 2 ? "opacity-30" : ""} />
                        </button>
                        <button
                            onClick={() => {
                                setEditingBoard(null);
                                setIsWizardOpen(true);
                            }}
                            className="p-1.5 hover:bg-muted rounded-md text-muted-foreground transition-colors"
                            title="Add Board"
                        >
                            <Plus size={18} />
                        </button>
                    </div>
                </div>
            ) : (
                <div className="flex flex-col items-center py-3 border-b border-border bg-muted/50 shrink-0 h-[80px] justify-end pb-2">
                    <button
                        onClick={() => {
                            setEditingBoard(null);
                            setIsWizardOpen(true);
                        }}
                        className="p-1.5 hover:bg-blue-100 dark:bg-blue-950/60 hover:text-blue-600 dark:text-blue-400 rounded-md text-muted-foreground transition-colors"
                        title="Add Board"
                    >
                        <Plus size={20} />
                    </button>
                </div>
            )}

            {/* List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {boards.map((board) => {
                    const status = getBoardStatus(board);
                    // Use calculated totals if available
                    const boardTotal = allBoardTotals ? allBoardTotals[board.id] : undefined;
                    const isSelected = selectedBoardId === board.id;

                    if (collapsed) {
                        return (
                            <div
                                key={board.id}
                                onClick={() => onSelectBoard(board.id)}
                                className={cn(
                                    "group flex flex-col items-center justify-center p-2 rounded-lg cursor-pointer transition-all relative w-full aspect-square",
                                    isSelected
                                        ? "bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-300 shadow-sm ring-1 ring-blue-500"
                                        : "hover:bg-muted text-foreground/85 hover:shadow-sm"
                                )}
                                title={board.name} // Native Tooltip
                            >
                                <span className="font-bold text-xs">{getInitials(board.name)}</span>
                                <div
                                    className={cn(
                                        "w-1.5 h-1.5 rounded-full mt-1",
                                        status === 'green' && "bg-green-500",
                                        status === 'orange' && "bg-orange-500",
                                        status === 'gray' && "bg-gray-300"
                                    )}
                                />
                            </div>
                        );
                    }

                    return (
                        <div
                            key={board.id}
                            onClick={() => onSelectBoard(board.id)}
                            className={cn(
                                "group flex items-center justify-between p-3 rounded-lg cursor-pointer transition-all border-l-4",
                                isSelected
                                    ? "bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-900 dark:text-blue-300 shadow-sm"
                                    : "hover:bg-muted border-transparent text-foreground/85"
                            )}
                        >
                            <div className="flex flex-col min-w-0 flex-1 mr-2">
                                <div className="flex items-center gap-2">
                                    {/* Status Dot */}
                                    <div
                                        className={cn(
                                            "w-2 h-2 rounded-full shrink-0",
                                            status === 'green' && "bg-green-500",
                                            status === 'orange' && "bg-orange-500",
                                            status === 'gray' && "bg-gray-300"
                                        )}
                                        title={status === 'orange' ? "Has Warnings" : (status === 'gray' ? "Empty" : "Ready")}
                                    />
                                    <span className={cn("font-medium truncate", isSelected ? "text-blue-900 dark:text-blue-300" : "text-foreground")}>
                                        {board.name}
                                    </span>
                                </div>
                                <div className="pl-4 flex flex-col">
                                    <span className="text-xs opacity-70 truncate">{board.type || 'Generic'}</span>
                                    <span className={cn("text-xs font-medium mt-0.5", isSelected ? "text-blue-700 dark:text-blue-300" : "text-muted-foreground")}>
                                        Sell: {new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 }).format(boardTotal?.sellPriceRounded || 0)} (ex GST)
                                    </span>
                                </div>
                            </div>

                            <div className={cn(
                                "flex items-center gap-1 opacity-0 transition-opacity shrink-0",
                                isSelected ? "opacity-100" : "group-hover:opacity-100"
                            )}>
                                {status === 'orange' && (
                                    <span className="text-orange-500 mr-1" title="Warnings present">
                                        <AlertCircle size={14} />
                                    </span>
                                )}
                                <button
                                    onClick={(e) => handleEditBoard(e, board)}
                                    className="p-1.5 hover:bg-blue-100 dark:bg-blue-950/60 hover:text-blue-600 dark:text-blue-400 rounded-md"
                                    title="Edit Configuration"
                                >
                                    <Settings size={14} />
                                </button>
                                <button
                                    onClick={(e) => handleDuplicateBoard(e, board.id)}
                                    className="p-1.5 hover:bg-green-100 dark:bg-emerald-950/60 hover:text-green-600 rounded-md"
                                    title="Duplicate Board"
                                >
                                    <Copy size={14} />
                                </button>
                                <button
                                    onClick={(e) => handleDeleteBoard(e, board.id)}
                                    className="p-1.5 hover:bg-red-100 dark:bg-red-950/60 hover:text-red-600 dark:text-red-300 rounded-md"
                                    title="Delete Board"
                                >
                                    <Trash2 size={14} />
                                </button>
                            </div>
                        </div>
                    );
                })}

                {boards.length === 0 && (
                    <div className="text-center py-8 text-xs text-muted-foreground italic">
                        {!collapsed ? "No boards yet. Click + to add one." : ""}
                    </div>
                )}
            </div>

            <PreSelectionWizard
                key={editingBoard ? editingBoard.id : 'new-board'}
                isOpen={isWizardOpen}
                onClose={handleCloseWizard}
                onConfirm={handleCreateBoard}
                initialConfig={{
                    ...(typeof editingBoard?.config === 'string'
                        ? JSON.parse(editingBoard.config)
                        : (editingBoard?.config || {})),
                    name: editingBoard?.name,
                    type: editingBoard?.type,
                    description: (editingBoard as any)?.description,
                    internalNotes: (editingBoard as any)?.internalNotes
                }}
            />

            <BoardComparisonModal
                isOpen={isComparisonOpen}
                onClose={() => setIsComparisonOpen(false)}
                boards={boards as any[]}
                initialBoardId={selectedBoardId}
            />
        </div>
    );
}
