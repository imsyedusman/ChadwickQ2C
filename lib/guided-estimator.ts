import type { Board, Item } from '@/context/QuoteContext';
import { resolveCostCategory, COST_CATEGORIES } from './items/categorization';
import { getSystemItemExplanation } from './system-explanations';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';

export type PresentationMode = 'standard' | 'estimator';

export type GuidedCategoryId = 'basics' | 'switchgear' | 'busbars' | 'metering' | 'other';

export type CategoryDecisionState = 'reviewed' | 'needs_review' | 'not_applicable' | 'empty';

export interface GuidedNaEntry {
  reason: string;
  updatedAt?: string;
}

export type GuidedNaMap = Record<string, GuidedNaEntry>;

export interface GuidedCategoryDef {
  id: GuidedCategoryId;
  label: string;
  description: string;
  catalogCategory?: 'Basics' | 'Switchboard' | 'Busbar';
  catalogL1?: string;
}

export const GUIDED_CATEGORIES: readonly GuidedCategoryDef[] = [
  {
    id: 'basics',
    label: 'Enclosure & Basics',
    description: 'Enclosure tiers, compartments, plinths, doors, labels, testing, and delivery.',
    catalogCategory: 'Basics',
  },
  {
    id: 'switchgear',
    label: 'Switchgear & Protection',
    description: 'Main switches, MCCBs, ACBs, MCBs, isolators, switches, and breaker accessories.',
    catalogCategory: 'Switchboard',
  },
  {
    id: 'busbars',
    label: 'Busbars & Insulation',
    description: 'Main copper busbars, droppers, and busbar insulation.',
    catalogCategory: 'Busbar',
  },
  {
    id: 'metering',
    label: 'Metering, Control & Misc',
    description: 'CT metering, power meters, surge protection, fuses, relays, and wiring.',
    catalogCategory: 'Switchboard',
    catalogL1: 'Miscellaneous',
  },
  {
    id: 'other',
    label: 'Other & Adjustments',
    description: 'Custom manual items, allowances, and commercial price adjustments.',
  },
] as const;

export interface GuidedCategoryState extends GuidedCategoryDef {
  items: Item[];
  itemCount: number;
  totalCost: number;
  totalLabourHours: number;
  status: CategoryDecisionState;
  isReviewed: boolean;
  naReason?: string;
}

export interface GuidedReviewFlag {
  code:
    | 'MISSING_BOARD_CONFIG'
    | 'LEGACY_AUTOMATION_SKIPPED'
    | 'SHIPPING_SPLIT_WIDTH'
    | 'CT_EXCEEDS_BOARD_RATING'
    | 'ZERO_PRICE_MANUAL_ITEMS'
    | 'UNREVIEWED_CATEGORIES'
    | 'LOW_MARGIN_ALERT';
  severity: 'warning' | 'info';
  title: string;
  detail: string;
  targetCategoryId?: GuidedCategoryId;
}

export interface GuidedRecommendation {
  id: string;
  title: string;
  detail: string;
  actionLabel: string;
  targetCategoryId: GuidedCategoryId;
}

export interface GuidedBoardEvaluation {
  categories: GuidedCategoryState[];
  completeness: {
    addressedCount: number;
    totalCount: number;
    percent: number;
    unaddressedCategories: GuidedCategoryId[];
  };
  reviewFlags: GuidedReviewFlag[];
  recommendations: GuidedRecommendation[];
}

export interface GuidedItemExplanation {
  isAuto: boolean;
  badgeLabel: string;
  reason: string;
  calculation: string;
}

const VALID_MODES: readonly PresentationMode[] = ['standard', 'estimator'];

/**
 * Resolves the initial Classic presentation mode from saved quote/global preferences.
 * Legacy 'guided' preferences (removed from Classic) safely normalize to 'standard'.
 */
export function resolveInitialPresentationMode(
  quoteSavedMode?: string | null,
  globalSavedMode?: string | null
): PresentationMode {
  if (quoteSavedMode && (VALID_MODES as readonly string[]).includes(quoteSavedMode)) {
    return quoteSavedMode as PresentationMode;
  }
  if (globalSavedMode && (VALID_MODES as readonly string[]).includes(globalSavedMode)) {
    return globalSavedMode as PresentationMode;
  }
  return 'standard';
}

export function mapItemToGuidedCategory(item: Item): GuidedCategoryId {
  const costCat = resolveCostCategory(item);
  switch (costCat) {
    case COST_CATEGORIES.BASICS:
      return 'basics';
    case COST_CATEGORIES.CIRCUIT_BREAKERS:
    case COST_CATEGORIES.ISOLATORS:
      return 'switchgear';
    case COST_CATEGORIES.BUSBARS:
    case COST_CATEGORIES.BUSBAR_INSULATION:
      return 'busbars';
    case COST_CATEGORIES.CT_METERING:
    case COST_CATEGORIES.MISCELLANEOUS:
      return 'metering';
    default:
      return 'other';
  }
}

