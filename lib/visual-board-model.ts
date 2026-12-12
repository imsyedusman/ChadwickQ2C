import type { Board, BoardTotals, Item } from '@/context/QuoteContext';
import { evaluateGuidedBoardState, type GuidedReviewFlag } from './guided-estimator';
import {
  buildElectricalTopologyModel,
  buildPhysicalEnclosureLayout,
  type DrawingPlacementOptions,
  type ElectricalTopologyModel,
  type PhysicalEnclosureLayout,
} from './drawing-placement';
import type { DrawingMetadata } from './drawing-metadata';
import { getApprovedSldRequirements } from './approved-sld-store';

export type VisualDeviceRole =
  | 'incomer'
  | 'feeder'
  | 'ats'
  | 'metering'
  | 'spd'
  | 'busbar'
  | 'enclosure'
  | 'accessory'
  | 'other';

export interface VisualBoardDevice {
  item: Item;
  role: VisualDeviceRole;
  displayLabel: string;
  partCode: string;
  tierIndex: number; // 1-based indicative tier placement
}

export interface ParsedBoardSpec {
  location: string;
  enclosureType: string;
  material: string;
  ipRating: string;
  form: string;
  faultRating: string;
  currentRating: string;
  tierCount: number;
  enclosureDepth: string;
  boardWidth: number | null;
  shippingSections: number;
  ctMetering: string;
  wholeCurrentMetering: string;
  spd: string;
  summaryChips: string[];
}

export interface VisualBoardModel {
  spec: ParsedBoardSpec;
  devices: VisualBoardDevice[];
  busbarDevice: VisualBoardDevice | null;
  incomerDevice: VisualBoardDevice | null;
  branchDevices: VisualBoardDevice[];
  elevationTiers: Array<{ tierNumber: number; devices: VisualBoardDevice[] }>;
  placement: PhysicalEnclosureLayout;
  topology: ElectricalTopologyModel;
  /** Manufacturer identity, specifications and document links by part number. Empty when none were loaded. */
  manufacturerData: Record<string, DrawingMetadata>;
  /** Consistent component reference designator (Q0, BB1, Q1.., M1.., SPD1.., ATS1..) shared across Elevation, SLD & BOM */
  refByItemId: Record<string, string>;
  hasApprovedSld: boolean;
  isIndicative: true;
  indicativeNotice: string;
  requiresShippingSplit: boolean;
  continuousChecks: GuidedReviewFlag[];
}

export function parseBoardSpec(board: Board): ParsedBoardSpec {
  let cfg: Record<string, any> = {};
  if (board.config) {
    if (typeof board.config === 'string') {
      try {
        cfg = JSON.parse(board.config);
      } catch {
        cfg = {};
      }
    } else {
      cfg = board.config;
    }
  }

  const location = cfg.location || 'Indoor';
  const enclosureType = cfg.enclosureType || 'Unconfigured';
  const material = cfg.material || '';
  const ipRating = cfg.ipRating
    ? String(cfg.ipRating).startsWith('IP')
      ? String(cfg.ipRating)
      : `IP${cfg.ipRating}`
    : '';
  const form = cfg.form ? String(cfg.form).replace(/^Form\s*/i, '') : '';
  const faultRating = cfg.faultRating
    ? String(cfg.faultRating).toLowerCase().endsWith('ka')
      ? String(cfg.faultRating)
      : `${cfg.faultRating}kA`
    : '';
  const currentRating = cfg.currentRating
    ? String(cfg.currentRating).endsWith('A')
      ? String(cfg.currentRating)
      : `${cfg.currentRating}A`
    : '';
  const tierCount = Number(cfg.tierCount) || 0;
  const enclosureDepth = cfg.enclosureDepth ? `${cfg.enclosureDepth}mm` : '';
  const boardWidth = cfg.boardWidth ? Number(cfg.boardWidth) : null;
  const shippingSections = Number(cfg.shippingSections) || 1;
  const ctMetering = cfg.ctMetering || 'No';
  const wholeCurrentMetering = cfg.wholeCurrentMetering || 'No';
  const spd = cfg.spd || 'No';

  const summaryChips = [
    enclosureType !== 'Unconfigured' ? enclosureType : null,
    location,
    ipRating || null,
    currentRating || null,
    faultRating || null,
    form ? `Form ${form}` : null,
    tierCount > 0 ? `${tierCount} Tiers` : null,
    boardWidth ? `${boardWidth}mm W` : null,
  ].filter(Boolean) as string[];

  return {
    location,
    enclosureType,
    material,
    ipRating,
    form,
    faultRating,
    currentRating,
    tierCount,
    enclosureDepth,
    boardWidth,
    shippingSections,
    ctMetering,
    wholeCurrentMetering,
    spd,
    summaryChips,
  };
}

