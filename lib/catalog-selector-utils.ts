/**
 * Pure, browser-safe, supplier-agnostic catalogue selector utilities.
 * Preserves all existing Q2C custom filters (Power Metering, MCCB, Busbars),
 * composite assembly parsing, search ranking, and recently-used persistence,
 * while accommodating future external supplier enrichment (e.g. Schneider API)
 * without coupling the UI to any single supplier.
 */
import type { CatalogueLifecycleNotice } from './catalogue-lifecycle';
import { POWER_METER_DEPENDENCIES } from '@/lib/automation-rules';
import { normalizeSubcategory } from '@/lib/category-utils';

export type MasterCatalogCategory = 'Basics' | 'Switchboard' | 'Busbar';

export interface CatalogCompositeComponent {
  partNumber: string;
  quantity: number;
  description?: string;
}

export interface SupplierEnrichmentMeta {
  provider?: string;
  externalId?: string;
  stockStatus?: string;
  leadTimeDays?: number;
  datasheetUrl?: string;
  lastSyncedAt?: string;
}

export interface CatalogProduct {
  id: string;
  partNumber: string;
  description: string;
  brand?: string | null;
  category: string;
  subcategory: string;
  unitPrice: number;
  labourHours: number;
  meterType?: string | null;
  productFrame?: string | null;
  mccbRole?: string | null;
  mccbVariant?: string | null;
  isCopperPriced?: boolean;
  totalCopperWeightKgPerMeter?: number | null;
  components?: CatalogCompositeComponent[] | string | null;
  updatedAt?: string | null;
  lifecycleNotice?: CatalogueLifecycleNotice;
  manufacturerDisplayName?: string | null;
  supplierMeta?: SupplierEnrichmentMeta | null;
}

export const CATALOG_CATEGORIES: ReadonlyArray<{
  id: MasterCatalogCategory;
  label: string;
}> = [
  { id: 'Basics', label: 'Basics' },
  { id: 'Switchboard', label: 'Switchgear' },
  { id: 'Busbar', label: 'Busbar' },
];

export const MCCB_CAPACITIES = ['All', '25kA', '36kA', '40kA', '50kA', '70kA'] as const;

export const MCCB_ITEM_TYPES = [
  { label: 'All', value: 'All' },
  { label: 'Breakers', value: 'Breakers' },
  { label: 'Trip Units', value: 'Trip Units' },
] as const;

export const MCCB_CONFIG_TYPES = [
  { label: 'All', value: 'All' },
  { label: 'Electronic', value: 'ELECT' },
  { label: 'Thermal Magnetic', value: 'TM' },
  { label: 'Frame', value: 'FRAME' },
] as const;

export const METER_TYPES = ['All', 'Digital', 'Analogue', 'Special'] as const;

const SWITCHGEAR_L1_ORDER = ['Circuit Breakers', 'Switches', 'Miscellaneous'];
const SWITCHGEAR_MISC_ORDER = ['Contactor', 'General Control', 'Power Metering', 'Fuses'];

export interface CategoryTreeOptions {
  l1Options: string[];
  l2ByL1: Record<string, string[]>;
  l3ByL1L2: Record<string, string[]>;
}

function sortWithOrder(values: Iterable<string>, orderList?: string[]): string[] {
  return Array.from(values).sort((a, b) => {
    if (orderList) {
      const idxA = orderList.indexOf(a);
      const idxB = orderList.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
    }
    return a.localeCompare(b);
  });
}

/**
 * Builds a clean L1 -> L2 -> L3 navigation tree from `/api/catalog?mode=tree` strings,
 * preserving Classic Q2C ordering for Switchgear and Miscellaneous.
 */
export function buildCategoryTree(
  rawSubcategories: string[],
  category: MasterCatalogCategory
): CategoryTreeOptions {
  const l1Set = new Set<string>();
  const l2Sets: Record<string, Set<string>> = {};
  const l3Sets: Record<string, Set<string>> = {};

  for (const sub of rawSubcategories) {
    if (!sub) continue;
    const parts = normalizeSubcategory(sub, category);
    if (parts.length === 0) continue;

    const [p1, p2, p3] = parts;
    l1Set.add(p1);

    if (p2) {
      if (!l2Sets[p1]) l2Sets[p1] = new Set<string>();
      l2Sets[p1].add(p2);
    }

    if (p2 && p3) {
      const key = `${p1} > ${p2}`;
      if (!l3Sets[key]) l3Sets[key] = new Set<string>();
      l3Sets[key].add(p3);
    }
  }

  const l1Options = sortWithOrder(
    l1Set,
    category === 'Switchboard' ? SWITCHGEAR_L1_ORDER : undefined
  );

  const l2ByL1: Record<string, string[]> = {};
  for (const [l1, set] of Object.entries(l2Sets)) {
    l2ByL1[l1] = sortWithOrder(
      set,
      category === 'Switchboard' && l1 === 'Miscellaneous' ? SWITCHGEAR_MISC_ORDER : undefined
    );
  }

  const l3ByL1L2: Record<string, string[]> = {};
  for (const [key, set] of Object.entries(l3Sets)) {
    l3ByL1L2[key] = sortWithOrder(set);
  }

  return { l1Options, l2ByL1, l3ByL1L2 };
}

