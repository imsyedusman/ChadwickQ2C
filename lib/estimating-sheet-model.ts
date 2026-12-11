/**
 * Pure, browser-safe, supplier-agnostic estimating sheet model.
 * Aligns New Workspace's Estimating page with Chadwick's Current Tender Tool v2
 * workflow sequence (Basics, Circuit Breakers, Special Circuit Breakers,
 * Miscellaneous, Switches, Busbars) while reusing existing Q2C catalogue records,
 * automation, composite assembly logic, and pricing.
 */
import type { Board, Item } from '@/context/QuoteContext';
import type { VisualBoardModel } from '@/lib/visual-board-model';
import {
  CatalogProduct,
  MasterCatalogCategory,
  parseCompositeComponents,
} from '@/lib/catalog-selector-utils';

export type EstimatingCategoryId =
  | 'basics'
  | 'circuit_breakers'
  | 'special_circuit_breakers'
  | 'miscellaneous'
  | 'switches'
  | 'busbars';

export interface EstimatingCategoryDefinition {
  id: EstimatingCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  catalogCategory: MasterCatalogCategory;
  catalogL1?: string;
  catalogL2?: string;
  /** API query params for prelisting familiar products in this category */
  prelistQuery: {
    category: MasterCatalogCategory;
    subcategory?: string;
    excludeSubcategory?: string;
    take: number;
  };
  /** Preferred section group ordering aligned with Current Tender Tool v2 */
  groupOrder: string[];
}

/**
 * Supplier-agnostic workbook group ordering registry.
 * Kept separate from supplier/catalogue data so external API enrichment
 * (e.g. Schneider API) can update pricing/metadata without altering layout order.
 */
export const WORKBOOK_GROUP_ORDER: Readonly<Record<EstimatingCategoryId, readonly string[]>> = {
  basics: [
    'Cubic Switchboard Enclosures (includes busbar supports)',
    'Outdoor & Custom Switchboard Enclosures',
    'CT Metering',
    '100A Series Metering',
    'Miscellaneous',
  ],
  circuit_breakers: [
    'MCCB — 25kA',
    'MCCB — 36kA',
    'MCCB — 40kA',
    'MCCB — 50kA',
    'MCCB — 70kA',
    'MCCB Accessories',
    'MCB & Chassis',
    'RCBO & RCD',
  ],
  special_circuit_breakers: [
    'Air Circuit Breakers (ACB)',
    'ACB Accessories',
    'Automatic Transfer Switches (ATS)',
    'ATS Accessories',
  ],
  miscellaneous: [
    'Power Metering',
    'Fuses',
    'Wiring',
    'Current Transformers',
    'Surge Protection',
    'General Control',
    'Power Cable',
    'Fault Current Limiters',
    'Contactors',
    'Temperature Control',
  ],
  switches: [
    'Isolators — 3P',
    'Isolators — 4P',
    'Manual Changeover (MTS)',
    'ATS Changeover Switches',
    'Switch Accessories',
  ],
  busbars: [
    'Custom Busbar',
    'Cubic Busbars',
    'Busbar Supports',
    'MCCB Tee Off Bars',
    'CT Chamber Labour',
    'ACB & Isolators Labour',
    'Chassis Tee Offs Labour',
    'Busbar Insulation',
    'Miscellaneous',
  ],
};

