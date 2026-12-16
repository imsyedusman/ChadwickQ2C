/**
 * Pure, browser-safe contextual estimating & engineering analysis engine.
 * Computes authoritative board cost breakdowns, compatibility checks,
 * dependency explanations, missing-item checks, historical-quote guards,
 * prompt-assumption discrepancy checks, and unsupported-engineering guards.
 */
import type { Board, Item } from '@/context/QuoteContext';
import {
  calculateBoardTotals,
  type PricingBoardTotals,
  type PricingSettings,
} from '@/lib/pricing-calc';
import { aggregateBoardComposition } from '@/lib/board-tools';
import { evaluateGuidedBoardState } from '@/lib/guided-estimator';
import { getSystemItemExplanation } from '@/lib/system-explanations';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import {
  classifyBoardItemToExcelCategory,
  type EstimatingCategoryId,
} from '@/lib/estimating-sheet-model';

export type EngineeringFindingStatus =
  | 'confirmed'
  | 'possible_omission'
  | 'insufficient_information';

export type EngineeringFindingBasis =
  | 'board_data'
  | 'q2c_rule'
  | 'catalog_record'
  | 'pricing_calc';

export interface EstimatingNavigationTarget {
  stage: 'setup' | 'estimating' | 'review';
  categoryId?: EstimatingCategoryId;
  itemId?: string;
  itemName?: string;
  boardTool?: 'sheetmetal' | 'cubic' | 'workshop' | 'composition';
  label: string;
}

/** What the finding means for the estimator. `status` only says how well it is proven. */
export type EngineeringFindingSeverity = 'conflict' | 'warning' | 'missing_info' | 'info' | 'pass';

export interface AiEngineeringFinding {
  id: string;
  severity: EngineeringFindingSeverity;
  status: EngineeringFindingStatus;
  title: string;
  detail: string;
  basis: EngineeringFindingBasis;
  navigation?: EstimatingNavigationTarget | null;
}

export interface QuoteCommercialSettings extends PricingSettings {
  minMarginAlertPct?: number;
}

export interface QuoteCommercialContext {
  quoteId: string;
  quoteNumber?: string | null;
  projectRef?: string | null;
  clientCompany?: string | null;
  status?: string | null;
  boardCount: number;
  optionalBoardCount: number;
  settings: QuoteCommercialSettings;
}

export interface BoardCostSummary {
  sellPriceRounded: number;
  sellPriceIncGst: number;
  materialCost: number;
  labourHours: number;
  labourCost: number;
  sheetmetalUplift: number;
  effectiveMarginPct: number;
  priceAdjustment: number;
}

export interface BoardCostDriver {
  itemId: string;
  name: string;
  partNumber: string | null;
  category: string;
  quantity: number;
  effectiveCost: number;
  labourHours: number;
}

export interface BoardCostBreakdownContext {
  totals: PricingBoardTotals & {
    gst: number;
    sellPriceIncGst: number;
    effectiveMarginPct: number;
    priceAdjustment: number;
  };
  compositionGroups: Array<{
    key: string;
    label: string;
    itemCount: number;
    materialCost: number;
    labourHours: number;
  }>;
  topCostDrivers: BoardCostDriver[];
  summary: BoardCostSummary;
}

export interface ParsedBoardConfig {
  location?: string;
  enclosureType?: 'Custom' | 'Cubic' | string;
  ipRating?: string;
  form?: string;
  faultRating?: string;
  currentRating?: string;
  tierCount?: number;
  boardWidth?: number;
  ctMetering?: string;
  wholeCurrentMetering?: string;
  spd?: string;
  insulationLevel?: string;
  raw: Record<string, unknown>;
}

export interface BoardEngineeringContext {
  isHistoricalQuotation: boolean;
  enclosureType: 'Custom' | 'Cubic' | null;
  parsedConfig: ParsedBoardConfig;
  dependencies: {
    systemManagedCount: number;
    manualCount: number;
    rulesTriggered: string[];
  };
  costBreakdown: BoardCostBreakdownContext;
  findings: AiEngineeringFinding[];
}

