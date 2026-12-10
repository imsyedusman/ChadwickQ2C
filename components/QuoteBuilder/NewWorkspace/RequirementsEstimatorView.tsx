'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Plus,
  Minus,
  X,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  AlertCircle,
  Layers,
  Info,
  ArrowRight,
  RotateCcw,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import { toast } from 'sonner';
import type { Board, Item } from '@/context/QuoteContext';
import type { VisualBoardModel } from '@/lib/visual-board-model';
import {
  ESTIMATING_CATEGORIES,
  EstimatingCategoryId,
  EstimatingRowModel,
  classifyBoardItemToExcelCategory,
  mapCheckToExcelCategory,
  mergeCategoryRows,
} from '@/lib/estimating-sheet-model';
import { CatalogProduct, normalizeBrandLabel } from '@/lib/catalog-selector-utils';
import { isAutoManaged, isPermanentManualCategory } from '@/lib/system-definitions';
import { getSystemItemExplanation } from '@/lib/system-explanations';
import { getDisplayPartNumber } from '@/lib/display-utils';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import { formatCurrency } from '@/lib/utils';

export type RequirementId = EstimatingCategoryId;

const COLLAPSE_STORAGE_KEY = 'q2c_estimating_collapsed_groups_v1';

function formatHours(hours: number): string {
  const rounded = Math.round(hours * 100) / 100;
  return `${rounded.toString()}h`;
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
  onAddPrelistedItem: (item: Partial<Item>) => Promise<void>;
  onUpdateItem: (itemId: string, updates: Partial<Item>) => Promise<void>;
  onRemoveItem: (itemId: string) => Promise<void>;
  onUpdateBoardConfig: (boardId: string, config: any) => Promise<void>;
  onEditPreselection: () => void;
  onOpenChecks: () => void;
  onProceedToReview: () => void;
}

