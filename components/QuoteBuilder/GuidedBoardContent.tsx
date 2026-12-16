'use client';

import React, { useMemo, useState } from 'react';
import { RefreshPricesDialog } from './RefreshPricesDialog';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Info,
  MinusCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useQuote, Item } from '@/context/QuoteContext';
import { cn, formatCurrency, formatQuantity } from '@/lib/utils';
import { isAutoManaged } from '@/lib/system-definitions';
import { generateDescriptionBullets } from '@/lib/description-logic';
import {
  evaluateGuidedBoardState,
  getGuidedItemEffectiveCost,
  getGuidedItemExplanation,
  GuidedCategoryId,
  parseGuidedNaMap,
  PresentationMode,
} from '@/lib/guided-estimator';
import { ViewModeToggle } from './ViewModeToggle';
import { ExportBomDropdown } from './ExportBomDropdown';
import { BoardMoreActions } from './BoardMoreActions';

interface GuidedBoardContentProps {
  items: Item[];
  setPresentationMode: (mode: PresentationMode) => void;
  onQuantityChange: (itemId: string, newQty: number) => void;
  onRemoveItem: (itemId: string) => void;
  onAddItems?: (category?: 'Basics' | 'Switchboard' | 'Busbar', l1?: string, l2?: string, l3?: string) => void;
  boardId: string;
  onOpenDocxDescription: () => void;
}

interface CatalogSearchHit {
  id: string;
  partNumber: string | null;
  description: string;
  brand: string | null;
  category: string | null;
  subcategory: string | null;
  unitPrice: number;
  labourHours: number;
}