export function classifyItemRole(item: Item): VisualDeviceRole {
  const cat = (item.category || '').toLowerCase();
  const sub = (item.subcategory || '').toLowerCase();
  const name = (item.name || '').toLowerCase();
  const desc = (item.description || '').toLowerCase();
  const part = (item.partNumber || item.name || '').toUpperCase();
  const combined = `${sub} ${name} ${desc}`;

  if (
    cat === 'busbar' ||
    cat === 'busbars' ||
    part.startsWith('BB-') ||
    part.startsWith('BBC-') ||
    name === 'busbar insulation' ||
    sub.includes('busbar')
  ) {
    return 'busbar';
  }
  if (
    sub.includes('accessories') ||
    item.systemRuleType === 'MCCB_ACCESSORIES' ||
    item.systemTag === 'MCCB_ACCESSORY_SHIELD' ||
    item.systemTag === 'MCCB_ACCESSORY_HANDLE'
  ) {
    return 'accessory';
  }
  if (item.isSheetmetal || part.startsWith('1B-') || part.startsWith('1A-') || cat === 'basics') {
    return 'enclosure';
  }
  if (combined.includes('surge') || combined.includes('spd') || part.includes('PRD40')) {
    return 'spd';
  }
  if (combined.includes('ats') || combined.includes('transfer switch')) {
    return 'ats';
  }
  if (
    combined.includes('meter') ||
    part.startsWith('CT-') ||
    combined.includes('test block') ||
    sub.includes('power metering')
  ) {
    return 'metering';
  }
  if (
    combined.includes('main switch') ||
    combined.includes('incomer') ||
    sub.includes('acb') ||
    combined.includes('masterpact')
  ) {
    return 'incomer';
  }
  if (cat === 'switchboard') return 'feeder';
  return 'other';
}

export function buildVisualBoardModel(
  board: Board,
  boardTotals?: Partial<BoardTotals>,
  settings?: { copperPricePerKg: number; minMarginAlertPct?: number },
  placementOptions?: DrawingPlacementOptions
): VisualBoardModel {
  const spec = parseBoardSpec(board);

  const devices: VisualBoardDevice[] = [];
  let incomerFound = false;

  for (const item of board.items || []) {
    let role = classifyItemRole(item);
    // Do not invent multiple incomers; only treat the first explicit incomer as main incomer
    if (role === 'incomer') {
      if (incomerFound) role = 'feeder';
      else incomerFound = true;
    }

    devices.push({
      item,
      role,
      displayLabel: item.description || item.name,
      partCode: item.partNumber || item.name,
      tierIndex: 0,
    });
  }

  // Automatically use explicitly approved persisted SLD requirements unless explicitly overridden
  const approvedSldRecord = getApprovedSldRequirements(board);
  const resolvedPlacementOptions: DrawingPlacementOptions = {
    ...placementOptions,
    confirmedSld:
      placementOptions?.confirmedSld !== undefined
        ? placementOptions.confirmedSld
        : approvedSldRecord?.board || null,
  };

  // Separated Physical Enclosure Placement & Electrical Topology engines
  const placement = buildPhysicalEnclosureLayout({
    spec,
    devices,
    options: resolvedPlacementOptions,
  });

  const topology = buildElectricalTopologyModel({
    devices,
    options: resolvedPlacementOptions,
  });

  // Compute deterministic, consistent reference designators shared across Elevation, SLD & BOM
  const refByItemId: Record<string, string> = {};
  if (topology.incomer) {
    refByItemId[topology.incomer.item.id] = 'Q0';
  }
  if (topology.busbar) {
    refByItemId[topology.busbar.item.id] = 'BB1';
  }
  let feederNum = 1;
  let meterNum = 1;
  let spdNum = 1;
  let atsNum = 1;
  let otherNum = 1;
  for (const d of devices) {
    if (refByItemId[d.item.id]) continue;
    if (d.role === 'enclosure' || d.role === 'accessory') continue;
    if (d.role === 'busbar') {
      refByItemId[d.item.id] = 'BB1';
    } else if (d.role === 'incomer') {
      refByItemId[d.item.id] = 'Q0';
    } else if (d.role === 'metering') {
      refByItemId[d.item.id] = `M${meterNum++}`;
    } else if (d.role === 'spd') {
      refByItemId[d.item.id] = `SPD${spdNum++}`;
    } else if (d.role === 'ats') {
      refByItemId[d.item.id] = `ATS${atsNum++}`;
    } else if (d.role === 'feeder') {
      refByItemId[d.item.id] = `Q${feederNum++}`;
    } else {
      refByItemId[d.item.id] = `X${otherNum++}`;
    }
  }

  // Backfill allocated tierIndex onto devices array for backwards compatibility
  const tierByItemId = new Map<string, number>();
  for (const tier of placement.tiers) {
    for (const d of tier.devices) {
      tierByItemId.set(d.item.id, tier.tierNumber);
    }
  }
  const hydratedDevices = devices.map((d) => ({
    ...d,
    tierIndex: tierByItemId.get(d.item.id) ?? (d.role === 'busbar' || d.role === 'enclosure' ? 1 : 0),
  }));

  const busbarDevice = topology.busbar;
  const incomerDevice = topology.incomer;
  const branchDevices = hydratedDevices.filter((d) =>
    topology.connections.some((c) => c.toItemId === d.item.id)
  );

  const elevationTiers = placement.tiers.map((t) => ({
    tierNumber: t.tierNumber,
    devices: t.devices,
  }));

  const evalResult = evaluateGuidedBoardState(
    board,
    settings || { copperPricePerKg: 18 },
    boardTotals as BoardTotals | undefined
  );
  const continuousChecks = evalResult.reviewFlags.filter(
    (f) => f.code !== 'UNREVIEWED_CATEGORIES'
  );

  return {
    spec,
    devices: hydratedDevices,
    busbarDevice,
    incomerDevice,
    branchDevices,
    elevationTiers,
    placement,
    topology,
    manufacturerData: resolvedPlacementOptions.manufacturerData ?? {},
    refByItemId,
    hasApprovedSld: Boolean(resolvedPlacementOptions.confirmedSld),
    isIndicative: true,
    indicativeNotice:
      'Estimate drawing. Not for fabrication. Indicative layout derived from current BOM items and board configuration.',
    requiresShippingSplit: Boolean(spec.boardWidth && spec.boardWidth > 4000),
    continuousChecks,
  };
}
