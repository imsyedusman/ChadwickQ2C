'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Sparkles,
  X,
  Plus,
  Minus,
  Check,
  Loader2,
  SlidersHorizontal,
  Info,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import ItemSelection from '@/components/QuoteBuilder/ItemSelection';
import { POWER_METER_DEPENDENCIES } from '@/lib/automation-rules';
import { formatCurrency } from '@/lib/utils';

export interface CatalogRow {
  id: string;
  partNumber: string;
  description: string;
  brand?: string;
  category: string;
  subcategory: string;
  unitPrice: number;
  labourHours: number;
  productFrame?: string | null;
  isCopperPriced?: boolean;
  totalCopperWeightKgPerMeter?: number | null;
}

interface SmartCatalogDrawerProps {
  isOpen: boolean;
  quoteId: string;
  boardId: string;
  initialCategory?: 'Basics' | 'Switchboard' | 'Busbar';
  initialL1?: string;
  initialL2?: string;
  requirementHint?: string;
  onClose: () => void;
  onAddItems: (items: Array<{ item: CatalogRow; qty: number }>) => Promise<void>;
}

function getDependencyPreview(item: CatalogRow): string | null {
  const part = (item.partNumber || '').toUpperCase();
  const desc = (item.description || '').toLowerCase();
  if (part.startsWith('NSX100') || part.startsWith('NSX160') || part.startsWith('NSX250')) {
    return 'Auto adds 2 terminal shields and 1 rotary handle (NSX100 to 250)';
  }
  if (part.startsWith('NSX400') || part.startsWith('NSX630')) {
    return 'Auto adds 2 terminal shields and 1 rotary handle (NSX400 to 630)';
  }
  const meterDep = (POWER_METER_DEPENDENCIES as Record<string, string>)[part];
  if (meterDep) {
    return `Auto adds required meter accessory (${meterDep})`;
  }
  if (desc.includes('power meter') || desc.includes('pm5')) {
    return 'Auto adds digital meter fuses, test link and wiring';
  }
  return null;
}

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
  const [mode, setMode] = useState<'guided' | 'filters'>('guided');
  const [category, setCategory] = useState<'Basics' | 'Switchboard' | 'Busbar'>(initialCategory);
  const [search, setSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [brandFilter, setBrandFilter] = useState<string>('All');
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [aiSearching, setAiSearching] = useState(false);
  const [selected, setSelected] = useState<Record<string, { item: CatalogRow; qty: number }>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCategory(initialCategory || 'Basics');
    setSelected({});
    setSearch('');
    setBrandFilter('All');
    setShowAdvancedFilters(false);
    setErrorMsg(null);
    const defaultGroup =
      initialL2 === 'Power Metering'
        ? 'Meter'
        : initialL2 === 'MCCB'
        ? 'NSX'
        : initialCategory === 'Busbar'
        ? 'BB-'
        : '';
    setActiveGroup(defaultGroup);
    // Open directly in specialised filters if Power Metering was requested explicitly
    setMode(initialL2 === 'Power Metering' ? 'filters' : 'guided');
  }, [isOpen, initialCategory, initialL2]);

  const fetchCatalogRows = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setErrorMsg(null);
    const term = (search.trim() || activeGroup).trim();

    try {
      const params = new URLSearchParams({
        category,
        take: '40',
      });
      if (term) params.set('search', term);
      if (brandFilter !== 'All') params.set('brand', brandFilter);

      const timeoutId = setTimeout(() => {
        if (!signal.aborted) {
          // Handled via outer AbortController
        }
      }, 10000);

      const res = await fetch(`/api/catalog?${params.toString()}`, { signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Catalogue request failed (${res.status})`);
      }

      const json = await res.json();
      const list: CatalogRow[] = Array.isArray(json) ? json : json.data || json.items || [];
      if (!signal.aborted) {
        setRows(list);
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
  }, [category, search, activeGroup, brandFilter]);

  useEffect(() => {
    if (!isOpen || mode !== 'guided') return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setLoading(false);
      setErrorMsg('Catalogue request timed out. Please retry.');
    }, 10000);

    const debounce = setTimeout(() => {
      fetchCatalogRows(controller.signal).finally(() => clearTimeout(timeout));
    }, 150);

    return () => {
      clearTimeout(debounce);
      clearTimeout(timeout);
      controller.abort();
      setLoading(false);
    };
  }, [isOpen, mode, fetchCatalogRows, retryToken]);

  if (!isOpen) return null;

  const toggleSelect = (item: CatalogRow) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[item.id]) delete next[item.id];
      else next[item.id] = { item, qty: 1 };
      return next;
    });
  };

  const setSelectedQty = (itemId: string, qty: number) => {
    const safe = Math.max(1, qty);
    setSelected((prev) => (prev[itemId] ? { ...prev, [itemId]: { ...prev[itemId], qty: safe } } : prev));
  };

  const handleAiSearch = async () => {
    if (!search.trim()) {
      toast.info('Describe what you need, then select AI Search');
      return;
    }
    setAiSearching(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoteId,
          boardId,
          prompt: search.trim(),
          intent: 'extract_spec',
        }),
      });
      if (!res.ok) throw new Error('AI search failed');
      const data = await res.json();
      if (Array.isArray(data.groundedCatalogSuggestions) && data.groundedCatalogSuggestions.length > 0) {
        setRows(
          data.groundedCatalogSuggestions.map((g: any) => ({
            id: g.id,
            partNumber: g.partNumber,
            description: g.description,
            category: g.category,
            subcategory: g.subcategory,
            unitPrice: g.unitPrice,
            labourHours: g.labourHours,
          }))
        );
        toast.success(`Found ${data.groundedCatalogSuggestions.length} matching catalogue items`);
        return;
      }
      toast.info('Showing standard catalogue search results');
    } catch {
      toast.error('AI search unavailable right now');
    } finally {
      setAiSearching(false);
    }
  };

  const selectedEntries = Object.values(selected);

  const handleConfirmAdd = async () => {
    if (selectedEntries.length === 0 || saving) return;
    setSaving(true);
    try {
      await onAddItems(selectedEntries);
      setSelected({});
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Could not add selected items');
    } finally {
      setSaving(false);
    }
  };

  // Familiar groupings aligned with Chadwick's Excel tender tool (Basic, CBs, Special CBs, Switches, Misc, Busbars)
  const groupChips =
    category === 'Basics'
      ? [
          { label: 'All Basics', value: '' },
          { label: 'Enclosures', value: 'TIER' },
          { label: 'Busbar Supports', value: 'Cleat' },
          { label: 'Testing and Delivery', value: 'MISC' },
        ]
      : category === 'Switchboard'
      ? [
          { label: 'All Switchgear', value: '' },
          { label: 'CBs (MCCB)', value: 'NSX' },
          { label: 'Special CBs (ACB / ATS)', value: 'ATS' },
          { label: 'Switches', value: 'Switch' },
          { label: 'Power Metering', value: 'Meter' },
          { label: 'Misc and Control', value: 'Relay' },
        ]
      : [
          { label: 'All Busbars', value: '' },
          { label: 'Main Copper', value: 'BB-' },
          { label: 'Insulation', value: 'Insul' },
          { label: 'Supports', value: 'Cleat' },
        ];

  const uniqueBrands = Array.from(new Set(rows.map((r) => r.brand).filter(Boolean) as string[])).slice(0, 6);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/30" onClick={onClose} />
      <aside
        aria-label="Catalogue selection"
        className="relative w-[860px] max-w-[95vw] h-screen bg-white shadow-2xl flex flex-col z-10 font-sans"
      >
        {/* Fixed Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {requirementHint ? `Add to ${requirementHint}` : 'Catalogue'}
            </h2>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                onClick={() => setMode('guided')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                  mode === 'guided'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Quick Select
              </button>
              <button
                onClick={() => setMode('filters')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${
                  mode === 'filters'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Specialised Filters</span>
              </button>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close catalogue"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'filters' ? (
          <div className="flex-1 min-h-0 overflow-hidden">
            <ItemSelection
              onClose={onClose}
              initialCategory={category}
              initialL1={initialL1}
              initialL2={initialL2}
            />
          </div>
        ) : (
          <>
            {/* Fixed Search + Category Order (Basics, Switchgear, Busbar) + Progressive Groupings */}
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 space-y-3 shrink-0">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAiSearch();
                    }}
                    placeholder="Search part number, description, or rating..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <button
                  disabled={aiSearching}
                  onClick={handleAiSearch}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  {aiSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>AI Search</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Exact Category Order: Basics, Switchgear, Busbar */}
                <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200">
                  {[
                    { id: 'Basics' as const, label: 'Basics' },
                    { id: 'Switchboard' as const, label: 'Switchgear' },
                    { id: 'Busbar' as const, label: 'Busbar' },
                  ].map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        setCategory(c.id);
                        setActiveGroup('');
                        setBrandFilter('All');
                      }}
                      className={`px-3 py-1 rounded-md text-xs font-medium ${
                        category === c.id
                          ? 'bg-slate-900 text-white font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {groupChips.map((g) => (
                    <button
                      key={g.label}
                      onClick={() => {
                        setSearch('');
                        setActiveGroup(g.value);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        activeGroup === g.value && !search
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}

                  {uniqueBrands.length > 1 && (
                    <button
                      onClick={() => setShowAdvancedFilters((v) => !v)}
                      className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-200/70"
                    >
                      {showAdvancedFilters ? 'Hide Brand' : 'Filter Brand'}
                    </button>
                  )}
                </div>
              </div>

              {/* Progressive Disclosure: Brand Filter Only When Requested */}
              {showAdvancedFilters && uniqueBrands.length > 1 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-200">
                  <span className="text-[11px] font-medium text-slate-500 mr-1">Brand:</span>
                  {['All', ...uniqueBrands].map((b) => (
                    <button
                      key={b}
                      onClick={() => setBrandFilter(b)}
                      className={`px-2.5 py-0.5 rounded-md text-xs font-medium border ${
                        brandFilter === b
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Consistent Scrollable Results Area */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 divide-y divide-slate-100">
              {loading ? (
                <div className="py-4 space-y-3">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="h-14 rounded-lg bg-slate-100 animate-pulse" />
                  ))}
                </div>
              ) : errorMsg ? (
                <div className="py-16 text-center space-y-3">
                  <AlertCircle className="w-6 h-6 text-amber-600 mx-auto" />
                  <p className="text-xs font-medium text-slate-800">{errorMsg}</p>
                  <button
                    onClick={() => setRetryToken((t) => t + 1)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : rows.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <p className="text-xs font-medium text-slate-700">No matching catalogue items.</p>
                  <button
                    onClick={() => setMode('filters')}
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    Open Specialised Filters
                  </button>
                </div>
              ) : (
                rows.map((item) => {
                  const sel = selected[item.id];
                  const dep = getDependencyPreview(item);
                  return (
                    <div
                      key={item.id}
                      className={`py-3 flex items-center justify-between gap-4 ${
                        sel ? 'bg-blue-50/40 -mx-5 px-5' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleSelect(item)}
                          className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                            sel
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-300 hover:border-slate-500'
                          }`}
                          aria-label={`Select ${item.description}`}
                        >
                          {sel && <Check className="w-3.5 h-3.5" />}
                        </button>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {item.description}
                          </div>
                          <div className="text-[11.5px] text-slate-600 tabular-nums mt-0.5">
                            {item.partNumber} {item.brand ? `· ${item.brand}` : ''} ·{' '}
                            {formatCurrency(item.unitPrice)} · {item.labourHours}h
                          </div>
                          {dep && (
                            <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                              <Info className="w-3 h-3 text-slate-500 shrink-0" />
                              <span>{dep}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {sel ? (
                        <div className="inline-flex items-center border border-slate-300 rounded-md bg-white shrink-0">
                          <button
                            type="button"
                            onClick={() => setSelectedQty(item.id, sel.qty - 1)}
                            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={sel.qty}
                            onChange={(e) => setSelectedQty(item.id, parseInt(e.target.value, 10) || 1)}
                            className="w-10 h-7 text-center text-xs font-semibold tabular-nums border-x border-slate-200 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setSelectedQty(item.id, sel.qty + 1)}
                            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleSelect(item)}
                          className="h-7 px-3 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 shrink-0"
                        >
                          Select
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Fixed Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-slate-600 tabular-nums">
                {selectedEntries.length === 0
                  ? 'Select products to add to this board'
                  : `${selectedEntries.length} product${selectedEntries.length === 1 ? '' : 's'} selected`}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onClose}
                  className="h-8 px-3 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-200/60"
                >
                  Cancel
                </button>
                <button
                  disabled={selectedEntries.length === 0 || saving}
                  onClick={handleConfirmAdd}
                  className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>
                    Add {selectedEntries.length > 0 ? `${selectedEntries.length} Selected` : 'Selected'}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