export const ESTIMATING_CATEGORIES: ReadonlyArray<EstimatingCategoryDefinition> = [
  {
    id: 'basics',
    label: 'Basics',
    shortLabel: 'Basics',
    description: 'Enclosures, tiers, compartments, CT metering, series metering and delivery.',
    catalogCategory: 'Basics',
    prelistQuery: { category: 'Basics', take: 120 },
    groupOrder: [...WORKBOOK_GROUP_ORDER.basics],
  },
  {
    id: 'circuit_breakers',
    label: 'Circuit Breakers',
    shortLabel: 'Circuit Breakers',
    description: 'MCCBs, MCBs, RCBOs, RCDs, chassis and breaker accessories.',
    catalogCategory: 'Switchboard',
    catalogL1: 'Circuit Breakers',
    catalogL2: 'MCCB',
    prelistQuery: {
      category: 'Switchboard',
      subcategory: 'Circuit Breakers',
      take: 450,
    },
    groupOrder: [...WORKBOOK_GROUP_ORDER.circuit_breakers],
  },
  {
    id: 'special_circuit_breakers',
    label: 'Special Circuit Breakers',
    shortLabel: 'Special CBs',
    description: 'Air circuit breakers (ACBs), automatic transfer switches (ATS) and accessories.',
    catalogCategory: 'Switchboard',
    catalogL1: 'Circuit Breakers',
    catalogL2: 'ACB',
    prelistQuery: {
      category: 'Switchboard',
      subcategory: 'Circuit Breakers',
      take: 450,
    },
    groupOrder: [...WORKBOOK_GROUP_ORDER.special_circuit_breakers],
  },
  {
    id: 'miscellaneous',
    label: 'Miscellaneous',
    shortLabel: 'Miscellaneous',
    description: 'Power metering, contactors, general control, surge protection, CTs and fuses.',
    catalogCategory: 'Switchboard',
    catalogL1: 'Miscellaneous',
    catalogL2: 'Power Metering',
    prelistQuery: {
      category: 'Switchboard',
      subcategory: 'Miscellaneous',
      excludeSubcategory: 'Miscellaneous > Switchboard',
      take: 350,
    },
    groupOrder: [...WORKBOOK_GROUP_ORDER.miscellaneous],
  },
  {
    id: 'switches',
    label: 'Switches',
    shortLabel: 'Switches',
    description: '3-pole and 4-pole isolators, manual changeover (MTS) and ATS changeover switches.',
    catalogCategory: 'Switchboard',
    catalogL1: 'Switches',
    prelistQuery: {
      category: 'Switchboard',
      subcategory: 'Switches',
      take: 120,
    },
    groupOrder: [...WORKBOOK_GROUP_ORDER.switches],
  },
  {
    id: 'busbars',
    label: 'Busbars',
    shortLabel: 'Busbars',
    description: 'Custom and Cubic copper busbars, busbar insulation, supports and tee-off labour.',
    catalogCategory: 'Busbar',
    prelistQuery: { category: 'Busbar', take: 120 },
    groupOrder: [...WORKBOOK_GROUP_ORDER.busbars],
  },
];

/**
 * Determines whether a fetched CatalogProduct belongs in a given Excel estimating category.
 */
export function doesCatalogProductBelongToCategory(
  product: CatalogProduct,
  categoryId: EstimatingCategoryId
): boolean {
  const cat = (product.category || '').toLowerCase();
  const sub = (product.subcategory || '').toLowerCase();

  switch (categoryId) {
    case 'basics':
      return cat === 'basics';
    case 'busbars':
      return cat === 'busbar' || cat === 'busbars';
    case 'switches':
      return sub.startsWith('switches');
    case 'special_circuit_breakers':
      return (
        sub.startsWith('circuit breakers > acb') ||
        sub.startsWith('circuit breakers > ats')
      );
    case 'circuit_breakers':
      return (
        sub.startsWith('circuit breakers') &&
        !sub.startsWith('circuit breakers > acb') &&
        !sub.startsWith('circuit breakers > ats')
      );
    case 'miscellaneous':
      return (
        cat === 'switchboard' &&
        sub.startsWith('miscellaneous') &&
        sub !== 'miscellaneous > switchboard'
      );
    default:
      return false;
  }
}

/**
 * Maps any persisted Board Item into one of the 6 Excel-ordered estimating categories.
 * Guarantees zero dropped items across Basics, Switchgear, and Busbars.
 */