export const DEFAULT_COMMERCIAL_SETTINGS: QuoteCommercialSettings = {
  labourRate: 100,
  consumablesPct: 0.03,
  overheadPct: 0.2,
  engineeringPct: 0.2,
  targetMarginPct: 0.18,
  gstPct: 0.1,
  roundingIncrement: 100,
  minMarginAlertPct: 0.05,
  copperPricePerKg: 18,
};

export function parseBoardConfigSafe(config: Board['config']): ParsedBoardConfig {
  let raw: Record<string, unknown> = {};
  if (typeof config === 'string' && config.trim()) {
    try {
      const parsed = JSON.parse(config);
      if (parsed && typeof parsed === 'object') raw = parsed as Record<string, unknown>;
    } catch {
      raw = {};
    }
  } else if (config && typeof config === 'object') {
    raw = config as Record<string, unknown>;
  }

  return {
    location: typeof raw.location === 'string' ? raw.location.trim() : undefined,
    enclosureType:
      typeof raw.enclosureType === 'string' ? raw.enclosureType.trim() : undefined,
    ipRating: typeof raw.ipRating === 'string' ? raw.ipRating.trim() : undefined,
    form: typeof raw.form === 'string' ? raw.form.trim() : undefined,
    faultRating: typeof raw.faultRating === 'string' ? raw.faultRating.trim() : undefined,
    currentRating:
      typeof raw.currentRating === 'string' ? raw.currentRating.trim() : undefined,
    tierCount:
      typeof raw.tierCount === 'number'
        ? raw.tierCount
        : typeof raw.tierCount === 'string' && raw.tierCount.trim()
        ? Number(raw.tierCount)
        : undefined,
    boardWidth:
      typeof raw.boardWidth === 'number'
        ? raw.boardWidth
        : typeof raw.boardWidth === 'string' && raw.boardWidth.trim()
        ? Number(raw.boardWidth)
        : undefined,
    ctMetering: typeof raw.ctMetering === 'string' ? raw.ctMetering.trim() : undefined,
    wholeCurrentMetering:
      typeof raw.wholeCurrentMetering === 'string'
        ? raw.wholeCurrentMetering.trim()
        : undefined,
    spd: typeof raw.spd === 'string' ? raw.spd.trim() : undefined,
    insulationLevel:
      typeof raw.insulationLevel === 'string' ? raw.insulationLevel.trim() : undefined,
    raw,
  };
}

function isCustomOnlyItem(item: Item): boolean {
  const pn = (item.partNumber || item.name || '').toUpperCase();
  const sub = (item.subcategory || '').toLowerCase();
  if (/^1B[-_]/.test(pn)) return true;
  if (sub.includes('outdoor & custom switchboard enclosures')) return true;
  if (sub.includes('custom busbar')) return true;
  return false;
}

function isCubicOnlyItem(item: Item): boolean {
  const pn = (item.partNumber || item.name || '').toUpperCase();
  const sub = (item.subcategory || '').toLowerCase();
  if (/^1A[-_]/.test(pn)) return true;
  if (sub.includes('cubic switchboard enclosures')) return true;
  if (sub.includes('cubic busbar')) return true;
  return false;
}

