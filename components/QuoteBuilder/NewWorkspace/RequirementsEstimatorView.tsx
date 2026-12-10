'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Plus,
  Minus,
  Trash2,
  Info,
  Sparkles,
  ArrowRight,
  SlidersHorizontal,
} from 'lucide-react';
import type { Board, Item } from '@/context/QuoteContext';
import type { VisualBoardModel } from '@/lib/visual-board-model';
import type { AiAssistResponse } from '@/lib/ai-assistant';
import { getSystemItemExplanation } from '@/lib/system-explanations';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import { formatCurrency } from '@/lib/utils';

export type RequirementId = 'incomer' | 'feeders' | 'busbars' | 'metering' | 'enclosure_spd';

export interface PersistedRequirementDecision {
  status: 'reviewed' | 'na';
  reason?: string;
  fingerprint: string;
}

interface RequirementGroup {
  id: RequirementId;
  shortLabel: string;
  title: string;
  description: string;
  actionLabel: string;
  catalogCategory: 'Basics' | 'Switchboard' | 'Busbar';
  catalogL1?: string;
  catalogL2?: string;
  items: Item[];
  fingerprint: string;
}

interface RequirementsEstimatorViewProps {
  quoteId: string;
  board: Board;
  model: VisualBoardModel;
  copperPricePerKg: number;
  activeRequirementId: RequirementId;
  onSelectRequirement: (id: RequirementId) => void;
  onOpenCatalog: (
    category?: 'Basics' | 'Switchboard' | 'Busbar',
    l1?: string,
    l2?: string,
    requirementHint?: string
  ) => void;
  onUpdateItem: (itemId: string, updates: Partial<Item>) => Promise<void>;
  onRemoveItem: (itemId: string) => Promise<void>;
  onUpdateBoardDetails: (boardId: string, updates: Partial<Board>) => Promise<void>;
  onProceedToReview: () => void;
  onOpenBoardSetup: () => void;
}

function makeFingerprint(specKey: string, items: Item[]): string {
  const itemKey = items
    .map((i) => `${i.partNumber || i.name}:${Number(i.quantity)}`)
    .sort()
    .join('|');
  return `${specKey}::${itemKey}`;
}

