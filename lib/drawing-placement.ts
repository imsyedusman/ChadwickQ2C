/**
 * Pure, deterministic, supplier-agnostic physical enclosure placement &
 * electrical topology engine for Q2C indicative drawings.
 *
 * Architectural separation:
 * 1. Physical Enclosure Layout (`PhysicalEnclosureLayout`) allocates verified
 *    BOM devices into Custom or Cubic tiers/columns using actual dimensions
 *    when available (never inventing manufacturer dimensions/clearances),
 *    prevents visual overlaps, groups composite/accessory children without
 *    duplication, and flags overflow items explicitly as `unallocated`.
 * 2. Electrical Topology (`ElectricalTopologyModel`) separates confirmed SLD
 *    connections from indicative BOM-derived links and unconfirmed devices —
 *    never inferring electrical connections solely from catalogue categories
 *    or physical tier placement.
 */
import type { Item } from '@/context/QuoteContext';
import type { DrawingMetadata } from '@/lib/drawing-metadata';
import type { SldExtractedBoard, SldExtractedDevice } from '@/lib/sld-requirements-model';
import type { ParsedBoardSpec, VisualBoardDevice, VisualDeviceRole } from '@/lib/visual-board-model';

export type PlacementStatus = 'confirmed' | 'indicative' | 'unallocated';
export type EnclosureArrangementStyle = 'custom_fabricated' | 'cubic_modular' | 'unconfigured';

export interface ComponentDimensionMetadata {
  widthMm?: number | null;
  heightMm?: number | null;
  depthMm?: number | null;
  supplier?: string | null;
  /** Where the numbers came from. Manufacturer data supplied by the shared metadata normaliser is 'manufacturer-etim'. */
  provenance?: 'manufacturer-etim' | 'caller-supplied';
  reviewStatus?: 'pending' | 'approved' | null;
  manufacturer?: string | null;
  mountingModules?: number | null;
}

export type DimensionProvenance = 'manufacturer-etim' | 'caller-supplied' | 'description-text' | 'none';

export interface ResolvedComponentDimensions {
  widthMm: number | null;
  heightMm: number | null;
  depthMm: number | null;
  source: 'metadata' | 'parsed_spec' | 'none';
  provenance: DimensionProvenance;
  reviewStatus: 'pending' | 'approved' | null;
  /** Plain statement of where the dimensions come from, for the screen and for exports. */
  basis: string;
  /** Modules the manufacturer counts for DIN-rail width. Never converted to millimetres. */
  mountingModules: number | null;
  /** Installation clearances are not stated by any source this engine reads, so none are ever applied. */
  clearances: 'not-stated';
}

export type UnresolvedConstraintCode =
  | 'DIMENSIONS_NOT_STATED' | 'DIMENSIONS_FROM_DESCRIPTION' | 'CLEARANCES_NOT_STATED'
  | 'COLUMN_WIDTH_NOT_STATED' | 'DEPTH_NOT_CHECKED' | 'USABLE_DEPTH_NOT_STATED' | 'USABLE_HEIGHT_NOT_STATED' | 'MOUNTING_FOOTPRINT_NOT_STATED';

export interface UnresolvedConstraint {
  code: UnresolvedConstraintCode;
  /** Absent for a statement about the whole layout. */
  itemId?: string;
  partNumber?: string;
  message: string;
}

export interface DrawingPlacementOptions {
  /** Extensible supplier/catalogue dimension metadata (e.g. future Schneider API) */
  componentDimensionsByPartNumber?: Record<string, ComponentDimensionMetadata>;
  /** Confirmed SLD board extraction (if estimator reviewed/confirmed SLD data) */
  confirmedSld?: SldExtractedBoard | null;
  /** Manufacturer data by part number, carried through to the inspector and exports. Never written to items. */
  manufacturerData?: Record<string, DrawingMetadata>;
}

export interface PlacedDeviceSlot {
  slotId: string;
  device: VisualBoardDevice;
  tierNumber: number;
  slotIndex: number;
  slotsConsumed: number;
  yOffsetPx: number;
  heightPx: number;
  status: 'confirmed' | 'indicative';
  dimensions: ResolvedComponentDimensions;
  unresolved: UnresolvedConstraint[];
  associatedCount: number;
  associatedLabels: string[];
  placementReason: string;
}

