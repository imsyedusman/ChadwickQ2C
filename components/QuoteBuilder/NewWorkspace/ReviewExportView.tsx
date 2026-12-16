'use client';

import React, { useState, useMemo } from 'react';
import { FileDown, Plus, RotateCcw, Trash2, CopyPlus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useQuote, type Board } from '@/context/QuoteContext';
import { generateDescriptionBullets } from '@/lib/description-logic';
import { formatCurrency } from '@/lib/utils';
import { ExportBomDropdown } from '@/components/QuoteBuilder/ExportBomDropdown';

interface ReviewExportViewProps {
  onCreateRevision: () => Promise<void>;
  creatingRevision: boolean;
}

function getBulletsForBoard(board: Board): string[] {
  if (board.useCustomDescription && board.customDescription) {
    return board.customDescription
      .split('\n')
      .map((l) => l.replace(/^[•\-\*]\s*/, '').trim())
      .filter(Boolean);
  }
  const generated = generateDescriptionBullets(board);
  return generated.map((b) => b.text).filter(Boolean);
}

export default function ReviewExportView({
  onCreateRevision,
  creatingRevision,
}: ReviewExportViewProps) {
  const {
    quoteId,
    formattedQuoteNumber,
    clientName,
    clientCompany,
    projectRef,
    boards,
    selectedBoardId,
    setSelectedBoardId,
    allBoardTotals,
    grandTotals,
    updateBoardDetails,
  } = useQuote();

  const [exportingDocx, setExportingDocx] = useState(false);

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === selectedBoardId) || boards[0] || null,
    [boards, selectedBoardId]
  );

  const bullets = useMemo(() => (activeBoard ? getBulletsForBoard(activeBoard) : []), [activeBoard]);

  const saveBullets = async (nextBullets: string[]) => {
    if (!activeBoard) return;
    await updateBoardDetails(activeBoard.id, {
      useCustomDescription: true,
      customDescription: nextBullets.join('\n'),
    });
  };

  const handleResetAuto = async () => {
    if (!activeBoard) return;
    await updateBoardDetails(activeBoard.id, {
      useCustomDescription: false,
      customDescription: null,
    });
    toast.success('Restored auto-generated DOCX bullets');
  };

  const handleExportDocx = async () => {
    if (!quoteId) return;
    setExportingDocx(true);
    try {
      const res = await fetch(`/api/quotes/${quoteId}/export`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'Failed to export DOCX quotation');
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${formattedQuoteNumber || 'Quotation'}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Quotation DOCX exported');
    } catch {
      toast.error('Network error while exporting DOCX');
    } finally {
      setExportingDocx(false);
    }
  };

  return (
    <div className="grid grid-cols-1 @min-[56rem]:grid-cols-2 gap-5 items-start">
      {/* Left: DOCX Bullet Editor & Export Controls */}
      <div className="space-y-5">
        <section className="bg-card border border-border rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">
                DOCX Tender Description{activeBoard ? ` — ${activeBoard.name}` : ''}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {activeBoard?.useCustomDescription
                  ? 'Custom edited bullets active (manual edits preserved).'
                  : 'Auto-generated from board specification & switchgear.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {boards.length > 1 && activeBoard && (
                <select
                  value={activeBoard.id}
                  onChange={(e) => setSelectedBoardId(e.target.value)}
                  className="h-8 px-2.5 text-xs border border-input rounded-md bg-card text-foreground"
                >
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                onClick={() => saveBullets([...bullets, 'Additional tender note'])}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium border border-input rounded-md hover:bg-muted/60"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Bullet</span>
              </button>
              {activeBoard?.useCustomDescription && (
                <button
                  onClick={handleResetAuto}
                  className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted rounded-md"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Auto</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {bullets.map((line, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="text-muted-foreground text-sm">•</span>
                <input
                  type="text"
                  defaultValue={line}
                  key={`${activeBoard?.id}-${idx}-${line}`}
                  onBlur={(e) => {
                    const next = [...bullets];
                    if (e.target.value !== line) {
                      next[idx] = e.target.value;
                      saveBullets(next);
                    }
                  }}
                  className="flex-1 h-8 px-2.5 text-xs border border-input rounded-md text-foreground focus:outline-none focus:border-slate-900"
                />
                <button
                  onClick={() => saveBullets(bullets.filter((_, i) => i !== idx))}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-red-700 dark:text-red-300 hover:bg-red-50 dark:bg-red-950/40"
                  aria-label="Remove bullet"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {bullets.length === 0 && (
              <p className="text-xs text-muted-foreground py-4 text-center">No description bullets yet.</p>
            )}
          </div>
        </section>

        {/* Export & Revision Actions (NO Share Links in New Workspace) */}
        <section className="bg-card border border-border rounded-xl p-5 space-y-3">
          <h2 className="text-[15px] font-semibold text-foreground">Export &amp; Revisions</h2>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              disabled={exportingDocx}
              onClick={handleExportDocx}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              {exportingDocx ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>Export Tender DOCX</span>
            </button>

            {activeBoard && <ExportBomDropdown quoteId={quoteId} boardId={activeBoard.id} />}

            <button
              disabled={creatingRevision}
              onClick={onCreateRevision}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-input text-xs font-medium text-foreground hover:bg-muted/60 disabled:opacity-50"
            >
              {creatingRevision ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CopyPlus className="w-3.5 h-3.5" />
              )}
              <span>New Revision</span>
            </button>
          </div>
        </section>
      </div>

      {/* Right: Live Quotation Preview Sheet */}
      <section className="bg-card border border-border rounded-xl p-8 shadow-sm">
        <div className="flex items-start justify-between gap-4 pb-5 mb-5 border-b border-border">
          <div>
            <img src="/chadwick-logo.svg" alt="Chadwick" className="h-6 w-auto" />
            <div className="text-xs text-muted-foreground mt-2">Quotation Preview</div>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-sm font-bold text-foreground">{formattedQuoteNumber || 'Quote'}</div>
            <div className="text-xs text-muted-foreground mt-0.5">{projectRef || clientName || 'Project'}</div>
            {clientCompany && <div className="text-xs text-muted-foreground">{clientCompany}</div>}
          </div>
        </div>

        <div className="space-y-5 mb-6">
          {boards.map((board) => {
            const bt = allBoardTotals[board.id];
            const boardBullets = getBulletsForBoard(board);
            return (
              <div key={board.id} className="pb-4 border-b border-border last:border-b-0">
                <div className="flex items-baseline justify-between gap-4 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-sm font-semibold text-foreground truncate">
                      {board.name} {board.type ? `— ${board.type}` : ''}
                    </h3>
                    {board.isOptional && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 shrink-0">
                        Optional
                      </span>
                    )}
                  </div>
                  <span className="text-sm font-semibold text-foreground tabular-nums shrink-0">
                    {formatCurrency(bt?.sellPriceRounded || 0)}
                  </span>
                </div>
                <ul className="list-disc pl-5 space-y-1 text-xs text-foreground/85 leading-relaxed">
                  {boardBullets.slice(0, 8).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        <div className="max-w-[280px] ml-auto space-y-1.5 text-xs tabular-nums">
          <div className="flex justify-between text-muted-foreground">
            <span>Subtotal (ex GST)</span>
            <span>{formatCurrency(grandTotals.sellPriceRounded)}</span>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <span>GST</span>
            <span>{formatCurrency(grandTotals.gst)}</span>
          </div>
          <div className="flex justify-between text-base font-bold text-foreground pt-2 border-t border-input">
            <span>Total (inc GST)</span>
            <span>{formatCurrency(grandTotals.finalSellPrice)}</span>
          </div>
        </div>
      </section>
    </div>
  );
}
