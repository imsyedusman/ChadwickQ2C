import type { Item } from '@/context/QuoteContext';
import { resolveCostCategory } from '@/lib/items/categorization';
import { resolveWorkshopActivity } from '@/lib/items/workshop-categorization';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';

export type BoardToolId = 'sheetmetal' | 'cubic' | 'workshop';
export type WorkspaceBoardToolId = BoardToolId | 'composition';

export interface BoardToolDefinition {
  id: BoardToolId;
  label: string;
  description: string;
}

export interface WorkspaceBoardToolDefinition {
  id: WorkspaceBoardToolId;
  label: string;
  description: string;
}

export const CUBIC_ENCLOSURE_SUBCATEGORY =
  'Cubic Switchboard Enclosures (includes busbar supports)';

/**
 * Determines which Board Tools are visible in the New Workspace Estimating sidebar
 * for the currently selected board based strictly on its preselection enclosure type
 * and whether it has items.
 */
export function getAvailableBoardTools(
  enclosureType: string | null | undefined,
  itemCount: number
): BoardToolDefinition[] {
  const tools: BoardToolDefinition[] = [];
  const normalized = (enclosureType || '').trim().toLowerCase();

  if (normalized === 'custom') {
    tools.push({
      id: 'sheetmetal',
      label: 'Sheetmetal Summary',
      description: 'Base sheetmetal cost, 4.5% uplift and quoted total',
    });
  } else if (normalized === 'cubic') {
    tools.push({
      id: 'cubic',
      label: 'Cubic Summary',
      description: 'Cubic enclosure tiers, compartments and quoted total',
    });
  }

  if (itemCount > 0) {
    tools.push({
      id: 'workshop',
      label: 'Workshop Activities',
      description: 'Labour hours and material breakdown by workshop stage',
    });
  }

  return tools;
}

/**
 * Full New Workspace Board Tools list including Board Composition
 * (preserves getAvailableBoardTools contract for existing callers/tests).
 */
export function getWorkspaceBoardTools(
  enclosureType: string | null | undefined,
  itemCount: number
): WorkspaceBoardToolDefinition[] {
  const tools: WorkspaceBoardToolDefinition[] = [...getAvailableBoardTools(enclosureType, itemCount)];

  if (itemCount > 0) {
    tools.push({
      id: 'composition',
      label: 'Board Composition',
      description: 'Material and labour breakdown by cost category',
    });
  }

  return tools;
}

export interface BoardCompositionGroup {
  key: string;
  label: string;
  description: string;
  dotColor: string;
  items: Item[];
  labourHours: number;
  materialCost: number;
}

const COMPOSITION_GROUP_ORDER: Array<{
  key: string;
  label: string;
  description: string;
  dotColor: string;
}> = [
  {
    key: 'circuitBreakers',
    label: 'Circuit Breakers',
    description: 'All MCCB, MCB, ACB and trip units',
    dotColor: 'bg-blue-500',
  },
  {
    key: 'busbars',
    label: 'Busbars',
    description: 'Main copper bars and distribution busbars',
    dotColor: 'bg-orange-500',
  },
  {
    key: 'miscellaneous',
    label: 'Miscellaneous',
    description: 'Meters, fuses, CTs, wiring and control items',
    dotColor: 'bg-slate-500',
  },
  {
    key: 'busbarInsulation',
    label: 'Busbar Insulation',
    description: 'Heatshrink, barriers and busbar insulation',
    dotColor: 'bg-purple-500',
  },
  {
    key: 'isolators',
    label: 'Isolators & Switches',
    description: 'Main switches, isolators and changeovers',
    dotColor: 'bg-amber-500',
  },
  {
    key: 'basics',
    label: 'Basics / Enclosure',
    description: 'Steelwork, enclosure tiers and core basics',
    dotColor: 'bg-indigo-500',
  },
  {
    key: 'ctMetering',
    label: 'CT Metering (System)',
    description: 'Automated CT metering components',
    dotColor: 'bg-teal-500',
  },
  {
    key: 'other',
    label: 'Other',
    description: 'Manual items and uncategorised allowances',
    dotColor: 'bg-slate-400',
  },
];

