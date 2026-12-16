'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  AlertCircle,
  AlertTriangle,
  HelpCircle,
  CheckCircle2,
  ArrowUpRight,
  Sparkles,
  Loader2,
  Check,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import type { Board } from '@/context/QuoteContext';
import type {
  AiEngineeringFinding,
  EstimatingNavigationTarget,
} from '@/lib/ai-engineering-context';
import { isProblem, type ResponseBlock } from '@/lib/ai-blocks';
import {
  getCachedAiReview,
  withCachedAiReview,
  withCheckAcknowledgement,
  withoutCheckAcknowledgement,
  type ProactiveBoardCheckReport,
  type ProactiveCheckItem,
} from '@/lib/proactive-checks';

type CheckFilterTab =
  | 'active'
  | 'confirmed_conflict'
  | 'possible_omission'
  | 'insufficient_information'
  | 'acknowledged'
  | 'passed';

interface ProactiveChecksDrawerProps {
  isOpen: boolean;
  quoteId: string;
  boards: Board[];
  activeBoard: Board | null;
  reportsByBoardId: Record<string, ProactiveBoardCheckReport>;
  onClose: () => void;
  onNavigate: (boardId: string, target: EstimatingNavigationTarget) => void;
  onUpdateBoardDescriptionOptions: (
    boardId: string,
    descriptionOptions: Record<string, unknown>
  ) => Promise<void>;
}

function selectedProblems(data: { findings?: unknown; blocks?: ResponseBlock[] }): AiEngineeringFinding[] {
  const ids = data.blocks?.flatMap((block) => (block.type === 'findings' ? block.findingIds : [])) ?? [];
  const findings = Array.isArray(data.findings) ? (data.findings as AiEngineeringFinding[]) : [];
  return findings.filter((finding) => ids.includes(finding.id) && isProblem(finding));
}

