/**
 * Pure, browser-safe estimator productivity helpers:
 * - Account-level favourite & recently used catalogue shortcuts
 * - Catalogue price freshness indicators from actual CatalogItem.updatedAt metadata
 * - Cross-board component copy planning with Custom/Cubic compatibility review
 * - Scoped undo stack for recent manual estimating mutations
 * - Board-wide selected items search & filtering across all 6 categories
 * - Safe keyboard shortcut & quantity input navigation resolution
 * - Reusable board template snapshot builder
 */
import type { Board, Item } from '@/context/QuoteContext';
import {
  ESTIMATING_CATEGORIES,
  EstimatingCategoryId,
  classifyBoardItemToExcelCategory,
  getEstimatingGroupLabel,
  getPreselectionIncompatibility,
} from '@/lib/estimating-sheet-model';
import { isAutoManaged } from '@/lib/system-definitions';

// ============================================================================
// 1. Account-Level Favourites & Recently Used Catalogue Shortcuts
// ============================================================================

export interface SavedCatalogShortcut {
  partNumber: string;
  catalogItemId?: string | null;
  description: string;
  brand?: string | null;
  category: string;
  subcategory?: string | null;
  unitPrice: number;
  labourHours: number;
  updatedAt?: string | null;
  usedAt?: string | null;
}

export interface UserCatalogShortcuts {
  favourites: SavedCatalogShortcut[];
  recents: SavedCatalogShortcut[];
}

const MAX_FAVOURITES = 50;
const MAX_RECENTS = 20;

function sanitizeShortcut(raw: unknown): SavedCatalogShortcut | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const partNumber = String(obj.partNumber || '').trim();
  if (!partNumber) return null;
  return {
    partNumber,
    catalogItemId: typeof obj.catalogItemId === 'string' ? obj.catalogItemId : null,
    description: String(obj.description || partNumber).trim(),
    brand: typeof obj.brand === 'string' ? obj.brand : null,
    category: String(obj.category || 'Switchboard').trim(),
    subcategory: typeof obj.subcategory === 'string' ? obj.subcategory : null,
    unitPrice: Number.isFinite(Number(obj.unitPrice)) ? Number(obj.unitPrice) : 0,
    labourHours: Number.isFinite(Number(obj.labourHours)) ? Number(obj.labourHours) : 0,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
    usedAt: typeof obj.usedAt === 'string' ? obj.usedAt : null,
  };
}

