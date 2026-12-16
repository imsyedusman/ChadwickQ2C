'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Plus,
  Minus,
  X,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Circle,
  MinusCircle,
  Layers,
  Info,
  RotateCcw,
  ChevronsDownUp,
  ChevronsUpDown,
  Undo2,
  Copy,
  Trash2,
  Star,
  Keyboard,
} from 'lucide-react';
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
import type { VisualBoardModel } from '@/lib/visual-board-model';
import {
  CategoryReviewStatus,
  ESTIMATING_CATEGORIES,
  EstimatingCategoryId,
  EstimatingRowModel,
  classifyBoardItemToExcelCategory,
  isEstimatingGroupExpanded,
  mapCheckToExcelCategory,
  mergeCategoryRows,
  resolveCategoryReviewState,
  setAllGroupsExpanded,
  toggleEstimatingGroupExpanded,
} from '@/lib/estimating-sheet-model';
import {
  computeActiveEstimatingViewSummary,
  filterBoardSelectedItems,
  filterUndoStackForBoard,
  groupBoardSelectedByCategory,
  popUndoEntry,
  pushUndoEntry,
  resolveEstimatingKeyboardAction,
  selectEstimatingCategoryFilterState,
  type EstimatingUndoEntry,
  type EstimatingViewFilter,
  type ManualItemRestorePayload,
} from '@/lib/estimator-productivity';
import { useCatalogShortcuts } from '@/hooks/useCatalogShortcuts';
import { CatalogProduct, normalizeBrandLabel } from '@/lib/catalog-selector-utils';
import { isAutoManaged, isPermanentManualCategory } from '@/lib/system-definitions';
import { getSystemItemExplanation } from '@/lib/system-explanations';
import { getDisplayPartNumber } from '@/lib/display-utils';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import { formatCurrency } from '@/lib/utils';
import ManualItemForm from '@/components/QuoteBuilder/ManualItemForm';

export type RequirementId = EstimatingCategoryId;

const EXPANDED_SESSION_STORAGE_KEY = 'q2c_estimating_expanded_groups_v1';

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
  categorySelectionTick?: number;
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
  onSetCategoryReview: (
    categoryId: EstimatingCategoryId,
    status: 'reviewed' | 'not_required' | null
  ) => Promise<void>;
  onOpenChecks: () => void;
  onJumpToCategory?: (categoryId: EstimatingCategoryId) => void;
  onRequestCopyItems?: (items: Item[]) => void;
  canCopyBetweenBoards?: boolean;
  focusedItemId?: string | null;
  onClearFocusedItem?: () => void;
}