export interface UnallocatedDeviceRecord {
  device: VisualBoardDevice;
  status: 'unallocated';
  /** Why it could not be placed: no tier had room, or it is deeper than the configured enclosure. */
  cause: 'capacity' | 'depth';
  requiredSlots: number;
  dimensions: ResolvedComponentDimensions;
  reason: string;
}

export interface PhysicalEnclosureTier {
  tierNumber: number;
  zoneLabel: string;
  capacitySlots: number;
  usedSlots: number;
  usableHeightMm: number | null;
  /** Sum of stated device heights (rows of up to two units). A minimum while `occupancyComplete` is false. Null when no height is stated. */
  usedHeightMm: number | null;
  occupancyComplete: boolean;
  slots: PlacedDeviceSlot[];
  devices: VisualBoardDevice[];
}

export interface PhysicalEnclosureLayout {
  arrangementStyle: EnclosureArrangementStyle;
  tierCount: number;
  tiers: PhysicalEnclosureTier[];
  unallocatedDevices: UnallocatedDeviceRecord[];
  /** Everything the drawing could not resolve from stated data. Shown on screen and in exports. */
  unresolvedConstraints: UnresolvedConstraint[];
  warnings: string[];
}

export interface TopologyConnection {
  fromId: string;
  toItemId: string;
  toLabel: string;
  role: VisualDeviceRole;
  status: 'confirmed' | 'indicative';
  basis: string;
}

export interface ElectricalTopologyModel {
  confidence: 'confirmed' | 'indicative' | 'incomplete';
  incomer: VisualBoardDevice | null;
  incomerStatus: 'confirmed' | 'indicative' | 'missing';
  busbar: VisualBoardDevice | null;
  connections: TopologyConnection[];
  unconnectedDevices: VisualBoardDevice[];
  warnings: string[];
}

type ItemWithParent = Item & { parentItemId?: string | null };

const SLOT_BASE_HEIGHT_PX = 62;
const SLOT_GAP_PX = 8;

/**
 * Resolves actual component dimensions ONLY from verified metadata or explicit
 * mm dimensions printed in description/notes. Never invents manufacturer sizes.
 */
export function resolveComponentDimensions(
  item: Item,
  metadataMap?: Record<string, ComponentDimensionMetadata>
): ResolvedComponentDimensions {
  const partKey = (item.partNumber || item.name || '').trim();
  const meta =
    (partKey && metadataMap?.[partKey]) ||
    (partKey && metadataMap?.[partKey.toUpperCase()]) ||
    undefined;
  const positive = (value: unknown) => (typeof value === 'number' && value > 0 ? value : null);
  const mountingModules = positive(meta?.mountingModules);

  if (
    meta &&
    (typeof meta.heightMm === 'number' ||
      typeof meta.widthMm === 'number' ||
      typeof meta.depthMm === 'number')
  ) {
    const manufacturer = meta.provenance === 'manufacturer-etim';
    return {
      widthMm: positive(meta.widthMm),
      heightMm: positive(meta.heightMm),
      depthMm: positive(meta.depthMm),
      source: 'metadata',
      provenance: manufacturer ? 'manufacturer-etim' : 'caller-supplied',
      reviewStatus: manufacturer ? meta.reviewStatus ?? 'pending' : null,
      basis: manufacturer
        ? `Manufacturer ETIM 9 data${meta.manufacturer ? ` (${meta.manufacturer})` : ''}, ${meta.reviewStatus === 'approved' ? 'mapping reviewed by Chadwick' : 'mapping pending Chadwick review'}`
        : 'Dimensions supplied by the caller; source not recorded',
      mountingModules,
      clearances: 'not-stated',
    };
  }

  // Parse explicit WxH or HxW mm dimensions only if literally present in description/notes
  const text = `${item.description || ''} ${item.notes || ''}`;
  const whMatch = text.match(/\b(\d{2,4})\s*[x×]\s*(\d{2,4})\s*mm\b/i);
  if (whMatch) {
    const a = Number(whMatch[1]);
    const b = Number(whMatch[2]);
    if (a > 0 && b > 0) {
      return {
        widthMm: a,
        heightMm: b,
        depthMm: null,
        source: 'parsed_spec',
        provenance: 'description-text',
        reviewStatus: null,
        basis: 'Stated in the description, indicative only: width and height order assumed (orientation assumed), not manufacturer data',
        mountingModules,
        clearances: 'not-stated',
      };
    }
  }

  return {
    widthMm: null,
    heightMm: null,
    depthMm: null,
    source: 'none',
    provenance: 'none',
    reviewStatus: null,
    basis: 'Dimensions not stated',
    mountingModules,
    clearances: 'not-stated',
  };
}