export function isPowerMeterContext(
  selectedL1: string | null,
  selectedL2: string | null,
  selectedL3: string | null
): boolean {
  const targets = [selectedL1, selectedL2, selectedL3];
  return targets.some((t) => t === 'Power Metering' || t === 'Power Meters');
}

export function isMccbContext(
  category: MasterCatalogCategory,
  selectedL1: string | null,
  selectedL2: string | null
): boolean {
  return category === 'Switchboard' && selectedL1 === 'Circuit Breakers' && selectedL2 === 'MCCB';
}

/**
 * Parses composite assembly component definitions (JSON string or array).
 */
export function parseCompositeComponents(
  components: CatalogProduct['components']
): CatalogCompositeComponent[] {
  if (!components) return [];
  let parsed: unknown = components;
  if (typeof components === 'string') {
    try {
      parsed = JSON.parse(components);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      partNumber: String(c.partNumber || '').trim(),
      quantity: Math.max(1, Number(c.quantity) || 1),
      description: c.description ? String(c.description) : undefined,
    }))
    .filter((c) => c.partNumber.length > 0);
}

/**
 * Exact Classic MCCB subcategory token parser (breaking capacity + tech type).
 */
export function parseMccbTokens(subcategory: string): {
  capacity: string | null;
  type: string | null;
  kA: number;
} {
  if (!subcategory) return { capacity: null, type: null, kA: 0 };
  const parts = subcategory.split(' > ');
  const lastPart = parts[parts.length - 1].toUpperCase();
  const tokens = lastPart
    .split(' ')
    .map((t) => t.trim())
    .filter(Boolean);

  let capacity: string | null = null;
  let type: string | null = null;
  let kA = 0;

  for (const token of tokens) {
    const capMatch = token.match(/^(\d+)KA$/);
    if (capMatch) {
      capacity = token;
      kA = parseInt(capMatch[1], 10);
    }
    if (['ELECT', 'TM', 'FRAME'].includes(token)) {
      type = token;
    }
  }
  return { capacity, type, kA };
}

export interface MccbFilterState {
  itemType: 'All' | 'Breakers' | 'Trip Units';
  capacity: string; // 'All' | '25KA' | '36KA' | '40KA' | '50KA' | '70KA'
  configType: 'All' | 'ELECT' | 'TM' | 'FRAME';
}

export function filterAndSortMccbProducts<T extends CatalogProduct>(
  items: T[],
  filters: MccbFilterState
): T[] {
  const isTripUnit = (item: CatalogProduct) => {
    const desc = (item.description || '').toUpperCase().trim();
    return desc.includes('TRIP UNIT') || desc.includes('BASE TRIP UNIT') || item.mccbRole === 'TRIP_UNIT';
  };

  const getTech = (item: CatalogProduct) => {
    const { type } = parseMccbTokens(item.subcategory);
    const desc = (item.description || '').toUpperCase();
    if (type === 'ELECT') return 'ELECT';
    if (type === 'TM') return 'TM';
    if (type === 'FRAME') return 'FRAME';
    if (desc.includes('ELECT') || desc.includes('MICROLOGIC')) return 'ELECT';
    if (desc.includes(' TM ')) return 'TM';
    return null;
  };

  const normalizedCap = filters.capacity === 'All' ? 'All' : filters.capacity.toUpperCase();

  const filtered = items.filter((item) => {
    const tripUnit = isTripUnit(item);

    if (filters.itemType === 'Breakers' && tripUnit) return false;
    if (filters.itemType === 'Trip Units' && !tripUnit) return false;

    if (!tripUnit && normalizedCap !== 'All') {
      const { capacity } = parseMccbTokens(item.subcategory);
      if (capacity !== normalizedCap) return false;
    }

    if (filters.configType !== 'All') {
      const tech = getTech(item);
      if (tech && tech !== filters.configType) return false;
    }

    return true;
  });

  const typeOrder: Record<string, number> = { ELECT: 1, TM: 2, FRAME: 3 };
  return [...filtered].sort((a, b) => {
    const tokensA = parseMccbTokens(a.subcategory);
    const tokensB = parseMccbTokens(b.subcategory);
    if (tokensA.kA !== tokensB.kA) return tokensA.kA - tokensB.kA;
    const orderA = tokensA.type ? typeOrder[tokensA.type] || 99 : 99;
    const orderB = tokensB.type ? typeOrder[tokensB.type] || 99 : 99;
    if (orderA !== orderB) return orderA - orderB;
    return (a.description || '').localeCompare(b.description || '');
  });
}