function formatAud(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}$${Math.abs(amount).toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function mapGuidedCategoryToEstimatingCategory(
  guidedId?: string
): EstimatingCategoryId {
  switch (guidedId) {
    case 'basics':
      return 'basics';
    case 'switchgear':
      return 'circuit_breakers';
    case 'busbars':
      return 'busbars';
    case 'metering':
      return 'miscellaneous';
    default:
      return 'basics';
  }
}

const UNSUPPORTED_ENGINEERING_PATTERNS: Array<{ pattern: RegExp; topic: string }> = [
  {
    pattern: /\b(certify|certification|sign[\s-]*off|guarantee\s+compliance|verify\s+compliance|confirm\s+compliance|is\s+this\s+compliant)\b/i,
    topic: 'engineering compliance certification',
  },
  {
    pattern: /\b(AS\/NZS\s*\d+|AS\s*61439|AS\s*3000|IEC\s*61439|clause\s+\d+)\b/i,
    topic: 'Australian Standards / IEC clause verification',
  },
  {
    pattern: /\b(arc[\s-]*flash|incident\s+energy|short[\s-]*circuit\s+calculation|let[\s-]*through\s+energy|discrimination\s+study|selectivity\s+study|thermal\s+rise\s+calculation|temperature\s+rise\s+verification|cable\s+sizing\s+calculation|voltage\s+drop\s+calculation)\b/i,
    topic: 'detailed electrical engineering calculations',
  },
];

export function detectUnsupportedEngineeringQuestion(
  prompt: string
): AiEngineeringFinding | null {
  const text = (prompt || '').trim();
  if (!text) return null;

  const matchedTopics: string[] = [];
  for (const entry of UNSUPPORTED_ENGINEERING_PATTERNS) {
    if (entry.pattern.test(text)) {
      matchedTopics.push(entry.topic);
    }
  }

  if (matchedTopics.length === 0) return null;

  return {
    id: 'guard:unsupported',
    severity: 'missing_info',
    status: 'insufficient_information',
    title: 'Engineering certification & standards verification not supported',
    detail: `Q2C cannot certify compliance, invent AS/NZS clause references, or perform ${matchedTopics.join(' or ')}. Findings below are limited to live board data, verified catalogue records, and documented Q2C estimating rules; a qualified electrical engineer must verify standards compliance and engineering calculations.`,
    basis: 'q2c_rule',
    navigation: null,
  };
}

export function detectPromptConfigDiscrepancies(
  prompt: string,
  config: Pick<ParsedBoardConfig, 'enclosureType' | 'currentRating' | 'faultRating' | 'location'>
): AiEngineeringFinding[] {
  const text = (prompt || '').trim();
  if (!text) return [];

  // Skip discrepancy check when user is explicitly asking to change/update/extract specs
  if (/\b(change|switch|convert|update|set\s+to|make\s+it|extract|patch)\b/i.test(text)) {
    return [];
  }

  const findings: AiEngineeringFinding[] = [];

  if (config.enclosureType === 'Custom' && /\bcubic\b/i.test(text) && !/\bcustom\b/i.test(text)) {
    findings.push({
      id: 'guard:enclosure',
      severity: 'conflict',
      status: 'confirmed',
      title: 'Board enclosure discrepancy',
      detail: `Your question mentions Cubic, but this board is currently configured as a Custom enclosure in Board Setup.`,
      basis: 'board_data',
      navigation: { stage: 'setup', label: 'Open Board Setup' },
    });
  } else if (
    config.enclosureType === 'Cubic' &&
    /\bcustom\b/i.test(text) &&
    !/\bcubic\b/i.test(text)
  ) {
    findings.push({
      id: 'guard:enclosure',
      severity: 'conflict',
      status: 'confirmed',
      title: 'Board enclosure discrepancy',
      detail: `Your question mentions Custom, but this board is currently configured as a Cubic enclosure in Board Setup.`,
      basis: 'board_data',
      navigation: { stage: 'setup', label: 'Open Board Setup' },
    });
  }

  if (config.currentRating) {
    const mentionedAmps = text.match(
      /\b(63|100|160|250|400|630|800|1000|1250|1600|2000|2500|3200)\s*A\b(?:\s+(?:\d+\s*kA|IP\d{2}|Form\s*\w+|Custom|Cubic|Indoor|Outdoor)){0,3}\s*(?:board|main\s*switchboard|switchboard|MSB|DB|busbar|rating)/i
    );
    if (
      mentionedAmps &&
      `${mentionedAmps[1]}A`.toUpperCase() !== config.currentRating.toUpperCase()
    ) {
      findings.push({
        id: 'guard:current-rating',
        severity: 'conflict',
        status: 'confirmed',
        title: 'Board current rating discrepancy',
        detail: `Your question refers to ${mentionedAmps[1]}A, whereas this board is configured as ${config.currentRating} in Board Setup.`,
        basis: 'board_data',
        navigation: { stage: 'setup', label: 'Open Board Setup' },
      });
    }
  }

  if (config.faultRating) {
    const mentionedKa = text.match(
      /\b(10|25|36|50|65|70|80|100)\s*kA\b(?:\s+(?:\d+\s*A|IP\d{2}|Form\s*\w+|Custom|Cubic|Indoor|Outdoor)){0,3}\s*(?:board|fault|switchboard|MSB|DB|rating)/i
    );
    if (
      mentionedKa &&
      `${mentionedKa[1]}kA`.toLowerCase() !== config.faultRating.toLowerCase()
    ) {
      findings.push({
        id: 'guard:fault-rating',
        severity: 'conflict',
        status: 'confirmed',
        title: 'Board fault rating discrepancy',
        detail: `Your question refers to ${mentionedKa[1]}kA, whereas this board is configured as ${config.faultRating} in Board Setup.`,
        basis: 'board_data',
        navigation: { stage: 'setup', label: 'Open Board Setup' },
      });
    }
  }

  return findings;
}

export function buildBoardEngineeringContext(params: {
  board: Board;
  quoteContext?: QuoteCommercialContext | null;
  prompt?: string;
}): BoardEngineeringContext {
  const { board, quoteContext, prompt = '' } = params;
  const settings = quoteContext?.settings || DEFAULT_COMMERCIAL_SETTINGS;
  const parsedConfig = parseBoardConfigSafe(board.config);
  const items = board.items || [];

  const hasAnyConfigKey = Boolean(
    parsedConfig.enclosureType ||
      parsedConfig.location ||
      parsedConfig.currentRating ||
      parsedConfig.faultRating ||
      parsedConfig.ipRating ||
      parsedConfig.form
  );

  const isHistoricalQuotation = !hasAnyConfigKey && items.length > 0;
  const enclosureType: 'Custom' | 'Cubic' | null =
    parsedConfig.enclosureType === 'Custom'
      ? 'Custom'
      : parsedConfig.enclosureType === 'Cubic'
      ? 'Cubic'
      : null;

  // 1. Authoritative deterministic pricing calculation
  const isCustomBoard = enclosureType === 'Custom';
  const rawTotals = calculateBoardTotals(items, settings, isCustomBoard);
  const priceAdjustment = items
    .filter((i) => i.subcategory === 'Price Adjustment')
    .reduce((sum, i) => sum + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0);

  const gst = rawTotals.sellPriceRounded * settings.gstPct;
  const sellPriceIncGst = rawTotals.sellPriceRounded + gst;
  const effectiveMarginPct =
    rawTotals.sellPriceRounded > 0
      ? (rawTotals.sellPriceRounded - rawTotals.totalCost) / rawTotals.sellPriceRounded
      : 0;

  const compositionGroups = aggregateBoardComposition(items, settings.copperPricePerKg).map(
    (g) => ({
      key: g.key,
      label: g.label,
      itemCount: g.items.length,
      materialCost: Number(g.materialCost.toFixed(2)),
      labourHours: Number(g.labourHours.toFixed(2)),
    })
  );

  const topCostDrivers: BoardCostDriver[] = items
    .filter((i) => i.subcategory !== 'Price Adjustment')
    .map((item) => {
      const qty = Number(item.quantity) || 0;
      const effectiveCost =
        item.isCopperPriced && item.totalCopperWeightKgPerMeter
          ? computeBusbarPrice({
              copperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
              isCopperPriced: true,
              length: qty,
              copperPricePerKg: settings.copperPricePerKg,
            }).totalPrice
          : qty * (Number(item.unitPrice) || 0);
      return {
        itemId: item.id,
        name: item.description || item.name,
        partNumber: item.partNumber || null,
        category: item.category,
        quantity: qty,
        effectiveCost: Number(effectiveCost.toFixed(2)),
        labourHours: Number(((Number(item.labourHours) || 0) * qty).toFixed(2)),
      };
    })
    .sort((a, b) => b.effectiveCost - a.effectiveCost)
    .slice(0, 5);

  const costBreakdown: BoardCostBreakdownContext = {
    totals: {
      ...rawTotals,
      gst: Number(gst.toFixed(2)),
      sellPriceIncGst: Number(sellPriceIncGst.toFixed(2)),
      effectiveMarginPct: Number(effectiveMarginPct.toFixed(4)),
      priceAdjustment: Number(priceAdjustment.toFixed(2)),
    },
    compositionGroups,
    topCostDrivers,
    summary: {
      sellPriceRounded: rawTotals.sellPriceRounded,
      sellPriceIncGst: Number(sellPriceIncGst.toFixed(2)),
      materialCost: Number(rawTotals.materialCost.toFixed(2)),
      labourHours: Number(rawTotals.labourHours.toFixed(2)),
      labourCost: Number(rawTotals.labourCost.toFixed(2)),
      sheetmetalUplift: Number(rawTotals.sheetmetalUplift.toFixed(2)),
      effectiveMarginPct: Number(effectiveMarginPct.toFixed(4)),
      priceAdjustment: Number(priceAdjustment.toFixed(2)),
    },
  };

  // 2. Dependencies summary
  const systemManagedItems = items.filter(
    (it) => Boolean(it.isSystemManaged) || Boolean(it.systemRuleType)
  );
  const rulesTriggered = Array.from(
    new Set(
      systemManagedItems
        .map((it) => it.systemRuleType)
        .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    )
  );

  // 3. Structured Findings (confirmed vs possible_omission vs insufficient_information)
  const findings: AiEngineeringFinding[] = [];

  // 3a. Unsupported engineering / compliance / certification guard (highest priority)
  const unsupportedFinding = detectUnsupportedEngineeringQuestion(prompt);
  if (unsupportedFinding) {
    findings.push(unsupportedFinding);
  }

  // 3b. User assumption vs live board config discrepancies
  const discrepancies = detectPromptConfigDiscrepancies(prompt, parsedConfig);
  findings.push(...discrepancies);

  // 3c. Historical quotation guard vs Incomplete preselection
  if (isHistoricalQuotation) {
    findings.push({
      id: 'setup:historical',
      severity: 'missing_info',
      status: 'insufficient_information',
      title: 'Historical quotation without preselection metadata',
      detail: `${board.name} contains ${items.length} item(s) but has no saved Board Setup preselection configuration. Enclosure compatibility and rating checks cannot be assumed until preselection fields are populated.`,
      basis: 'board_data',
      navigation: { stage: 'setup', label: 'Review Board Setup' },
    });
  } else {
    const missingSetupFields: string[] = [];
    if (!parsedConfig.enclosureType) missingSetupFields.push('enclosure type');
    if (!parsedConfig.currentRating) missingSetupFields.push('current rating');
    if (!parsedConfig.faultRating) missingSetupFields.push('fault rating');
    if (!parsedConfig.ipRating) missingSetupFields.push('IP rating');
    if (!parsedConfig.form) missingSetupFields.push('form of segregation');

    if (missingSetupFields.length > 0) {
      findings.push({
        id: 'setup:incomplete',
        severity: 'missing_info',
        status: 'insufficient_information',
        title: 'Incomplete board setup specifications',
        detail: `${board.name} is missing ${missingSetupFields.join(', ')} in Board Setup. Complete these fields before relying on enclosure or rating checks.`,
        basis: 'board_data',
        navigation: { stage: 'setup', label: 'Complete Board Setup' },
      });
    }
  }

  const pass = (id: string, title: string, detail: string, basis: EngineeringFindingBasis) =>
    findings.push({ id, severity: 'pass', status: 'confirmed', title, detail, basis, navigation: null });

  if (
    parsedConfig.enclosureType && parsedConfig.currentRating && parsedConfig.faultRating &&
    parsedConfig.ipRating && parsedConfig.form
  ) {
    pass('pass:board-setup', 'Board Setup complete',
      'Enclosure type, current rating, fault rating, IP rating and form of segregation are recorded.', 'board_data');
  }

  // 3d. Outdoor + Cubic rule check
  if (parsedConfig.location === 'Outdoor' && enclosureType === 'Cubic') {
    findings.push({
      id: 'rule:outdoor-cubic',
      severity: 'conflict',
      status: 'confirmed',
      title: 'Outdoor location conflicts with Cubic enclosure',
      detail: 'Q2C rules require Custom enclosures for Outdoor boards; Cubic modular enclosures are indoor-only.',
      basis: 'q2c_rule',
      navigation: { stage: 'setup', label: 'Fix in Board Setup' },
    });
  }

  // 3e. Enclosure pricing rule (confirmed)
  if (enclosureType === 'Custom') {
    findings.push({
      id: 'rule:custom-uplift',
      severity: 'info',
      status: 'confirmed',
      title: 'Custom sheetmetal uplift (4.5%)',
      detail: `Q2C applies a deterministic 4.5% sheetmetal uplift on Custom 1B items (currently ${formatAud(rawTotals.sheetmetalUplift)} on ${formatAud(rawTotals.sheetmetalSubtotal)} sheetmetal).`,
      basis: 'pricing_calc',
      navigation: {
        stage: 'estimating',
        categoryId: 'basics',
        boardTool: 'sheetmetal',
        label: 'View Sheetmetal Summary',
      },
    });
  } else if (enclosureType === 'Cubic') {
    findings.push({
      id: 'rule:cubic-pricing',
      severity: 'info',
      status: 'confirmed',
      title: 'Cubic modular pricing (0% sheetmetal uplift)',
      detail: `Cubic enclosures carry 0% sheetmetal uplift (Cubic enclosure subtotal: ${formatAud(rawTotals.cubicSubtotal)}).`,
      basis: 'pricing_calc',
      navigation: {
        stage: 'estimating',
        categoryId: 'basics',
        boardTool: 'cubic',
        label: 'View Cubic Summary',
      },
    });
  }

  // 3f. Custom vs Cubic item compatibility checks (ONLY when NOT a historical quotation)
  if (!isHistoricalQuotation && enclosureType) {
    for (const item of items) {
      if (enclosureType === 'Cubic' && isCustomOnlyItem(item)) {
        const targetCat = classifyBoardItemToExcelCategory(item);
        findings.push({
          id: `item:${item.id}`,
          severity: 'conflict',
          status: 'confirmed',
          title: `Incompatible Custom item on Cubic board: ${item.partNumber || item.name}`,
          detail: `${item.description || item.name} belongs to Custom enclosure/busbar items, but ${board.name} is configured as Cubic.`,
          basis: 'q2c_rule',
          navigation: {
            stage: 'estimating',
            categoryId: targetCat,
            itemId: item.id,
            itemName: item.description || item.name,
            label: `Inspect ${item.partNumber || item.name}`,
          },
        });
      } else if (enclosureType === 'Custom' && isCubicOnlyItem(item)) {
        const targetCat = classifyBoardItemToExcelCategory(item);
        findings.push({
          id: `item:${item.id}`,
          severity: 'conflict',
          status: 'confirmed',
          title: `Incompatible Cubic item on Custom board: ${item.partNumber || item.name}`,
          detail: `${item.description || item.name} belongs to Cubic enclosure/busbar items, but ${board.name} is configured as Custom.`,
          basis: 'q2c_rule',
          navigation: {
            stage: 'estimating',
            categoryId: targetCat,
            itemId: item.id,
            itemName: item.description || item.name,
            label: `Inspect ${item.partNumber || item.name}`,
          },
        });
      }
    }
  }

  if (!isHistoricalQuotation && enclosureType && items.length > 0 && !findings.some((f) => f.id.startsWith('item:'))) {
    pass('pass:enclosure-items', `No ${enclosureType === 'Cubic' ? 'Custom' : 'Cubic'}-only items on this ${enclosureType} board`,
      'Checked enclosure and busbar part prefixes and subcategories only.', 'q2c_rule');
  }

  // 3g. Price Adjustment & Low Margin alerts (confirmed)
  if (priceAdjustment !== 0) {
    findings.push({
      id: 'pricing:adjustment',
      severity: 'info',
      status: 'confirmed',
      title: 'Commercial Price Adjustment applied',
      detail: `Board includes a net Price Adjustment of ${formatAud(priceAdjustment)}, which bypasses material, labour, margin and rounding rules.`,
      basis: 'pricing_calc',
      navigation: { stage: 'review', label: 'Review Commercials' },
    });
  }

  const minMargin = settings.minMarginAlertPct ?? 0.05;
  if (rawTotals.sellPriceRounded > 0 && effectiveMarginPct < minMargin) {
    findings.push({
      id: 'pricing:low-margin',
      severity: 'warning',
      status: 'confirmed',
      title: 'Effective margin below minimum alert threshold',
      detail: `Effective margin is ${(effectiveMarginPct * 100).toFixed(1)}%, below the ${(minMargin * 100).toFixed(1)}% commercial alert threshold.`,
      basis: 'pricing_calc',
      navigation: { stage: 'review', label: 'Open Review & Export' },
    });
  }

  // 3h. Reuse deterministic guided board evaluation (review flags & possible omissions)
  const evaluation = evaluateGuidedBoardState(board, {
    copperPricePerKg: settings.copperPricePerKg,
    minMarginAlertPct: minMargin,
  });

  for (const flag of evaluation.reviewFlags) {
    if (flag.code === 'UNREVIEWED_CATEGORIES' || flag.code === 'MISSING_BOARD_CONFIG' || flag.code === 'LOW_MARGIN_ALERT') {
      continue;
    }
    const targetCat = mapGuidedCategoryToEstimatingCategory(flag.targetCategoryId);
    findings.push({
      id: `flag:${flag.code}`,
      severity: flag.code === 'CT_EXCEEDS_BOARD_RATING' ? 'conflict' : 'warning',
      status: flag.code === 'SHIPPING_SPLIT_WIDTH' ? 'possible_omission' : 'confirmed',
      title: flag.title,
      detail: flag.detail,
      basis: 'q2c_rule',
      navigation: {
        stage: 'estimating',
        categoryId: targetCat,
        label: `Open ${targetCat.replace(/_/g, ' ')}`,
      },
    });
  }

  for (const rec of evaluation.recommendations) {
    const targetCat = mapGuidedCategoryToEstimatingCategory(rec.targetCategoryId);
    findings.push({
      id: rec.id,
      severity: 'warning',
      status: 'possible_omission',
      title: rec.title,
      detail: rec.detail,
      basis: 'board_data',
      navigation: {
        stage: 'estimating',
        categoryId: targetCat,
        label: rec.actionLabel || `Open ${targetCat.replace(/_/g, ' ')}`,
      },
    });
  }

  // 3i. Explicit CT Metering / SPD configuration omissions (if not already emitted)
  const hasCtItem = items.some(
    (i) =>
      (i.subcategory || '').toLowerCase().includes('ct') ||
      (i.name || '').toUpperCase().startsWith('CT-')
  );
  if (
    parsedConfig.ctMetering === 'Yes' &&
    !hasCtItem &&
    !findings.some((f) => /CT metering/i.test(f.title))
  ) {
    findings.push({
      id: 'omission:ct',
      severity: 'warning',
      status: 'possible_omission',
      title: 'CT Metering enabled without CT items',
      detail: 'Board Setup has CT Metering set to Yes, but no CT metering items are present on the board.',
      basis: 'board_data',
      navigation: { stage: 'estimating', categoryId: 'basics', label: 'Check Basics / CT Metering' },
    });
  }

  const hasSpdItem = items.some(
    (i) =>
      (i.subcategory || '').toLowerCase().includes('surge') ||
      /\b(SPD|SURGE)\b/i.test(`${i.name} ${i.description || ''}`)
  );
  if (
    parsedConfig.spd === 'Yes' &&
    !hasSpdItem &&
    !findings.some((f) => /surge|SPD/i.test(f.title))
  ) {
    findings.push({
      id: 'omission:spd',
      severity: 'warning',
      status: 'possible_omission',
      title: 'Surge Protection (SPD) enabled without SPD item',
      detail: 'Board Setup has Surge Protection set to Yes, but no surge diverter item is currently selected.',
      basis: 'board_data',
      navigation: { stage: 'estimating', categoryId: 'miscellaneous', label: 'Open Surge Protection' },
    });
  }

  // 3j. System dependency explanations (up to 3 concise confirmed items)
  for (const sysItem of systemManagedItems.slice(0, 3)) {
    const exp = getSystemItemExplanation(sysItem, items);
    if (!exp) continue;
    findings.push({
      id: `auto:${sysItem.id}`,
      severity: 'info',
      status: 'confirmed',
      title: `Auto-managed: ${sysItem.partNumber || sysItem.name}`,
      detail: `${exp.reason}${exp.calculation ? ` (${exp.calculation})` : ''}`,
      basis: 'q2c_rule',
      navigation: {
        stage: 'estimating',
        categoryId: classifyBoardItemToExcelCategory(sysItem),
        itemId: sysItem.id,
        itemName: sysItem.description || sysItem.name,
        label: `Inspect ${sysItem.partNumber || sysItem.name}`,
      },
    });
  }

  return {
    isHistoricalQuotation,
    enclosureType,
    parsedConfig,
    dependencies: {
      systemManagedCount: systemManagedItems.length,
      manualCount: items.length - systemManagedItems.length,
      rulesTriggered,
    },
    costBreakdown,
    findings,
  };
}
