import type { Board, BoardTotals, Item } from '@/context/QuoteContext';
import { evaluateGuidedBoardState, type GuidedReviewFlag } from './guided-estimator';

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
  const enclosureDepth = cfg.enclosureDepth ? `${cfg.enclosureDepth}mm` : '400mm';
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
  settings?: { copperPricePerKg: number; minMarginAlertPct?: number }
): VisualBoardModel {
  const spec = parseBoardSpec(board);
  const displayTierCount = Math.max(2, Math.min(8, spec.tierCount || 3));

  const devices: VisualBoardDevice[] = [];
  let incomerFound = false;

  for (const item of board.items || []) {
    let role = classifyItemRole(item);
    // Do not invent multiple incomers; only treat the first explicit incomer as main incomer
    if (role === 'incomer') {
      if (incomerFound) role = 'feeder';
      else incomerFound = true;
    }

    let tierIndex = 1;
    if (role === 'incomer' || role === 'busbar' || role === 'enclosure') {
      tierIndex = 1;
    } else if (role === 'metering' || role === 'spd') {
      tierIndex = Math.min(2, displayTierCount);
    } else if (role === 'ats') {
      tierIndex = Math.min(2, displayTierCount);
    } else {
      const feederIdx = devices.filter((d) => d.role === 'feeder').length;
      tierIndex = Math.min(displayTierCount, Math.max(2, 2 + Math.floor(feederIdx / 3)));
    }

    devices.push({
      item,
      role,
      displayLabel: item.description || item.name,
      partCode: item.partNumber || item.name,
      tierIndex,
    });
  }

  const busbarDevice = devices.find((d) => d.role === 'busbar') || null;
  const incomerDevice = devices.find((d) => d.role === 'incomer') || null;
  const branchDevices = devices.filter((d) =>
    ['feeder', 'ats', 'metering', 'spd'].includes(d.role)
  );

  const elevationTiers = Array.from({ length: displayTierCount }).map((_, idx) => {
    const tierNumber = idx + 1;
    return {
      tierNumber,
      devices: devices.filter(
        (d) =>
          d.tierIndex === tierNumber &&
          d.role !== 'enclosure' &&
          d.role !== 'busbar' &&
          d.role !== 'accessory'
      ),
    };
  });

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
    devices,
    busbarDevice,
    incomerDevice,
    branchDevices,
    elevationTiers,
    isIndicative: true,
    indicativeNotice:
      'Indicative visual layout derived from current BOM items and board configuration — not an engineered wiring or mechanical drawing.',
    requiresShippingSplit: Boolean(spec.boardWidth && spec.boardWidth > 4000),
    continuousChecks,
  };
}