export function classifyBoardItemToExcelCategory(item: Item): EstimatingCategoryId {
  const cat = (item.category || '').toLowerCase();
  const sub = (item.subcategory || '').toLowerCase();
  const name = (item.name || '').toLowerCase();
  const part = (item.partNumber || item.name || '').toUpperCase();

  if (
    cat === 'busbar' ||
    cat === 'busbars' ||
    part.startsWith('BB-') ||
    part.startsWith('BBC-') ||
    name === 'busbar insulation' ||
    sub.includes('busbar')
  ) {
    return 'busbars';
  }

  if (
    cat === 'basics' ||
    item.isSheetmetal ||
    part.startsWith('1A-') ||
    part.startsWith('1B-') ||
    part.startsWith('CT-') ||
    part.startsWith('100A-') ||
    part.startsWith('MISC-')
  ) {
    return 'basics';
  }

  if (
    sub.startsWith('switches') ||
    (!sub.startsWith('circuit breakers') && sub.includes('isolator')) ||
    sub.includes('changeover') ||
    sub.includes('mts')
  ) {
    return 'switches';
  }

  if (
    sub.startsWith('circuit breakers > acb') ||
    sub.startsWith('circuit breakers > ats') ||
    sub.includes('ats') ||
    sub.includes('acb') ||
    item.systemRuleType === 'ATS_ACCESSORIES'
  ) {
    return 'special_circuit_breakers';
  }

  if (
    sub.startsWith('circuit breakers') ||
    sub.includes('mccb') ||
    sub.includes('mcb') ||
    sub.includes('rcbo') ||
    sub.includes('rcd') ||
    item.systemRuleType === 'MCCB_ACCESSORIES' ||
    item.systemTag === 'MCCB_TRIP_BASE' ||
    item.systemTag === 'MCCB_ACCESSORY_SHIELD' ||
    item.systemTag === 'MCCB_ACCESSORY_HANDLE'
  ) {
    return 'circuit_breakers';
  }

  return 'miscellaneous';
}

/**
 * Derives a clean, human-readable Excel-style section label for a product or board item.
 */
export function getEstimatingGroupLabel(
  categoryId: EstimatingCategoryId,
  subcategory?: string | null,
  name?: string | null
): string {
  const sub = (subcategory || '').trim();
  const subLower = sub.toLowerCase();
  const nameLower = (name || '').toLowerCase();

  if (categoryId === 'basics') {
    if (sub) return sub;
    return 'Miscellaneous';
  }

  if (categoryId === 'busbars') {
    if (nameLower === 'busbar insulation') return 'Busbar Insulation';
    if (subLower.includes('custom busbar')) return 'Custom Busbar';
    if (subLower.includes('cubic busbar')) return 'Cubic Busbars';
    if (subLower.includes('support')) return 'Busbar Supports';
    if (subLower.includes('mccb tee')) return 'MCCB Tee Off Bars';
    if (subLower.includes('ct chamber')) return 'CT Chamber Labour';
    if (subLower.includes('acb & isolators')) return 'ACB & Isolators Labour';
    if (subLower.includes('chassis tee')) return 'Chassis Tee Offs Labour';
    return 'Miscellaneous';
  }

  if (categoryId === 'circuit_breakers') {
    if (subLower.includes('mccb accessories')) return 'MCCB Accessories';
    if (subLower.includes('mccb')) {
      const kaMatch = sub.match(/(\d+kA)/i);
      if (kaMatch) return `MCCB — ${kaMatch[1].toLowerCase().replace('ka', 'kA')}`;
      return 'MCCB — Other';
    }
    if (subLower.includes('mcb')) return 'MCB & Chassis';
    if (subLower.includes('rcbo') || subLower.includes('rcd')) return 'RCBO & RCD';
    return 'Circuit Breakers';
  }

  if (categoryId === 'special_circuit_breakers') {
    if (subLower.includes('acb accessories')) return 'ACB Accessories';
    if (subLower.includes('acb')) return 'Air Circuit Breakers (ACB)';
    if (subLower.includes('ats accessories')) return 'ATS Accessories';
    return 'Automatic Transfer Switches (ATS)';
  }

  if (categoryId === 'switches') {
    if (subLower.includes('isolator > 3p')) return 'Isolators — 3P';
    if (subLower.includes('isolator > 4p')) return 'Isolators — 4P';
    if (subLower.includes('mts accessories')) return 'Switch Accessories';
    if (subLower.includes('mts')) return 'Manual Changeover (MTS)';
    if (subLower.includes('ats')) return 'ATS Changeover Switches';
    return 'Switches';
  }

  // Miscellaneous
  if (subLower === 'price adjustment') return 'Price Adjustments';
  if (subLower.includes('power metering') || subLower.includes('metering')) return 'Power Metering';
  if (subLower.includes('fuse')) return 'Fuses';
  if (subLower.includes('wiring')) return 'Wiring';
  if (subLower.includes('current transformer')) return 'Current Transformers';
  if (subLower.includes('surge')) return 'Surge Protection';
  if (subLower.includes('temperature')) return 'Temperature Control';
  if (subLower.includes('general control')) return 'General Control';
  if (subLower.includes('power cable')) return 'Power Cable';
  if (subLower.includes('fault current')) return 'Fault Current Limiters';
  if (subLower.includes('contactor')) return 'Contactors';
  return 'Other Miscellaneous';
}