/** A placement is confirmed only when the SLD confirms the device and the manufacturer states its dimensions. */
export function placementStatusFor(sldConfirmed: boolean, dims: ResolvedComponentDimensions): 'confirmed' | 'indicative' {
  return sldConfirmed && dims.source === 'metadata' ? 'confirmed' : 'indicative';
}

function constraintsFor(item: Item, dims: ResolvedComponentDimensions): UnresolvedConstraint[] {
  const partNumber = item.partNumber || item.name;
  const list: UnresolvedConstraint[] = [];
  if (dims.provenance === 'none') list.push({ code: 'DIMENSIONS_NOT_STATED', itemId: item.id, partNumber, message: 'No dimensions stated; slot sizing is indicative.' });
  if (dims.provenance === 'description-text') list.push({ code: 'DIMENSIONS_FROM_DESCRIPTION', itemId: item.id, partNumber, message: 'Dimensions come from the description, not the manufacturer; orientation assumed.' });
  if (dims.mountingModules === null) list.push({ code: 'MOUNTING_FOOTPRINT_NOT_STATED', itemId: item.id, partNumber, message: 'Mounting footprint not stated.' });
  return list;
}

function isAssociatedChildItem(item: ItemWithParent, role: VisualDeviceRole): boolean {
  if (role === 'accessory') return true;
  if (item.systemTag === 'COMPOSITE' && item.isSystemManaged) return true;
  if (item.systemRuleType === 'MCCB_ACCESSORIES') return true;
  if (item.parentItemId) return true;
  return false;
}

function matchItemToConfirmedSldDevice(
  item: Item,
  sldDevices: SldExtractedDevice[]
): SldExtractedDevice | null {
  if (!sldDevices.length) return null;
  const pn = (item.partNumber || item.name || '').trim().toUpperCase();
  const desc = (item.description || item.name || '').toLowerCase();

  for (const sld of sldDevices) {
    if (sld.specifiedPartNumber && pn && sld.specifiedPartNumber.toUpperCase() === pn) {
      return sld;
    }
    if (sld.ratingAmps && desc.includes(`${sld.ratingAmps}a`)) {
      if (sld.role === 'incomer' && /(incomer|main\s*switch|acb)/i.test(desc)) return sld;
      if (sld.role === 'outgoing_feeder' && /(mccb|feeder|breaker|mcb)/i.test(desc)) return sld;
    }
    if (sld.role === 'metering' && /meter/i.test(desc)) return sld;
    if (sld.role === 'spd' && /(spd|surge)/i.test(desc)) return sld;
  }
  return null;
}

function computeRequiredSlots(
  item: Item,
  role: VisualDeviceRole,
  dims: ResolvedComponentDimensions,
  arrangementStyle: EnclosureArrangementStyle
): number {
  const qty = Math.max(1, Math.ceil(Number(item.quantity) || 1));

  // If actual verified heightMm is available, derive slots against indicative tier height (1800mm Custom / 2000mm Cubic)
  if (dims.heightMm && dims.heightMm > 0) {
    const unitHeightMm = arrangementStyle === 'cubic_modular' ? 200 : 300;
    const perUnitSlots = Math.max(1, Math.ceil(dims.heightMm / unitHeightMm));
    // Compact horizontal grouping only for identical small devices (up to 2 side-by-side)
    const groupedUnits = qty <= 2 ? 1 : Math.ceil(qty / 2);
    return Math.min(20, perUnitSlots * groupedUnits);
  }

  // Indicative slot demand when manufacturer dimensions are unavailable (never invents mm clearances)
  if (role === 'incomer' || role === 'ats') {
    return Math.min(4, 2 * Math.min(qty, 2));
  }
  if (role === 'metering' || role === 'spd') {
    return Math.ceil(qty / 2);
  }
  // Feeders/breakers: up to 2 identical units per indicative row slot
  return Math.ceil(qty / 2);
}