function dedupeShortcuts(list: unknown[], max: number): SavedCatalogShortcut[] {
  const seen = new Set<string>();
  const out: SavedCatalogShortcut[] = [];
  for (const item of list) {
    const clean = sanitizeShortcut(item);
    if (!clean) continue;
    const key = clean.partNumber.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

export function normalizeShortcutsPayload(raw: unknown): UserCatalogShortcuts {
  if (!raw || typeof raw !== 'object') {
    return { favourites: [], recents: [] };
  }
  const obj = raw as Record<string, unknown>;
  return {
    favourites: Array.isArray(obj.favourites) ? dedupeShortcuts(obj.favourites, MAX_FAVOURITES) : [],
    recents: Array.isArray(obj.recents) ? dedupeShortcuts(obj.recents, MAX_RECENTS) : [],
  };
}

export function toggleFavouriteShortcut(
  current: SavedCatalogShortcut[],
  product: SavedCatalogShortcut,
  max = MAX_FAVOURITES
): SavedCatalogShortcut[] {
  const clean = sanitizeShortcut(product);
  if (!clean) return current;
  const key = clean.partNumber.toUpperCase();
  const exists = current.some((f) => f.partNumber.toUpperCase() === key);
  if (exists) {
    return current.filter((f) => f.partNumber.toUpperCase() !== key);
  }
  return [{ ...clean, usedAt: new Date().toISOString() }, ...current].slice(0, max);
}

export function recordRecentShortcut(
  current: SavedCatalogShortcut[],
  product: SavedCatalogShortcut,
  max = MAX_RECENTS
): SavedCatalogShortcut[] {
  const clean = sanitizeShortcut(product);
  if (!clean) return current;
  const key = clean.partNumber.toUpperCase();
  const filtered = current.filter((r) => r.partNumber.toUpperCase() !== key);
  return [{ ...clean, usedAt: new Date().toISOString() }, ...filtered].slice(0, max);
}

// ============================================================================
// 2. Catalogue Price Freshness Indicators (Strictly Actual Metadata)
// ============================================================================

export type PriceFreshnessStatus = 'fresh' | 'aging' | 'stale' | 'unknown';

export interface PriceFreshnessInfo {
  status: PriceFreshnessStatus;
  label: string;
  shortLabel: string;
  ageDays: number | null;
  updatedAtIso: string | null;
  priceChangedFromCatalog: boolean;
  catalogPriceDelta: number | null;
}

export function getCatalogPriceFreshness(
  updatedAt?: string | Date | null,
  now: Date = new Date(),
  boardUnitPrice?: number | null,
  catalogUnitPrice?: number | null
): PriceFreshnessInfo {
  let priceChangedFromCatalog = false;
  let catalogPriceDelta: number | null = null;
  if (
    typeof boardUnitPrice === 'number' &&
    Number.isFinite(boardUnitPrice) &&
    typeof catalogUnitPrice === 'number' &&
    Number.isFinite(catalogUnitPrice)
  ) {
    const delta = Math.round((catalogUnitPrice - boardUnitPrice) * 100) / 100;
    if (Math.abs(delta) >= 0.01) {
      priceChangedFromCatalog = true;
      catalogPriceDelta = delta;
    }
  }

  if (!updatedAt) {
    return {
      status: 'unknown',
      label: 'Price date unavailable',
      shortLabel: 'Date N/A',
      ageDays: null,
      updatedAtIso: null,
      priceChangedFromCatalog,
      catalogPriceDelta,
    };
  }

  const parsed = updatedAt instanceof Date ? updatedAt : new Date(updatedAt);
  if (Number.isNaN(parsed.getTime())) {
    return {
      status: 'unknown',
      label: 'Price date unavailable',
      shortLabel: 'Date N/A',
      ageDays: null,
      updatedAtIso: null,
      priceChangedFromCatalog,
      catalogPriceDelta,
    };
  }

  const diffMs = Math.max(0, now.getTime() - parsed.getTime());
  const ageDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const formattedDate = parsed.toLocaleDateString('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  if (ageDays <= 30) {
    return {
      status: 'fresh',
      label: `Updated ${formattedDate}`,
      shortLabel: ageDays === 0 ? 'Today' : `${ageDays}d`,
      ageDays,
      updatedAtIso: parsed.toISOString(),
      priceChangedFromCatalog,
      catalogPriceDelta,
    };
  }
  if (ageDays <= 180) {
    return {
      status: 'aging',
      label: `Updated ${formattedDate} (${ageDays}d ago)`,
      shortLabel: `${Math.round(ageDays / 30)}m`,
      ageDays,
      updatedAtIso: parsed.toISOString(),
      priceChangedFromCatalog,
      catalogPriceDelta,
    };
  }
  return {
    status: 'stale',
    label: `Price > 6m old (${formattedDate})`,
    shortLabel: `${Math.round(ageDays / 30)}m old`,
    ageDays,
    updatedAtIso: parsed.toISOString(),
    priceChangedFromCatalog,
    catalogPriceDelta,
  };
}

// ============================================================================
// 3. Cross-Board Copy Planning with Compatibility Review
// ============================================================================

export interface CopyItemReviewEntry {
  sourceItemId: string;
  partNumber: string;
  description: string;
  category: string;
  subcategory: string;
  categoryId: EstimatingCategoryId;
  groupLabel: string;
  quantity: number;
  unitPrice: number;
  labourHours: number;
  existingTargetQuantity: number;
  compatibilityWarning?: string;
  selectedByDefault: boolean;
}

export interface CopyItemsReviewPlan {
  targetBoardId: string;
  targetBoardName: string;
  items: CopyItemReviewEntry[];
  compatibleCount: number;
  warningCount: number;
  duplicateCount: number;
  skippedAutoCount: number;
}

export function planCopyItemsToBoard(
  sourceItems: Item[],
  targetBoard: Board
): CopyItemsReviewPlan {
  const targetQtyByPart = new Map<string, number>();
  for (const tItem of targetBoard.items || []) {
    const key = (tItem.partNumber || tItem.name || '').trim().toUpperCase();
    if (!key) continue;
    targetQtyByPart.set(key, (targetQtyByPart.get(key) || 0) + Number(tItem.quantity || 0));
  }

  const entries: CopyItemReviewEntry[] = [];
  let skippedAutoCount = 0;
  let warningCount = 0;
  let duplicateCount = 0;

  for (const item of sourceItems) {
    const part = (item.partNumber || item.name || '').trim();
    const isAuto = Boolean(item.isSystemManaged || isAutoManaged(part));
    if (isAuto) {
      skippedAutoCount++;
      continue;
    }

    const categoryId = classifyBoardItemToExcelCategory(item);
    const groupLabel = getEstimatingGroupLabel(categoryId, item.subcategory, item.name);
    const compatibilityWarning = getPreselectionIncompatibility(
      categoryId,
      groupLabel,
      part,
      targetBoard.config
    );
    const existingTargetQuantity = targetQtyByPart.get(part.toUpperCase()) || 0;

    if (compatibilityWarning) warningCount++;
    if (existingTargetQuantity > 0) duplicateCount++;

    entries.push({
      sourceItemId: item.id,
      partNumber: part,
      description: item.description || item.name || part,
      category: item.category,
      subcategory: item.subcategory || '',
      categoryId,
      groupLabel,
      quantity: Number(item.quantity || 0),
      unitPrice: Number(item.unitPrice || 0),
      labourHours: Number(item.labourHours || 0),
      existingTargetQuantity,
      compatibilityWarning,
      selectedByDefault: !compatibilityWarning,
    });
  }

  return {
    targetBoardId: targetBoard.id,
    targetBoardName: targetBoard.name,
    items: entries,
    compatibleCount: entries.length - warningCount,
    warningCount,
    duplicateCount,
    skippedAutoCount,
  };
}

// ============================================================================
// 4. Undo Stack for Recent Manual Estimating Changes
// ============================================================================

export interface ManualItemRestorePayload {
  category: string;
  subcategory?: string | null;
  name: string;
  description?: string | null;
  partNumber?: string | null;
  quantity: number;
  unitPrice: number;
  labourHours: number;
  notes?: string | null;
  isSheetmetal?: boolean;
  productFrame?: string | null;
  mccbVariant?: string | null;
}

export type EstimatingUndoEntry =
  | {
      id: string;
      kind: 'add';
      label: string;
      boardId: string;
      createdAt: number;
      createdItemIds: string[];
    }
  | {
      id: string;
      kind: 'update_qty';
      label: string;
      boardId: string;
      createdAt: number;
      changes: Array<{
        itemId: string;
        prevQuantity: number;
        nextQuantity: number;
      }>;
    }
  | {
      id: string;
      kind: 'remove';
      label: string;
      boardId: string;
      createdAt: number;
      removedItems: ManualItemRestorePayload[];
    };

export function pushUndoEntry(
  stack: EstimatingUndoEntry[],
  entry: EstimatingUndoEntry,
  maxDepth = 15
): EstimatingUndoEntry[] {
  const next = [...stack, entry];
  if (next.length > maxDepth) {
    return next.slice(next.length - maxDepth);
  }
  return next;
}

export function popUndoEntry(stack: EstimatingUndoEntry[]): {
  entry: EstimatingUndoEntry | null;
  nextStack: EstimatingUndoEntry[];
} {
  if (stack.length === 0) {
    return { entry: null, nextStack: [] };
  }
  return {
    entry: stack[stack.length - 1],
    nextStack: stack.slice(0, -1),
  };
}

export function filterUndoStackForBoard(
  stack: EstimatingUndoEntry[],
  boardId: string
): EstimatingUndoEntry[] {
  return stack.filter((e) => e.boardId === boardId);
}

// ============================================================================
// 5. Board-Wide Selected Items Search, Grouping & Active View Filter State
// ============================================================================

export type EstimatingViewFilter = 'all' | 'selected' | 'board_selected';

export interface EstimatingFilterState {
  activeCategoryId: EstimatingCategoryId;
  viewFilter: EstimatingViewFilter;
  boardCategoryFilter: EstimatingCategoryId | 'all';
  search: string;
}

/**
 * Transitions estimating filter state when a user selects a category from the sidebar
 * or navigates directly to a category. Always exits Board selected mode so the selected
 * category's items display immediately, even when clicking the already-active category.
 */
export function selectEstimatingCategoryFilterState(
  current: EstimatingFilterState,
  nextCategoryId: EstimatingCategoryId
): EstimatingFilterState {
  const categoryChanged = current.activeCategoryId !== nextCategoryId;
  const exitingBoardSelected = current.viewFilter === 'board_selected';
  return {
    activeCategoryId: nextCategoryId,
    viewFilter: exitingBoardSelected ? 'all' : current.viewFilter,
    boardCategoryFilter: exitingBoardSelected ? 'all' : current.boardCategoryFilter,
    search: categoryChanged || exitingBoardSelected ? '' : current.search,
  };
}

export interface BoardSelectedItemMatch {
  item: Item;
  categoryId: EstimatingCategoryId;
  categoryLabel: string;
  groupLabel: string;
  isAutoGenerated: boolean;
  incompatibleReason?: string;
}

export interface BoardSelectedCategoryGroup {
  categoryId: EstimatingCategoryId;
  categoryLabel: string;
  items: BoardSelectedItemMatch[];
  materialTotal: number;
  labourTotal: number;
}

export interface ActiveEstimatingViewSummary {
  heading: string;
  selectedCount: number;
  materialTotal: number;
  labourTotal: number;
}

export function filterBoardSelectedItems(
  boardItems: Item[],
  query: string,
  categoryFilter: EstimatingCategoryId | 'all' = 'all',
  includeAutoManaged = true,
  boardConfig?: Board['config'] | null
): BoardSelectedItemMatch[] {
  const q = query.trim().toLowerCase();
  const catLabels = new Map(ESTIMATING_CATEGORIES.map((c) => [c.id, c.label]));
  const matches: BoardSelectedItemMatch[] = [];

  for (const item of boardItems) {
    if (item.systemTag === 'COMPOSITE' && item.isSystemManaged) continue;
    if (Number(item.quantity || 0) <= 0) continue;
    const part = (item.partNumber || item.name || '').trim();
    const isAutoGenerated = Boolean(item.isSystemManaged || isAutoManaged(part));
    if (!includeAutoManaged && isAutoGenerated) continue;

    const categoryId = classifyBoardItemToExcelCategory(item);
    if (categoryFilter !== 'all' && categoryId !== categoryFilter) continue;

    const groupLabel = getEstimatingGroupLabel(categoryId, item.subcategory, item.name);
    if (q) {
      const hay = `${part} ${item.description || ''} ${item.subcategory || ''} ${groupLabel} ${item.notes || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const incompatibleReason = getPreselectionIncompatibility(
      categoryId,
      groupLabel,
      part,
      boardConfig
    );

    matches.push({
      item,
      categoryId,
      categoryLabel: catLabels.get(categoryId) || categoryId,
      groupLabel,
      isAutoGenerated,
      incompatibleReason,
    });
  }

  return matches;
}

export function groupBoardSelectedByCategory(
  matches: BoardSelectedItemMatch[],
  getUnitPrice: (item: Item) => number = (item) => Number(item.unitPrice || 0)
): BoardSelectedCategoryGroup[] {
  const buckets = new Map<EstimatingCategoryId, BoardSelectedItemMatch[]>();
  for (const match of matches) {
    const list = buckets.get(match.categoryId);
    if (list) {
      list.push(match);
    } else {
      buckets.set(match.categoryId, [match]);
    }
  }

  const groups: BoardSelectedCategoryGroup[] = [];
  for (const cat of ESTIMATING_CATEGORIES) {
    const items = buckets.get(cat.id);
    if (!items || items.length === 0) continue;
    let materialTotal = 0;
    let labourTotal = 0;
    for (const match of items) {
      const qty = Number(match.item.quantity || 0);
      materialTotal += getUnitPrice(match.item) * qty;
      labourTotal += (Number(match.item.labourHours) || 0) * qty;
    }
    groups.push({
      categoryId: cat.id,
      categoryLabel: cat.label,
      items,
      materialTotal,
      labourTotal,
    });
  }

  return groups;
}

export function computeActiveEstimatingViewSummary(params: {
  viewFilter: EstimatingViewFilter;
  activeCategoryLabel: string;
  boardCategoryFilter: EstimatingCategoryId | 'all';
  categorySelectedRows: Array<{ quantity: number; unitPrice: number; labourHours: number }>;
  boardSelectedMatches: BoardSelectedItemMatch[];
  getBoardItemUnitPrice?: (item: Item) => number;
}): ActiveEstimatingViewSummary {
  const {
    viewFilter,
    activeCategoryLabel,
    boardCategoryFilter,
    categorySelectedRows,
    boardSelectedMatches,
    getBoardItemUnitPrice = (item) => Number(item.unitPrice || 0),
  } = params;

  if (viewFilter === 'board_selected') {
    const filteredCat =
      boardCategoryFilter === 'all'
        ? null
        : ESTIMATING_CATEGORIES.find((c) => c.id === boardCategoryFilter) || null;
    let materialTotal = 0;
    let labourTotal = 0;
    for (const match of boardSelectedMatches) {
      const qty = Number(match.item.quantity || 0);
      materialTotal += getBoardItemUnitPrice(match.item) * qty;
      labourTotal += (Number(match.item.labourHours) || 0) * qty;
    }
    return {
      heading: filteredCat ? `Board selected — ${filteredCat.label}` : 'Board selected',
      selectedCount: boardSelectedMatches.length,
      materialTotal,
      labourTotal,
    };
  }

  let materialTotal = 0;
  let labourTotal = 0;
  for (const row of categorySelectedRows) {
    if (row.quantity > 0) {
      materialTotal += row.unitPrice * row.quantity;
      labourTotal += row.labourHours * row.quantity;
    }
  }
  return {
    heading: activeCategoryLabel,
    selectedCount: categorySelectedRows.length,
    materialTotal,
    labourTotal,
  };
}

// ============================================================================
// 6. Keyboard Shortcuts & Quantity Input Navigation
// ============================================================================

export type EstimatingKeyboardAction =
  | 'focus_search'
  | 'undo'
  | 'toggle_shortcuts_help'
  | 'next_qty_input'
  | 'prev_qty_input'
  | 'blur_input'
  | null;

export interface KeyboardEventSnapshot {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  inTextInput: boolean;
  inDialog: boolean;
  isQtyInput: boolean;
}

export function resolveEstimatingKeyboardAction(
  evt: KeyboardEventSnapshot
): EstimatingKeyboardAction {
  if (evt.inDialog) return null;

  if (evt.isQtyInput) {
    if (evt.key === 'Enter' || evt.key === 'ArrowDown') return 'next_qty_input';
    if (evt.key === 'ArrowUp') return 'prev_qty_input';
    if (evt.key === 'Escape') return 'blur_input';
    return null;
  }

  if (evt.inTextInput) return null;

  if (evt.key === '/' && !evt.ctrlKey && !evt.metaKey) {
    return 'focus_search';
  }
  if ((evt.ctrlKey || evt.metaKey) && !evt.shiftKey && evt.key.toLowerCase() === 'z') {
    return 'undo';
  }
  if (evt.key === '?' && !evt.ctrlKey && !evt.metaKey) {
    return 'toggle_shortcuts_help';
  }
  return null;
}

// ============================================================================
// 7. Reusable Board Template Snapshot Builder
// ============================================================================

export interface BoardTemplateItemSnapshot {
  category: string;
  subcategory: string | null;
  name: string;
  description: string | null;
  quantity: number;
  unitPrice: number;
  labourHours: number;
  cost: number;
  notes: string | null;
  isDefault: boolean;
  isSheetmetal: boolean;
  isSystemManaged: boolean;
  systemTag: string | null;
  partNumber: string | null;
  productFrame: string | null;
  mccbVariant: string | null;
  systemRuleType: string | null;
  manualQuantity: number;
  requiredQty: number;
  autoAdded: boolean;
  isIncluded: boolean;
  mergeable: boolean;
  order: number;
}

export interface BoardTemplateSnapshot {
  boardType: string | null;
  enclosureType: string | null;
  config: string | null;
  mccbVariant: string | null;
  itemCount: number;
  items: BoardTemplateItemSnapshot[];
}

export function buildBoardTemplateSnapshot(
  board: Board & { mccbVariant?: string | null }
): BoardTemplateSnapshot {
  let enclosureType: string | null = null;
  try {
    const parsed =
      typeof board.config === 'string'
        ? JSON.parse(board.config)
        : board.config && typeof board.config === 'object'
        ? board.config
        : null;
    if (parsed && typeof parsed.enclosureType === 'string' && parsed.enclosureType.trim()) {
      enclosureType = parsed.enclosureType.trim();
    }
  } catch {
    enclosureType = null;
  }

  const configStr =
    typeof board.config === 'string'
      ? board.config
      : board.config
      ? JSON.stringify(board.config)
      : null;

  const items: BoardTemplateItemSnapshot[] = (board.items || []).map((item: any, idx: number) => ({
    category: item.category || 'Switchboard',
    subcategory: item.subcategory ?? null,
    name: item.name || item.partNumber || 'Item',
    description: item.description ?? null,
    quantity: Number(item.quantity ?? 1),
    unitPrice: Number(item.unitPrice ?? 0),
    labourHours: Number(item.labourHours ?? 0),
    cost: Number(item.cost ?? 0),
    notes: item.notes ?? null,
    isDefault: Boolean(item.isDefault),
    isSheetmetal: Boolean(item.isSheetmetal),
    isSystemManaged: Boolean(item.isSystemManaged),
    systemTag: item.systemTag ?? null,
    partNumber: item.partNumber ?? null,
    productFrame: item.productFrame ?? null,
    mccbVariant: item.mccbVariant ?? null,
    systemRuleType: item.systemRuleType ?? null,
    manualQuantity: Number(item.manualQuantity ?? 0),
    requiredQty: Number(item.requiredQty ?? 0),
    autoAdded: Boolean(item.autoAdded),
    isIncluded: item.isIncluded !== undefined ? Boolean(item.isIncluded) : true,
    mergeable: item.mergeable !== undefined ? Boolean(item.mergeable) : true,
    order: Number(item.order ?? idx),
  }));

  return {
    boardType: board.type ?? null,
    enclosureType,
    config: configStr,
    mccbVariant: board.mccbVariant ?? null,
    itemCount: items.length,
    items,
  };
}