export interface EstimatingRowModel {
  rowKey: string;
  groupLabel: string;
  partNumber: string;
  description: string;
  brand?: string | null;
  category: string;
  subcategory: string;
  quantity: number;
  unitPrice: number;
  labourHours: number;
  isCopperPriced?: boolean;
  totalCopperWeightKgPerMeter?: number | null;
  /** Present when this product is already persisted on the board */
  boardItem?: Item;
  /** Present when this row comes from the prelisted catalogue */
  catalogProduct?: CatalogProduct;
  isAutoGenerated: boolean;
  isComposite: boolean;
  compositeComponents: Array<{ partNumber: string; quantity: number; description?: string }>;
  /** Set when a persisted selected item does not match the current board preselection (never hidden) */
  incompatibleReason?: string;
}

export interface EstimatingRowGroup {
  label: string;
  rows: EstimatingRowModel[];
  selectedCount: number;
}

/**
 * Evaluates established Q2C enclosure compatibility rules for Basics and Busbars.
 * Returns a plain-English review reason if incompatible, or undefined if compatible
 * or if the board has no preselection enclosureType (preserving historical quotes).
 */
export function getPreselectionIncompatibility(
  categoryId: EstimatingCategoryId,
  groupLabel: string,
  partNumber: string,
  boardConfig?: Board['config'] | null
): string | undefined {
  const cfg = parseBoardConfigSafe(boardConfig);
  const enclosure = String(cfg.enclosureType || '').trim();
  if (enclosure !== 'Cubic' && enclosure !== 'Custom') return undefined;

  const groupLower = groupLabel.toLowerCase();
  const partUpper = (partNumber || '').toUpperCase();

  if (categoryId === 'basics') {
    if (
      enclosure === 'Cubic' &&
      (groupLower.includes('outdoor & custom') || partUpper.startsWith('1B-'))
    ) {
      return 'Custom enclosure item on a Cubic board — review or remove';
    }
    if (
      enclosure === 'Custom' &&
      (groupLower.includes('cubic switchboard') || partUpper.startsWith('1A-'))
    ) {
      return 'Cubic enclosure item on a Custom board — review or remove';
    }
  }

  if (categoryId === 'busbars') {
    if (enclosure === 'Cubic') {
      if (
        groupLower === 'custom busbar' ||
        (partUpper.startsWith('BB-') && !partUpper.startsWith('BB-TEE'))
      ) {
        return 'Custom busbar on a Cubic board — review or remove';
      }
      if (groupLower === 'busbar supports' || partUpper.startsWith('1B1-CLEAT')) {
        return 'Custom busbar supports on a Cubic board (Cubic includes supports) — review or remove';
      }
    }
    if (enclosure === 'Custom') {
      if (groupLower === 'cubic busbars' || partUpper.startsWith('BBC-')) {
        return 'Cubic busbar on a Custom board — review or remove';
      }
    }
  }

  return undefined;
}

/**
 * Merges prelisted catalogue products (displayed at qty 0 when unselected, with
 * zero DB records created) with persisted board items in the same Excel category.
 * Dynamically filters unselected enclosure-specific products from preselection
 * while NEVER hiding or deleting existing selected items (flagging them for review).
 */