export function getGuidedItemEffectiveCost(item: Item, copperPricePerKg: number): number {
  const qty = Number(item.quantity) || 0;
  if (item.isCopperPriced && item.totalCopperWeightKgPerMeter) {
    return computeBusbarPrice({
      copperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
      isCopperPriced: true,
      length: qty,
      copperPricePerKg,
    }).totalPrice;
  }
  return qty * (Number(item.unitPrice) || 0);
}

export function parseGuidedNaMap(descriptionOptions: unknown): GuidedNaMap {
  if (!descriptionOptions || typeof descriptionOptions !== 'object') return {};
  const opts = descriptionOptions as Record<string, unknown>;
  const raw = opts.guidedNaCategories;
  if (!raw || typeof raw !== 'object') return {};
  return raw as GuidedNaMap;
}

function parseAmps(val: unknown): number {
  if (!val) return 0;
  const parsed = parseInt(String(val).replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function evaluateGuidedBoardState(
  board: Pick<Board, 'id' | 'name' | 'type' | 'config' | 'items' | 'reviewedCategories' | 'descriptionOptions'>,
  settings: { copperPricePerKg: number; minMarginAlertPct?: number },
  boardTotals?: { sellPriceRounded: number; profit: number; totalCost: number } | null
): GuidedBoardEvaluation {
  const items = board.items || [];
  const reviewedSet = new Set<string>(
    Array.isArray(board.reviewedCategories) ? (board.reviewedCategories as string[]) : []
  );
  const naMap = parseGuidedNaMap(board.descriptionOptions);

  const buckets: Record<GuidedCategoryId, Item[]> = {
    basics: [],
    switchgear: [],
    busbars: [],
    metering: [],
    other: [],
  };

  for (const item of items) {
    buckets[mapItemToGuidedCategory(item)].push(item);
  }

  const categories: GuidedCategoryState[] = GUIDED_CATEGORIES.map((def) => {
    const catItems = buckets[def.id];
    const totalCost = catItems.reduce(
      (sum, item) => sum + getGuidedItemEffectiveCost(item, settings.copperPricePerKg),
      0
    );
    const totalLabourHours = catItems.reduce(
      (sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.labourHours) || 0),
      0
    );
    const isReviewed = reviewedSet.has(def.id);
    const naEntry = naMap[def.id];
    const naReason = naEntry?.reason?.trim() || undefined;

    let status: CategoryDecisionState = 'empty';
    if (naReason && catItems.length === 0) {
      status = 'not_applicable';
    } else if (isReviewed) {
      status = 'reviewed';
    } else if (catItems.length > 0) {
      status = 'needs_review';
    } else {
      status = 'empty';
    }

    return {
      ...def,
      items: catItems,
      itemCount: catItems.length,
      totalCost,
      totalLabourHours,
      status,
      isReviewed,
      naReason,
    };
  });

  const addressedCategories = categories.filter(
    (c) => c.status === 'reviewed' || c.status === 'not_applicable'
  );
  const unaddressedCategories = categories
    .filter((c) => c.status !== 'reviewed' && c.status !== 'not_applicable')
    .map((c) => c.id);

  const totalCount = categories.length;
  const addressedCount = addressedCategories.length;
  const percent = totalCount > 0 ? Math.round((addressedCount / totalCount) * 100) : 0;

  // Grounded Q2C engineering review flags only (no invented standards)
  const reviewFlags: GuidedReviewFlag[] = [];
  let config: Record<string, unknown> = {};
  if (board.config) {
    if (typeof board.config === 'string') {
      try {
        config = JSON.parse(board.config) as Record<string, unknown>;
      } catch {
        config = {};
      }
    } else if (typeof board.config === 'object') {
      config = board.config as Record<string, unknown>;
    }
  }

  if (Object.keys(config).length === 0) {
    reviewFlags.push({
      code: 'MISSING_BOARD_CONFIG',
      severity: 'warning',
      title: 'Board configuration not set',
      detail: 'Open Board Setup to set enclosure type, IP rating, form, and current rating.',
      targetCategoryId: 'basics',
    });
  }

  if (config.currentRating === '4000A' || config.faultRating === '63kA') {
    reviewFlags.push({
      code: 'LEGACY_AUTOMATION_SKIPPED',
      severity: 'warning',
      title: 'Legacy rating — automatic item sync skipped',
      detail: `Q2C preserves manual configuration for ${String(config.currentRating || config.faultRating)} boards. Verify all items manually.`,
      targetCategoryId: 'basics',
    });
  }

  const width = Number(config.boardWidth) || 0;
  const sections = Number(config.shippingSections) || 1;
  if (width > 4000 && sections <= 1) {
    reviewFlags.push({
      code: 'SHIPPING_SPLIT_WIDTH',
      severity: 'warning',
      title: 'Board width exceeds 4000mm with 1 shipping section',
      detail: `Configured width is ${width}mm. Review shipping sections and site reconnection in Board Setup.`,
      targetCategoryId: 'basics',
    });
  }

  const boardAmps = parseAmps(config.currentRating);
  const ctAmps = parseAmps(config.ctRating);
  if (boardAmps > 0 && ctAmps > boardAmps) {
    reviewFlags.push({
      code: 'CT_EXCEEDS_BOARD_RATING',
      severity: 'warning',
      title: 'CT rating exceeds board current rating',
      detail: `CT rating (${ctAmps}A) is higher than board current rating (${boardAmps}A).`,
      targetCategoryId: 'metering',
    });
  }

  const unpricedManual = items.filter(
    (i) =>
      !i.isSystemManaged &&
      !i.isCopperPriced &&
      i.subcategory !== 'Price Adjustment' &&
      (Number(i.unitPrice) || 0) === 0
  );
  if (unpricedManual.length > 0) {
    reviewFlags.push({
      code: 'ZERO_PRICE_MANUAL_ITEMS',
      severity: 'warning',
      title: `${unpricedManual.length} manual item${unpricedManual.length === 1 ? '' : 's'} priced at $0.00`,
      detail: `Check unit pricing for: ${unpricedManual.slice(0, 3).map((i) => i.partNumber || i.name).join(', ')}.`,
      targetCategoryId: mapItemToGuidedCategory(unpricedManual[0]),
    });
  }

  const unreviewedWithItems = categories.filter((c) => c.status === 'needs_review');
  if (unreviewedWithItems.length > 0) {
    reviewFlags.push({
      code: 'UNREVIEWED_CATEGORIES',
      severity: 'info',
      title: `${unreviewedWithItems.length} categor${unreviewedWithItems.length === 1 ? 'y' : 'ies'} awaiting review`,
      detail: `Review and sign off: ${unreviewedWithItems.map((c) => c.label).join(', ')}.`,
      targetCategoryId: unreviewedWithItems[0].id,
    });
  }

  if (boardTotals && boardTotals.sellPriceRounded > 0 && settings.minMarginAlertPct !== undefined) {
    const grossMargin = boardTotals.profit / boardTotals.sellPriceRounded;
    if (grossMargin < settings.minMarginAlertPct) {
      reviewFlags.push({
        code: 'LOW_MARGIN_ALERT',
        severity: 'warning',
        title: `Board margin (${(grossMargin * 100).toFixed(1)}%) below alert threshold`,
        detail: `Configured minimum margin alert is ${(settings.minMarginAlertPct * 100).toFixed(1)}%.`,
      });
    }
  }

  // Contextual next-step recommendations grounded in existing board state
  const recommendations: GuidedRecommendation[] = [];
  const switchgearCat = categories.find((c) => c.id === 'switchgear');
  const busbarCat = categories.find((c) => c.id === 'busbars');
  const meteringCat = categories.find((c) => c.id === 'metering');

  if (switchgearCat && switchgearCat.status === 'empty') {
    recommendations.push({
      id: 'rec-switchgear',
      title: 'No switchgear items added yet',
      detail: 'Add main switches, circuit breakers, or isolators — or mark Switchgear as N/A if not included.',
      actionLabel: 'Go to Switchgear',
      targetCategoryId: 'switchgear',
    });
  }

  if (busbarCat && busbarCat.status === 'empty' && switchgearCat && switchgearCat.itemCount > 0) {
    recommendations.push({
      id: 'rec-busbars',
      title: 'Busbars & Insulation has no items',
      detail: 'Confirm whether copper busbars or insulation are required for this board, or mark N/A.',
      actionLabel: 'Check Busbars',
      targetCategoryId: 'busbars',
    });
  }

  if (config.ctMetering === 'Yes' && meteringCat && meteringCat.status === 'empty') {
    recommendations.push({
      id: 'rec-ct-metering',
      title: 'CT Metering enabled in Board Setup',
      detail: 'Verify CT compartments, test blocks, and wiring under Metering, Control & Misc.',
      actionLabel: 'Check Metering',
      targetCategoryId: 'metering',
    });
  }

  return {
    categories,
    completeness: {
      addressedCount,
      totalCount,
      percent,
      unaddressedCategories,
    },
    reviewFlags,
    recommendations,
  };
}

export function getGuidedItemExplanation(item: Item, allItems: Item[]): GuidedItemExplanation {
  const isAuto = Boolean(item.isSystemManaged || item.isDefault || item.systemRuleType || item.systemTag);
  const raw = getSystemItemExplanation(item, allItems);
  return {
    isAuto,
    badgeLabel: isAuto ? 'Auto-selected' : 'Manual',
    reason: raw.reason,
    calculation: raw.calculation,
  };
}