export function buildPhysicalEnclosureLayout(params: {
  spec: ParsedBoardSpec;
  devices: VisualBoardDevice[];
  options?: DrawingPlacementOptions;
}): PhysicalEnclosureLayout {
  const { spec, devices, options } = params;
  const confirmedSldDevices = options?.confirmedSld?.devices || [];

  const arrangementStyle: EnclosureArrangementStyle =
    spec.enclosureType === 'Cubic'
      ? 'cubic_modular'
      : spec.enclosureType === 'Custom'
      ? 'custom_fabricated'
      : 'unconfigured';

  // Respect explicit single-tier boards (tierCount === 1); default to 3 only when unconfigured (0)
  const tierCount = spec.tierCount > 0 ? Math.min(12, spec.tierCount) : 3;
  const capacityPerTier = arrangementStyle === 'cubic_modular' ? 10 : 6;
  const usableHeightMm =
    arrangementStyle === 'cubic_modular'
      ? 2000
      : arrangementStyle === 'custom_fabricated'
      ? 1800
      : null;

  // Separate associated children (accessories & composite children) from standalone placeable devices
  const associatedByParentId = new Map<string, ItemWithParent[]>();
  const orphanAccessories: ItemWithParent[] = [];
  const standaloneDevices: VisualBoardDevice[] = [];

  for (const dev of devices) {
    if (dev.role === 'enclosure' || dev.role === 'busbar') continue;
    const item = dev.item as ItemWithParent;
    if (isAssociatedChildItem(item, dev.role)) {
      if (item.parentItemId) {
        const list = associatedByParentId.get(item.parentItemId) || [];
        list.push(item);
        associatedByParentId.set(item.parentItemId, list);
      } else {
        orphanAccessories.push(item);
      }
      continue;
    }
    standaloneDevices.push(dev);
  }

  // Initialise physical tiers with arrangement-aware zone labels
  const tiers: PhysicalEnclosureTier[] = Array.from({ length: tierCount }).map((_, idx) => {
    const tierNumber = idx + 1;
    let zoneLabel: string;
    if (arrangementStyle === 'cubic_modular') {
      zoneLabel =
        tierNumber === 1
          ? 'Incomer / Supply Column'
          : tierNumber === 2 && tierCount >= 3 && spec.ctMetering === 'Yes'
          ? 'Metering & Distribution Column'
          : 'Modular Distribution Column';
    } else {
      zoneLabel =
        tierNumber === 1
          ? 'Incomer & Main Protection'
          : tierNumber === 2 && tierCount >= 3 && (spec.ctMetering === 'Yes' || spec.spd === 'Yes')
          ? 'Metering, Protection & Feeders'
          : 'Outgoing Distribution';
    }
    return {
      tierNumber,
      zoneLabel,
      capacitySlots: capacityPerTier,
      usedSlots: 0,
      usableHeightMm,
      usedHeightMm: null,
      occupancyComplete: true,
      slots: [],
      devices: [],
    };
  });

  // Sort standalone devices deterministically: Incomer -> ATS -> Metering/SPD -> Feeders -> Other
  const rolePriority: Record<VisualDeviceRole, number> = {
    incomer: 0,
    ats: 1,
    metering: 2,
    spd: 3,
    feeder: 4,
    other: 5,
    busbar: 6,
    enclosure: 7,
    accessory: 8,
  };
  const ordered = [...standaloneDevices].sort((a, b) => {
    const diff = (rolePriority[a.role] ?? 9) - (rolePriority[b.role] ?? 9);
    if (diff !== 0) return diff;
    return a.item.id.localeCompare(b.item.id);
  });

  const unallocatedDevices: UnallocatedDeviceRecord[] = [];
  const unresolvedConstraints: UnresolvedConstraint[] = [];
  const enclosureDepthMm = Number(/\d+/.exec(spec.enclosureDepth)?.[0]) || null;
  let missingDimensionCount = 0;
  let anyWidthStated = false;
  let anyDepthUnchecked = false;
  let anyDepthChecked = false;

  const pickBestTier = (
    preferredTierNumbers: number[],
    requiredSlots: number
  ): PhysicalEnclosureTier | null => {
    // 1. Try preferred tiers in order, picking the least-used preferred tier that fits
    const fittingPreferred = preferredTierNumbers
      .map((n) => tiers[n - 1])
      .filter((t): t is PhysicalEnclosureTier => Boolean(t && t.usedSlots + requiredSlots <= t.capacitySlots));

    if (fittingPreferred.length > 0) {
      fittingPreferred.sort((a, b) => {
        if (a.usedSlots !== b.usedSlots) return a.usedSlots - b.usedSlots;
        return a.tierNumber - b.tierNumber;
      });
      return fittingPreferred[0];
    }

    // 2. Fallback to ANY tier with sufficient capacity (least used first to prevent Tier-2 pileup!)
    const fittingAny = tiers.filter((t) => t.usedSlots + requiredSlots <= t.capacitySlots);
    if (fittingAny.length > 0) {
      fittingAny.sort((a, b) => {
        if (a.usedSlots !== b.usedSlots) return a.usedSlots - b.usedSlots;
        return a.tierNumber - b.tierNumber;
      });
      return fittingAny[0];
    }

    return null;
  };

  const distributionTierNumbers =
    tierCount === 1
      ? [1]
      : Array.from({ length: tierCount - 1 }, (_, i) => i + 2);

  for (const dev of ordered) {
    const dims = resolveComponentDimensions(dev.item, options?.componentDimensionsByPartNumber);
    if (dims.source === 'none') missingDimensionCount++;
    const itemConstraints = constraintsFor(dev.item, dims);
    if (dims.widthMm !== null) anyWidthStated = true;

    const requiredSlots = computeRequiredSlots(dev.item, dev.role, dims, arrangementStyle);
    const sldMatch = matchItemToConfirmedSldDevice(dev.item, confirmedSldDevices);
    const placementStatus = placementStatusFor(Boolean(sldMatch), dims);

    // A device deeper than the configured enclosure depth cannot be placed in it, whatever the slot count.
    if (dims.depthMm !== null && enclosureDepthMm !== null && dims.depthMm > enclosureDepthMm) {
      unresolvedConstraints.push(...itemConstraints);
      unallocatedDevices.push({
        device: { ...dev, tierIndex: 0 }, status: 'unallocated', cause: 'depth', requiredSlots, dimensions: dims,
        reason: `Device is ${dims.depthMm} mm deep (${dims.provenance === 'manufacturer-etim' ? 'manufacturer data' : 'stated'}); the configured enclosure depth is ${enclosureDepthMm} mm.`,
      });
      continue;
    }
    if (dims.depthMm !== null && enclosureDepthMm === null) anyDepthUnchecked = true;
    if (dims.depthMm !== null && enclosureDepthMm !== null) anyDepthChecked = true;
    const rowHeightMm = dims.heightMm !== null ? dims.heightMm * Math.max(1, Math.ceil((Math.max(1, Math.ceil(Number(dev.item.quantity) || 1))) / 2)) : null;

    let preferred: number[];
    let reason: string;
    if (dev.role === 'incomer') {
      preferred = [1];
      reason = 'Allocated to Incomer tier';
    } else if (dev.role === 'ats') {
      preferred = tierCount >= 2 ? [2, ...distributionTierNumbers] : [1];
      reason = 'Allocated to Transfer Switch zone';
    } else if (dev.role === 'metering' || dev.role === 'spd') {
      preferred = tierCount >= 3 ? [2, 1, ...distributionTierNumbers] : tierCount === 2 ? [2, 1] : [1];
      reason = 'Allocated to Metering / Protection zone';
    } else {
      preferred = distributionTierNumbers;
      reason = 'Balanced across distribution tiers by available capacity';
    }

    const chosenTier = pickBestTier(preferred, requiredSlots);
    if (!chosenTier) {
      unresolvedConstraints.push(...itemConstraints);
      unallocatedDevices.push({
        device: { ...dev, tierIndex: 0 },
        status: 'unallocated',
        cause: 'capacity',
        requiredSlots,
        dimensions: dims,
        reason: `Requires ${requiredSlots} indicative slot${requiredSlots === 1 ? '' : 's'} (Qty ${Number(dev.item.quantity) || 1}); exceeds configured ${tierCount}-tier capacity (${capacityPerTier} slots/tier).`,
      });
      continue;
    }

    const associated = associatedByParentId.get(dev.item.id) || [];
    const slotIndex = chosenTier.slots.length;
    const prevSlot = chosenTier.slots[slotIndex - 1];
    const yOffsetPx = prevSlot ? prevSlot.yOffsetPx + prevSlot.heightPx + SLOT_GAP_PX : 0;
    const heightPx = SLOT_BASE_HEIGHT_PX;

    const placedDev: VisualBoardDevice = {
      ...dev,
      tierIndex: chosenTier.tierNumber,
    };

    chosenTier.usedSlots += requiredSlots;
    if (rowHeightMm !== null) chosenTier.usedHeightMm = (chosenTier.usedHeightMm ?? 0) + rowHeightMm;
    else chosenTier.occupancyComplete = false;
    unresolvedConstraints.push(...itemConstraints);
    chosenTier.devices.push(placedDev);
    chosenTier.slots.push({
      slotId: `${chosenTier.tierNumber}-${slotIndex}-${dev.item.id}`,
      device: placedDev,
      tierNumber: chosenTier.tierNumber,
      slotIndex,
      slotsConsumed: requiredSlots,
      yOffsetPx,
      heightPx,
      status: placementStatus,
      dimensions: dims,
      unresolved: itemConstraints,
      associatedCount: associated.length,
      associatedLabels: associated.map((a) => a.partNumber || a.name),
      placementReason: reason,
    });
  }

  if (ordered.length > 0) {
    unresolvedConstraints.push({ code: 'CLEARANCES_NOT_STATED', message: 'No source states installation clearances (arc, heat or access). None were applied and none are implied.' });
  }
  if (anyWidthStated) {
    unresolvedConstraints.push({ code: 'COLUMN_WIDTH_NOT_STATED', message: 'Usable column width is not stated, so device widths were not checked against it.' });
  }
  if (tiers.some((tier) => tier.usedHeightMm !== null)) {
    unresolvedConstraints.push({ code: 'USABLE_HEIGHT_NOT_STATED', message: 'Usable tier height is not stated, so stated device heights were not checked against it. Capacity is by indicative slots.' });
  }
  if (anyDepthChecked) {
    unresolvedConstraints.push({ code: 'USABLE_DEPTH_NOT_STATED', message: 'Device depths were compared with the overall configured depth only. Usable depth after mounting plate, door and clearances is not stated.' });
  }
  if (anyDepthUnchecked) {
    unresolvedConstraints.push({ code: 'DEPTH_NOT_CHECKED', message: 'Enclosure depth is not configured, so device depths were not checked.' });
  }

  const warnings: string[] = [];
  if (unallocatedDevices.length > 0) {
    warnings.push(
      `${unallocatedDevices.length} component line item${unallocatedDevices.length === 1 ? '' : 's'} could not fit in the configured ${tierCount} tier${tierCount === 1 ? '' : 's'} and require review or additional tiers.`
    );
  }
  if (missingDimensionCount > 0) {
    warnings.push(
      `${missingDimensionCount} component${missingDimensionCount === 1 ? '' : 's'} lack catalogue dimension metadata; indicative slot sizing used without assuming manufacturer clearances.`
    );
  }
  if (orphanAccessories.length > 0) {
    warnings.push(
      `${orphanAccessories.length} unlinked accessory item${orphanAccessories.length === 1 ? '' : 's'} kept out of standalone tier slots.`
    );
  }

  return {
    arrangementStyle,
    tierCount,
    tiers,
    unallocatedDevices,
    unresolvedConstraints,
    warnings,
  };
}