export function mergeCategoryRows(
  categoryId: EstimatingCategoryId,
  catalogProducts: CatalogProduct[],
  boardItems: Item[],
  boardConfig?: Board['config'] | null
): EstimatingRowGroup[] {
  const categoryDef = ESTIMATING_CATEGORIES.find((c) => c.id === categoryId)!;

  // Board items belonging to this category
  const matchingBoardItems = boardItems.filter(
    (item) => classifyBoardItemToExcelCategory(item) === categoryId
  );

  // Track composite child part numbers that are managed by a parent on the board
  const compositeParentParts = new Set<string>();
  const catalogByPart = new Map<string, CatalogProduct>();
  for (const p of catalogProducts) {
    if (!doesCatalogProductBelongToCategory(p, categoryId)) continue;
    const key = (p.partNumber || p.description || '').trim().toUpperCase();
    if (key && !catalogByPart.has(key)) {
      catalogByPart.set(key, p);
    }
    if (parseCompositeComponents(p.components).length > 0 && p.partNumber) {
      compositeParentParts.add(p.partNumber.trim().toUpperCase());
    }
  }

  // Index board items by normalized partNumber/name
  const boardItemByKey = new Map<string, Item>();
  const extraBoardItems: Item[] = [];
  for (const item of matchingBoardItems) {
    // Keep composite children rolled into their parent assembly when present in the board
    if (item.systemTag === 'COMPOSITE' && item.isSystemManaged) {
      const hasAnyParent = boardItems.some(
        (b) => b.partNumber && compositeParentParts.has(b.partNumber.trim().toUpperCase())
      );
      if (hasAnyParent) continue;
    }

    const key = (item.partNumber || item.name || '').trim().toUpperCase();
    if (key && catalogByPart.has(key) && !boardItemByKey.has(key)) {
      boardItemByKey.set(key, item);
    } else {
      extraBoardItems.push(item);
    }
  }

  const rows: EstimatingRowModel[] = [];

  // 1. Add extra/auto-generated board items not directly matched in the prelist
  //    (e.g. Busbar Insulation, auto-added accessories, or items added via full catalogue search)
  for (const item of extraBoardItems) {
    const part = item.partNumber || item.name;
    const isAuto = Boolean(item.isSystemManaged || item.isDefault || (item as any).autoAdded);
    const groupLabel = getEstimatingGroupLabel(categoryId, item.subcategory, item.name);
    const incompatibleReason = getPreselectionIncompatibility(
      categoryId,
      groupLabel,
      part,
      boardConfig
    );
    rows.push({
      rowKey: `board:${item.id}`,
      groupLabel,
      partNumber: part,
      description: item.description || item.name,
      category: item.category,
      subcategory: item.subcategory || '',
      quantity: Number(item.quantity) || 0,
      unitPrice: Number(item.unitPrice) || 0,
      labourHours: Number(item.labourHours) || 0,
      isCopperPriced: item.isCopperPriced,
      totalCopperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
      boardItem: item,
      isAutoGenerated: isAuto,
      isComposite: false,
      compositeComponents: [],
      incompatibleReason,
    });
  }

  // 2. Add prelisted catalogue products (merged with board item if selected, else qty = 0)
  for (const [key, prod] of catalogByPart.entries()) {
    const matched = boardItemByKey.get(key);
    const comps = parseCompositeComponents(prod.components);
    const isAuto = Boolean(matched && (matched.isSystemManaged || matched.isDefault || (matched as any).autoAdded));
    const groupLabel = getEstimatingGroupLabel(categoryId, prod.subcategory, prod.description);
    const part = prod.partNumber || prod.description;
    const incompatibleReason = getPreselectionIncompatibility(
      categoryId,
      groupLabel,
      part,
      boardConfig
    );

    // Hide unselected enclosure-incompatible prelist items; NEVER hide selected board items
    if (incompatibleReason && !matched) {
      continue;
    }

    rows.push({
      rowKey: matched ? `board:${matched.id}` : `cat:${prod.id}`,
      groupLabel,
      partNumber: part,
      description: prod.description || prod.partNumber,
      brand: prod.brand,
      category: prod.category,
      subcategory: prod.subcategory || '',
      quantity: matched ? Number(matched.quantity) || 0 : 0,
      unitPrice: matched ? Number(matched.unitPrice) || 0 : Number(prod.unitPrice) || 0,
      labourHours: matched ? Number(matched.labourHours) || 0 : Number(prod.labourHours) || 0,
      isCopperPriced: prod.isCopperPriced ?? matched?.isCopperPriced,
      totalCopperWeightKgPerMeter:
        prod.totalCopperWeightKgPerMeter ?? matched?.totalCopperWeightKgPerMeter,
      boardItem: matched,
      catalogProduct: prod,
      isAutoGenerated: isAuto,
      isComposite: comps.length > 0,
      compositeComponents: comps,
      incompatibleReason: matched ? incompatibleReason : undefined,
    });
  }

  // 3. Group and order sections according to Excel sequence
  const groupMap = new Map<string, EstimatingRowModel[]>();
  for (const row of rows) {
    const list = groupMap.get(row.groupLabel) || [];
    list.push(row);
    groupMap.set(row.groupLabel, list);
  }

  const orderIndex = (label: string) => {
    const idx = categoryDef.groupOrder.indexOf(label);
    return idx === -1 ? 999 : idx;
  };

  return Array.from(groupMap.entries())
    .sort((a, b) => {
      const diff = orderIndex(a[0]) - orderIndex(b[0]);
      return diff !== 0 ? diff : a[0].localeCompare(b[0]);
    })
    .map(([label, groupRows]) => ({
      label,
      rows: groupRows,
      selectedCount: groupRows.filter((r) => r.quantity > 0).length,
    }));
}

