'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Search,
  Sparkles,
  X,
  Plus,
  Minus,
  Check,
  Loader2,
  ChevronRight,
  ChevronDown,
  Clock,
  Layers,
  AlertCircle,
  RotateCcw,
  SlidersHorizontal,
  Info,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { SupplierLifecycleNotice } from '../SupplierLifecycleNotice';
import { BrandLogo } from '@/components/Catalogue/BrandLogo';
import { ManufacturerFilter } from '@/components/Catalogue/ManufacturerFilter';
import { ProductDetailsDrawer } from '@/components/Catalogue/ProductDetails';
import { TechnicalComparison } from '@/components/Catalogue/TechnicalComparison';
import { useQuote } from '@/context/QuoteContext';
import { useCatalogShortcuts } from '@/hooks/useCatalogShortcuts';
import { getCatalogPriceFreshness, type SavedCatalogShortcut } from '@/lib/estimator-productivity';
import { isAutoManaged, isPermanentManualCategory } from '@/lib/system-definitions';
import { compareItems } from '@/lib/sorting';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import { formatSubcategoryLabel } from '@/lib/category-utils';
import { getDisplayPartNumber } from '@/lib/display-utils';
import { formatCurrency } from '@/lib/utils';
import {
  CATALOG_CATEGORIES,
  CatalogProduct,
  MasterCatalogCategory,
  MCCB_CAPACITIES,
  MCCB_CONFIG_TYPES,
  MCCB_ITEM_TYPES,
  METER_TYPES,
  MccbFilterState,
  PowerMeterFilterState,
  buildCategoryTree,
  filterAndSortMccbProducts,
  filterPowerMeterProducts,
  getAvailableBrands,
  getBrandOptions,
  getDependencyHint,
  groupSearchResults,
  isMccbContext,
  isPowerMeterContext,
  loadRecentCatalogProducts,
  normalizeBrandLabel,
  parseCompositeComponents,
  recordRecentCatalogProducts,
} from '@/lib/catalog-selector-utils';

export type CatalogRow = CatalogProduct;

interface ClientCatalogSearchIntent {
  exactPartNumbers?: string[];
  productType?: string | null;
  brand?: string | null;
  currentRatingAmps?: number | null;
  poles?: string | null;
  breakingCapacityKa?: number | null;
  tripUnitType?: 'TM' | 'ELECT' | 'FRAME' | 'TRIP_UNIT' | null;
  meterType?: 'Digital' | 'Analogue' | 'Special' | null;
  compositeOnly?: boolean;
  keywords: string[];
  missingOrAmbiguous?: string[];
}

interface IntelligentRowMeta {
  matchReasons: string[];
  matchStatus?: 'confirmed' | 'review';
  dependencies: string[];
  pairedBasePartNumber?: string | null;
  isComposite?: boolean;
}

interface IntelligentSearchState {
  active: boolean;
  query: string;
  mode: 'ai' | 'deterministic';
  model: string;
  interpretedIntent: ClientCatalogSearchIntent;
  clarifications: string[];
  message: string;
  rowMetaById: Record<string, IntelligentRowMeta>;
}

function buildIntentFilterPills(intent: ClientCatalogSearchIntent): string[] {
  const pills: string[] = [];
  if (Array.isArray(intent.exactPartNumbers) && intent.exactPartNumbers.length > 0) {
    pills.push(`SKU: ${intent.exactPartNumbers[0]}`);
  }
  if (intent.productType) pills.push(intent.productType);
  if (intent.brand) pills.push(intent.brand);
  if (intent.currentRatingAmps) pills.push(`${intent.currentRatingAmps}A`);
  if (intent.poles) pills.push(intent.poles);
  if (intent.breakingCapacityKa) pills.push(`${intent.breakingCapacityKa}kA`);
  if (intent.tripUnitType === 'ELECT') pills.push('Electronic');
  if (intent.tripUnitType === 'TM') pills.push('Thermal Magnetic');
  if (intent.tripUnitType === 'TRIP_UNIT') pills.push('Trip unit');
  if (intent.tripUnitType === 'FRAME') pills.push('MCCB base');
  if (intent.meterType) pills.push(`${intent.meterType} meter`);
  if (intent.compositeOnly) pills.push('Composite assembly');
  return pills;
}

interface SmartCatalogDrawerProps {
  isOpen: boolean;
  quoteId: string;
  boardId: string;
  initialCategory?: MasterCatalogCategory;
  initialL1?: string;
  initialL2?: string;
  requirementHint?: string;
  onClose: () => void;
  onAddItems: (items: Array<{ item: CatalogRow; qty: number }>) => Promise<void>;
}

const DEFAULT_MCCB_FILTERS: MccbFilterState = {
  itemType: 'All',
  capacity: 'All',
  configType: 'All',
};

const DEFAULT_METER_FILTERS: PowerMeterFilterState = {
  brand: 'All',
  meterType: 'All',
};