export function aggregateBoardComposition(
  items: Item[],
  copperPricePerKg: number
): BoardCompositionGroup[] {
  const buckets = new Map<string, BoardCompositionGroup>();

  for (const def of COMPOSITION_GROUP_ORDER) {
    buckets.set(def.label, {
      key: def.key,
      label: def.label,
      description: def.description,
      dotColor: def.dotColor,
      items: [],
      labourHours: 0,
      materialCost: 0,
    });
  }

  for (const item of items) {
    if (item.subcategory === 'Price Adjustment') continue;
    const qty = Number(item.quantity) || 0;
    const labour = qty * (Number(item.labourHours) || 0);
    const cost = computeItemMaterialCost(item, copperPricePerKg);
    const label = resolveCostCategory(item);
    const group = buckets.get(label) || buckets.get('Other');
    if (group) {
      group.items.push(item);
      group.labourHours += labour;
      group.materialCost += cost;
    }
  }

  return Array.from(buckets.values()).filter((g) => g.items.length > 0);
}

export interface WorkshopActivityGroup {
  key: string;
  label: string;
  description: string;
  dotColor: string;
  items: Item[];
  labourHours: number;
  materialCost: number;
}

const WORKSHOP_GROUP_ORDER: Array<{
  key: string;
  label: string;
  description: string;
  dotColor: string;
}> = [
  {
    key: 'FRAME_ASSEMBLING',
    label: 'Frame Assembling',
    description: 'Enclosure tiers, compartments and structural basics',
    dotColor: 'bg-indigo-500',
  },
  {
    key: 'SWITCHGEAR_MOUNTING',
    label: 'Switchgear & Component Mounting',
    description: 'Circuit breakers, switches, meters and mounted devices',
    dotColor: 'bg-blue-500',
  },
  {
    key: 'BUSBAR_ASSEMBLING',
    label: 'Busbar Assembling',
    description: 'Main copper busbars, droppers, supports and insulation',
    dotColor: 'bg-orange-500',
  },
  {
    key: 'WIRING',
    label: 'Wiring',
    description: 'Control wiring, CT wiring and Looms',
    dotColor: 'bg-purple-500',
  },
  {
    key: 'FIXING_LABELS',
    label: 'Fixing Labels',
    description: 'Switchboard identification and circuit labels',
    dotColor: 'bg-pink-500',
  },
  {
    key: 'INSPECTION_TESTING',
    label: 'Inspection & Testing',
    description: 'Factory inspection and final test tiers',
    dotColor: 'bg-teal-500',
  },
  {
    key: 'PACKAGING_FREIGHT',
    label: 'Packaging & Freight',
    description: 'Delivery, transport and freight allowances',
    dotColor: 'bg-slate-500',
  },
  {
    key: 'ONSITE_WORKS',
    label: 'Onsite Works',
    description: 'Onsite shipping reconnection and commissioning',
    dotColor: 'bg-amber-500',
  },
];

export function computeItemMaterialCost(item: Item, copperPricePerKg: number): number {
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

export function aggregateWorkshopActivities(
  items: Item[],
  copperPricePerKg: number
): WorkshopActivityGroup[] {
  const buckets = new Map<string, WorkshopActivityGroup>();

  for (const def of WORKSHOP_GROUP_ORDER) {
    buckets.set(def.label, {
      key: def.key,
      label: def.label,
      description: def.description,
      dotColor: def.dotColor,
      items: [],
      labourHours: 0,
      materialCost: 0,
    });
  }

  for (const item of items) {
    const qty = Number(item.quantity) || 0;
    const labour = qty * (Number(item.labourHours) || 0);
    const cost = computeItemMaterialCost(item, copperPricePerKg);
    const label = resolveWorkshopActivity(item);
    const group = buckets.get(label);
    if (group) {
      group.items.push(item);
      group.labourHours += labour;
      group.materialCost += cost;
    }
  }

  return Array.from(buckets.values()).filter((g) => g.items.length > 0);
}