export default function RequirementsEstimatorView({
  quoteId,
  board,
  model,
  copperPricePerKg,
  activeRequirementId,
  onSelectRequirement,
  onOpenCatalog,
  onUpdateItem,
  onRemoveItem,
  onUpdateBoardDetails,
  onProceedToReview,
  onOpenBoardSetup,
}: RequirementsEstimatorViewProps) {
  const [naPromptOpen, setNaPromptOpen] = useState(false);
  const [naInput, setNaInput] = useState('');
  const [aiReview, setAiReview] = useState<AiAssistResponse | null>(null);
  const [aiReviewLoading, setAiReviewLoading] = useState(false);
  const [aiReviewError, setAiReviewError] = useState<string | null>(null);
  const [aiRetryTick, setAiRetryTick] = useState(0);

  const persistedDecisions: Record<string, PersistedRequirementDecision> = useMemo(() => {
    const opts = (board.descriptionOptions || {}) as Record<string, any>;
    return (opts.requirementDecisions || {}) as Record<string, PersistedRequirementDecision>;
  }, [board.descriptionOptions]);

  const groups: RequirementGroup[] = useMemo(() => {
    const incomerItems = model.incomerDevice ? [model.incomerDevice.item] : [];
    const feederItems = model.devices
      .filter((d) => ['feeder', 'ats', 'accessory'].includes(d.role))
      .map((d) => d.item);
    const busbarItems = model.devices.filter((d) => d.role === 'busbar').map((d) => d.item);
    const meterItems = model.devices.filter((d) => d.role === 'metering').map((d) => d.item);
    const enclosureItems = model.devices
      .filter((d) => ['enclosure', 'spd', 'other'].includes(d.role))
      .map((d) => d.item);

    return [
      {
        id: 'incomer',
        shortLabel: 'Incomer',
        title: 'Main Incoming Switch',
        description: `Primary breaker or isolator rated for ${model.spec.currentRating || 'board rating'} and ${model.spec.faultRating || 'fault rating'}.`,
        actionLabel: 'Select Incomer',
        catalogCategory: 'Switchboard',
        catalogL1: 'Circuit Breakers',
        catalogL2: 'MCCB',
        items: incomerItems,
        fingerprint: makeFingerprint(`${model.spec.currentRating}-${model.spec.faultRating}`, incomerItems),
      },
      {
        id: 'feeders',
        shortLabel: 'Feeders',
        title: 'Outgoing Feeders',
        description: 'Distribution MCCBs, ACBs, MCBs, transfer switches and paired breaker accessories.',
        actionLabel: 'Add Feeders',
        catalogCategory: 'Switchboard',
        catalogL1: 'Circuit Breakers',
        catalogL2: 'MCCB',
        items: feederItems,
        fingerprint: makeFingerprint(`${model.spec.faultRating}`, feederItems),
      },
      {
        id: 'busbars',
        shortLabel: 'Busbars',
        title: 'Busbars and Insulation',
        description: 'Copper busbars priced from the current copper rate plus busbar insulation.',
        actionLabel: 'Select Busbars',
        catalogCategory: 'Busbar',
        items: busbarItems,
        fingerprint: makeFingerprint(`${model.spec.currentRating}-${model.spec.enclosureType}`, busbarItems),
      },
      {
        id: 'metering',
        shortLabel: 'Metering',
        title: 'Power Metering and Control',
        description: `CT metering (${model.spec.ctMetering}), power meters, fuses and control relays.`,
        actionLabel: 'Select Metering',
        catalogCategory: 'Switchboard',
        catalogL1: 'Miscellaneous',
        catalogL2: 'Power Metering',
        items: meterItems,
        fingerprint: makeFingerprint(`${model.spec.ctMetering}-${model.spec.wholeCurrentMetering}`, meterItems),
      },
      {
        id: 'enclosure_spd',
        shortLabel: 'Enclosure & Surge',
        title: 'Enclosure Basics and Surge',
        description: 'Enclosure tiers, doors, plinths, surge protection, testing, labels and delivery.',
        actionLabel: 'Add Basics or Surge',
        catalogCategory: 'Basics',
        items: enclosureItems,
        fingerprint: makeFingerprint(
          `${model.spec.enclosureType}-${model.spec.tierCount}-${model.spec.spd}`,
          enclosureItems
        ),
      },
    ];
  }, [model]);

  // Validated decision helper: automatically invalidates when relevant items or config changed
  const getValidDecision = (group: RequirementGroup): PersistedRequirementDecision | null => {
    const saved = persistedDecisions[group.id];
    if (!saved) return null;
    if (saved.fingerprint !== group.fingerprint) return null;
    return saved;
  };

  const saveDecision = async (group: RequirementGroup, decision: PersistedRequirementDecision | null) => {
    const existingOpts = (board.descriptionOptions || {}) as Record<string, any>;
    const nextDecisions = { ...(existingOpts.requirementDecisions || {}) };
    if (decision) {
      nextDecisions[group.id] = decision;
    } else {
      delete nextDecisions[group.id];
    }
    await onUpdateBoardDetails(board.id, {
      descriptionOptions: {
        ...existingOpts,
        requirementDecisions: nextDecisions,
      },
    });
  };

  // Continuous debounced AI estimate review (advisory only, never modifies quote)
  const boardSignature = useMemo(
    () => `${board.id}:${board.items.length}:${groups.map((g) => g.fingerprint).join(';')}`,
    [board.id, board.items.length, groups]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setAiReviewLoading(true);
      setAiReviewError(null);
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch('/api/ai/assist', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quoteId,
            boardId: board.id,
            prompt: `Continuous review of ${board.name}`,
            intent: 'missing_items',
          }),
        });
        clearTimeout(timeoutId);
        if (!res.ok) throw new Error(`Review failed (${res.status})`);
        const data: AiAssistResponse = await res.json();
        if (!controller.signal.aborted) {
          setAiReview(data);
        }
      } catch (err: any) {
        clearTimeout(timeoutId);
        if (err?.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setAiReviewError('Could not refresh AI checks.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setAiReviewLoading(false);
        }
      }
    }, 1800);

    return () => {
      clearTimeout(timer);
      controller.abort();
      setAiReviewLoading(false);
    };
  }, [quoteId, board.id, board.name, boardSignature, aiRetryTick]);

  const activeGroup = groups.find((g) => g.id === activeRequirementId) || groups[0];
  const activeDecision = getValidDecision(activeGroup);

  const addressedCount = groups.filter((g) => {
    const d = getValidDecision(g);
    return g.items.length > 0 || d?.status === 'na' || d?.status === 'reviewed';
  }).length;
  const nextUnresolved = groups.find((g) => {
    const d = getValidDecision(g);
    return g.items.length === 0 && d?.status !== 'na';
  });
  const progressPct = Math.round((addressedCount / groups.length) * 100);

  const getUnitPrice = (item: Item) => {
    if (item.isCopperPriced && item.totalCopperWeightKgPerMeter) {
      return computeBusbarPrice({
        copperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
        isCopperPriced: true,
        length: 1,
        copperPricePerKg,
      }).unitPrice;
    }
    return Number(item.unitPrice) || 0;
  };

  return (
    <div className="space-y-5">
      {/* Progress & Single Clear Next Action */}
      <section className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 flex-1 min-w-[240px]">
          <div className="w-28 h-2 bg-slate-100 rounded-full overflow-hidden shrink-0">
            <div
              className={`h-full rounded-full transition-all ${
                progressPct === 100 ? 'bg-emerald-600' : 'bg-slate-900'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="text-sm text-slate-700">
            <strong className="text-slate-900 tabular-nums">
              {addressedCount} of {groups.length} sections ready
            </strong>
            {nextUnresolved ? (
              <span> · Next: {nextUnresolved.title}</span>
            ) : (
              <span> · Ready for review and export</span>
            )}
          </div>
        </div>

        {nextUnresolved ? (
          <button
            onClick={() => {
              onSelectRequirement(nextUnresolved.id);
              onOpenCatalog(
                nextUnresolved.catalogCategory,
                nextUnresolved.catalogL1,
                nextUnresolved.catalogL2,
                nextUnresolved.title
              );
            }}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{nextUnresolved.actionLabel}</span>
          </button>
        ) : (
          <button
            onClick={onProceedToReview}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <span>Review and Export</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </section>

      {/* Two-Column Estimating Layout: Left 25% Sticky Navigation, Right 75% Active Section */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 items-start">
        <nav
          aria-label="Board sections"
          className="lg:col-span-1 lg:sticky lg:top-28 bg-white border border-slate-200 rounded-xl p-2 space-y-1"
        >
          {groups.map((g) => {
            const dec = getValidDecision(g);
            const isNa = dec?.status === 'na';
            const done = g.items.length > 0 || isNa;
            const isActive = g.id === activeGroup.id;
            return (
              <button
                key={g.id}
                onClick={() => {
                  onSelectRequirement(g.id);
                  setNaPromptOpen(false);
                }}
                className={`w-full px-3 py-2.5 rounded-lg text-left flex items-center justify-between gap-2 transition-colors ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {done ? (
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-emerald-600'}`}
                    />
                  ) : (
                    <AlertCircle
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-300' : 'text-amber-600'}`}
                    />
                  )}
                  <span className="text-xs font-semibold truncate">{g.shortLabel}</span>
                </div>
                <span
                  className={`text-[11px] tabular-nums shrink-0 ${
                    isActive ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {isNa ? 'N/A' : g.items.length}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Active Requirement Configuration Panel (Right 75%) */}
        <div className="lg:col-span-3 space-y-4">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{activeGroup.title}</h2>
                <p className="text-xs text-slate-600 mt-0.5">{activeGroup.description}</p>
              </div>
              <div className="flex items-center gap-2">
                {activeDecision?.status === 'na' ? (
                  <button
                    onClick={() => saveDecision(activeGroup, null)}
                    className="h-8 px-3 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Reopen Section
                  </button>
                ) : (
                  <>
                    {activeGroup.items.length === 0 && (
                      <button
                        onClick={() => {
                          setNaPromptOpen((v) => !v);
                          setNaInput('');
                        }}
                        className="h-8 px-3 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Not Required
                      </button>
                    )}
                    <button
                      onClick={() =>
                        onOpenCatalog(
                          activeGroup.catalogCategory,
                          activeGroup.catalogL1,
                          activeGroup.catalogL2,
                          activeGroup.title
                        )
                      }
                      className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>{activeGroup.actionLabel}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {naPromptOpen && (
              <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={naInput}
                  onChange={(e) => setNaInput(e.target.value)}
                  placeholder="Reason this section is not required (saved with board)..."
                  className="flex-1 min-w-[220px] h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md"
                />
                <button
                  onClick={async () => {
                    if (!naInput.trim()) return;
                    await saveDecision(activeGroup, {
                      status: 'na',
                      reason: naInput.trim(),
                      fingerprint: activeGroup.fingerprint,
                    });
                    setNaPromptOpen(false);
                  }}
                  className="h-8 px-3 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                >
                  Save Not Required
                </button>
              </div>
            )}

            {activeDecision?.status === 'na' ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-semibold text-slate-900">Marked Not Required</p>
                <p className="text-xs text-slate-600 mt-1">
                  Reason: {activeDecision.reason}
                </p>
              </div>
            ) : activeGroup.items.length === 0 ? (
              <div className="px-5 py-10 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-900">
                  No items selected for {activeGroup.title.toLowerCase()} yet
                </p>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  Open the catalogue to choose compatible items, or mark this section as not required.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeGroup.items.map((item) => {
                  const unit = getUnitPrice(item);
                  const qty = Number(item.quantity) || 1;
                  const exp = getSystemItemExplanation(item, board.items);
                  return (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 flex items-center gap-2 flex-wrap">
                          <span>{item.description || item.name}</span>
                          {item.isSystemManaged && (
                            <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              Auto
                            </span>
                          )}
                        </div>
                        <div className="text-[11.5px] text-slate-500 tabular-nums mt-0.5">
                          {item.partNumber || item.name} · {formatCurrency(unit)} ea ·{' '}
                          {((Number(item.labourHours) || 0) * qty).toFixed(1)}h
                        </div>
                        {exp && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                            <Info className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>{exp.reason}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {/* Editable Quantity Stepper with + and - */}
                        <div className="inline-flex items-center border border-slate-300 rounded-md bg-white">
                          <button
                            type="button"
                            disabled={Boolean(item.isSystemManaged) || qty <= 1}
                            onClick={() => onUpdateItem(item.id, { quantity: Math.max(1, qty - 1) })}
                            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            step="any"
                            defaultValue={qty}
                            key={`${item.id}-${qty}`}
                            disabled={Boolean(item.isSystemManaged)}
                            onBlur={(e) => {
                              const v = parseFloat(e.target.value);
                              if (!isNaN(v) && v > 0 && v !== qty) {
                                onUpdateItem(item.id, { quantity: v });
                              }
                            }}
                            className="w-12 h-7 text-center text-xs font-semibold tabular-nums border-x border-slate-200 disabled:bg-slate-100 disabled:text-slate-500"
                          />
                          <button
                            type="button"
                            disabled={Boolean(item.isSystemManaged)}
                            onClick={() => onUpdateItem(item.id, { quantity: qty + 1 })}
                            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <div className="w-24 text-right text-xs font-semibold tabular-nums text-slate-900">
                          {formatCurrency(unit * qty)}
                        </div>

                        {!item.isSystemManaged && (
                          <button
                            onClick={() => onRemoveItem(item.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50"
                            aria-label={`Remove ${item.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Continuous AI and Engineering Checks (with timeout, error and retry) */}
          {(model.continuousChecks.length > 0 ||
            aiReviewLoading ||
            aiReviewError ||
            (aiReview && aiReview.missingItems.length > 0)) && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Sparkles className="w-3.5 h-3.5 text-slate-700" />
                  <span>Estimate Checks</span>
                  {aiReviewLoading && (
                    <span className="text-[11px] font-normal text-slate-500">Checking...</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {aiReviewError && (
                    <button
                      onClick={() => setAiRetryTick((t) => t + 1)}
                      className="text-xs font-medium text-blue-700 hover:underline"
                    >
                      Retry
                    </button>
                  )}
                  <span className="text-[11px] text-slate-500">
                    Advisory only · AI does not verify compliance
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                {model.continuousChecks.map((chk, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="text-xs text-amber-950">
                      <strong className="font-semibold">{chk.title}:</strong> {chk.detail}
                    </div>
                    <button
                      onClick={() => {
                        if (chk.code === 'SHIPPING_SPLIT_WIDTH' || chk.code === 'MISSING_BOARD_CONFIG') {
                          onOpenBoardSetup();
                        } else if (chk.targetCategoryId === 'metering') {
                          onSelectRequirement('metering');
                        } else {
                          onSelectRequirement('feeders');
                        }
                      }}
                      className="h-7 px-2.5 rounded-md border border-amber-300 bg-white text-xs font-medium text-amber-900 hover:bg-amber-100/60"
                    >
                      {chk.code === 'SHIPPING_SPLIT_WIDTH' ? 'Update Shipping Sections' : 'Open Section'}
                    </button>
                  </div>
                ))}

                {aiReview?.missingItems.slice(0, 2).map((sug, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="text-xs text-slate-800">
                      <strong className="font-semibold">{sug.title}:</strong> {sug.reason}
                    </div>
                    <button
                      onClick={() => onOpenCatalog(sug.suggestedCategory, undefined, undefined, sug.title)}
                      className="h-7 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100"
                    >
                      Browse {sug.suggestedCategory}
                    </button>
                  </div>
                ))}
              </div>

              {aiReview?.citations && aiReview.citations.length > 0 && (
                <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  Cited references:{' '}
                  {aiReview.citations.map((c) => c.referenceCode).join(' · ')}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