export default function SmartCatalogDrawer({
  isOpen,
  quoteId,
  boardId,
  initialCategory = 'Basics',
  initialL1,
  initialL2,
  requirementHint,
  onClose,
  onAddItems,
}: SmartCatalogDrawerProps) {
  const { boards, effectiveSettings, updateBoardConfig } = useQuote();

  // Navigation state
  const [category, setCategory] = useState<MasterCatalogCategory>(initialCategory);
  const [showRecent, setShowRecent] = useState(false);
  const [treeSubcategories, setTreeSubcategories] = useState<string[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [selectedL1, setSelectedL1] = useState<string | null>(null);
  const [selectedL2, setSelectedL2] = useState<string | null>(null);
  const [selectedL3, setSelectedL3] = useState<string | null>(null);

  // Search & results state
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [aiSearching, setAiSearching] = useState(false);
  const [intelligentSearch, setIntelligentSearch] = useState<IntelligentSearchState | null>(null);
  const [refineQuery, setRefineQuery] = useState('');

  // Specialised filters (only revealed when relevant)
  const [mccbFilters, setMccbFilters] = useState<MccbFilterState>(DEFAULT_MCCB_FILTERS);
  const [meterFilters, setMeterFilters] = useState<PowerMeterFilterState>(DEFAULT_METER_FILTERS);
  const [brandFilter, setBrandFilter] = useState<string>('All');
  const [showBrandBar, setShowBrandBar] = useState(false);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[] | null>(null);
  // Read by the window Escape handler, which runs before React re-renders after the details drawer closes itself.
  const detailsOpenRef = useRef(false);
  detailsOpenRef.current = detailsId !== null;

  // Selection, composite expansion & account-level favourites / recently used
  const {
    favourites: accountFavourites,
    recents: accountRecents,
    isFavourite,
    toggleFavourite,
    recordRecents: recordAccountRecents,
  } = useCatalogShortcuts();
  const [selected, setSelected] = useState<Record<string, { item: CatalogRow; qty: number }>>({});
  const [expandedAssemblies, setExpandedAssemblies] = useState<Record<string, boolean>>({});
  const [recentProducts, setRecentProducts] = useState<CatalogProduct[]>([]);
  const [showFavourites, setShowFavourites] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const shortcutToRow = useCallback(
    (s: SavedCatalogShortcut): CatalogRow => ({
      id: s.catalogItemId || `shortcut-${s.partNumber}`,
      partNumber: s.partNumber,
      description: s.description,
      brand: s.brand ?? null,
      category: s.category || 'Switchboard',
      subcategory: s.subcategory || '',
      unitPrice: s.unitPrice,
      labourHours: s.labourHours,
      updatedAt: s.updatedAt ?? null,
    }),
    []
  );

  const favouriteRows = useMemo(
    () => accountFavourites.map(shortcutToRow),
    [accountFavourites, shortcutToRow]
  );

  const effectiveRecentRows = useMemo(() => {
    if (accountRecents.length > 0) return accountRecents.map(shortcutToRow);
    return recentProducts;
  }, [accountRecents, recentProducts, shortcutToRow]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const mccbCacheRef = useRef<CatalogRow[] | null>(null);

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === boardId) || null,
    [boards, boardId]
  );

  const activeBoardConfig = useMemo(() => {
    if (!activeBoard?.config) return {};
    if (typeof activeBoard.config === 'string') {
      try {
        return JSON.parse(activeBoard.config);
      } catch {
        return {};
      }
    }
    return activeBoard.config;
  }, [activeBoard]);

  // Existing quantities on active board keyed by partNumber/name
  const existingBoardQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of activeBoard?.items || []) {
      const key = (item.partNumber || item.name || '').trim();
      if (!key) continue;
      map.set(key, (map.get(key) || 0) + (Number(item.quantity) || 0));
    }
    return map;
  }, [activeBoard]);

  // Reset modal state on open
  useEffect(() => {
    if (!isOpen) return;
    const loadedRecent = loadRecentCatalogProducts();
    setRecentProducts(loadedRecent);
    setCategory(initialCategory || 'Basics');
    setSelectedL1(initialL1 || null);
    setSelectedL2(initialL2 || null);
    setSelectedL3(null);
    setIntelligentSearch(null);
    setRefineQuery('');
    setShowRecent(false);
    setShowFavourites(false);
    setSearch('');
    setSelected({});
    setExpandedAssemblies({});
    setSummaryOpen(false);
    setMccbFilters(DEFAULT_MCCB_FILTERS);
    setMeterFilters(DEFAULT_METER_FILTERS);
    setBrandFilter('All');
    setShowBrandBar(false);
    setDetailsId(null);
    setErrorMsg(null);
    mccbCacheRef.current = null;
  }, [isOpen, initialCategory, initialL1, initialL2]);

  // Keyboard shortcuts: `/` focuses search, `Escape` closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (detailsOpenRef.current) return;
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === '/') {
        const el = document.activeElement as HTMLElement | null;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
          return;
        }
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Fetch category tree when category changes
  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setTreeLoading(true);
    fetch(`/api/catalog?mode=tree&category=${encodeURIComponent(category)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : []))
      .then((data: string[]) => {
        if (!controller.signal.aborted) {
          setTreeSubcategories(Array.isArray(data) ? data : []);
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError' && !controller.signal.aborted) {
          setTreeSubcategories([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setTreeLoading(false);
      });
    return () => controller.abort();
  }, [isOpen, category]);

  const tree = useMemo(
    () => buildCategoryTree(treeSubcategories, category),
    [treeSubcategories, category]
  );

  // Auto-select first L1 if none selected (so opening any category shows real products immediately)
  useEffect(() => {
    if (!isOpen || showRecent || search.trim()) return;
    if (tree.l1Options.length === 0) return;

    if (!selectedL1 || !tree.l1Options.includes(selectedL1)) {
      const firstL1 = tree.l1Options[0];
      setSelectedL1(firstL1);
      const l2Opts = tree.l2ByL1[firstL1] || [];
      setSelectedL2(l2Opts[0] || null);
      setSelectedL3(null);
      return;
    }

    const l2Opts = tree.l2ByL1[selectedL1] || [];
    if (l2Opts.length > 0 && (!selectedL2 || !l2Opts.includes(selectedL2))) {
      setSelectedL2(l2Opts[0]);
      setSelectedL3(null);
    }
  }, [isOpen, showRecent, search, tree, selectedL1, selectedL2]);

  const isPowerMeter = useMemo(
    () => !search.trim() && !showRecent && isPowerMeterContext(selectedL1, selectedL2, selectedL3),
    [search, showRecent, selectedL1, selectedL2, selectedL3]
  );

  const isMccb = useMemo(
    () => !search.trim() && !showRecent && isMccbContext(category, selectedL1, selectedL2),
    [search, showRecent, category, selectedL1, selectedL2]
  );

  // Fetch products for active search or tree selection
  const fetchCatalogRows = useCallback(
    async (signal: AbortSignal) => {
      const trimmedSearch = search.trim();
      if (showRecent && !trimmedSearch) {
        setRows(recentProducts);
        setLoading(false);
        setErrorMsg(null);
        return;
      }

      const isMccbFetch = !trimmedSearch && isMccbContext(category, selectedL1, selectedL2);
      if (isMccbFetch && mccbCacheRef.current) {
        setRows(mccbCacheRef.current);
        setLoading(false);
        setErrorMsg(null);
        return;
      }

      setLoading(true);
      setErrorMsg(null);

      try {
        const params = new URLSearchParams();
        if (trimmedSearch) {
          params.set('search', trimmedSearch);
          params.set('take', '120');
        } else {
          params.set('category', category);
          if (category === 'Switchboard' || category === 'Busbar') {
            if (selectedL3 && selectedL1 && selectedL2) {
              params.set('subcategory', `${selectedL1} > ${selectedL2} > ${selectedL3}`);
            } else if (selectedL2 && selectedL1) {
              params.set('subcategory', `${selectedL1} > ${selectedL2}`);
            } else if (selectedL1) {
              params.set('subcategory', selectedL1);
            }
          } else if (selectedL1) {
            params.set('subcategory', selectedL1);
          }
          params.set('take', isMccbFetch ? '1000' : '250');
        }

        const res = await fetch(`/api/catalog?${params.toString()}`, { signal });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `Catalogue request failed (${res.status})`);
        }

        const json = await res.json();
        const rawList: CatalogRow[] = Array.isArray(json) ? json : json.data || json.items || [];
        const normalized = rawList.map((item) => ({
          ...item,
          brand: normalizeBrandLabel(item.brand),
        }));

        const finalRows = trimmedSearch ? normalized : [...normalized].sort(compareItems as any);
        if (isMccbFetch) {
          mccbCacheRef.current = finalRows;
        }
        if (!signal.aborted) {
          setRows(finalRows);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        if (!signal.aborted) {
          setRows([]);
          setErrorMsg(err?.message || 'Could not load catalogue items. Please retry.');
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [category, selectedL1, selectedL2, selectedL3, search, showRecent, recentProducts]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (intelligentSearch?.active) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setLoading(false);
      setErrorMsg('Catalogue request timed out. Please retry.');
    }, 10000);

    const debounce = setTimeout(() => {
      fetchCatalogRows(controller.signal).finally(() => clearTimeout(timeout));
    }, search.trim() ? 180 : 40);

    return () => {
      clearTimeout(debounce);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [isOpen, fetchCatalogRows, retryToken, search, intelligentSearch?.active]);

  const availableBrands = useMemo(() => getAvailableBrands(rows), [rows]);
  const brandOptions = useMemo(() => getBrandOptions(rows), [rows]);

  // Apply specialised filters only when active context matches
  const visibleRows = useMemo(() => {
    if (showFavourites && !search.trim()) return favouriteRows;
    if (showRecent && !search.trim()) return effectiveRecentRows;
    if (search.trim()) {
      if (brandFilter !== 'All') {
        return rows.filter((r) => normalizeBrandLabel(r.brand) === brandFilter);
      }
      return rows;
    }
    if (isMccb) {
      return filterAndSortMccbProducts(rows, mccbFilters);
    }
    if (isPowerMeter) {
      return filterPowerMeterProducts(rows, meterFilters);
    }
    if (brandFilter !== 'All') {
      return rows.filter((r) => normalizeBrandLabel(r.brand) === brandFilter);
    }
    return rows;
  }, [rows, effectiveRecentRows, favouriteRows, showRecent, showFavourites, search, isMccb, isPowerMeter, mccbFilters, meterFilters, brandFilter]);

  const groupedSearch = useMemo(
    () => (search.trim() ? groupSearchResults(visibleRows, search) : null),
    [visibleRows, search]
  );

  // Helpers for live pricing (copper-aware)
  const getEffectiveUnitPrice = useCallback(
    (item: CatalogRow): number => {
      if (item.isCopperPriced && item.totalCopperWeightKgPerMeter) {
        return computeBusbarPrice({
          copperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
          isCopperPriced: true,
          length: 1,
          copperPricePerKg: effectiveSettings.copperPricePerKg,
        }).unitPrice;
      }
      return Number(item.unitPrice) || 0;
    },
    [effectiveSettings.copperPricePerKg]
  );

  const selectedEntries = useMemo(() => Object.values(selected), [selected]);
  const totalSelectedUnits = useMemo(
    () => selectedEntries.reduce((sum, entry) => sum + entry.qty, 0),
    [selectedEntries]
  );
  const selectedSubtotal = useMemo(
    () =>
      selectedEntries.reduce(
        (sum, entry) => sum + getEffectiveUnitPrice(entry.item) * entry.qty,
        0
      ),
    [selectedEntries, getEffectiveUnitPrice]
  );

  if (!isOpen) return null;

  const isRowLocked = (item: CatalogRow) => {
    const manual = isPermanentManualCategory(item.category, item.subcategory);
    return !manual && isAutoManaged(item.partNumber);
  };

  const toggleSelect = (item: CatalogRow) => {
    if (isRowLocked(item)) {
      toast.info('This item is managed automatically from Board Setup.');
      return;
    }
    setSelected((prev) => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else {
        next[item.id] = { item, qty: 1 };
      }
      return next;
    });
  };

  const setItemQty = (item: CatalogRow, nextQty: number) => {
    if (isRowLocked(item)) {
      toast.info('This item is managed automatically from Board Setup.');
      return;
    }
    if (nextQty <= 0) {
      setSelected((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      return;
    }
    setSelected((prev) => ({
      ...prev,
      [item.id]: { item, qty: nextQty },
    }));
  };

  const handleCategorySwitch = (nextCat: MasterCatalogCategory) => {
    setCategory(nextCat);
    setShowRecent(false);
    setShowFavourites(false);
    setSelectedL1(null);
    setSelectedL2(null);
    setSelectedL3(null);
    setSearch('');
    setIntelligentSearch(null);
    setRefineQuery('');
    setMccbFilters(DEFAULT_MCCB_FILTERS);
    setMeterFilters(DEFAULT_METER_FILTERS);
    setBrandFilter('All');
    setShowBrandBar(false);
    mccbCacheRef.current = null;
  };

  const runIntelligentSearch = async (queryText: string, previousIntent?: ClientCatalogSearchIntent | null) => {
    const q = queryText.trim();
    if (!q) {
      toast.info('Enter a description, rating, or part number, then choose AI Search.');
      return;
    }
    setAiSearching(true);
    setErrorMsg(null);
    setShowRecent(false);
    setShowFavourites(false);
    try {
      const res = await fetch('/api/catalog/intelligent-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          useAi: true,
          previousIntent: previousIntent ?? null,
          quoteId,
          boardId,
          limit: 35,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Intelligent catalogue search failed');
      }

      const matchedItems: CatalogRow[] = [];
      const rowMetaById: Record<string, IntelligentRowMeta> = {};

      for (const entry of Array.isArray(data.results) ? data.results : []) {
        if (!entry?.id) continue;
        matchedItems.push({
          id: entry.id,
          partNumber: entry.partNumber,
          description: entry.description,
          brand: normalizeBrandLabel(entry.brand),
          category: entry.category,
          subcategory: entry.subcategory,
          unitPrice: entry.unitPrice,
          labourHours: entry.labourHours,
          components: entry.components,
          isCopperPriced: entry.isCopperPriced,
          totalCopperWeightKgPerMeter: entry.totalCopperWeightKgPerMeter,
          mccbRole: entry.mccbRole,
          meterType: entry.meterType,
          manufacturerDisplayName: entry.manufacturerDisplayName,
          lifecycleNotice: entry.lifecycleNotice,
          productFrame: entry.productFrame,
        });
        rowMetaById[entry.id] = {
          matchReasons: Array.isArray(entry.matchReasons) ? entry.matchReasons : [],
          matchStatus: entry.matchStatus,
          dependencies: Array.isArray(entry.dependencies) ? entry.dependencies : [],
          pairedBasePartNumber: entry.pairedBasePartNumber ?? null,
          isComposite: Boolean(entry.isComposite),
        };
      }

      setRows(matchedItems);
      setBrandFilter('All');
      setIntelligentSearch({
        active: true,
        query: previousIntent ? `${intelligentSearch?.query || ''} · ${q}`.replace(/^ · /, '') : q,
        mode: data.mode === 'ai' ? 'ai' : 'deterministic',
        model: data.model || 'deterministic',
        interpretedIntent: data.interpretedIntent || { keywords: [] },
        clarifications: Array.isArray(data.clarifications) ? data.clarifications : [],
        message: data.message || '',
        rowMetaById,
      });

      if (previousIntent) {
        setRefineQuery('');
      }

      if (matchedItems.length > 0) {
        toast.success(
          data.message || `Found ${matchedItems.length} catalogue match${matchedItems.length === 1 ? '' : 'es'}`
        );
      } else {
        toast.info('No verified catalogue products matched those specifications.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'AI search is unavailable right now');
    } finally {
      setAiSearching(false);
    }
  };

  const handleAiSearch = async () => {
    await runIntelligentSearch(search, null);
  };

  const handleRefineSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!intelligentSearch?.active || !refineQuery.trim()) return;
    await runIntelligentSearch(refineQuery, intelligentSearch.interpretedIntent);
  };

  const clearIntelligentSearch = () => {
    setIntelligentSearch(null);
    setRefineQuery('');
  };

  const handleConfirmAdd = async () => {
    if (selectedEntries.length === 0 || saving) return;
    setSaving(true);
    try {
      const normalizedEntries = selectedEntries.map(({ item, qty }) => {
        const unitPrice = getEffectiveUnitPrice(item);
        return {
          item: { ...item, unitPrice },
          qty,
        };
      });
      await onAddItems(normalizedEntries);
      const addedItems = selectedEntries.map((e) => e.item);
      const updatedRecent = recordRecentCatalogProducts(addedItems);
      setRecentProducts(updatedRecent);
      // Persist recently used products to account-level shortcuts (/api/user/catalog-shortcuts)
      void recordAccountRecents(
        addedItems.map((it) => ({
          partNumber: it.partNumber || it.description,
          catalogItemId: it.id,
          description: it.description,
          brand: it.brand ?? null,
          category: it.category,
          subcategory: it.subcategory ?? null,
          unitPrice: it.unitPrice,
          labourHours: it.labourHours,
          updatedAt: it.updatedAt ?? null,
        }))
      );
      setSelected({});
      setSummaryOpen(false);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Could not add selected items');
    } finally {
      setSaving(false);
    }
  };

  const hasActiveMccbFilter =
    mccbFilters.itemType !== 'All' ||
    mccbFilters.capacity !== 'All' ||
    mccbFilters.configType !== 'All';

  const hasActiveMeterFilter =
    meterFilters.brand !== 'All' || meterFilters.meterType !== 'All';

  const renderProductRow = (item: CatalogRow) => {
    const sel = selected[item.id];
    const isSelected = Boolean(sel);
    const locked = isRowLocked(item);
    const onBoardQty = existingBoardQtyMap.get((item.partNumber || item.description || '').trim()) || 0;
    const unitPrice = getEffectiveUnitPrice(item);
    const comps = parseCompositeComponents(item.components);
    const isExpanded = Boolean(expandedAssemblies[item.id]);
    const depHint = getDependencyHint(item);
    const displayPart = item.partNumber ? getDisplayPartNumber(item.partNumber) : '';
    const freshness = getCatalogPriceFreshness(item.updatedAt);
    const starred = isFavourite(item.partNumber || item.description);
    const intelligentMeta = intelligentSearch?.active ? intelligentSearch.rowMetaById[item.id] : undefined;
    const extraDependencies = (intelligentMeta?.dependencies || []).filter(
      (dep) => !depHint || !dep.toLowerCase().includes('linked component')
    );

    return (
      <div
        key={item.id}
        className={`border-b border-slate-100 transition-colors ${
          isSelected ? 'bg-slate-50' : 'bg-white hover:bg-slate-50/70'
        }`}
      >
        <div className="px-4 py-2.5 flex items-center gap-3">
          {/* Checkbox */}
          <button
            type="button"
            onClick={() => toggleSelect(item)}
            disabled={locked}
            aria-label={isSelected ? `Deselect ${item.description}` : `Select ${item.description}`}
            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
              locked
                ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                : isSelected
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'border-slate-300 bg-white hover:border-slate-500'
            }`}
          >
            {isSelected && <Check className="w-3 h-3" />}
          </button>

          {/* Product details */}
          <div
            className="flex-1 min-w-0 cursor-pointer"
            onClick={() => toggleSelect(item)}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleFavourite({
                    partNumber: item.partNumber || item.description,
                    catalogItemId: item.id,
                    description: item.description,
                    brand: item.brand ?? null,
                    category: item.category,
                    subcategory: item.subcategory ?? null,
                    unitPrice: item.unitPrice,
                    labourHours: item.labourHours,
                    updatedAt: item.updatedAt ?? null,
                  });
                }}
                aria-label={starred ? `Remove ${item.description} from favourites` : `Add ${item.description} to favourites`}
                title={starred ? 'Remove from favourites' : 'Save to account favourites'}
                className={`p-0.5 rounded transition-colors shrink-0 ${
                  starred ? 'text-amber-500 hover:text-amber-600' : 'text-slate-300 hover:text-amber-500'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${starred ? 'fill-amber-400' : ''}`} />
              </button>
              <span className="text-[13px] font-medium text-slate-900 truncate" title={item.description}>
                {item.description}
              </span>
              {onBoardQty > 0 && (
                <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                  {onBoardQty} on board
                </span>
              )}
              {locked && (
                <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                  Auto
                </span>
              )}
            </div>

            <SupplierLifecycleNotice notice={item.lifecycleNotice} />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-slate-500">
              {displayPart && <span className="font-medium text-slate-700 tabular-nums">{displayPart}</span>}
              {item.brand && <span className="inline-flex items-center gap-1">· <BrandLogo brand={normalizeBrandLabel(item.brand)} /></span>}
              {item.subcategory && (
                <span className="truncate max-w-[260px]" title={item.subcategory}>
                  · {formatSubcategoryLabel(item.subcategory, item.category)}
                </span>
              )}
              {item.isCopperPriced && <span className="text-amber-700 font-medium">· Copper rate</span>}
              {freshness.status === 'stale' && (
                <span
                  title={freshness.label}
                  className="inline-flex items-center gap-0.5 text-amber-700 font-medium"
                >
                  · <Clock className="w-2.5 h-2.5" /> {freshness.shortLabel}
                </span>
              )}
              {freshness.status === 'fresh' && (
                <span title={freshness.label} className="text-emerald-700">
                  · {freshness.label}
                </span>
              )}
              {item.supplierMeta?.stockStatus && (
                <span className="text-slate-600">· {item.supplierMeta.stockStatus}</span>
              )}
            </div>

            {(depHint || comps.length > 0 || (intelligentMeta?.matchReasons?.length ?? 0) > 0 || extraDependencies.length > 0) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                {intelligentMeta && intelligentMeta.matchReasons.length > 0 && (
                  <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${intelligentMeta.matchStatus === 'review' ? 'text-amber-800' : 'text-emerald-700'}`}>
                    <span>{intelligentMeta.matchStatus === 'review' ? 'Needs review' : 'Matches'}: {intelligentMeta.matchReasons.slice(0, 4).join(' · ')}</span>
                  </span>
                )}
                {depHint && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Info className="w-3 h-3 shrink-0 text-slate-400" />
                    <span>{depHint}</span>
                  </span>
                )}
                {extraDependencies.slice(0, 2).map((dep, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                    <Info className="w-3 h-3 shrink-0 text-slate-400" />
                    <span>{dep}</span>
                  </span>
                ))}
                {comps.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedAssemblies((prev) => ({
                        ...prev,
                        [item.id]: !prev[item.id],
                      }));
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                  >
                    <Layers className="w-3 h-3" />
                    <span>
                      {isExpanded
                        ? 'Hide components'
                        : `View ${comps.length} component${comps.length === 1 ? '' : 's'}`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Product details (loaded on demand) */}
          {!item.id.startsWith('shortcut-') && (
            <button
              type="button"
              onClick={() => setDetailsId(item.id)}
              aria-label={`Product details for ${item.description}`}
              title="Product details"
              className="p-1 rounded text-slate-400 hover:text-slate-900 hover:bg-slate-100 shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Price & Labour */}
          <div className="text-right shrink-0 w-24 tabular-nums">
            <div className="text-[13px] font-semibold text-slate-900">
              {formatCurrency(unitPrice)}
              {item.isCopperPriced ? <span className="text-[11px] font-normal text-slate-500">/m</span> : null}
            </div>
            <div className="text-[11px] text-slate-500">
              {Number(item.labourHours) > 0 ? `${Number(item.labourHours)}h labour` : 'No labour'}
            </div>
          </div>

          {/* Quantity Controls (- / editable input / +) */}
          <div className="shrink-0 w-24 flex justify-end" onClick={(e) => e.stopPropagation()}>
            {locked ? (
              <span className="text-[11px] text-slate-400">Board Setup</span>
            ) : isSelected ? (
              <div className="inline-flex items-center border border-slate-300 rounded-md bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setItemQty(item, sel.qty - 1)}
                  className="w-7 h-7 flex items-center justify-center text-slate-700 hover:bg-slate-100"
                  aria-label={`Decrease quantity for ${item.description}`}
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={sel.qty}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    if (!Number.isNaN(parsed) && parsed > 0) {
                      setItemQty(item, parsed);
                    }
                  }}
                  aria-label={`Quantity for ${item.description}`}
                  className="w-10 h-7 text-center text-xs font-semibold text-slate-900 tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  onClick={() => setItemQty(item, sel.qty + 1)}
                  className="w-7 h-7 flex items-center justify-center text-slate-700 hover:bg-slate-100"
                  aria-label={`Increase quantity for ${item.description}`}
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setItemQty(item, 1)}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100"
              >
                <Plus className="w-3 h-3" />
                <span>Select</span>
              </button>
            )}
          </div>
        </div>

        {/* Expandable Composite Assembly Component Breakdown */}
        {comps.length > 0 && isExpanded && (
          <div className="mx-11 mb-2.5 px-3 py-2 rounded-md bg-slate-50 border border-slate-200/80">
            <div className="text-[11px] font-medium text-slate-600 mb-1">
              Assembly components (added automatically when selected)
            </div>
            <ul className="space-y-1">
              {comps.map((comp) => (
                <li
                  key={comp.partNumber}
                  className="flex items-center justify-between text-xs text-slate-700 tabular-nums"
                >
                  <span className="truncate">
                    <span className="font-medium text-slate-900">{comp.partNumber}</span>
                    {comp.description ? ` — ${comp.description}` : ''}
                  </span>
                  <span className="text-slate-500 shrink-0 ml-3">
                    {sel ? `${comp.quantity * sel.qty} total` : `${comp.quantity} per unit`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  };

  const renderSearchGroups = () => {
    if (!groupedSearch) return null;
    const sections: Array<{ title: string; items: CatalogRow[] }> = [
      { title: 'Best matches', items: groupedSearch.topHits },
      { title: 'Basics', items: groupedSearch.basics },
      { title: 'Switchgear', items: groupedSearch.switchgear },
      { title: 'Busbar', items: groupedSearch.busbar },
      { title: 'Other', items: groupedSearch.other },
    ].filter((s) => s.items.length > 0);

    return sections.map((section) => (
      <div key={section.title}>
        <div className="sticky top-0 z-10 px-4 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">{section.title}</span>
          <span className="text-[11px] text-slate-500 tabular-nums">{section.items.length}</span>
        </div>
        {section.items.map(renderProductRow)}
      </div>
    ));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 font-sans"
      role="dialog"
      aria-modal="true"
      aria-label="Catalogue selector"
    >
      <div className="fixed inset-0 bg-slate-900/40" onClick={onClose} />

      {/* Consistent Fixed Modal Dimensions Across All Categories & Loading States */}
      <div className="relative z-10 w-[1040px] max-w-[96vw] h-[82vh] min-h-[580px] max-h-[820px] bg-white rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header + Search */}
        <header className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-3 shrink-0 bg-white">
          <div className="min-w-[160px] max-w-[240px]">
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {requirementHint ? `Add to ${requirementHint}` : 'Add from catalogue'}
            </h2>
          </div>

          <div className="flex-1 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (intelligentSearch?.active) {
                    setIntelligentSearch(null);
                    setRefineQuery('');
                  }
                  if (e.target.value.trim()) setShowRecent(false);
                }}
                placeholder="Search by part number, rating or specification (press / to focus)..."
                className="w-full h-9 pl-9 pr-8 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    clearIntelligentSearch();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={aiSearching}
              onClick={handleAiSearch}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
            >
              {aiSearching ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>AI Search</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close catalogue"
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Main 2-Pane Body */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Category & Subcategory Rail */}
          <aside className="w-60 shrink-0 border-r border-slate-200 bg-slate-50/70 flex flex-col overflow-hidden">
            {/* Exact Category Order: Basics, Switchgear, Busbar */}
            <div className="p-2.5 border-b border-slate-200">
              <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-0.5 rounded-lg">
                {CATALOG_CATEGORIES.map((c) => {
                  const active = !showRecent && category === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleCategorySwitch(c.id)}
                      className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Account Favourites, Recently Used & Vertical Category Tree */}
            <nav aria-label="Catalogue categories" className="flex-1 overflow-y-auto p-2 space-y-1">
              {favouriteRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowFavourites(true);
                    setShowRecent(false);
                    setSearch('');
                    clearIntelligentSearch();
                  }}
                  className={`w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium flex items-center justify-between transition-colors ${
                    showFavourites && !search.trim()
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-200/60'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Star className={`w-3.5 h-3.5 ${showFavourites ? 'fill-amber-400 text-amber-400' : 'text-amber-500'}`} />
                    <span>Favourites</span>
                  </span>
                  <span className="text-[11px] opacity-80 tabular-nums">{favouriteRows.length}</span>
                </button>
              )}

              {effectiveRecentRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowRecent(true);
                    setShowFavourites(false);
                    setSearch('');
                    clearIntelligentSearch();
                  }}
                  className={`w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium flex items-center justify-between transition-colors ${
                    showRecent && !search.trim()
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-200/60'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Recently used</span>
                  </span>
                  <span className="text-[11px] opacity-80 tabular-nums">{effectiveRecentRows.length}</span>
                </button>
              )}

              {treeLoading ? (
                <div className="p-2 space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="h-7 rounded-md bg-slate-200/70 animate-pulse" />
                  ))}
                </div>
              ) : (
                tree.l1Options.map((l1) => {
                  const l2Opts = tree.l2ByL1[l1] || [];
                  const isL1Active = !showRecent && !showFavourites && !search.trim() && selectedL1 === l1;
                  return (
                    <div key={l1} className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowRecent(false);
                          setShowFavourites(false);
                          setSearch('');
                          clearIntelligentSearch();
                          setSelectedL1(l1);
                          setSelectedL2(l2Opts[0] || null);
                          setSelectedL3(null);
                          setMccbFilters(DEFAULT_MCCB_FILTERS);
                          setMeterFilters(DEFAULT_METER_FILTERS);
                          setBrandFilter('All');
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium flex items-center justify-between transition-colors ${
                          isL1Active && l2Opts.length === 0
                            ? 'bg-slate-900 text-white'
                            : isL1Active
                            ? 'bg-white text-slate-900 font-semibold border border-slate-200'
                            : 'text-slate-700 hover:bg-slate-200/60'
                        }`}
                      >
                        <span className="truncate">{l1}</span>
                        {l2Opts.length > 0 &&
                          (isL1Active ? (
                            <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                          ))}
                      </button>

                      {isL1Active && l2Opts.length > 0 && (
                        <div className="pl-3 space-y-0.5">
                          {l2Opts.map((l2) => {
                            const l3Opts = tree.l3ByL1L2[`${l1} > ${l2}`] || [];
                            const isL2Active = selectedL2 === l2;
                            const showL3Children =
                              isL2Active &&
                              l3Opts.length > 0 &&
                              l1 !== 'Miscellaneous' &&
                              l2 !== 'MCCB';

                            return (
                              <div key={l2} className="space-y-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedL2(l2);
                                    setSelectedL3(null);
                                    setMccbFilters(DEFAULT_MCCB_FILTERS);
                                    setMeterFilters(DEFAULT_METER_FILTERS);
                                    setBrandFilter('All');
                                  }}
                                  className={`w-full px-2.5 py-1.5 rounded-md text-left text-xs transition-colors flex items-center justify-between ${
                                    isL2Active && !selectedL3
                                      ? 'bg-slate-900 text-white font-medium'
                                      : isL2Active
                                      ? 'text-slate-900 font-semibold bg-slate-200/60'
                                      : 'text-slate-600 hover:bg-slate-200/50 hover:text-slate-900'
                                  }`}
                                >
                                  <span className="truncate">{l2}</span>
                                </button>

                                {showL3Children && (
                                  <div className="pl-3 space-y-0.5">
                                    {l3Opts.map((l3) => (
                                      <button
                                        key={l3}
                                        type="button"
                                        onClick={() => setSelectedL3(l3)}
                                        className={`w-full px-2 py-1 rounded text-left text-[11px] truncate transition-colors ${
                                          selectedL3 === l3
                                            ? 'bg-slate-900 text-white font-medium'
                                            : 'text-slate-600 hover:bg-slate-200/50 hover:text-slate-900'
                                        }`}
                                      >
                                        {l3}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </nav>
          </aside>

          {/* Right Product List + Contextual Specialised Filters */}
          <section className="flex-1 min-w-0 flex flex-col overflow-hidden bg-white">
            {/* Context Bar (Current location + result count + optional brand filter toggle) */}
            <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-slate-600 truncate">
                {intelligentSearch?.active ? (
                  <span>
                    Intelligent search for <strong className="text-slate-900">&ldquo;{intelligentSearch.query}&rdquo;</strong>
                  </span>
                ) : search.trim() ? (
                  <span>
                    Search results for <strong className="text-slate-900">&ldquo;{search.trim()}&rdquo;</strong>
                  </span>
                ) : showRecent ? (
                  <strong className="text-slate-900">Recently used products</strong>
                ) : (
                  <span className="font-medium text-slate-900">
                    {[
                      CATALOG_CATEGORIES.find((c) => c.id === category)?.label,
                      selectedL1,
                      selectedL2,
                      selectedL3,
                    ]
                      .filter(Boolean)
                      .join(' / ')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {!loading && (
                  <span className="text-xs text-slate-500 tabular-nums">
                    {visibleRows.length} product{visibleRows.length === 1 ? '' : 's'}
                  </span>
                )}
                {!isPowerMeter && !isMccb && availableBrands.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setShowBrandBar((v) => !v)}
                    className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-md border transition-colors ${
                      showBrandBar || brandFilter !== 'All'
                        ? 'border-slate-900 text-slate-900 bg-slate-100'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>{brandFilter === 'All' ? 'Brand' : brandFilter}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Intelligent Search Interpreted Filters & Follow-up Refinement Bar */}
            {intelligentSearch?.active && (
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/90 space-y-2 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                      <Sparkles className="w-3 h-3 text-slate-600" />
                      <span>
                        {intelligentSearch.mode === 'ai' ? 'AI interpreted' : 'Deterministic match'}
                      </span>
                    </span>
                    {buildIntentFilterPills(intelligentSearch.interpretedIntent).map((pill) => (
                      <span
                        key={pill}
                        className="text-[11px] font-medium text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded-md tabular-nums"
                      >
                        {pill}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={clearIntelligentSearch}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline shrink-0"
                  >
                    Clear AI search
                  </button>
                </div>

                {intelligentSearch.clarifications.length > 0 && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-md px-2.5 py-1.5">
                    {intelligentSearch.clarifications.join(' ')}
                  </p>
                )}

                <form onSubmit={handleRefineSearch} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={refineQuery}
                    onChange={(e) => setRefineQuery(e.target.value)}
                    placeholder="Refine results (e.g. change to 50kA, 4P, or electronic trip)..."
                    className="flex-1 h-7 px-2.5 rounded-md border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={aiSearching || !refineQuery.trim()}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 shrink-0"
                  >
                    {aiSearching ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                    <span>Refine</span>
                  </button>
                </form>
              </div>
            )}

            {/* Progressive Brand Filter Bar (Only when explicitly toggled on generic lists) */}
            {showBrandBar && !isPowerMeter && !isMccb && availableBrands.length > 1 && (
              <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center gap-2 shrink-0">
                <ManufacturerFilter options={brandOptions} value={brandFilter} onChange={setBrandFilter} />
              </div>
            )}

            {/* Specialised Filter Bar 1: Power Metering (Revealed ONLY in Power Metering) */}
            {isPowerMeter && (
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center gap-4 shrink-0">
                <div className="flex items-center gap-2">
                  <label htmlFor="meter-brand-select" className="text-xs font-medium text-slate-600">
                    Brand
                  </label>
                  <select
                    id="meter-brand-select"
                    value={meterFilters.brand}
                    onChange={(e) =>
                      setMeterFilters((prev) => ({ ...prev, brand: e.target.value }))
                    }
                    className="h-7 px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    <option value="All">All brands</option>
                    {availableBrands.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="meter-type-select" className="text-xs font-medium text-slate-600">
                    Meter type
                  </label>
                  <select
                    id="meter-type-select"
                    value={meterFilters.meterType}
                    onChange={(e) =>
                      setMeterFilters((prev) => ({
                        ...prev,
                        meterType: e.target.value as PowerMeterFilterState['meterType'],
                      }))
                    }
                    className="h-7 px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    {METER_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t === 'All' ? 'All types' : t}
                      </option>
                    ))}
                  </select>
                </div>

                {hasActiveMeterFilter && (
                  <button
                    type="button"
                    onClick={() => setMeterFilters(DEFAULT_METER_FILTERS)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline ml-auto"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            )}

            {/* Specialised Filter Bar 2: MCCB (Revealed ONLY in Circuit Breakers > MCCB) */}
            {isMccb && (
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center gap-4 shrink-0">
                <div className="flex items-center gap-2">
                  <label htmlFor="mccb-item-type" className="text-xs font-medium text-slate-600">
                    Type
                  </label>
                  <select
                    id="mccb-item-type"
                    value={mccbFilters.itemType}
                    onChange={(e) =>
                      setMccbFilters((prev) => ({
                        ...prev,
                        itemType: e.target.value as MccbFilterState['itemType'],
                      }))
                    }
                    className="h-7 px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    {MCCB_ITEM_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="mccb-capacity" className="text-xs font-medium text-slate-600">
                    Breaking capacity
                  </label>
                  <select
                    id="mccb-capacity"
                    value={mccbFilters.capacity}
                    onChange={(e) =>
                      setMccbFilters((prev) => ({ ...prev, capacity: e.target.value }))
                    }
                    className="h-7 px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    {MCCB_CAPACITIES.map((cap) => (
                      <option key={cap} value={cap === 'All' ? 'All' : cap.toUpperCase()}>
                        {cap === 'All' ? 'All ratings' : cap}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="mccb-config" className="text-xs font-medium text-slate-600">
                    Configuration
                  </label>
                  <select
                    id="mccb-config"
                    value={mccbFilters.configType}
                    onChange={(e) =>
                      setMccbFilters((prev) => ({
                        ...prev,
                        configType: e.target.value as MccbFilterState['configType'],
                      }))
                    }
                    className="h-7 px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    {MCCB_CONFIG_TYPES.map((cfg) => (
                      <option key={cfg.value} value={cfg.value}>
                        {cfg.label}
                      </option>
                    ))}
                  </select>
                </div>

                {hasActiveMccbFilter && (
                  <button
                    type="button"
                    onClick={() => setMccbFilters(DEFAULT_MCCB_FILTERS)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline ml-auto"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            )}

            {/* Specialised Busbar Control: Busbar Insulation (Revealed ONLY in Busbar category) */}
            {category === 'Busbar' && !search.trim() && !showRecent && activeBoard && (
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
                <div className="text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">Busbar insulation</span>
                  <span className="text-slate-500 ml-2">
                    Applies to all copper busbars on {activeBoard.name}
                  </span>
                </div>
                <select
                  aria-label="Busbar insulation"
                  value={activeBoardConfig.insulationLevel || 'air'}
                  onChange={(e) => {
                    updateBoardConfig(activeBoard.id, {
                      ...activeBoardConfig,
                      insulationLevel: e.target.value,
                    });
                  }}
                  className="h-7 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-900"
                >
                  <option value="none">None</option>
                  <option value="air">Air Insulated (0.25)</option>
                  <option value="fully">Fully Insulated (1.0)</option>
                </select>
              </div>
            )}

            {/* Scrollable Results List */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {loading ? (
                <div className="p-4 space-y-2.5">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className="h-12 rounded-lg bg-slate-100 animate-pulse" />
                  ))}
                </div>
              ) : errorMsg ? (
                <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-3">
                  <AlertCircle className="w-6 h-6 text-amber-600" />
                  <p className="text-xs text-slate-700 max-w-sm">{errorMsg}</p>
                  <button
                    type="button"
                    onClick={() => setRetryToken((t) => t + 1)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : visibleRows.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-700">No matching products</p>
                  <p className="text-xs text-slate-500 max-w-sm">
                    {search.trim()
                      ? 'Try a different part number or description, or use AI Search.'
                      : 'Try clearing a filter or choosing another subcategory.'}
                  </p>
                </div>
              ) : intelligentSearch?.active ? (
                visibleRows.map(renderProductRow)
              ) : search.trim() ? (
                renderSearchGroups()
              ) : (
                visibleRows.map(renderProductRow)
              )}
            </div>
          </section>
        </div>

        {/* Expandable Selection Summary Strip */}
        {summaryOpen && selectedEntries.length > 0 && (
          <div className="border-t border-slate-200 bg-slate-50 px-5 py-2.5 max-h-36 overflow-y-auto shrink-0">
            <div className="space-y-1.5">
              {selectedEntries.map(({ item, qty }) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 text-xs text-slate-700"
                >
                  <span className="truncate">
                    <strong className="text-slate-900 tabular-nums">{qty} ×</strong>{' '}
                    {item.description}{' '}
                    {item.partNumber && (
                      <span className="text-slate-500">({getDisplayPartNumber(item.partNumber)})</span>
                    )}
                  </span>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                    <span className="font-medium text-slate-900">
                      {formatCurrency(getEffectiveUnitPrice(item) * qty)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setItemQty(item, 0)}
                      aria-label={`Remove ${item.description} from selection`}
                      className="text-slate-400 hover:text-slate-800"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Sticky Selection Summary Footer — One Primary Action */}
        <footer className="px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {selectedEntries.length === 0 ? (
              <span className="text-xs text-slate-500">Select one or more products to add</span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setSummaryOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 hover:underline tabular-nums"
                >
                  <span>
                    {selectedEntries.length} product{selectedEntries.length === 1 ? '' : 's'} ({totalSelectedUnits} qty)
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${summaryOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                <span className="text-xs text-slate-500 tabular-nums">
                  Est. {formatCurrency(selectedSubtotal)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelected({});
                    setSummaryOpen(false);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 underline"
                >
                  Clear
                </button>
                {selectedEntries.length >= 2 && selectedEntries.length <= 4 && (
                  <button
                    type="button"
                    onClick={() => setCompareIds(selectedEntries.map(entry => entry.item.id))}
                    className="text-xs text-slate-700 hover:text-slate-900 underline"
                  >
                    Compare specs
                  </button>
                )}
              </>
            )}
          </div>

          <button
            type="button"
            disabled={selectedEntries.length === 0 || saving}
            onClick={handleConfirmAdd}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {selectedEntries.length === 0
                ? 'Add to board'
                : `Add ${selectedEntries.length} item${selectedEntries.length === 1 ? '' : 's'} to board`}
            </span>
          </button>
        </footer>
      </div>
      <ProductDetailsDrawer
        catalogueId={detailsId}
        onClose={() => setDetailsId(null)}
        onOpenProduct={setDetailsId}
      />
      <TechnicalComparison ids={compareIds} onClose={() => setCompareIds(null)} />
    </div>
  );
}