/**
 * Maps deterministic board checks to the 6 Excel-ordered estimating categories
 * so left-rail indicators and the on-demand checks panel point to the exact section.
 */
export function mapCheckToExcelCategory(
  check: { targetCategoryId?: string }
): EstimatingCategoryId {
  switch (check.targetCategoryId) {
    case 'busbars':
      return 'busbars';
    case 'metering':
      return 'miscellaneous';
    case 'enclosure_basics':
    case 'enclosure':
    case 'basics':
      return 'basics';
    case 'switchgear':
    case 'accessories':
    case 'incomer':
    case 'feeders':
    default:
      return 'circuit_breakers';
  }
}

export type CategoryReviewStatus =
  | 'reviewed'
  | 'not_reviewed'
  | 'needs_attention'
  | 'not_required';

export interface PersistedCategoryReview {
  status: 'reviewed' | 'not_required';
  fingerprint: string;
  updatedAt?: string;
}

function parseBoardConfigSafe(config: Board['config']): Record<string, any> {
  if (!config) return {};
  if (typeof config === 'string') {
    try {
      return JSON.parse(config) || {};
    } catch {
      return {};
    }
  }
  return config as Record<string, any>;
}

/**
 * Deterministic fingerprint for a category's relevant config and selected items.
 * Any change to items or relevant board settings invalidates prior review states.
 */
export function computeCategoryFingerprint(
  categoryId: EstimatingCategoryId,
  board: Pick<Board, 'config' | 'items'>
): string {
  const cfg = parseBoardConfigSafe(board.config);
  const relevantSpec =
    categoryId === 'basics'
      ? `${cfg.enclosureType || ''}|${cfg.tierCount || 0}|${cfg.enclosureDepth || ''}|${cfg.ctMetering || ''}|${cfg.wholeCurrentMetering || ''}`
      : categoryId === 'busbars'
      ? `${cfg.enclosureType || ''}|${cfg.currentRating || ''}|${cfg.insulationLevel || 'air'}`
      : categoryId === 'miscellaneous'
      ? `${cfg.ctMetering || ''}|${cfg.wholeCurrentMetering || ''}|${cfg.spd || ''}`
      : `${cfg.currentRating || ''}|${cfg.faultRating || ''}`;

  const itemSignature = (board.items || [])
    .filter(
      (item) =>
        !(item.systemTag === 'COMPOSITE' && item.isSystemManaged) &&
        classifyBoardItemToExcelCategory(item) === categoryId &&
        (Number(item.quantity) || 0) > 0
    )
    .map((item) => `${(item.partNumber || item.name || '').trim()}:${Number(item.quantity)}`)
    .sort()
    .join(',');

  return `${categoryId}::${relevantSpec}::${itemSignature}`;
}

