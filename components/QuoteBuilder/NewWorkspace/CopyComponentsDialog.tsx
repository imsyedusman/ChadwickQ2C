'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { AlertTriangle, Check, Copy, Info, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import type { Board, Item } from '@/context/QuoteContext';
import { planCopyItemsToBoard } from '@/lib/estimator-productivity';
import { getDisplayPartNumber } from '@/lib/display-utils';

interface CopyComponentsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quoteId: string;
  sourceBoard: Board;
  sourceItems: Item[];
  allBoards: Board[];
  onCopied: () => Promise<void>;
}

export default function CopyComponentsDialog({
  open,
  onOpenChange,
  quoteId,
  sourceBoard,
  sourceItems,
  allBoards,
  onCopied,
}: CopyComponentsDialogProps) {
  const candidateTargets = useMemo(
    () => allBoards.filter((b) => b.id !== sourceBoard.id),
    [allBoards, sourceBoard.id]
  );

  const [targetBoardId, setTargetBoardId] = useState<string>('');
  const [mergeExisting, setMergeExisting] = useState(true);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && candidateTargets.length > 0 && !candidateTargets.some((b) => b.id === targetBoardId)) {
      setTargetBoardId(candidateTargets[0].id);
    }
  }, [open, candidateTargets, targetBoardId]);

  const targetBoard = useMemo(
    () => candidateTargets.find((b) => b.id === targetBoardId) || null,
    [candidateTargets, targetBoardId]
  );

  const plan = useMemo(() => {
    if (!targetBoard) return null;
    return planCopyItemsToBoard(sourceItems, targetBoard);
  }, [sourceItems, targetBoard]);

  // Reset default checkboxes whenever target board or source items change
  useEffect(() => {
    if (!plan) return;
    const next: Record<string, boolean> = {};
    for (const entry of plan.items) {
      next[entry.sourceItemId] = entry.selectedByDefault;
    }
    setCheckedIds(next);
  }, [plan]);

  const selectedCount = useMemo(
    () => Object.values(checkedIds).filter(Boolean).length,
    [checkedIds]
  );

  const handleConfirm = async () => {
    if (!targetBoard || !plan || selectedCount === 0) return;
    const itemIds = plan.items
      .filter((e) => checkedIds[e.sourceItemId])
      .map((e) => e.sourceItemId);

    setSubmitting(true);
    try {
      const res = await fetch(`/api/quotes/${quoteId}/boards/${targetBoard.id}/copy-items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceBoardId: sourceBoard.id,
          itemIds,
          mergeExisting,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to copy components');
      }
      await onCopied();
      toast.success(
        `Copied ${data.copiedCount ?? itemIds.length} component${itemIds.length === 1 ? '' : 's'} to ${targetBoard.name}`
      );
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to copy components');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="q2c-estimating sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Copy className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Copy components to another board</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Review enclosure compatibility before copying from <strong>{sourceBoard.name}</strong>.
            System-managed items are skipped so the target board&apos;s automation stays accurate.
          </DialogDescription>
        </DialogHeader>

        {candidateTargets.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            Add another board to this quotation before copying components between boards.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="copy-target-board" className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Target board
                </label>
                <select
                  id="copy-target-board"
                  value={targetBoardId}
                  onChange={(e) => setTargetBoardId(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg border border-input bg-card text-xs font-medium text-foreground"
                >
                  {candidateTargets.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-foreground/85 pt-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mergeExisting}
                  onChange={(e) => setMergeExisting(e.target.checked)}
                  className="rounded border-input text-blue-600 dark:text-blue-400"
                />
                <span>Merge quantities if already on target</span>
              </label>
            </div>

            {plan && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 font-medium">
                    {plan.compatibleCount} compatible
                  </span>
                  {plan.warningCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 font-medium">
                      {plan.warningCount} compatibility warning{plan.warningCount === 1 ? '' : 's'}
                    </span>
                  )}
                  {plan.duplicateCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 font-medium">
                      {plan.duplicateCount} already on target
                    </span>
                  )}
                  {plan.skippedAutoCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                      {plan.skippedAutoCount} auto-managed skipped
                    </span>
                  )}
                </div>

                {plan.items.length === 0 ? (
                  <div className="py-5 text-center text-xs text-muted-foreground border border-border rounded-lg bg-muted/50">
                    No manual items available to copy from the current selection.
                  </div>
                ) : (
                  <div className="max-h-64 overflow-y-auto border border-border rounded-lg divide-y divide-border">
                    {plan.items.map((entry) => {
                      const checked = Boolean(checkedIds[entry.sourceItemId]);
                      return (
                        <label
                          key={entry.sourceItemId}
                          className={`flex items-start gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50 ${
                            entry.compatibilityWarning ? 'bg-amber-50/40 dark:bg-amber-950/40' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setCheckedIds((prev) => ({
                                ...prev,
                                [entry.sourceItemId]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 rounded border-input text-blue-600 dark:text-blue-400"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-foreground truncate">
                                {entry.description}
                              </span>
                              <span className="text-[11px] font-semibold text-foreground/85 tabular-nums shrink-0">
                                Qty {entry.quantity}
                              </span>
                            </div>
                            <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2 mt-0.5">
                              <span>{getDisplayPartNumber(entry.partNumber) || entry.partNumber}</span>
                              <span>·</span>
                              <span>{entry.groupLabel}</span>
                              {entry.existingTargetQuantity > 0 && (
                                <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300 font-medium">
                                  <Info className="w-3 h-3" />
                                  {mergeExisting
                                    ? `Will merge with existing qty ${entry.existingTargetQuantity}`
                                    : `Already on target (qty ${entry.existingTargetQuantity})`}
                                </span>
                              )}
                            </div>
                            {entry.compatibilityWarning && (
                              <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>{entry.compatibilityWarning}</span>
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting || selectedCount === 0 || !targetBoard}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-primary hover:bg-[var(--brand-action-hover)] disabled:opacity-50 text-xs font-medium text-primary-foreground"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            <span>
              Copy {selectedCount} item{selectedCount === 1 ? '' : 's'}
            </span>
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