export default function RequirementsEstimatorView({
  board,
  model,
  copperPricePerKg,
  activeRequirementId,
  categorySelectionTick = 0,
  onOpenCatalog,
  onAddPrelistedItem,
  onUpdateItem,
  onRemoveItem,
  onUpdateBoardConfig,
  onSetCategoryReview,
  onOpenChecks,
  onRequestCopyItems,
  canCopyBetweenBoards = false,
  focusedItemId,
  onClearFocusedItem,
}: RequirementsEstimatorViewProps) {
  const [search, setSearch] = useState('');
  const [viewFilter, setViewFilter] = useState<EstimatingViewFilter>('all');
  const [boardCategoryFilter, setBoardCategoryFilter] = useState<EstimatingCategoryId | 'all'>('all');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [expandedAssemblies, setExpandedAssemblies] = useState<Record<string, boolean>>({});
  const [pendingRowKeys, setPendingRowKeys] = useState<Record<string, boolean>>({});
  const [savingReview, setSavingReview] = useState(false);
  const [catalogCache, setCatalogCache] = useState<Record<string, CatalogProduct[]>>({});
  const [loadingCategory, setLoadingCategory] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [showManualForm, setShowManualForm] = useState(false);

  // Productivity state: bulk selection, undo stack, keyboard shortcuts help
  const [checkedItemIds, setCheckedItemIds] = useState<Record<string, boolean>>({});
  const [bulkQtyValue, setBulkQtyValue] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkRemoveConfirmOpen, setBulkRemoveConfirmOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<EstimatingUndoEntry[]>([]);
  const [undoBusy, setUndoBusy] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const { isFavourite, toggleFavourite, recordRecents } = useCatalogShortcuts();
  const selectedOnly = viewFilter === 'selected';
  const boardSelectedMode = viewFilter === 'board_selected';

  // Clear bulk selection when switching boards
  useEffect(() => {
    setCheckedItemIds({});
    setBulkQtyValue('');
  }, [board.id]);

  // Restore manually expanded groups for the current session (all groups start collapsed by default)
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(EXPANDED_SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          setExpandedGroups(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const persistExpandedGroups = (next: Record<string, boolean>) => {
    setExpandedGroups(next);
    try {
      window.sessionStorage.setItem(EXPANDED_SESSION_STORAGE_KEY, JSON.stringify(next));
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

  // Exit Board selected mode and reset category-local search when selecting a category
  const prevCatRef = useRef(activeRequirementId);
  const prevSelectionTickRef = useRef(categorySelectionTick);
  useEffect(() => {
    const categoryChanged = prevCatRef.current !== activeRequirementId;
    const selectionTriggered = prevSelectionTickRef.current !== categorySelectionTick;
    if (!categoryChanged && !selectionTriggered) return;

    const next = selectEstimatingCategoryFilterState(
      {
        activeCategoryId: prevCatRef.current,
        viewFilter,
        boardCategoryFilter,
        search,
      },
      activeRequirementId
    );
    if (next.viewFilter !== viewFilter) setViewFilter(next.viewFilter);
    if (next.boardCategoryFilter !== boardCategoryFilter) {
      setBoardCategoryFilter(next.boardCategoryFilter);
    }
    if (next.search !== search) setSearch(next.search);
    if (categoryChanged) setLoadError(null);

    prevCatRef.current = activeRequirementId;
    prevSelectionTickRef.current = categorySelectionTick;
  }, [activeRequirementId, categorySelectionTick, viewFilter, boardCategoryFilter, search]);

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

  const activeCategorySelectedCount = useMemo(() => {
    let count = 0;
    for (const item of board.items || []) {
      if (item.systemTag === 'COMPOSITE' && item.isSystemManaged) continue;
      if ((Number(item.quantity) || 0) <= 0) continue;
      if (classifyBoardItemToExcelCategory(item) === activeCategoryDef.id) {
        count++;
      }
    }
    return count;
  }, [board.items, activeCategoryDef.id]);

  const activeCategoryCheckCount = useMemo(
    () =>
      model.continuousChecks.filter(
        (c) => mapCheckToExcelCategory(c) === activeCategoryDef.id
      ).length,
    [model.continuousChecks, activeCategoryDef.id]
  );

  const activeReviewStatus: CategoryReviewStatus = useMemo(
    () => resolveCategoryReviewState(activeCategoryDef.id, board, activeCategoryCheckCount),
    [activeCategoryDef.id, board, activeCategoryCheckCount]
  );

  const allGroups = useMemo(
    () =>
      mergeCategoryRows(
        activeCategoryDef.id,
        activeCatalogRows,
        board.items || [],
        parsedBoardConfig
      ),
    [activeCategoryDef.id, activeCatalogRows, board.items, parsedBoardConfig]
  );

  // When navigated from Drawing Component Details, auto-expand the target item's group and scroll it into view
  useEffect(() => {
    if (!focusedItemId) return;
    const matchGroup = allGroups.find((g) =>
      g.rows.some((r) => r.boardItem?.id === focusedItemId)
    );
    if (!matchGroup) return;

    const groupKey = `${activeCategoryDef.id}:${matchGroup.label}`;
    setExpandedGroups((prev) => {
      if (prev[groupKey]) return prev;
      const next = { ...prev, [groupKey]: true };
      try {
        window.sessionStorage.setItem(EXPANDED_SESSION_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });

    const timer = window.setTimeout(() => {
      const el = document.getElementById(`est-row-${focusedItemId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);

    const clearTimer = window.setTimeout(() => {
      onClearFocusedItem?.();
    }, 4000);

    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(clearTimer);
    };
  }, [focusedItemId, allGroups, activeCategoryDef.id, onClearFocusedItem]);

  const incompatibleRowsCount = useMemo(
    () =>
      allGroups.reduce(
        (sum, g) => sum + g.rows.filter((r) => Boolean(r.incompatibleReason)).length,
        0
      ),
    [allGroups]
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

  const allVisibleExpanded = useMemo(() => {
    if (filteredGroups.length === 0) return false;
    return filteredGroups.every((g) =>
      isEstimatingGroupExpanded(`${activeCategoryDef.id}:${g.label}`, expandedGroups, false)
    );
  }, [filteredGroups, expandedGroups, activeCategoryDef.id]);

  const handleToggleAllGroups = () => {
    const keys = filteredGroups.map((g) => `${activeCategoryDef.id}:${g.label}`);
    persistExpandedGroups(setAllGroupsExpanded(expandedGroups, keys, !allVisibleExpanded));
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

  const getEffectiveItemUnitPrice = (item: Item): number => {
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


  const isRowLocked = (row: EstimatingRowModel): boolean => {
    const manual = isPermanentManualCategory(row.category, row.subcategory);
    if (manual) return false;
    if (row.partNumber === 'Busbar Insulation') return true;
    return isAutoManaged(row.partNumber);
  };

  const boardUndoStack = useMemo(
    () => filterUndoStackForBoard(undoStack, board.id),
    [undoStack, board.id]
  );

  const boardSelectedMatches = useMemo(
    () =>
      filterBoardSelectedItems(
        board.items || [],
        search,
        boardCategoryFilter,
        true,
        board.config
      ),
    [board.items, search, boardCategoryFilter, board.config]
  );

  const boardSelectedGroups = useMemo(
    () => groupBoardSelectedByCategory(boardSelectedMatches, getEffectiveItemUnitPrice),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boardSelectedMatches, copperPricePerKg]
  );

  const totalBoardSelectedCount = useMemo(
    () =>
      (board.items || []).filter(
        (it) => !(it.systemTag === 'COMPOSITE' && it.isSystemManaged) && Number(it.quantity || 0) > 0
      ).length,
    [board.items]
  );

  const activeViewSummary = useMemo(() => {
    const visibleSelectedRows = filteredGroups.flatMap((g) =>
      g.rows
        .filter((r) => r.quantity > 0)
        .map((r) => ({
          quantity: r.quantity,
          unitPrice: getEffectiveUnitPrice(r),
          labourHours: Number(r.labourHours) || 0,
        }))
    );
    return computeActiveEstimatingViewSummary({
      viewFilter,
      activeCategoryLabel: activeCategoryDef.label,
      boardCategoryFilter,
      categorySelectedRows: visibleSelectedRows,
      boardSelectedMatches,
      getBoardItemUnitPrice: getEffectiveItemUnitPrice,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    viewFilter,
    activeCategoryDef.label,
    boardCategoryFilter,
    filteredGroups,
    boardSelectedMatches,
    copperPricePerKg,
  ]);

  const checkedItems = useMemo(
    () =>
      (board.items || []).filter(
        (it) =>
          Boolean(checkedItemIds[it.id]) &&
          !it.isSystemManaged &&
          !isAutoManaged(it.partNumber || it.name || '')
      ),
    [board.items, checkedItemIds]
  );

  const buildRestorePayload = (item: Item): ManualItemRestorePayload => ({
    category: item.category,
    subcategory: item.subcategory ?? null,
    name: item.name,
    description: item.description ?? null,
    partNumber: item.partNumber ?? null,
    quantity: Number(item.quantity || 1),
    unitPrice: Number(item.unitPrice || 0),
    labourHours: Number(item.labourHours || 0),
    notes: item.notes ?? null,
    isSheetmetal: Boolean(item.isSheetmetal),
    productFrame: (item as any).productFrame ?? null,
    mccbVariant: (item as any).mccbVariant ?? null,
  });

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
          const snapshot = buildRestorePayload(row.boardItem);
          await onRemoveItem(row.boardItem.id);
          setUndoStack((prev) =>
            pushUndoEntry(prev, {
              id: `undo-${Date.now()}-${Math.random()}`,
              kind: 'remove',
              label: `Remove ${row.description}`,
              boardId: board.id,
              createdAt: Date.now(),
              removedItems: [snapshot],
            })
          );
        } else {
          const prevQty = row.quantity;
          await onUpdateItem(row.boardItem.id, { quantity: safeQty });
          setUndoStack((prev) =>
            pushUndoEntry(prev, {
              id: `undo-${Date.now()}-${Math.random()}`,
              kind: 'update_qty',
              label: `Change ${row.description} qty (${prevQty} → ${safeQty})`,
              boardId: board.id,
              createdAt: Date.now(),
              changes: [{ itemId: row.boardItem!.id, prevQuantity: prevQty, nextQuantity: safeQty }],
            })
          );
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
        void recordRecents([
          {
            partNumber: row.partNumber || row.description,
            catalogItemId: row.catalogProduct?.id ?? null,
            description: row.description,
            brand: row.brand ?? null,
            category: row.category || activeCategoryDef.catalogCategory,
            subcategory: row.subcategory ?? null,
            unitPrice,
            labourHours: row.labourHours,
            updatedAt: row.catalogProduct?.updatedAt ?? null,
          },
        ]);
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

  const handleUndo = async () => {
    if (undoBusy || boardUndoStack.length === 0) return;
    const { entry } = popUndoEntry(boardUndoStack);
    if (!entry) return;

    setUndoBusy(true);
    try {
      if (entry.kind === 'update_qty') {
        for (const ch of entry.changes) {
          if (ch.prevQuantity <= 0) {
            await onRemoveItem(ch.itemId);
          } else {
            await onUpdateItem(ch.itemId, { quantity: ch.prevQuantity });
          }
        }
      } else if (entry.kind === 'remove') {
        for (const item of entry.removedItems) {
          await onAddPrelistedItem(item as Partial<Item>);
        }
      } else if (entry.kind === 'add') {
        for (const id of entry.createdItemIds) {
          await onRemoveItem(id);
        }
      }
      setUndoStack((prev) => prev.filter((e) => e.id !== entry.id));
      toast.success(`Undid: ${entry.label}`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not undo last change');
    } finally {
      setUndoBusy(false);
    }
  };

  const handleBulkApplyQty = async () => {
    const qty = parseFloat(bulkQtyValue);
    if (Number.isNaN(qty) || qty <= 0 || checkedItems.length === 0 || bulkBusy) {
      toast.error('Enter a positive quantity to apply');
      return;
    }
    setBulkBusy(true);
    try {
      const changes = checkedItems.map((it) => ({
        itemId: it.id,
        prevQuantity: Number(it.quantity || 0),
        nextQuantity: qty,
      }));
      for (const it of checkedItems) {
        await onUpdateItem(it.id, { quantity: qty });
      }
      setUndoStack((prev) =>
        pushUndoEntry(prev, {
          id: `undo-${Date.now()}-${Math.random()}`,
          kind: 'update_qty',
          label: `Bulk set qty to ${qty} (${checkedItems.length} items)`,
          boardId: board.id,
          createdAt: Date.now(),
          changes,
        })
      );
      setBulkQtyValue('');
      setCheckedItemIds({});
      toast.success(`Updated quantity to ${qty} for ${checkedItems.length} items`);
    } catch (err: any) {
      toast.error(err?.message || 'Bulk quantity update failed');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkRemoveConfirmed = async () => {
    if (checkedItems.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const removedSnapshots = checkedItems.map(buildRestorePayload);
      for (const it of checkedItems) {
        await onRemoveItem(it.id);
      }
      setUndoStack((prev) =>
        pushUndoEntry(prev, {
          id: `undo-${Date.now()}-${Math.random()}`,
          kind: 'remove',
          label: `Remove ${checkedItems.length} item${checkedItems.length === 1 ? '' : 's'}`,
          boardId: board.id,
          createdAt: Date.now(),
          removedItems: removedSnapshots,
        })
      );
      setCheckedItemIds({});
      setBulkRemoveConfirmOpen(false);
      toast.success(`Removed ${removedSnapshots.length} selected item${removedSnapshots.length === 1 ? '' : 's'}`);
    } catch (err: any) {
      toast.error(err?.message || 'Bulk removal failed');
    } finally {
      setBulkBusy(false);
    }
  };

  // Safe global keyboard shortcuts (/, Ctrl+Z, ?)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || '').toLowerCase();
      const inTextInput = tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(target?.isContentEditable);
      const isQtyInput = Boolean(target?.getAttribute?.('data-qty-input-index') !== null && target?.getAttribute?.('data-qty-input-index') !== '');
      const inDialog = Boolean(target?.closest?.('[role="dialog"]')) || bulkRemoveConfirmOpen;

      const action = resolveEstimatingKeyboardAction({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        inTextInput,
        inDialog,
        isQtyInput,
      });

      if (action === 'focus_search') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (action === 'undo' && boardUndoStack.length > 0) {
        e.preventDefault();
        void handleUndo();
      } else if (action === 'toggle_shortcuts_help') {
        e.preventDefault();
        setShortcutsHelpOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardUndoStack.length, bulkRemoveConfirmOpen, undoBusy]);

  const handleQtyKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, idx: number) => {
    const action = resolveEstimatingKeyboardAction({
      key: e.key,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      shiftKey: e.shiftKey,
      inTextInput: true,
      inDialog: false,
      isQtyInput: true,
    });
    if (action === 'next_qty_input') {
      e.preventDefault();
      e.currentTarget.blur();
      const next = document.querySelector<HTMLInputElement>(`input[data-qty-input-index="${idx + 1}"]`);
      if (next) {
        next.focus();
        next.select();
      }
    } else if (action === 'prev_qty_input') {
      e.preventDefault();
      e.currentTarget.blur();
      const prev = document.querySelector<HTMLInputElement>(`input[data-qty-input-index="${idx - 1}"]`);
      if (prev) {
        prev.focus();
        prev.select();
      }
    } else if (action === 'blur_input') {
      e.currentTarget.blur();
    }
  };

  const handleReviewAction = async (nextStatus: 'reviewed' | 'not_required' | null) => {
    if (savingReview) return;
    setSavingReview(true);
    try {
      await onSetCategoryReview(activeCategoryDef.id, nextStatus);
    } finally {
      setSavingReview(false);
    }
  };

  return (
    <section className="bg-card border border-border rounded-xl font-sans min-w-0 overflow-hidden">
      {/* Category Header, Explicit Review Controls & Catalogue Trigger */}
      <div className="px-5 py-4 border-b border-border space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl tracking-tight font-semibold text-foreground">{activeViewSummary.heading}</h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {activeViewSummary.selectedCount} selected
              </span>
            </div>
            <div
              className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums"
              aria-label={boardSelectedMode ? 'Board selected totals' : 'Category totals'}
            >
              <span>Material <strong className="font-semibold text-foreground">{formatCurrency(activeViewSummary.materialTotal)}</strong></span>
              <span>Labour <strong className="font-semibold text-foreground">{formatHours(activeViewSummary.labourTotal)}</strong></span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 [&>button]:whitespace-nowrap">
            {/* Explicit Category Review State Controls (shown in category views) */}
            {!boardSelectedMode && (activeReviewStatus === 'needs_attention' ? (
              <button
                type="button"
                onClick={onOpenChecks}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100/70"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>
                  Needs attention ({activeCategoryCheckCount})
                </span>
              </button>
            ) : activeReviewStatus === 'reviewed' ? (
              <button
                type="button"
                disabled={savingReview}
                onClick={() => handleReviewAction(null)}
                title="Click to clear review status"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Reviewed</span>
              </button>
            ) : activeReviewStatus === 'not_required' ? (
              <button
                type="button"
                disabled={savingReview}
                onClick={() => handleReviewAction(null)}
                title="Click to clear status"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-muted text-xs font-medium text-foreground/85 hover:bg-muted disabled:opacity-50"
              >
                <MinusCircle className="w-3.5 h-3.5" />
                <span>Not required</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={() => handleReviewAction('reviewed')}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-emerald-50 dark:bg-emerald-950/40 hover:border-emerald-300 hover:text-emerald-700 dark:text-emerald-300 disabled:opacity-50"
                >
                  <Circle className="w-3.5 h-3.5" />
                  <span>Mark reviewed</span>
                </button>
                {activeCategorySelectedCount === 0 && (
                  <button
                    type="button"
                    disabled={savingReview}
                    onClick={() => handleReviewAction('not_required')}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <MinusCircle className="w-3.5 h-3.5" />
                    <span>Not required</span>
                  </button>
                )}
              </>
            ))}

            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium transition-colors ${
                showManualForm
                  ? 'border-blue-300 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-input bg-card text-foreground hover:bg-muted/60'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Manual item</span>
            </button>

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
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary hover:bg-[var(--brand-action-hover)] text-primary-foreground text-xs font-semibold transition-colors shadow-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add from catalogue</span>
            </button>
          </div>
        </div>

        {/* Search + 3-Way Scope Filter + Undo + Expand/Collapse + Shortcuts Help + Busbar Insulation */}
        <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                boardSelectedMode
                  ? 'Search all selected items across this board... (press /)'
                  : `Filter ${activeCategoryDef.label.toLowerCase()} by description or part number... (press /)`
              }
              className="w-full h-9 pl-8 pr-7 rounded-md border border-input bg-muted/50 text-xs text-foreground placeholder:text-muted-foreground focus:bg-card focus:outline-2 focus:outline-blue-700"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex bg-muted p-0.5 rounded-lg border border-border shrink-0">
            <button
              type="button"
              onClick={() => setViewFilter('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                viewFilter === 'all'
                  ? 'bg-card text-foreground shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('selected')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors tabular-nums ${
                viewFilter === 'selected'
                  ? 'bg-card text-foreground shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Selected ({activeCategorySelectedCount})
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('board_selected')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors tabular-nums ${
                viewFilter === 'board_selected'
                  ? 'bg-card text-blue-700 dark:text-blue-300 shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Board selected ({totalBoardSelectedCount})
            </button>
          </div>

          {boardSelectedMode && (
            <select
              aria-label="Filter board selected by category"
              value={boardCategoryFilter}
              onChange={(e) => setBoardCategoryFilter(e.target.value as EstimatingCategoryId | 'all')}
              className="h-8 px-2.5 rounded-lg border border-input bg-card text-xs text-foreground shrink-0"
            >
              <option value="all">All categories</option>
              {ESTIMATING_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}

          {boardUndoStack.length > 0 && (
            <button
              type="button"
              disabled={undoBusy}
              onClick={handleUndo}
              title={`Undo: ${boardUndoStack[boardUndoStack.length - 1].label} (Ctrl+Z)`}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 disabled:opacity-50 shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
          )}

          {!boardSelectedMode && filteredGroups.length > 0 && !isSearching && (
            <button
              type="button"
              onClick={handleToggleAllGroups}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground shrink-0"
            >
              {allVisibleExpanded ? (
                <>
                  <ChevronsDownUp className="w-3.5 h-3.5" />
                  <span>Collapse all</span>
                </>
              ) : (
                <>
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                  <span>Expand all</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShortcutsHelpOpen((v) => !v)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border text-xs transition-colors shrink-0 ${
              shortcutsHelpOpen
                ? 'border-blue-300 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>

          {activeCategoryDef.id === 'busbars' && !boardSelectedMode && (
            <div className="flex items-center gap-2 ml-auto shrink-0">
              <label htmlFor="est-busbar-insulation" className="text-xs font-medium text-muted-foreground">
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
                className="h-8 px-2.5 rounded-lg border border-input bg-card text-xs font-medium text-foreground"
              >
                <option value="none">None</option>
                <option value="air">Air Insulated (0.25)</option>
                <option value="fully">Fully Insulated (1.0)</option>
              </select>
            </div>
          )}
        </div>

        {/* Compact Keyboard Shortcuts Strip (Toggled via ? or button) */}
        {shortcutsHelpOpen && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-muted/50 border border-border text-[11px] text-muted-foreground">
            <div className="flex flex-wrap items-center gap-3">
              <span><strong className="text-foreground">/</strong> Focus filter</span>
              <span><strong className="text-foreground">Enter / ↓</strong> Next quantity</span>
              <span><strong className="text-foreground">↑</strong> Previous quantity</span>
              <span><strong className="text-foreground">Ctrl+Z</strong> Undo manual change</span>
              <span><strong className="text-foreground">?</strong> Toggle shortcuts</span>
            </div>
            <button
              type="button"
              onClick={() => setShortcutsHelpOpen(false)}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Close shortcuts help"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Contextual Bulk Action Bar (Only appears when 1+ manual selected items are ticked) */}
        {checkedItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 text-xs">
            <span className="font-semibold text-blue-900 dark:text-blue-300 tabular-nums">
              {checkedItems.length} selected
            </span>
            <div className="flex items-center gap-1.5 ml-1">
              <input
                type="number"
                min={1}
                step="any"
                value={bulkQtyValue}
                onChange={(e) => setBulkQtyValue(e.target.value)}
                placeholder="Set qty"
                aria-label="Bulk quantity value"
                className="w-20 h-7 px-2 rounded-md border border-blue-300 bg-card text-xs text-foreground tabular-nums"
              />
              <button
                type="button"
                disabled={bulkBusy || !bulkQtyValue}
                onClick={handleBulkApplyQty}
                className="h-7 px-2.5 rounded-md bg-primary hover:bg-[var(--brand-action-hover)] disabled:opacity-50 text-xs font-medium text-primary-foreground"
              >
                Apply qty
              </button>
            </div>
            {canCopyBetweenBoards && onRequestCopyItems && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => onRequestCopyItems(checkedItems)}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-blue-300 bg-card hover:bg-blue-50 dark:bg-blue-950/40 text-xs font-medium text-blue-800 dark:text-blue-300"
              >
                <Copy className="w-3 h-3" />
                <span>Copy to board</span>
              </button>
            )}
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setBulkRemoveConfirmOpen(true)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-red-200 dark:border-red-800/60 bg-card hover:bg-red-50 dark:bg-red-950/40 text-xs font-medium text-red-700 dark:text-red-300"
            >
              <Trash2 className="w-3 h-3" />
              <span>Remove selected</span>
            </button>
            <button
              type="button"
              onClick={() => setCheckedItemIds({})}
              className="ml-auto text-xs text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Inline Manual Item Creation Form (reuses Classic ManualItemForm & Other category contract) */}
      {showManualForm && (
        <div className="px-5 pt-4 pb-1 bg-muted/50 border-b border-border">
          <ManualItemForm
            onSave={async (data) => {
              await onAddPrelistedItem({
                category: 'Other',
                name: data.partNumber || data.description,
                description: data.description,
                unitPrice: data.unitPrice,
                labourHours: data.labourHours,
                quantity: data.quantity,
                partNumber: data.partNumber || null,
                subcategory: data.type === 'Price Adjustment' ? 'Price Adjustment' : undefined,
              });
              setShowManualForm(false);
              toast.success(
                data.type === 'Price Adjustment'
                  ? `Added price adjustment "${data.description}"`
                  : `Added manual item "${data.description}"`
              );
            }}
            onCancel={() => setShowManualForm(false)}
          />
        </div>
      )}

      {/* Incompatible Preselection Review Notice (Never hides existing selected items) */}
      {incompatibleRowsCount > 0 && (
        <div className="px-5 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            {incompatibleRowsCount} selected item{incompatibleRowsCount === 1 ? '' : 's'} do not match the current{' '}
            <strong>{parsedBoardConfig.enclosureType || 'board'}</strong> preselection. Review or set quantity to 0 to remove.
          </span>
        </div>
      )}

      {/* Sticky Table Header with Dedicated Labour Column */}
      <div className="max-h-[calc(100vh-270px)] overflow-y-auto">
        <div className="sticky top-0 z-10 bg-card">
        <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_75px_80px_96px_90px] gap-2 px-5 py-2 bg-muted/50 border-b border-border text-[11px] font-semibold text-muted-foreground">
          <div>Component / part number</div>
          <div className="text-right">Labour</div>
          <div className="text-right">Unit cost</div>
          <div className="text-center">Qty</div>
          <div className="text-right">Total</div>
        </div>
        </div>

        {/* Grouped Compact Product Rows */}
        {boardSelectedMode ? (
          boardSelectedGroups.length === 0 ? (
            <div className="py-14 px-5 text-center space-y-2">
              <p className="text-sm font-medium text-foreground/85">No matching selected items on this board</p>
              <p className="text-xs text-muted-foreground">
                Clear the search or switch to All to add components.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {(() => {
                let qtyInputIdx = 0;
                return boardSelectedGroups.map((catGroup) => (
                  <div key={catGroup.categoryId}>
                    <div className="px-5 py-2 bg-muted/50 border-b border-border flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {catGroup.categoryLabel}
                      </span>
                      <div className="flex items-center gap-3 shrink-0 text-[11px] text-muted-foreground tabular-nums">
                        <span className="font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60 px-1.5 py-0.5 rounded">
                          {catGroup.items.length} selected
                        </span>
                        <span>{formatCurrency(catGroup.materialTotal)}</span>
                        <span>{formatHours(catGroup.labourTotal)}</span>
                      </div>
                    </div>
                    <div className="divide-y divide-border">
                      {catGroup.items.map((match) => {
                        const it = match.item;
                        const qty = Number(it.quantity || 0);
                        const unitPrice = getEffectiveItemUnitPrice(it);
                        const unitLabour = Number(it.labourHours || 0);
                        const totalLabour = unitLabour * qty;
                        const displayPart = getDisplayPartNumber(it.partNumber || it.name || '');
                        const checked = Boolean(checkedItemIds[it.id]);
                        const inputIdx = !match.isAutoGenerated ? qtyInputIdx++ : -1;
                        return (
                          <div
                            key={it.id}
                            className="px-5 py-2.5 bg-blue-50/30 dark:bg-blue-950/40 hover:bg-blue-50/50 dark:bg-blue-950/40 transition-colors"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_75px_80px_96px_90px] gap-2 items-center">
                              <div className="min-w-0 flex items-start gap-2">
                                {!match.isAutoGenerated ? (
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setCheckedItemIds((prev) => ({
                                        ...prev,
                                        [it.id]: e.target.checked,
                                      }))
                                    }
                                    aria-label={`Select ${it.description || it.name} for bulk action`}
                                    className="mt-1 rounded border-input text-blue-600 dark:text-blue-400 shrink-0"
                                  />
                                ) : (
                                  <span className="w-3.5 shrink-0" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[13px] font-semibold text-foreground break-words min-w-0">
                                      {it.description || it.name}
                                    </span>
                                    {match.isAutoGenerated && (
                                      <span title="Automatically managed" className="text-[11px] text-muted-foreground shrink-0">
                                        Auto
                                      </span>
                                    )}
                                    {match.incompatibleReason && (
                                      <span
                                        title={match.incompatibleReason}
                                        className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 px-1.5 py-0.5 rounded shrink-0"
                                      >
                                        <AlertTriangle className="w-2.5 h-2.5" />
                                        Review
                                      </span>
                                    )}
                                  </div>
                                  {(displayPart && displayPart !== (it.description || it.name)) || it.isCopperPriced ? (
                                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                                      {displayPart && displayPart !== (it.description || it.name) && (
                                        <span>{displayPart}</span>
                                      )}
                                      {it.isCopperPriced && (
                                        <span className="text-amber-700 dark:text-amber-300 font-medium">· Copper rate</span>
                                      )}
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                              <div className="text-right tabular-nums">
                                {unitLabour <= 0 ? (
                                  <span className="text-xs text-slate-300">—</span>
                                ) : qty !== 1 ? (
                                  <div className="leading-tight">
                                    <div className="text-xs font-semibold text-foreground">
                                      {formatHours(totalLabour)}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {formatHours(unitLabour)}/ea
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-xs font-semibold text-foreground">
                                    {formatHours(unitLabour)}
                                  </span>
                                )}
                              </div>
                              <div className="text-right text-xs tabular-nums text-muted-foreground">
                                {formatCurrency(unitPrice)}
                                {it.isCopperPriced ? (
                                  <span className="text-[10px] text-muted-foreground">/m</span>
                                ) : null}
                              </div>
                              <div className="flex justify-start sm:justify-center">
                                {match.isAutoGenerated ? (
                                  <span className="text-xs font-semibold text-foreground/85 tabular-nums">{qty}</span>
                                ) : (
                                  <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    data-qty-input-index={inputIdx}
                                    key={`bsel-${it.id}-${qty}`}
                                    defaultValue={qty}
                                    onBlur={(e) => {
                                      const val = parseFloat(e.target.value);
                                      if (!Number.isNaN(val) && val >= 0 && val !== qty) {
                                        void (val <= 0 ? onRemoveItem(it.id) : onUpdateItem(it.id, { quantity: val }));
                                      }
                                    }}
                                    onKeyDown={(e) => handleQtyKeyDown(e, inputIdx)}
                                    aria-label={`Quantity for ${it.description || it.name}`}
                                    className="w-14 h-7 text-center text-xs font-semibold rounded-md border border-blue-300 bg-card tabular-nums"
                                  />
                                )}
                              </div>
                              <div className="text-right text-xs font-semibold text-foreground tabular-nums">
                                {formatCurrency(unitPrice * qty)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ));
              })()}
            </div>
          )
        ) : loadingCategory && activeCatalogRows.length === 0 ? (
          <div className="p-5 space-y-2.5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 rounded-lg bg-muted animate-pulse" />
            ))}
          </div>
        ) : loadError && filteredGroups.length === 0 ? (
          <div className="py-12 px-5 text-center space-y-3">
            <AlertCircle className="w-5 h-5 text-amber-600 mx-auto" />
            <p className="text-xs text-foreground/85">{loadError}</p>
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-input bg-card text-xs font-medium text-foreground hover:bg-muted/60"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="py-14 px-5 text-center space-y-2">
            <p className="text-sm font-medium text-foreground/85">
              {selectedOnly
                ? `No ${activeCategoryDef.label.toLowerCase()} selected yet`
                : 'No matching components'}
            </p>
            <p className="text-xs text-muted-foreground">
              {selectedOnly
                ? 'Switch to All to enter quantities directly, or open the full catalogue.'
                : 'Try a different filter term or open the full catalogue.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {filteredGroups.map((group) => {
              const groupKey = `${activeCategoryDef.id}:${group.label}`;
              // Collapsed by default; auto-expands during search without mutating manual state
              const isExpanded = isEstimatingGroupExpanded(groupKey, expandedGroups, isSearching);

              return (
                <div key={group.label}>
                  {/* Collapsible Section Heading with Selected Count */}
                  <button
                    type="button"
                    onClick={() =>
                      persistExpandedGroups(toggleEstimatingGroupExpanded(expandedGroups, groupKey))
                    }
                    className="w-full px-5 py-2 bg-muted/50 hover:bg-muted flex items-center justify-between gap-2 text-left transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-foreground truncate">
                        {group.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      {group.selectedCount > 0 && (
                        <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60 px-1.5 py-0.5 rounded">
                          {group.selectedCount} selected
                        </span>
                      )}
                      <span className="text-[11px] text-muted-foreground">
                        {group.rows.length} items
                      </span>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="divide-y divide-border">
                      {group.rows.map((row, rowIdx) => {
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
                        const starred = isFavourite(row.partNumber || row.description);
                        const isChecked = Boolean(row.boardItem && checkedItemIds[row.boardItem.id]);

                        const isFocused = Boolean(
                          focusedItemId && row.boardItem?.id === focusedItemId
                        );

                        return (
                          <div
                            key={row.rowKey}
                            id={row.boardItem ? `est-row-${row.boardItem.id}` : undefined}
                            className={`px-5 py-2.5 transition-colors ${
                              isFocused
                                ? 'bg-blue-50 dark:bg-blue-950/40 ring-1 ring-inset ring-blue-400'
                                : isSelected
                                ? 'bg-blue-50/40 dark:bg-blue-950/40 hover:bg-blue-50/60 dark:bg-blue-950/40'
                                : 'bg-card hover:bg-muted/60'
                            }`}
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_75px_80px_96px_90px] gap-2 items-center">
                              {/* Stronger Product Name + Smaller Muted Part Number */}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {isSelected && row.boardItem && !locked && (
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={(e) =>
                                        setCheckedItemIds((prev) => ({
                                          ...prev,
                                          [row.boardItem!.id]: e.target.checked,
                                        }))
                                      }
                                      aria-label={`Select ${row.description} for bulk action`}
                                      className="rounded border-input text-blue-600 dark:text-blue-400 shrink-0"
                                    />
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void toggleFavourite({
                                        partNumber: row.partNumber || row.description,
                                        catalogItemId: row.catalogProduct?.id ?? null,
                                        description: row.description,
                                        brand: row.brand ?? null,
                                        category: row.category || activeCategoryDef.catalogCategory,
                                        subcategory: row.subcategory ?? null,
                                        unitPrice,
                                        labourHours: row.labourHours,
                                        updatedAt: row.catalogProduct?.updatedAt ?? null,
                                      })
                                    }
                                    aria-label={starred ? `Remove ${row.description} from favourites` : `Save ${row.description} to favourites`}
                                    title={starred ? 'Remove from favourites' : 'Save to favourites'}
                                    className={`p-0.5 rounded transition-colors shrink-0 ${
                                      starred ? 'text-amber-500 hover:text-amber-600' : 'text-slate-300 hover:text-amber-500'
                                    }`}
                                  >
                                    <Star className={`w-3 h-3 ${starred ? 'fill-amber-400' : ''}`} />
                                  </button>
                                  <span
                                    className={`text-[13px] leading-snug break-words min-w-0 ${
                                      isSelected
                                        ? 'font-semibold text-foreground'
                                        : 'font-medium text-foreground'
                                    }`}
                                    title={row.description}
                                  >
                                    {row.description}
                                  </span>
                                  {row.incompatibleReason && (
                                    <span
                                      title={row.incompatibleReason}
                                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 px-1.5 py-0.5 rounded shrink-0"
                                    >
                                      <AlertTriangle className="w-2.5 h-2.5" />
                                      Review
                                    </span>
                                  )}
                                  {row.isAutoGenerated && (
                                    <span
                                      title={
                                        autoNote ||
                                        'Automatically added by Preselection or estimating rules'
                                      }
                                      className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground shrink-0"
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
                                      className="inline-flex items-center gap-1 text-[10px] font-medium text-foreground/85 bg-muted hover:bg-muted px-1.5 py-0.5 rounded shrink-0"
                                    >
                                      <Layers className="w-2.5 h-2.5" />
                                      <span>Assembly ({row.compositeComponents.length})</span>
                                    </button>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                                  {displayPart && displayPart !== row.description && (
                                    <span>{displayPart}</span>
                                  )}
                                  {row.isCopperPriced && (
                                    <span className="text-amber-700 dark:text-amber-300 font-medium">· Copper rate</span>
                                  )}
                                </div>
                              </div>

                              {/* Dedicated Labour Hours Column (Per-Unit vs Total) */}
                              <div className="text-right tabular-nums">
                                {unitLabour <= 0 ? (
                                  <span className="text-xs text-slate-300">—</span>
                                ) : isSelected && row.quantity !== 1 ? (
                                  <div className="leading-tight">
                                    <div className="text-xs font-semibold text-foreground">
                                      {formatHours(totalLabour)}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {formatHours(unitLabour)}/ea
                                    </div>
                                  </div>
                                ) : (
                                  <span
                                    className={`text-xs ${
                                      isSelected ? 'font-semibold text-foreground' : 'text-muted-foreground'
                                    }`}
                                  >
                                    {formatHours(unitLabour)}
                                  </span>
                                )}
                              </div>

                              {/* Unit Price */}
                              <div className="text-right text-xs text-muted-foreground tabular-nums">
                                {formatCurrency(unitPrice)}
                                {row.isCopperPriced ? (
                                  <span className="text-[10px] text-muted-foreground">/m</span>
                                ) : null}
                              </div>

                              {/* Editable Quantity Controls with Plus/Minus Buttons */}
                              <div className="flex justify-start sm:justify-center">
                                {locked ? (
                                  <span
                                    title="Managed automatically from Preselection"
                                    className="text-xs font-semibold text-foreground/85 tabular-nums px-2 py-1"
                                  >
                                    {row.quantity}
                                  </span>
                                ) : (
                                  <div
                                    className={`inline-flex items-center border rounded-md bg-card overflow-hidden ${
                                      isSelected ? 'border-ring/50' : 'border-input'
                                    } ${isBusy ? 'opacity-50 pointer-events-none' : ''}`}
                                  >
                                    <button
                                      type="button"
                                      disabled={isBusy || row.quantity <= 0}
                                      onClick={() => handleQuantityChange(row, row.quantity - 1)}
                                      aria-label={`Decrease quantity for ${row.description}`}
                                      className="w-6 h-6 flex items-center justify-center text-foreground enabled:hover:bg-muted disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                                    >
                                      <Minus className="w-3 h-3" />
                                    </button>
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      disabled={isBusy}
                                      data-qty-input-index={rowIdx}
                                      key={`${row.rowKey}-${row.quantity}`}
                                      defaultValue={row.quantity}
                                      onBlur={(e) => {
                                        const val = parseFloat(e.target.value);
                                        if (!Number.isNaN(val) && val >= 0 && val !== row.quantity) {
                                          handleQuantityChange(row, val);
                                        }
                                      }}
                                      onKeyDown={(e) => handleQtyKeyDown(e, rowIdx)}
                                      aria-label={`Quantity for ${row.description}`}
                                      className={`w-10 h-6 text-center text-xs tabular-nums bg-transparent disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                        isSelected
                                          ? 'font-semibold text-foreground'
                                          : 'font-normal text-muted-foreground'
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleQuantityChange(row, row.quantity + 1)}
                                      aria-label={`Increase quantity for ${row.description}`}
                                      className="w-6 h-6 flex items-center justify-center text-foreground enabled:hover:bg-muted disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                                    >
                                      <Plus className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Line Total */}
                              <div
                                className={`text-right text-xs tabular-nums ${
                                  isSelected ? 'font-semibold text-foreground' : 'text-slate-300'
                                }`}
                              >
                                {isSelected ? formatCurrency(lineTotal) : '—'}
                              </div>
                            </div>

                            {/* Expandable Composite Component Details */}
                            {row.isComposite && isExpanded && (
                              <div className="mt-2 ml-1 px-3 py-2 rounded-md bg-card border border-border">
                                <div className="text-[11px] font-medium text-muted-foreground mb-1">
                                  Composite components (added automatically)
                                </div>
                                <ul className="space-y-0.5">
                                  {row.compositeComponents.map((comp) => (
                                    <li
                                      key={comp.partNumber}
                                      className="flex items-center justify-between text-xs text-foreground/85 tabular-nums"
                                    >
                                      <span>{comp.partNumber}</span>
                                      <span className="text-muted-foreground">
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

      {/* Explicit Confirmation Dialog for Bulk Removal */}
      <Dialog open={bulkRemoveConfirmOpen} onOpenChange={setBulkRemoveConfirmOpen}>
        <DialogContent className="q2c-estimating sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Remove {checkedItems.length} selected items?</DialogTitle>
            <DialogDescription className="text-xs">
              This will remove the selected manual items from <strong>{board.name}</strong> and reconcile
              dependent accessories and busbar insulation. You can undo this immediately afterwards.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setBulkRemoveConfirmOpen(false)}
              className="h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={handleBulkRemoveConfirmed}
              className="h-8 px-3.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-xs font-medium text-white"
            >
              Remove {checkedItems.length} item{checkedItems.length === 1 ? '' : 's'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