export function getPersistedCategoryReviews(
  board: Pick<Board, 'descriptionOptions'>
): Partial<Record<EstimatingCategoryId, PersistedCategoryReview>> {
  const opts = (board.descriptionOptions || {}) as Record<string, any>;
  const raw = opts.estimatingReviewStates;
  if (!raw || typeof raw !== 'object') return {};
  return raw as Partial<Record<EstimatingCategoryId, PersistedCategoryReview>>;
}

/**
 * Resolves explicit category status. Never marks a section reviewed merely
 * because it contains items, and automatically invalidates stale decisions
 * whenever relevant selections or board settings change.
 */
export function resolveCategoryReviewState(
  categoryId: EstimatingCategoryId,
  board: Pick<Board, 'config' | 'items' | 'descriptionOptions'>,
  checkCount: number
): CategoryReviewStatus {
  if (checkCount > 0) return 'needs_attention';
  const saved = getPersistedCategoryReviews(board)[categoryId];
  if (!saved) return 'not_reviewed';
  const currentFingerprint = computeCategoryFingerprint(categoryId, board);
  if (saved.fingerprint !== currentFingerprint) return 'not_reviewed';
  return saved.status;
}

export type WorkflowStageStatus = 'complete' | 'attention' | 'pending';

export function computeWorkflowStageStatuses(
  board: Pick<Board, 'config' | 'items' | 'descriptionOptions'> | null,
  model: Pick<VisualBoardModel, 'spec' | 'continuousChecks'> | null,
  quoteStatus?: string
): {
  setup: WorkflowStageStatus;
  estimating: WorkflowStageStatus;
  review: WorkflowStageStatus;
  reviewedCategoryCount: number;
} {
  if (!board || !model) {
    return {
      setup: 'attention',
      estimating: 'pending',
      review: 'pending',
      reviewedCategoryCount: 0,
    };
  }

  const hasCoreSpec = Boolean(
    model.spec.enclosureType &&
      model.spec.currentRating &&
      model.spec.faultRating &&
      (model.spec.tierCount || 0) > 0
  );
  const setup: WorkflowStageStatus = hasCoreSpec ? 'complete' : 'attention';

  const checkCounts: Record<EstimatingCategoryId, number> = {
    basics: 0,
    circuit_breakers: 0,
    special_circuit_breakers: 0,
    miscellaneous: 0,
    switches: 0,
    busbars: 0,
  };
  for (const check of model.continuousChecks) {
    const cid = mapCheckToExcelCategory(check);
    checkCounts[cid] = (checkCounts[cid] || 0) + 1;
  }

  let reviewedCategoryCount = 0;
  let anyAttention = false;
  for (const cat of ESTIMATING_CATEGORIES) {
    const st = resolveCategoryReviewState(cat.id, board, checkCounts[cat.id]);
    if (st === 'reviewed' || st === 'not_required') reviewedCategoryCount++;
    if (st === 'needs_attention') anyAttention = true;
  }

  const estimating: WorkflowStageStatus = anyAttention
    ? 'attention'
    : reviewedCategoryCount === ESTIMATING_CATEGORIES.length
    ? 'complete'
    : 'pending';

  const review: WorkflowStageStatus =
    quoteStatus === 'SENT' || quoteStatus === 'WON' ? 'complete' : 'pending';

  return { setup, estimating, review, reviewedCategoryCount };
}

/**
 * Pure group-expansion state helpers.
 * All estimating groups default to collapsed (`false`).
 * Searching auto-expands matching groups without mutating the user's manual
 * expansion map, so clearing search restores prior manually expanded groups.
 */
export function isEstimatingGroupExpanded(
  groupKey: string,
  expandedGroups: Record<string, boolean>,
  isSearching: boolean
): boolean {
  if (isSearching) return true;
  return Boolean(expandedGroups[groupKey]);
}

export function toggleEstimatingGroupExpanded(
  expandedGroups: Record<string, boolean>,
  groupKey: string
): Record<string, boolean> {
  return {
    ...expandedGroups,
    [groupKey]: !expandedGroups[groupKey],
  };
}

export function setAllGroupsExpanded(
  expandedGroups: Record<string, boolean>,
  groupKeys: string[],
  expanded: boolean
): Record<string, boolean> {
  const next = { ...expandedGroups };
  for (const key of groupKeys) {
    next[key] = expanded;
  }
  return next;
}