export interface PowerMeterFilterState {
  brand: string; // 'All' | brand string
  meterType: 'All' | 'Digital' | 'Analogue' | 'Special';
}

export function normalizeBrandLabel(brand?: string | null): string {
  if (!brand) return '';
  const trimmed = brand.trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'schneider electric' || lower === 'schneider') return 'Schneider Electric';
  if (lower === 'mercs') return 'MERCS';
  if (lower === 'nhp') return 'NHP';
  if (lower === 'ipd') return 'IPD';
  return trimmed;
}

export function getAvailableBrands(items: CatalogProduct[]): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const b = normalizeBrandLabel(item.brand);
    if (!b) continue;
    counts.set(b, (counts.get(b) || 0) + 1);
  }
  // Sort by frequency descending, then alphabetically (supplier-agnostic)
  return Array.from(counts.entries())
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])))
    .map(([brand]) => brand);
}

export interface BrandOption { name: string; count: number }

/** Manufacturer choices for the catalogue filter: reviewed spellings merged, largest first. Rows without a brand are left out. */
export function getBrandOptions(items: readonly { brand?: string | null }[]): BrandOption[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const name = normalizeBrandLabel(item.brand);
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function filterPowerMeterProducts<T extends CatalogProduct>(
  items: T[],
  filters: PowerMeterFilterState
): T[] {
  return items.filter((item) => {
    if (filters.brand !== 'All') {
      const normalized = normalizeBrandLabel(item.brand);
      if (normalized !== filters.brand) return false;
    }
    if (filters.meterType !== 'All') {
      if (filters.meterType === 'Special') {
        return item.meterType === 'Special' || !item.meterType;
      }
      return item.meterType === filters.meterType;
    }
    return true;
  });
}

export interface GroupedSearchResults<T extends CatalogProduct> {
  topHits: T[];
  basics: T[];
  switchgear: T[];
  busbar: T[];
  other: T[];
}

export function groupSearchResults<T extends CatalogProduct>(
  items: T[],
  query: string
): GroupedSearchResults<T> {
  const result: GroupedSearchResults<T> = {
    topHits: [],
    basics: [],
    switchgear: [],
    busbar: [],
    other: [],
  };
  const q = query.trim().toUpperCase();
  if (!q) return result;

  for (const item of items) {
    const part = (item.partNumber || '').toUpperCase();
    if (part === q || part.startsWith(q)) {
      result.topHits.push(item);
      continue;
    }
    const cat = (item.category || '').toLowerCase();
    if (cat === 'basics') result.basics.push(item);
    else if (cat === 'switchboard') result.switchgear.push(item);
    else if (cat === 'busbar' || cat === 'busbars') result.busbar.push(item);
    else result.other.push(item);
  }

  return result;
}

export function getDependencyHint(item: CatalogProduct): string | null {
  const part = (item.partNumber || '').toUpperCase();
  const desc = (item.description || '').toLowerCase();
  const comps = parseCompositeComponents(item.components);

  if (comps.length > 0) {
    return `Includes ${comps.length} linked component${comps.length === 1 ? '' : 's'} automatically`;
  }
  if (
    item.productFrame === 'NSX100-250' ||
    part.startsWith('NSX100') ||
    part.startsWith('NSX160') ||
    part.startsWith('NSX250')
  ) {
    return 'Adds 2 terminal shields and 1 rotary handle automatically';
  }
  if (
    item.productFrame === 'NSX400-630' ||
    part.startsWith('NSX400') ||
    part.startsWith('NSX630')
  ) {
    return 'Adds 2 terminal shields and 1 rotary handle automatically';
  }
  const meterDep = (POWER_METER_DEPENDENCIES as Record<string, string>)[part];
  if (meterDep) {
    return `Adds required meter accessory (${meterDep}) automatically`;
  }
  if (desc.includes('power meter') || desc.includes('pm5')) {
    return 'Adds digital meter fuses, test link and wiring automatically';
  }
  return null;
}

const RECENT_STORAGE_KEY = 'q2c_recent_catalog_items_v1';
const MAX_RECENT_ITEMS = 8;

export function loadRecentCatalogProducts(): CatalogProduct[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p) => p && typeof p.id === 'string' && typeof p.description === 'string').slice(0, MAX_RECENT_ITEMS);
  } catch {
    return [];
  }
}

export function recordRecentCatalogProducts(added: CatalogProduct[]): CatalogProduct[] {
  const existing = loadRecentCatalogProducts();
  const merged = [...added, ...existing];
  const seen = new Set<string>();
  const deduped: CatalogProduct[] = [];
  for (const item of merged) {
    const key = item.partNumber || item.id;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
    if (deduped.length >= MAX_RECENT_ITEMS) break;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(deduped));
    } catch {
      // Ignore storage quota errors
    }
  }
  return deduped;
}