export function buildElectricalTopologyModel(params: {
  devices: VisualBoardDevice[];
  options?: DrawingPlacementOptions;
}): ElectricalTopologyModel {
  const { devices, options } = params;
  const confirmedSldDevices = options?.confirmedSld?.devices || [];

  const busbar = devices.find((d) => d.role === 'busbar') || null;
  const incomer = devices.find((d) => d.role === 'incomer') || null;

  const sldIncomerMatch = incomer
    ? matchItemToConfirmedSldDevice(incomer.item, confirmedSldDevices)
    : null;
  const incomerStatus: 'confirmed' | 'indicative' | 'missing' = !incomer
    ? 'missing'
    : sldIncomerMatch
    ? 'confirmed'
    : 'indicative';

  const connections: TopologyConnection[] = [];
  const unconnectedDevices: VisualBoardDevice[] = [];
  const warnings: string[] = [];

  const hasBusbarOrIncomer = Boolean(busbar || incomer);
  const candidateBranches = devices.filter(
    (d) =>
      d.role !== 'enclosure' &&
      d.role !== 'busbar' &&
      d.role !== 'incomer' &&
      !isAssociatedChildItem(d.item as ItemWithParent, d.role)
  );

  let confirmedCount = 0;
  let indicativeCount = 0;

  for (const dev of candidateBranches) {
    const sldMatch = matchItemToConfirmedSldDevice(dev.item, confirmedSldDevices);
    if (sldMatch) {
      confirmedCount++;
      connections.push({
        fromId: busbar?.item.id || incomer?.item.id || 'BUS',
        toItemId: dev.item.id,
        toLabel: dev.displayLabel,
        role: dev.role,
        status: 'confirmed',
        basis: `Confirmed from SLD (${sldMatch.label}${sldMatch.sourcePage ? `, p.${sldMatch.sourcePage}` : ''})`,
      });
      continue;
    }

    // Do NOT invent electrical connections solely from catalogue category when neither busbar/incomer nor SLD exists
    const hasExplicitElectricalRole =
      dev.role === 'ats' ||
      dev.role === 'spd' ||
      dev.role === 'metering' ||
      (dev.role === 'feeder' && hasBusbarOrIncomer && /\b(mccb|mcb|acb|rcbo|isolator|feeder|breaker)\b/i.test(`${dev.item.subcategory || ''} ${dev.item.description || ''}`));

    if (hasBusbarOrIncomer && hasExplicitElectricalRole) {
      indicativeCount++;
      connections.push({
        fromId: busbar?.item.id || incomer?.item.id || 'BUS',
        toItemId: dev.item.id,
        toLabel: dev.displayLabel,
        role: dev.role,
        status: 'indicative',
        basis: 'Indicative BOM-derived connection (unconfirmed by SLD)',
      });
    } else {
      unconnectedDevices.push(dev);
    }
  }

  if (!incomer) {
    warnings.push('No main incomer device identified; incoming supply topology is incomplete.');
  }
  if (!busbar) {
    warnings.push('No main busbar item selected; busbar distribution topology is incomplete.');
  }
  if (unconnectedDevices.length > 0) {
    warnings.push(
      `${unconnectedDevices.length} device${unconnectedDevices.length === 1 ? '' : 's'} have unconfirmed electrical connections and are not fabricated onto the busbar.`
    );
  }

  const confidence: 'confirmed' | 'indicative' | 'incomplete' =
    confirmedSldDevices.length > 0 && (confirmedCount > 0 || incomerStatus === 'confirmed')
      ? 'confirmed'
      : hasBusbarOrIncomer && (indicativeCount > 0 || Boolean(incomer))
      ? 'indicative'
      : 'incomplete';

  return {
    confidence,
    incomer,
    incomerStatus,
    busbar,
    connections,
    unconnectedDevices,
    warnings,
  };
}

/** Placement basis for one board item: its dimensions and the constraints left unresolved for it. Null when it was not placed. */
export function placementFor(
  model: { placement: PhysicalEnclosureLayout } | null,
  itemId: string
): { dimensions: ResolvedComponentDimensions; unresolved: UnresolvedConstraint[] } | null {
  if (!model) return null;
  const slot = model.placement.tiers.flatMap((tier) => tier.slots).find((entry) => entry.device.item.id === itemId);
  if (slot) return { dimensions: slot.dimensions, unresolved: slot.unresolved };
  const left = model.placement.unallocatedDevices.find((entry) => entry.device.item.id === itemId);
  return left
    ? { dimensions: left.dimensions, unresolved: model.placement.unresolvedConstraints.filter((entry) => entry.itemId === itemId) }
    : null;
}