export default function RequirementsEstimatorView({
  board,
  model,
  copperPricePerKg,
  activeRequirementId,
  onSelectRequirement,
  onOpenCatalog,
  onAddPrelistedItem,
  onUpdateItem,
  onRemoveItem,
  onUpdateBoardConfig,
  onEditPreselection,
  onOpenChecks,
  onProceedToReview,
}: RequirementsEstimatorViewProps) {
  const [search, setSearch] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [expandedAssemblies, setExpandedAssemblies] = useState<Record<string, boolean>>({});
  const [pendingRowKeys, setPendingRowKeys] = useState<Record<string, boolean>>({});
  const [catalogCache, setCatalogCache] = useState<Record<string, CatalogProduct[]>>({});
  const [loadingCategory, setLoadingCategory] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  // Restore remembered group expansion state
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          setCollapsedGroups(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const persistCollapsedGroups = (next: Record<string, boolean>) => {
    setCollapsedGroups(next);
    try {
      window.localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const activeCategoryDef = useMemo(
    () =>
      ESTIMATING_CATEGORIES.find((c) => c.id === activeRequirementId) ||
      ESTIMATING_CATEGORIES[0],
    [activeRequirementId]
  );

  const activeCacheKey = useMemo(() => {
    const q = activeCategoryDef.prelistQuery;
    return `${q.category}|${q.subcategory || ''}|${q.excludeSubcategory || ''}`;
  }, [activeCategoryDef]);

  const activeCatalogRows = catalogCache[activeCacheKey] || [];
  const hasCachedRows = Object.prototype.hasOwnProperty.call(catalogCache, activeCacheKey);

  // Fetch familiar prelisted products for the active category (cached in memory per session)
  useEffect(() => {
    if (hasCachedRows && retryTick === 0) {
      setLoadingCategory(false);
      setLoadError(null);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setLoadingCategory(false);
      setLoadError('Loading products timed out. Please retry.');
    }, 10000);

    setLoadingCategory(true);
    setLoadError(null);

    const q = activeCategoryDef.prelistQuery;
    const params = new URLSearchParams({
      category: q.category,
      take: String(q.take),
    });
    if (q.subcategory) params.set('subcategory', q.subcategory);
    if (q.excludeSubcategory) params.set('excludeSubcategory', q.excludeSubcategory);

    fetch(`/api/catalog?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `Could not load products (${res.status})`);
        }
        return res.json();
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        const list: CatalogProduct[] = (Array.isArray(data) ? data : data.data || data.items || []).map(
          (item: any) => ({
            ...item,
            brand: normalizeBrandLabel(item.brand),
          })
        );
        setCatalogCache((prev) => ({ ...prev, [activeCacheKey]: list }));
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        setLoadError(err?.message || 'Could not load prelisted products.');
      })
      .finally(() => {
        clearTimeout(timeout);
        if (!controller.signal.aborted) {
          setLoadingCategory(false);
        }
      });

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [activeCacheKey, activeCategoryDef, hasCachedRows, retryTick]);

  // Reset search when switching categories
  const prevCatRef = useRef(activeRequirementId);
  useEffect(() => {
    if (prevCatRef.current !== activeRequirementId) {
      setSearch('');
      setLoadError(null);
      prevCatRef.current = activeRequirementId;
    }
  }, [activeRequirementId]);

  const parsedBoardConfig = useMemo(() => {
    if (!board.config) return {};
    if (typeof board.config === 'string') {
      try {
        return JSON.parse(board.config);
      } catch {
        return {};
      }
    }
    return board.config;
  }, [board.config]);

  const selectedCountsByCategory = useMemo(() => {
    const counts: Record<EstimatingCategoryId, number> = {
      basics: 0,
      circuit_breakers: 0,
      special_circuit_breakers: 0,
      miscellaneous: 0,
      switches: 0,
      busbars: 0,
    };
    for (const item of board.items || []) {
      if (item.systemTag === 'COMPOSITE' && item.isSystemManaged) continue;
      if ((Number(item.quantity) || 0) <= 0) continue;
      const catId = classifyBoardItemToExcelCategory(item);
      counts[catId] = (counts[catId] || 0) + 1;
    }
    return counts;
  }, [board.items]);

  const checkCountsByCategory = useMemo(() => {
    const counts: Record<EstimatingCategoryId, number> = {
      basics: 0,
      circuit_breakers: 0,
      special_circuit_breakers: 0,
      miscellaneous: 0,
      switches: 0,
      busbars: 0,
    };
    for (const check of model.continuousChecks) {
      const catId = mapCheckToExcelCategory(check);
      counts[catId] = (counts[catId] || 0) + 1;
    }
    return counts;
  }, [model.continuousChecks]);

  const allGroups = useMemo(
    () => mergeCategoryRows(activeCategoryDef.id, activeCatalogRows, board.items || []),
    [activeCategoryDef.id, activeCatalogRows, board.items]
  );

  const isSearching = search.trim().length > 0;

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allGroups
      .map((group) => {
        const rows = group.rows.filter((row) => {
          if (selectedOnly && row.quantity <= 0) return false;
          if (!q) return true;
          return (
            row.description.toLowerCase().includes(q) ||
            row.partNumber.toLowerCase().includes(q) ||
            group.label.toLowerCase().includes(q)
          );
        });
        return {
          ...group,
          rows,
          selectedCount: rows.filter((r) => r.quantity > 0).length,
        };
      })
      .filter((g) => g.rows.length > 0);
  }, [allGroups, search, selectedOnly]);

  const allVisibleCollapsed = useMemo(() => {
    if (filteredGroups.length === 0) return false;
    return filteredGroups.every(
      (g) => Boolean(collapsedGroups[`${activeCategoryDef.id}:${g.label}`])
    );
  }, [filteredGroups, collapsedGroups, activeCategoryDef.id]);

  const handleToggleAllGroups = () => {
    const next = { ...collapsedGroups };
    const shouldCollapse = !allVisibleCollapsed;
    for (const g of filteredGroups) {
      next[`${activeCategoryDef.id}:${g.label}`] = shouldCollapse;
    }
    persistCollapsedGroups(next);
  };

  const getEffectiveUnitPrice = (row: EstimatingRowModel): number => {
    if (row.isCopperPriced && row.totalCopperWeightKgPerMeter) {
      return computeBusbarPrice({
        copperWeightKgPerMeter: row.totalCopperWeightKgPerMeter,
        isCopperPriced: true,
        length: 1,
        copperPricePerKg,
      }).unitPrice;
    }
    return Number(row.unitPrice) || 0;
  };

  const { activeCategoryMaterialTotal, activeCategoryLabourTotal } = useMemo(() => {
    let mat = 0;
    let lab = 0;
    for (const g of allGroups) {
      for (const r of g.rows) {
        if (r.quantity > 0) {
          mat += getEffectiveUnitPrice(r) * r.quantity;
          lab += (Number(r.labourHours) || 0) * r.quantity;
        }
      }
    }
    return { activeCategoryMaterialTotal: mat, activeCategoryLabourTotal: lab };
  }, [allGroups, copperPricePerKg]);

  const isRowLocked = (row: EstimatingRowModel): boolean => {
    const manual = isPermanentManualCategory(row.category, row.subcategory);
    if (manual) return false;
    if (row.partNumber === 'Busbar Insulation') return true;
    return isAutoManaged(row.partNumber);
  };

  const handleQuantityChange = async (row: EstimatingRowModel, nextQty: number) => {
    if (isRowLocked(row)) {
      toast.info('This item is managed automatically from Preselection.');
      return;
    }
    const safeQty = Math.max(0, nextQty);
    if (safeQty === row.quantity) return;

    setPendingRowKeys((prev) => ({ ...prev, [row.rowKey]: true }));
    try {
      if (row.boardItem) {
        if (safeQty <= 0) {
          await onRemoveItem(row.boardItem.id);
        } else {
          await onUpdateItem(row.boardItem.id, { quantity: safeQty });
        }
      } else if (safeQty > 0) {
        const unitPrice = getEffectiveUnitPrice(row);
        await onAddPrelistedItem({
          category: row.category || activeCategoryDef.catalogCategory,
          subcategory: row.subcategory,
          name: row.partNumber || row.description,
          description: row.description,
          partNumber: row.partNumber,
          quantity: safeQty,
          unitPrice,
          labourHours: row.labourHours,
          isCopperPriced: row.isCopperPriced,
          totalCopperWeightKgPerMeter: row.totalCopperWeightKgPerMeter,
        });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Could not update quantity');
    } finally {
      setPendingRowKeys((prev) => {
        const next = { ...prev };
        delete next[row.rowKey];
        return next;
      });
    }
  };

  const totalSelectedAcrossBoard = Object.values(selectedCountsByCategory).reduce(
    (sum, n) => sum + n,
    0
  );
  const totalChecks = model.continuousChecks.length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start font-sans">
      {/* LEFT 25% (3 of 12 cols): Sticky Category Navigation + Direct Preselection Edit + On-Demand Checks */}
      <aside className="lg:col-span-3 lg:sticky lg:top-24 space-y-3">
        {/* Compact Board Specification & Direct Preselection Edit */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-slate-900 truncate">{board.name}</div>
              <div className="text-[11px] text-slate-500 truncate mt-0.5 tabular-nums">
                {[
                  model.spec.enclosureType,
                  model.spec.currentRating,
                  model.spec.faultRating,
                  model.spec.tierCount ? `${model.spec.tierCount} tiers` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <button
              type="button"
              onClick={onEditPreselection}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-50 shrink-0"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Preselection</span>
            </button>
          </div>
        </div>

        {/* Excel-Ordered Sticky Category Navigation — Subtle Chadwick Blue Active Selection */}
        <nav
          aria-label="Estimating categories"
          className="bg-white border border-slate-200 rounded-xl p-2 space-y-0.5"
        >
          {ESTIMATING_CATEGORIES.map((cat) => {
            const isActive = cat.id === activeCategoryDef.id;
            const selectedCount = selectedCountsByCategory[cat.id] || 0;
            const checkCount = checkCountsByCategory[cat.id] || 0;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectRequirement(cat.id)}
                className={`w-full px-3 py-2.5 rounded-lg text-left flex items-center justify-between gap-2 border transition-colors ${
                  isActive
                    ? 'bg-blue-50 text-blue-700 border-blue-200 font-semibold'
                    : 'border-transparent text-slate-700 hover:bg-slate-50 hover:text-slate-900 font-medium'
                }`}
              >
                <span className="text-xs truncate">{cat.label}</span>
                <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                  {checkCount > 0 && (
                    <span
                      title={`${checkCount} estimating check${checkCount === 1 ? '' : 's'}`}
                      className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800"
                    >
                      {checkCount}
                    </span>
                  )}
                  <span
                    className={`text-[11px] min-w-[16px] text-right ${
                      isActive
                        ? 'text-blue-700 font-semibold'
                        : selectedCount > 0
                        ? 'text-slate-900 font-semibold'
                        : 'text-slate-400 font-normal'
                    }`}
                  >
                    {selectedCount}
                  </span>
                </div>
              </button>
            );
          })}
        </nav>

        {/* On-Demand Checks Trigger + Chadwick Primary Blue Review & Export Action */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
          <button
            type="button"
            onClick={onOpenChecks}
            className="w-full h-8 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 flex items-center justify-between transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle
                className={`w-3.5 h-3.5 ${totalChecks > 0 ? 'text-amber-600' : 'text-emerald-600'}`}
              />
              <span>Estimating checks</span>
            </span>
            <span className="text-[11px] font-semibold tabular-nums text-slate-600">
              {totalChecks > 0 ? `${totalChecks} to review` : 'Clear'}
            </span>
          </button>

          <button
            type="button"
            onClick={onProceedToReview}
            className="w-full h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-between transition-colors shadow-xs"
          >
            <span>Review &amp; Export</span>
            <span className="inline-flex items-center gap-1 text-[11px] text-blue-100 tabular-nums">
              {totalSelectedAcrossBoard} items
              <ArrowRight className="w-3.5 h-3.5 text-white" />
            </span>
          </button>
        </div>
      </aside>

      {/* RIGHT 75% (9 of 12 cols): Active Category Prelisted Product Sheet */}
      <section className="lg:col-span-9 bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Category Header & Controls */}
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-base font-semibold text-slate-900">{activeCategoryDef.label}</h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {selectedCountsByCategory[activeCategoryDef.id]} selected
                </span>
                {activeCategoryMaterialTotal > 0 && (
                  <span className="text-xs font-semibold text-slate-900 tabular-nums">
                    · {formatCurrency(activeCategoryMaterialTotal)}
                  </span>
                )}
                {activeCategoryLabourTotal > 0 && (
                  <span className="text-xs text-slate-500 tabular-nums">
                    · {formatHours(activeCategoryLabourTotal)} labour
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">{activeCategoryDef.description}</p>
            </div>

            <button
              type="button"
              onClick={() =>
                onOpenCatalog(
                  activeCategoryDef.catalogCategory,
                  activeCategoryDef.catalogL1,
                  activeCategoryDef.catalogL2,
                  activeCategoryDef.label
                )
              }
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add from catalogue</span>
            </button>
          </div>

          {/* Search + Selected-Only Filter + Expand/Collapse All + Busbar Insulation Selector */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[210px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Filter ${activeCategoryDef.label.toLowerCase()} by description or part number...`}
                className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedOnly(false)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  !selectedOnly
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setSelectedOnly(true)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors tabular-nums ${
                  selectedOnly
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Selected ({selectedCountsByCategory[activeCategoryDef.id]})
              </button>
            </div>

            {filteredGroups.length > 1 && !isSearching && (
              <button
                type="button"
                onClick={handleToggleAllGroups}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 shrink-0"
              >
                {allVisibleCollapsed ? (
                  <>
                    <ChevronsUpDown className="w-3.5 h-3.5" />
                    <span>Expand all</span>
                  </>
                ) : (
                  <>
                    <ChevronsDownUp className="w-3.5 h-3.5" />
                    <span>Collapse all</span>
                  </>
                )}
              </button>
            )}

            {activeCategoryDef.id === 'busbars' && (
              <div className="flex items-center gap-2 ml-auto shrink-0">
                <label htmlFor="est-busbar-insulation" className="text-xs font-medium text-slate-600">
                  Insulation
                </label>
                <select
                  id="est-busbar-insulation"
                  value={parsedBoardConfig.insulationLevel || 'air'}
                  onChange={(e) =>
                    onUpdateBoardConfig(board.id, {
                      ...parsedBoardConfig,
                      insulationLevel: e.target.value,
                    })
                  }
                  className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900"
                >
                  <option value="none">None</option>
                  <option value="air">Air Insulated (0.25)</option>
                  <option value="fully">Fully Insulated (1.0)</option>
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Table Header with Dedicated Labour Column */}
        <div className="max-h-[calc(100vh-270px)] overflow-y-auto">
          <div className="sticky top-0 z-10 hidden sm:grid sm:grid-cols-12 gap-3 px-5 py-2 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 text-[11px] font-semibold text-slate-500">
            <div className="col-span-5">Component</div>
            <div className="col-span-2 text-right">Labour</div>
            <div className="col-span-1 text-right">Unit</div>
            <div className="col-span-2 text-center">Qty</div>
            <div className="col-span-2 text-right">Total</div>
          </div>

          {/* Grouped Compact Product Rows */}
          {loadingCategory && activeCatalogRows.length === 0 ? (
            <div className="p-5 space-y-2.5">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-10 rounded-lg bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : loadError && filteredGroups.length === 0 ? (
            <div className="py-12 px-5 text-center space-y-3">
              <AlertCircle className="w-5 h-5 text-amber-600 mx-auto" />
              <p className="text-xs text-slate-700">{loadError}</p>
              <button
                type="button"
                onClick={() => setRetryTick((t) => t + 1)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="py-14 px-5 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                {selectedOnly
                  ? `No ${activeCategoryDef.label.toLowerCase()} selected yet`
                  : 'No matching components'}
              </p>
              <p className="text-xs text-slate-500">
                {selectedOnly
                  ? 'Switch to All to enter quantities directly, or open the full catalogue.'
                  : 'Try a different filter term or open the full catalogue.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredGroups.map((group) => {
                const collapseKey = `${activeCategoryDef.id}:${group.label}`;
                // Automatically expand groups containing search matches
                const isCollapsed = isSearching ? false : Boolean(collapsedGroups[collapseKey]);

                return (
                  <div key={group.label}>
                    {/* Collapsible Section Heading with Selected Count */}
                    <button
                      type="button"
                      onClick={() =>
                        persistCollapsedGroups({
                          ...collapsedGroups,
                          [collapseKey]: !collapsedGroups[collapseKey],
                        })
                      }
                      className="w-full px-5 py-2 bg-slate-50/90 hover:bg-slate-100/80 flex items-center justify-between gap-2 text-left transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          {group.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        {group.selectedCount > 0 && (
                          <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 px-1.5 py-0.5 rounded">
                            {group.selectedCount} selected
                          </span>
                        )}
                        <span className="text-[11px] text-slate-500">
                          {group.rows.length} items
                        </span>
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className="divide-y divide-slate-100">
                        {group.rows.map((row) => {
                          const unitPrice = getEffectiveUnitPrice(row);
                          const lineTotal = unitPrice * row.quantity;
                          const unitLabour = Number(row.labourHours) || 0;
                          const totalLabour = unitLabour * row.quantity;
                          const locked = isRowLocked(row);
                          const isBusy = Boolean(pendingRowKeys[row.rowKey]);
                          const isSelected = row.quantity > 0;
                          const isExpanded = Boolean(expandedAssemblies[row.rowKey]);
                          const displayPart = row.partNumber
                            ? getDisplayPartNumber(row.partNumber)
                            : '';
                          const autoNote = row.boardItem
                            ? getSystemItemExplanation(row.boardItem, board.items || [])?.reason || null
                            : null;

                          return (
                            <div
                              key={row.rowKey}
                              className={`px-5 py-2.5 transition-colors ${
                                isSelected
                                  ? 'bg-blue-50/40 hover:bg-blue-50/60'
                                  : 'bg-white hover:bg-slate-50/60'
                              }`}
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-3 items-center">
                                {/* Stronger Product Name + Smaller Muted Part Number */}
                                <div className="sm:col-span-5 min-w-0">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`text-[13px] leading-snug truncate ${
                                        isSelected
                                          ? 'font-semibold text-slate-900'
                                          : 'font-medium text-slate-800'
                                      }`}
                                      title={row.description}
                                    >
                                      {row.description}
                                    </span>
                                    {row.isAutoGenerated && (
                                      <span
                                        title={
                                          autoNote ||
                                          'Automatically added by Preselection or estimating rules'
                                        }
                                        className="inline-flex items-center gap-0.5 text-[10px] font-medium text-blue-700 bg-blue-50 border border-blue-200/70 px-1.5 py-0.5 rounded shrink-0"
                                      >
                                        <Info className="w-2.5 h-2.5" />
                                        Auto
                                      </span>
                                    )}
                                    {row.isComposite && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedAssemblies((prev) => ({
                                            ...prev,
                                            [row.rowKey]: !prev[row.rowKey],
                                          }))
                                        }
                                        className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 px-1.5 py-0.5 rounded shrink-0"
                                      >
                                        <Layers className="w-2.5 h-2.5" />
                                        <span>Assembly ({row.compositeComponents.length})</span>
                                      </button>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5 tabular-nums">
                                    {displayPart && displayPart !== row.description && (
                                      <span>{displayPart}</span>
                                    )}
                                    {row.isCopperPriced && (
                                      <span className="text-amber-700 font-medium">· Copper rate</span>
                                    )}
                                  </div>
                                </div>

                                {/* Dedicated Labour Hours Column (Per-Unit vs Total) */}
                                <div className="sm:col-span-2 text-right tabular-nums">
                                  {unitLabour <= 0 ? (
                                    <span className="text-xs text-slate-300">—</span>
                                  ) : isSelected && row.quantity !== 1 ? (
                                    <div className="leading-tight">
                                      <div className="text-xs font-semibold text-slate-900">
                                        {formatHours(totalLabour)}
                                      </div>
                                      <div className="text-[10px] text-slate-400">
                                        {formatHours(unitLabour)}/ea
                                      </div>
                                    </div>
                                  ) : (
                                    <span
                                      className={`text-xs ${
                                        isSelected ? 'font-semibold text-slate-900' : 'text-slate-500'
                                      }`}
                                    >
                                      {formatHours(unitLabour)}
                                    </span>
                                  )}
                                </div>

                                {/* Unit Price */}
                                <div className="sm:col-span-1 text-right text-xs text-slate-600 tabular-nums">
                                  {formatCurrency(unitPrice)}
                                  {row.isCopperPriced ? (
                                    <span className="text-[10px] text-slate-400">/m</span>
                                  ) : null}
                                </div>

                                {/* Editable Quantity Controls with Plus/Minus Buttons */}
                                <div className="sm:col-span-2 flex justify-start sm:justify-center">
                                  {locked ? (
                                    <span
                                      title="Managed automatically from Preselection"
                                      className="text-xs font-semibold text-slate-700 tabular-nums px-2 py-1"
                                    >
                                      {row.quantity}
                                    </span>
                                  ) : (
                                    <div
                                      className={`inline-flex items-center border rounded-md bg-white overflow-hidden ${
                                        isSelected ? 'border-blue-300' : 'border-slate-200'
                                      } ${isBusy ? 'opacity-50 pointer-events-none' : ''}`}
                                    >
                                      <button
                                        type="button"
                                        disabled={row.quantity <= 0}
                                        onClick={() => handleQuantityChange(row, row.quantity - 1)}
                                        aria-label={`Decrease quantity for ${row.description}`}
                                        className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                      >
                                        <Minus className="w-3 h-3" />
                                      </button>
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        key={`${row.rowKey}-${row.quantity}`}
                                        defaultValue={row.quantity}
                                        onBlur={(e) => {
                                          const val = parseFloat(e.target.value);
                                          if (!Number.isNaN(val) && val >= 0 && val !== row.quantity) {
                                            handleQuantityChange(row, val);
                                          }
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.currentTarget.blur();
                                          }
                                        }}
                                        aria-label={`Quantity for ${row.description}`}
                                        className={`w-10 h-6 text-center text-xs tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                          isSelected
                                            ? 'font-semibold text-slate-900'
                                            : 'font-normal text-slate-400'
                                        }`}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleQuantityChange(row, row.quantity + 1)}
                                        aria-label={`Increase quantity for ${row.description}`}
                                        className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                                      >
                                        <Plus className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {/* Line Total */}
                                <div
                                  className={`sm:col-span-2 text-right text-xs tabular-nums ${
                                    isSelected ? 'font-semibold text-slate-900' : 'text-slate-300'
                                  }`}
                                >
                                  {isSelected ? formatCurrency(lineTotal) : '—'}
                                </div>
                              </div>

                              {/* Expandable Composite Component Details */}
                              {row.isComposite && isExpanded && (
                                <div className="mt-2 ml-1 px-3 py-2 rounded-md bg-white border border-slate-200">
                                  <div className="text-[11px] font-medium text-slate-600 mb-1">
                                    Composite components (added automatically)
                                  </div>
                                  <ul className="space-y-0.5">
                                    {row.compositeComponents.map((comp) => (
                                      <li
                                        key={comp.partNumber}
                                        className="flex items-center justify-between text-xs text-slate-700 tabular-nums"
                                      >
                                        <span>{comp.partNumber}</span>
                                        <span className="text-slate-500">
                                          {row.quantity > 0
                                            ? `${comp.quantity * row.quantity} total`
                                            : `${comp.quantity} per unit`}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