export default function ProactiveChecksDrawer({
  isOpen,
  quoteId,
  boards,
  activeBoard,
  reportsByBoardId,
  onClose,
  onNavigate,
  onUpdateBoardDescriptionOptions,
}: ProactiveChecksDrawerProps) {
  const [filter, setFilter] = useState<CheckFilterTab>('active');
  const [ackingKey, setAckingKey] = useState<string | null>(null);
  const [ackReason, setAckReason] = useState('');
  const [savingAckKey, setSavingAckKey] = useState<string | null>(null);

  // On-demand comprehensive AI review state (active board)
  const [aiRunning, setAiRunning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiReqSeqRef = useRef(0);

  // Abort any in-flight AI review when drawer closes or active board switches
  useEffect(() => {
    if (!isOpen) {
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
      setAiRunning(false);
      setAiError(null);
    }
  }, [isOpen, activeBoard?.id]);

  // Order boards with active board first
  const orderedBoards = useMemo(() => {
    if (!activeBoard) return boards;
    return [activeBoard, ...boards.filter((b) => b.id !== activeBoard.id)];
  }, [boards, activeBoard]);

  const totals = useMemo(() => {
    let confirmedConflicts = 0;
    let possibleOmissions = 0;
    let insufficientInfo = 0;
    let passed = 0;
    let acknowledged = 0;
    for (const b of boards) {
      const rep = reportsByBoardId[b.id];
      if (!rep) continue;
      confirmedConflicts += rep.counts.confirmedConflicts;
      possibleOmissions += rep.counts.possibleOmissions;
      insufficientInfo += rep.counts.insufficientInfo;
      passed += rep.counts.passed;
      acknowledged += rep.counts.acknowledged;
    }
    return {
      confirmedConflicts,
      possibleOmissions,
      insufficientInfo,
      passed,
      acknowledged,
      active: confirmedConflicts + possibleOmissions + insufficientInfo,
    };
  }, [boards, reportsByBoardId]);

  const activeReport = activeBoard ? reportsByBoardId[activeBoard.id] : null;
  const cachedAi = useMemo(() => {
    if (!activeBoard || !activeReport) return { cache: null, isStale: false };
    return getCachedAiReview(activeBoard, activeReport.boardFingerprint);
  }, [activeBoard, activeReport]);

  const filterCheck = (c: ProactiveCheckItem): boolean => {
    switch (filter) {
      case 'active':
        return c.status !== 'passed' && !c.acknowledged;
      case 'confirmed_conflict':
        return c.status === 'confirmed_conflict' && !c.acknowledged;
      case 'possible_omission':
        return c.status === 'possible_omission' && !c.acknowledged;
      case 'insufficient_information':
        return c.status === 'insufficient_information' && !c.acknowledged;
      case 'acknowledged':
        return c.acknowledged;
      case 'passed':
        return c.status === 'passed';
    }
  };

  const handleConfirmAcknowledge = async (board: Board, check: ProactiveCheckItem) => {
    const clean = ackReason.trim();
    if (!clean) {
      toast.info('Please enter a short reason before acknowledging this check.');
      return;
    }
    const key = `${board.id}:${check.id}`;
    setSavingAckKey(key);
    try {
      const nextOpts = withCheckAcknowledgement(board, check.id, check.fingerprint, clean);
      await onUpdateBoardDescriptionOptions(board.id, nextOpts);
      setAckingKey(null);
      setAckReason('');
      toast.success('Check acknowledged');
    } catch {
      toast.error('Could not save acknowledgement');
    } finally {
      setSavingAckKey(null);
    }
  };

  const handleUndoAcknowledge = async (board: Board, check: ProactiveCheckItem) => {
    const key = `${board.id}:${check.id}`;
    setSavingAckKey(key);
    try {
      const nextOpts = withoutCheckAcknowledgement(board, check.id);
      await onUpdateBoardDescriptionOptions(board.id, nextOpts);
      toast.success('Acknowledgement removed');
    } catch {
      toast.error('Could not update acknowledgement');
    } finally {
      setSavingAckKey(null);
    }
  };

  const handleRunOnDemandAiReview = async (forceRefresh = false) => {
    if (!activeBoard || !activeReport || aiRunning) return;

    // Serve fresh cache without consuming AI tokens unless explicitly refreshed
    if (!forceRefresh && cachedAi.cache && !cachedAi.isStale) {
      toast.info('AI review is already up to date for the current board state.');
      return;
    }

    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const reqSeq = ++aiReqSeqRef.current;
    const targetFingerprint = activeReport.boardFingerprint;
    const targetBoard = activeBoard;

    setAiRunning(true);
    setAiError(null);

    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          quoteId,
          boardId: targetBoard.id,
          intent: 'compatibility',
          stream: false,
          prompt: `Perform a comprehensive estimating and compatibility review for ${targetBoard.name}, distinguishing confirmed conflicts, possible omissions and insufficient information.`,
        }),
      });
      const data = await res.json().catch(() => ({}));

      // Ignore stale responses if a newer request started or board changed
      if (reqSeq !== aiReqSeqRef.current) return;

      if (!res.ok) {
        setAiError(data.error || `AI review failed (${res.status})`);
        return;
      }

      const nextOpts = withCachedAiReview(targetBoard, {
        fingerprint: targetFingerprint,
        generatedAt: new Date().toISOString(),
        model: data.model || 'reasoning',
        summary: data.summary || 'AI review completed.',
        // Only the problems the review picked out; the full check list is already shown above the card.
        findings: selectedProblems(data),
        disclaimer:
          data.disclaimer ||
          'Advisory only. Never modifies quotation data or certifies engineering compliance.',
        totalTokens: data.telemetry?.totalTokens,
      });
      await onUpdateBoardDescriptionOptions(targetBoard.id, nextOpts);
      toast.success(`AI review updated for ${targetBoard.name}`);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (reqSeq === aiReqSeqRef.current) {
        setAiError(err?.message || 'AI review request failed.');
      }
    } finally {
      if (reqSeq === aiReqSeqRef.current) {
        setAiRunning(false);
        if (aiAbortRef.current === controller) {
          aiAbortRef.current = null;
        }
      }
    }
  };

  const renderStatusBadge = (check: ProactiveCheckItem) => {
    if (check.acknowledged) {
      return (
        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-border bg-muted text-muted-foreground shrink-0">
          Acknowledged
        </span>
      );
    }
    if (check.status === 'confirmed_conflict') {
      return (
        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 shrink-0">
          Confirmed Conflict
        </span>
      );
    }
    if (check.status === 'possible_omission') {
      return (
        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 shrink-0">
          Possible Omission
        </span>
      );
    }
    if (check.status === 'insufficient_information') {
      return (
        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-input bg-muted text-foreground/85 shrink-0">
          Insufficient Info
        </span>
      );
    }
    return (
      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 shrink-0">
        Passed
      </span>
    );
  };

  const renderStatusIcon = (check: ProactiveCheckItem) => {
    if (check.acknowledged) {
      return <Check className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />;
    }
    if (check.status === 'confirmed_conflict') {
      return <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-300 shrink-0 mt-0.5" />;
    }
    if (check.status === 'possible_omission') {
      return <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />;
    }
    if (check.status === 'insufficient_information') {
      return <HelpCircle className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />;
    }
    return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />;
  };

  const filterTabs: Array<{ id: CheckFilterTab; label: string; count: number }> = [
    { id: 'active', label: 'Active', count: totals.active },
    { id: 'confirmed_conflict', label: 'Conflicts', count: totals.confirmedConflicts },
    { id: 'possible_omission', label: 'Omissions', count: totals.possibleOmissions },
    { id: 'insufficient_information', label: 'Info', count: totals.insufficientInfo },
    { id: 'acknowledged', label: 'Acknowledged', count: totals.acknowledged },
    { id: 'passed', label: 'Passed', count: totals.passed },
  ];

  return (
    <Sheet open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent showCloseButton={false} aria-describedby={undefined} className="q2c-estimating w-[500px] max-w-[96vw] sm:max-w-[500px] bg-card h-full p-0 gap-0 flex flex-col font-sans">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div>
            <SheetTitle className="text-sm font-semibold text-foreground">Estimating Checks</SheetTitle>
            <p className="text-xs text-muted-foreground">
              Deterministic rules run automatically without AI tokens
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close estimating checks"
            className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="px-5 py-2.5 border-b border-border bg-muted/50 flex flex-wrap gap-1.5 shrink-0">
          {filterTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors tabular-nums ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-card border border-border text-foreground/85 hover:bg-muted'
                }`}
              >
                <span>{tab.label}</span>
                <span className={active ? 'text-slate-300' : 'text-muted-foreground'}>{tab.count}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* On-Demand Comprehensive AI Review Card (Active Board) */}
          {activeBoard && activeReport && (
            <section className="rounded-xl border border-border bg-muted/50 p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Sparkles className="w-3.5 h-3.5 text-primary-emphasis shrink-0" />
                    <span>On-Demand AI Review — {activeBoard.name}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Uses the configured reasoning model on request. Cached against current board state.
                  </p>
                </div>

                {cachedAi.cache && (
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 ${
                      cachedAi.isStale
                        ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                        : 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {cachedAi.isStale ? 'Outdated — board changed' : 'Up to date'}
                  </span>
                )}
              </div>

              {aiError && (
                <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-md px-2.5 py-1.5">
                  {aiError}
                </p>
              )}

              {cachedAi.cache && (
                <div
                  className={`rounded-lg border p-2.5 space-y-2 bg-card ${
                    cachedAi.isStale ? 'border-amber-200/80 dark:border-amber-800/60 opacity-80' : 'border-border'
                  }`}
                >
                  <p className="text-xs text-foreground leading-relaxed">{cachedAi.cache.summary}</p>
                  {cachedAi.cache.findings.length > 0 && (
                    <ul className="space-y-1.5">
                      {cachedAi.cache.findings.slice(0, 5).map((f, idx) => (
                        <li
                          key={`${f.title}-${idx}`}
                          className="text-[11px] text-muted-foreground flex items-start justify-between gap-2 border-t border-border pt-1.5"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-foreground">{f.title}:</span>{' '}
                            <span>{f.detail}</span>
                          </div>
                          {f.navigation && (
                            <button
                              type="button"
                              onClick={() => onNavigate(activeBoard.id, f.navigation!)}
                              className="text-[11px] font-medium text-primary-emphasis hover:underline shrink-0 inline-flex items-center gap-0.5"
                            >
                              <span>Open</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="text-[10px] text-muted-foreground pt-1 border-t border-border">
                    <span>Advisory only · No compliance certification</span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  Never modifies quotation data automatically.
                </span>
                <button
                  type="button"
                  disabled={aiRunning}
                  onClick={() => handleRunOnDemandAiReview(Boolean(cachedAi.cache))}
                  className="inline-flex items-center gap-1.5 h-7 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary-hover disabled:opacity-50 shrink-0"
                >
                  {aiRunning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Reviewing...</span>
                    </>
                  ) : cachedAi.cache ? (
                    <>
                      <RefreshCw className="w-3 h-3" />
                      <span>{cachedAi.isStale ? 'Refresh AI Review' : 'Re-run AI Review'}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3" />
                      <span>Run AI Review</span>
                    </>
                  )}
                </button>
              </div>
            </section>
          )}

          {/* Deterministic Checks Grouped by Board */}
          {orderedBoards.map((board) => {
            const report = reportsByBoardId[board.id];
            if (!report) return null;
            const visibleChecks = report.checks.filter(filterCheck);
            if (visibleChecks.length === 0) return null;

            return (
              <section key={board.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-foreground">
                    {board.name}
                    {activeBoard?.id === board.id ? (
                      <span className="ml-1.5 text-[10px] font-medium text-primary-emphasis bg-primary-tint px-1.5 py-0.5 rounded">
                        Active
                      </span>
                    ) : null}
                  </h4>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {visibleChecks.length} item{visibleChecks.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="divide-y divide-border border border-border rounded-xl bg-card overflow-hidden">
                  {visibleChecks.map((check) => {
                    const rowKey = `${board.id}:${check.id}`;
                    const isAcking = ackingKey === rowKey;
                    const isSavingAck = savingAckKey === rowKey;

                    return (
                      <div key={check.id} className="p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            {renderStatusIcon(check)}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground leading-snug">
                                {check.title}
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                                {check.detail}
                              </p>
                            </div>
                          </div>
                          {renderStatusBadge(check)}
                        </div>

                        {check.acknowledged && check.acknowledgement && (
                          <div className="ml-5.5 text-[11px] text-muted-foreground bg-muted/50 border border-border rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2">
                            <span className="truncate">
                              <strong className="font-medium text-foreground">Reason:</strong>{' '}
                              {check.acknowledgement.reason}
                            </span>
                            <button
                              type="button"
                              disabled={isSavingAck}
                              onClick={() => handleUndoAcknowledge(board, check)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground underline shrink-0"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Undo</span>
                            </button>
                          </div>
                        )}

                        {isAcking && (
                          <div className="ml-5.5 space-y-2 bg-muted/50 border border-border rounded-lg p-2.5">
                            <input
                              type="text"
                              value={ackReason}
                              onChange={(e) => setAckReason(e.target.value)}
                              placeholder="Enter reason for acknowledging this check..."
                              className="w-full h-7 px-2.5 rounded-md border border-input bg-card text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-slate-900"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleConfirmAcknowledge(board, check);
                                }
                              }}
                            />
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setAckingKey(null);
                                  setAckReason('');
                                }}
                                className="h-7 px-2.5 rounded-md border border-input bg-card text-xs text-foreground/85 hover:bg-muted"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isSavingAck || !ackReason.trim()}
                                onClick={() => handleConfirmAcknowledge(board, check)}
                                className="h-7 px-2.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
                              >
                                {isSavingAck ? 'Saving...' : 'Confirm'}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Actions row */}
                        <div className="ml-5.5 flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center gap-2">
                            {check.navigation && (
                              <button
                                type="button"
                                onClick={() => onNavigate(board.id, check.navigation!)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-emphasis hover:text-primary-emphasis hover:underline"
                              >
                                <span>{check.navigation.label}</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          {check.status !== 'passed' && !check.acknowledged && !isAcking && (
                            <button
                              type="button"
                              onClick={() => {
                                setAckingKey(rowKey);
                                setAckReason('');
                              }}
                              className="text-[11px] font-medium text-muted-foreground hover:text-foreground underline"
                            >
                              Acknowledge
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {orderedBoards.every(
            (b) => (reportsByBoardId[b.id]?.checks.filter(filterCheck).length || 0) === 0
          ) && (
            <div className="py-8 text-center space-y-1">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto" />
              <p className="text-xs font-medium text-foreground/85">
                {filter === 'active'
                  ? 'All active checks are clear.'
                  : 'No checks match this filter.'}
              </p>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