export default function GuidedBoardContent({
  items,
  setPresentationMode,
  onQuantityChange,
  onRemoveItem,
  onAddItems,
  boardId,
  onOpenDocxDescription,
}: GuidedBoardContentProps) {
  const {
    boards,
    quoteId,
    effectiveSettings,
    allBoardTotals,
    addItemToBoard,
    toggleCategoryReview,
    updateBoardDetails,
    refreshQuote,
  } = useQuote();

  const selectedBoard = boards.find((b) => b.id === boardId);
  const boardTotals = selectedBoard ? allBoardTotals[selectedBoard.id] : null;

  const [refreshOpen, setRefreshOpen] = useState(false);
  const [activeCategoryId, setActiveCategoryId] = useState<GuidedCategoryId>('basics');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CatalogSearchHit[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [naInputOpen, setNaInputOpen] = useState(false);
  const [naReasonDraft, setNaReasonDraft] = useState('');
  const [savingNa, setSavingNa] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const evaluation = useMemo(() => {
    if (!selectedBoard) return null;
    return evaluateGuidedBoardState(
      { ...selectedBoard, items },
      {
        copperPricePerKg: effectiveSettings.copperPricePerKg,
        minMarginAlertPct: effectiveSettings.minMarginAlertPct,
      },
      boardTotals
    );
  }, [selectedBoard, items, effectiveSettings, boardTotals]);

  const descriptionPreview = useMemo(() => {
    if (!selectedBoard) return [];
    return generateDescriptionBullets({
      name: selectedBoard.name,
      type: selectedBoard.type,
      config: selectedBoard.config,
      items: items.map((i) => ({
        name: i.name,
        category: i.category,
        subcategory: i.subcategory,
        quantity: Number(i.quantity) || 0,
      })),
    });
  }, [selectedBoard, items]);

  if (!selectedBoard || !evaluation) return null;

  const activeCategory =
    evaluation.categories.find((c) => c.id === activeCategoryId) || evaluation.categories[0];

  const cfg = (selectedBoard.config || {}) as Record<string, unknown>;
  const grossMarginPct =
    boardTotals && boardTotals.sellPriceRounded > 0
      ? (boardTotals.profit / boardTotals.sellPriceRounded) * 100
      : 0;

  const handleCatalogSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const params = new URLSearchParams({ search: q, take: '12' });
      if (activeCategory.catalogCategory) {
        params.set('category', activeCategory.catalogCategory);
      }
      const res = await fetch(`/api/catalog?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : data.items || data.data || [];
        setSearchResults(list.slice(0, 12));
      } else {
        toast.error('Failed to search catalog');
      }
    } catch {
      toast.error('Network error while searching catalog');
    } finally {
      setIsSearching(false);
    }
  };

  const handleQuickAdd = async (hit: CatalogSearchHit) => {
    try {
      await addItemToBoard(selectedBoard.id, {
        category: hit.category || activeCategory.catalogCategory || 'Switchboard',
        subcategory: hit.subcategory || undefined,
        name: hit.partNumber || hit.description,
        partNumber: hit.partNumber || undefined,
        description: hit.description,
        quantity: 1,
        unitPrice: hit.unitPrice || 0,
        labourHours: hit.labourHours || 0,
      });
      toast.success(`Added ${hit.partNumber || hit.description}`);
      setSearchResults([]);
      setSearchQuery('');
    } catch {
      toast.error('Could not add item to board');
    }
  };

  const handleSaveNa = async () => {
    const trimmed = naReasonDraft.trim();
    if (!trimmed) {
      toast.error('Please enter a short reason before marking Not Applicable.');
      return;
    }
    setSavingNa(true);
    try {
      const currentOpts =
        selectedBoard.descriptionOptions && typeof selectedBoard.descriptionOptions === 'object'
          ? (selectedBoard.descriptionOptions as Record<string, unknown>)
          : {};
      const existingNa = parseGuidedNaMap(currentOpts);
      const nextOpts = {
        ...currentOpts,
        guidedNaCategories: {
          ...existingNa,
          [activeCategory.id]: { reason: trimmed, updatedAt: new Date().toISOString() },
        },
      };
      await updateBoardDetails(selectedBoard.id, { descriptionOptions: nextOpts });
      setNaInputOpen(false);
      setNaReasonDraft('');
      toast.success(`${activeCategory.label} marked Not Applicable`);
    } catch {
      toast.error('Failed to save Not Applicable reason');
    } finally {
      setSavingNa(false);
    }
  };

  const handleClearNa = async () => {
    setSavingNa(true);
    try {
      const currentOpts =
        selectedBoard.descriptionOptions && typeof selectedBoard.descriptionOptions === 'object'
          ? (selectedBoard.descriptionOptions as Record<string, unknown>)
          : {};
      const existingNa = { ...parseGuidedNaMap(currentOpts) };
      delete existingNa[activeCategory.id];
      await updateBoardDetails(selectedBoard.id, {
        descriptionOptions: { ...currentOpts, guidedNaCategories: existingNa },
      });
      toast.success(`Cleared N/A for ${activeCategory.label}`);
    } catch {
      toast.error('Failed to clear N/A status');
    } finally {
      setSavingNa(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-card text-foreground">
      {/* Top Toolbar */}
      <div className="px-5 py-3 border-b border-border bg-muted/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Compass size={18} className="text-[#0066CC] shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-foreground truncate">{selectedBoard.name}</h2>
          <span className="text-xs font-medium text-muted-foreground bg-card border border-border px-2 py-0.5 rounded-full">
            {selectedBoard.type || 'Switchboard'}
          </span>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <ExportBomDropdown quoteId={quoteId} boardId={selectedBoard.id} />
          <BoardMoreActions
            onOpenDocxDescription={onOpenDocxDescription}
            onRefreshPrices={() => setRefreshOpen(true)}
          />
          <RefreshPricesDialog boardId={selectedBoard.id} open={refreshOpen} onClose={() => setRefreshOpen(false)}
            onApplied={() => { setRefreshOpen(false); toast.success('Catalog prices refreshed'); void refreshQuote(); }} />
          <ViewModeToggle presentationMode="standard" setPresentationMode={setPresentationMode} />
        </div>
      </div>

      {/* Scrollable Guided Canvas */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {/* Spec Summary + Live Board Costing + Completeness */}
        <section
          aria-label="Board completeness and live summary"
          className="rounded-lg border border-border bg-muted/50 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-foreground/85">
              <span className="bg-card border border-border rounded px-2 py-1">
                <strong className="text-muted-foreground font-medium mr-1">Env</strong>
                {String(cfg.location || 'Unset')} · {String(cfg.ipRating || 'IP—')}
              </span>
              <span className="bg-card border border-border rounded px-2 py-1">
                <strong className="text-muted-foreground font-medium mr-1">Enclosure</strong>
                {String(cfg.enclosureType || 'Unset')}
              </span>
              <span className="bg-card border border-border rounded px-2 py-1 font-mono tabular-nums">
                <strong className="font-sans text-muted-foreground font-medium mr-1">Rating</strong>
                {String(cfg.currentRating || '—')} · {String(cfg.faultRating || '—')} · {String(cfg.form || cfg.formRating || '—')}
              </span>
            </div>

            {boardTotals && (
              <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                <div>
                  <span className="font-sans text-muted-foreground mr-1.5">Board Ex GST</span>
                  <strong className="text-sm text-foreground">{formatCurrency(boardTotals.sellPriceRounded)}</strong>
                </div>
                <div>
                  <span className="font-sans text-muted-foreground mr-1.5">Labour</span>
                  <strong className="text-foreground">{boardTotals.labourHours.toFixed(1)}h</strong>
                </div>
                <div>
                  <span className="font-sans text-muted-foreground mr-1.5">Margin</span>
                  <strong className="text-foreground">{grossMarginPct.toFixed(1)}%</strong>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground/85">
                Category checklist progress: {evaluation.completeness.addressedCount} of {evaluation.completeness.totalCount} addressed
              </span>
              <span className="font-mono font-semibold text-foreground tabular-nums">
                {evaluation.completeness.percent}%
              </span>
            </div>
            <div
              className="h-2 w-full rounded-full bg-muted overflow-hidden"
              role="progressbar"
              aria-valuenow={evaluation.completeness.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Board category checklist progress"
            >
              <div
                className="h-full bg-[#2b95ff] transition-all duration-200"
                style={{ width: `${evaluation.completeness.percent}%` }}
              />
            </div>
          </div>
        </section>

        {/* Engineering Review Flags */}
        {evaluation.reviewFlags.length > 0 && (
          <section aria-label="Engineering review flags" className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground/85">
              Engineering Review Flags ({evaluation.reviewFlags.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {evaluation.reviewFlags.map((flag) => (
                <button
                  key={flag.code}
                  type="button"
                  onClick={() => {
                    if (flag.targetCategoryId) setActiveCategoryId(flag.targetCategoryId);
                  }}
                  className={cn(
                    'text-left rounded-lg border px-3 py-2.5 text-xs transition-colors flex items-start gap-2.5',
                    flag.severity === 'warning'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-950 hover:bg-amber-100/70'
                      : 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/60 text-foreground hover:bg-blue-100/60'
                  )}
                >
                  {flag.severity === 'warning' ? (
                    <AlertTriangle size={15} className="text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Info size={15} className="text-[#0066CC] shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="font-semibold block">{flag.title}</span>
                    <span className="text-foreground/85 block mt-0.5">{flag.detail}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Contextual Recommendations */}
        {evaluation.recommendations.length > 0 && (
          <section aria-label="Contextual recommendations" className="flex flex-wrap gap-2">
            {evaluation.recommendations.map((rec) => (
              <div
                key={rec.id}
                className="flex-1 min-w-[240px] rounded-lg border border-blue-200 dark:border-blue-800/60 bg-blue-50/50 dark:bg-blue-950/40 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="text-xs">
                  <p className="font-semibold text-foreground flex items-center gap-1.5">
                    <Sparkles size={13} className="text-[#0066CC]" aria-hidden="true" />
                    {rec.title}
                  </p>
                  <p className="text-muted-foreground mt-0.5">{rec.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCategoryId(rec.targetCategoryId)}
                  className="shrink-0 text-xs font-semibold text-[#0066CC] hover:text-[#0052A3] underline underline-offset-2"
                >
                  {rec.actionLabel}
                </button>
              </div>
            ))}
          </section>
        )}

        {/* Visible Category Tabs */}
        <nav aria-label="Board component categories" className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {evaluation.categories.map((cat) => {
            const isActive = cat.id === activeCategory.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveCategoryId(cat.id);
                  setNaInputOpen(false);
                  setSearchResults([]);
                }}
                aria-current={isActive ? 'step' : undefined}
                className={cn(
                  'text-left rounded-lg border p-2.5 transition-colors flex flex-col gap-1.5',
                  isActive
                    ? 'border-[#2b95ff] bg-blue-50/40 dark:bg-blue-950/40 ring-1 ring-[#2b95ff]'
                    : 'border-border bg-card hover:bg-muted/60'
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-foreground truncate">{cat.label}</span>
                  <span className="text-xs font-mono text-muted-foreground tabular-nums">{cat.itemCount}</span>
                </div>
                <div>
                  {cat.status === 'reviewed' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 px-2 py-0.5 rounded-full">
                      <CheckCircle2 size={11} aria-hidden="true" /> Reviewed
                    </span>
                  )}
                  {cat.status === 'needs_review' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-2 py-0.5 rounded-full">
                      Needs Review
                    </span>
                  )}
                  {cat.status === 'not_applicable' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground/85 bg-muted border border-border px-2 py-0.5 rounded-full">
                      <MinusCircle size={11} aria-hidden="true" /> N/A
                    </span>
                  )}
                  {cat.status === 'empty' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground bg-muted/50 border border-border px-2 py-0.5 rounded-full">
                      No Items
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </nav>

        {/* Active Category Workspace */}
        <section
          aria-label={activeCategory.label}
          className="rounded-lg border border-border bg-card overflow-hidden"
        >
          <div className="px-4 py-3 bg-muted/50 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-foreground">{activeCategory.label}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{activeCategory.description}</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {onAddItems && activeCategory.catalogCategory && (
                <button
                  type="button"
                  onClick={() => onAddItems(activeCategory.catalogCategory, activeCategory.catalogL1)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-md border border-input bg-card text-foreground hover:bg-muted/60"
                >
                  Browse Full Catalog
                </button>
              )}

              {activeCategory.itemCount === 0 && activeCategory.status !== 'not_applicable' && (
                <button
                  type="button"
                  onClick={() => setNaInputOpen((prev) => !prev)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-md border border-input bg-card text-foreground hover:bg-muted/60"
                >
                  Mark N/A
                </button>
              )}

              {activeCategory.status === 'not_applicable' ? (
                <button
                  type="button"
                  disabled={savingNa}
                  onClick={handleClearNa}
                  className="px-3 py-1.5 text-xs font-semibold rounded-md border border-input bg-card text-foreground hover:bg-muted/60"
                >
                  Clear N/A
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    toggleCategoryReview(selectedBoard.id, activeCategory.id, !activeCategory.isReviewed)
                  }
                  className={cn(
                    'px-3 py-1.5 text-xs font-semibold rounded-md transition-colors',
                    activeCategory.isReviewed
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'bg-[#0066CC] hover:bg-[#0052A3] text-white'
                  )}
                >
                  {activeCategory.isReviewed ? 'Reviewed ✓' : 'Mark Category Reviewed'}
                </button>
              )}
            </div>
          </div>

          {/* Explicit N/A Reason Banner / Form */}
          {activeCategory.status === 'not_applicable' && activeCategory.naReason && (
            <div className="px-4 py-3 bg-muted/50 border-b border-border text-xs text-foreground/85">
              <strong className="text-foreground">Marked Not Applicable:</strong> {activeCategory.naReason}
            </div>
          )}

          {naInputOpen && (
            <div className="px-4 py-3 bg-muted/50 border-b border-border flex flex-wrap items-center gap-2">
              <label htmlFor="guided-na-reason" className="sr-only">
                Reason this category is not applicable
              </label>
              <input
                id="guided-na-reason"
                type="text"
                value={naReasonDraft}
                onChange={(e) => setNaReasonDraft(e.target.value)}
                placeholder="Reason (e.g. Client supplying free-issue metering)..."
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-card border border-input rounded-md"
              />
              <button
                type="button"
                disabled={savingNa}
                onClick={handleSaveNa}
                className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#0066CC] hover:bg-[#0052A3] text-white"
              >
                Save N/A
              </button>
              <button
                type="button"
                onClick={() => setNaInputOpen(false)}
                className="px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Inline Catalog Search & Quick Add */}
          <form
            onSubmit={handleCatalogSearch}
            className="px-4 py-2.5 border-b border-border bg-card flex items-center gap-2"
          >
            <Search size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
            <label htmlFor="guided-catalog-search" className="sr-only">
              Search catalog to add item to {activeCategory.label}
            </label>
            <input
              id="guided-catalog-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search catalog by part number or keyword to add to ${activeCategory.label}...`}
              className="flex-1 text-xs py-1.5 px-2 border border-border rounded-md focus:border-[#2b95ff]"
            />
            <button
              type="submit"
              disabled={isSearching}
              className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#0066CC] hover:bg-[#0052A3] text-white inline-flex items-center gap-1"
            >
              <Plus size={13} aria-hidden="true" />
              {isSearching ? 'Searching...' : 'Find'}
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="border-b border-border bg-blue-50/30 dark:bg-blue-950/40 divide-y divide-border max-h-52 overflow-y-auto">
              {searchResults.map((hit) => (
                <div key={hit.id} className="px-4 py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-foreground mr-2">
                      {hit.partNumber || 'NO-PN'}
                    </span>
                    <span className="text-foreground/85">{hit.description}</span>
                    {hit.brand && <span className="ml-2 text-muted-foreground">({hit.brand})</span>}
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-foreground/85">{formatCurrency(hit.unitPrice || 0)}</span>
                    <button
                      type="button"
                      onClick={() => handleQuickAdd(hit)}
                      className="px-2.5 py-1 rounded bg-[#0066CC] hover:bg-[#0052A3] text-white font-sans font-semibold"
                    >
                      + Add
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Category Items Table */}
          {activeCategory.items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground">
              <p className="font-medium text-foreground">No items in {activeCategory.label} yet.</p>
              <p className="mt-1">
                Use the search bar above to add catalog parts, browse the full catalog, or mark this category Not Applicable.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                    <th className="py-2 px-4 font-semibold">Part &amp; Description</th>
                    <th className="py-2 px-3 font-semibold text-right w-24">Qty</th>
                    <th className="py-2 px-3 font-semibold text-right w-28">Ext ($)</th>
                    <th className="py-2 px-3 font-semibold text-right w-20">Hrs</th>
                    <th className="py-2 px-3 font-semibold text-right w-14">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {activeCategory.items.map((item) => {
                    const exp = getGuidedItemExplanation(item, items);
                    const extCost = getGuidedItemEffectiveCost(item, effectiveSettings.copperPricePerKg);
                    const totalHrs = (Number(item.quantity) || 0) * (Number(item.labourHours) || 0);
                    const isLockedBasics =
                      Boolean(item.isSystemManaged) &&
                      isAutoManaged(item.partNumber || item.name) &&
                      item.category === 'Basics';
                    const isExpanded = expandedItemId === item.id;

                    return (
                      <tr key={item.id} className="hover:bg-muted/60">
                        <td className="py-2.5 px-4 align-top">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-semibold text-foreground">
                              {item.partNumber || item.name}
                            </span>
                            {exp.isAuto && (
                              <button
                                type="button"
                                onClick={() => setExpandedItemId(isExpanded ? null : item.id)}
                                aria-expanded={isExpanded}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0066CC] bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 px-2 py-0.5 rounded-full hover:bg-blue-100"
                              >
                                {exp.badgeLabel} · Why?
                              </button>
                            )}
                          </div>
                          {item.description && item.description !== item.name && (
                            <p className="text-muted-foreground mt-0.5">{item.description}</p>
                          )}
                          {isExpanded && (
                            <div className="mt-2 rounded-md border border-blue-200 dark:border-blue-800/60 bg-blue-50/60 dark:bg-blue-950/40 px-3 py-2 text-foreground space-y-0.5">
                              <p className="font-medium">{exp.reason}</p>
                              {exp.calculation && <p className="text-muted-foreground">{exp.calculation}</p>}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right align-top">
                          <input
                            type="number"
                            step="any"
                            min={0}
                            disabled={isLockedBasics}
                            aria-label={`Quantity for ${item.partNumber || item.name}`}
                            defaultValue={Number(item.quantity) || 0}
                            key={`${item.id}-${item.quantity}`}
                            onBlur={(e) => {
                              const parsed = parseFloat(e.target.value);
                              if (!Number.isNaN(parsed) && parsed !== Number(item.quantity)) {
                                onQuantityChange(item.id, parsed);
                              }
                            }}
                            className="w-20 px-2 py-1 text-right font-mono tabular-nums border border-input rounded-md disabled:bg-muted disabled:text-muted-foreground"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right align-top font-mono tabular-nums font-medium text-foreground">
                          {formatCurrency(extCost)}
                        </td>
                        <td className="py-2.5 px-3 text-right align-top font-mono tabular-nums text-foreground/85">
                          {formatQuantity(Number(totalHrs.toFixed(2)))}
                        </td>
                        <td className="py-2.5 px-3 text-right align-top">
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.id)}
                            aria-label={`Remove ${item.partNumber || item.name}`}
                            className="p-1.5 rounded text-muted-foreground hover:text-red-700 dark:text-red-300 hover:bg-red-50 dark:bg-red-950/40"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Progressive Disclosure: Advanced Options & Final Review */}
        <section className="rounded-lg border border-border bg-muted/50">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-foreground hover:bg-muted rounded-lg"
          >
            <span>Advanced Options &amp; Tender Description Preview</span>
            {showAdvanced ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
          </button>

          {showAdvanced && (
            <div className="px-4 pb-4 pt-1 border-t border-border space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground/85">Generated Tender Bullets ({descriptionPreview.length})</span>
                <button
                  type="button"
                  onClick={onOpenDocxDescription}
                  className="text-[#0066CC] hover:text-[#0052A3] font-semibold underline underline-offset-2"
                >
                  Edit Tender Description
                </button>
              </div>
              {descriptionPreview.length > 0 ? (
                <ul className="list-disc pl-5 space-y-1 text-foreground/85">
                  {descriptionPreview.slice(0, 8).map((b) => (
                    <li key={b.id}>{b.text}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">Configure board settings to generate tender description bullets.</p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
