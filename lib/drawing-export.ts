/**
 * Pure technical drawing SVG & A4/A3 PDF export engine.
 * Works identically in browser and Node so exports can be verified against
 * actual generated SVG and PDF content in automated tests.
 */
import { jsPDF } from 'jspdf';
import type { Board } from '@/context/QuoteContext';
import type { VisualBoardModel } from '@/lib/visual-board-model';

export type DrawingSheetType = 'elevation' | 'sld';
export type DrawingPaperSize = 'a4' | 'a3';

export interface DrawingTitleBlockMeta {
  quoteNumber: string;
  revisionLabel: string;
  projectRef: string;
  boardName: string;
  boardType: string;
  drawingRef: string;
  sheetLabel: string;
  dateStr: string;
  drawingTitle: string;
}

export function buildDrawingTitleBlockMeta(params: {
  quoteNumber: string;
  revision?: number | null;
  projectRef: string;
  boardName: string;
  boardType?: string | null;
  drawingType: DrawingSheetType;
  dateStr?: string;
}): DrawingTitleBlockMeta {
  const cleanQuote = (params.quoteNumber || 'DRAFT').trim();
  const revNum = typeof params.revision === 'number' && Number.isFinite(params.revision) ? params.revision : 0;
  const revisionLabel = `Rev ${revNum}`;
  const boardSlug = (params.boardName || 'BOARD').replace(/[^A-Za-z0-9]+/g, '-').toUpperCase();
  const typeCode = params.drawingType === 'elevation' ? 'EL' : 'SLD';
  const drawingRef = `${cleanQuote}-${boardSlug}-${typeCode}`;
  const sheetLabel = params.drawingType === 'elevation' ? 'Sheet 1 of 2' : 'Sheet 2 of 2';
  const dateStr =
    params.dateStr ||
    new Date().toLocaleDateString('en-AU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  return {
    quoteNumber: cleanQuote,
    revisionLabel,
    projectRef: params.projectRef?.trim() || 'TBC',
    boardName: params.boardName || 'Switchboard',
    boardType: params.boardType || 'Switchboard',
    drawingRef,
    sheetLabel,
    dateStr,
    drawingTitle:
      params.drawingType === 'elevation'
        ? 'CHADWICK SWITCHBOARDS — ENCLOSURE LAYOUT'
        : 'CHADWICK SWITCHBOARDS — SINGLE-LINE DIAGRAM',
  };
}

const basisTitle = 'DIMENSION BASIS AND UNRESOLVED PLACEMENT CONSTRAINTS';

/**
 * One line per drawn or unallocated device saying where its size comes from, followed by everything the placement could
 * not resolve. Exports carry it so a printed drawing cannot read as more certain than the data behind it. No links.
 */
export function buildDimensionBasisLines(model: VisualBoardModel): string[] {
  const { tiers, unallocatedDevices, unresolvedConstraints } = model.placement;
  const size = (value: number | null) => (value === null ? '–' : String(value));
  const devices = [...tiers.flatMap(tier => tier.slots.map(slot => ({ device: slot.device, dimensions: slot.dimensions }))), ...unallocatedDevices];
  const lines = devices.map(({ device, dimensions }) => {
    const reference = model.refByItemId[device.item.id] ?? 'DEV';
    const stated = `${size(dimensions.widthMm)} × ${size(dimensions.heightMm)} × ${size(dimensions.depthMm)} mm`;
    const basis = dimensions.provenance === 'manufacturer-etim'
      ? `${stated}, manufacturer ETIM 9, mapping ${dimensions.reviewStatus === 'approved' ? 'reviewed by Chadwick' : 'pending Chadwick review'}`
      : dimensions.provenance === 'description-text' ? `${stated}, from the description, indicative (orientation assumed)`
      : dimensions.provenance === 'caller-supplied' ? `${stated}, supplied, source not recorded`
      : 'dimensions not stated, indicative slot sizing';
    const modules = dimensions.mountingModules === null ? '' : `, ${dimensions.mountingModules} module(s) wide`;
    return `${reference} · ${device.partCode.slice(0, 24)} · ${basis}${modules}`;
  });
  const general = unresolvedConstraints.filter(entry => !entry.itemId).map(entry => `Unresolved: ${entry.message}`);
  const unfooted = unresolvedConstraints.filter(entry => entry.code === 'MOUNTING_FOOTPRINT_NOT_STATED').length;
  if (unfooted) general.push(`Unresolved: mounting footprint not stated for ${unfooted} device line(s).`);
  const overflow = unallocatedDevices.map(entry => `Unallocated: ${model.refByItemId[entry.device.item.id] ?? 'DEV'} · ${entry.reason}`);
  const occupancy = tiers.filter(tier => tier.slots.length).map(tier => `Tier ${tier.tierNumber}: ${tier.usedSlots}/${tier.capacitySlots} slots; ${tier.usedHeightMm === null
    ? 'no heights stated'
    : `heights stated by manufacturer or description total ${tier.usedHeightMm} mm${tier.occupancyComplete ? '' : ' (minimum: some heights not stated)'}; usable tier height not stated`}`);
  return [...lines, ...occupancy, ...overflow, ...general];
}

export function selectRecommendedPaperSize(
  model: VisualBoardModel,
  drawingType: DrawingSheetType
): DrawingPaperSize {
  if (drawingType === 'elevation') {
    if (
      model.placement.tiers.length >= 5 ||
      (model.spec.boardWidth !== null && model.spec.boardWidth >= 3600) ||
      model.placement.unallocatedDevices.length >= 4 ||
      buildDimensionBasisLines(model).length > 16
    ) {
      return 'a3';
    }
    return 'a4';
  }
  if (model.topology.connections.length >= 7 || model.topology.unconnectedDevices.length >= 6) {
    return 'a3';
  }
  return 'a4';
}

function esc(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Renders a standalone, crisp vector SVG document for Elevation or SLD,
 * including physical copper bars, verified-only dimensions, consistent
 * component references, legend, unallocated/unresolved panels, and
 * non-overlapping Chadwick engineering title block.
 */
export function renderBoardDrawingSvgString(params: {
  board: Board;
  model: VisualBoardModel;
  drawingType: DrawingSheetType;
  meta: DrawingTitleBlockMeta;
  /** The PDF places this drawing as a raster and lists the basis on its own pages, so it leaves the panel out. */
  includeBasis?: boolean;
}): string {
  const { model, drawingType, meta, includeBasis = true } = params;
  const fontStack = 'Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';

  if (drawingType === 'elevation') {
    const tiers = model.placement.tiers;
    const tW = 192;
    const padX = 60;
    const totalCabinetW = tiers.length * tW;
    const svgW = Math.max(860, totalCabinetW + padX * 2);
    const isCubic = model.placement.arrangementStyle === 'cubic_modular';

    const maxTierSlotBodyH = tiers.reduce((max, t) => {
      const last = t.slots[t.slots.length - 1];
      const needed = last ? last.yOffsetPx + last.heightPx + 24 : 220;
      return Math.max(max, needed);
    }, 240);

    const tierRectY = 112;
    const tierRectH = maxTierSlotBodyH + 30;
    const cabinetH = tierRectY - 44 + tierRectH + 14;
    const plinthY = 44 + cabinetH;
    const unallocStartY = plinthY + (model.requiresShippingSplit ? 44 : 24);
    const unallocItems = model.placement.unallocatedDevices;
    const unallocBoxH =
      unallocItems.length > 0 ? 36 + Math.ceil(unallocItems.length / 3) * 44 : 0;
    const legendY = unallocStartY + (unallocBoxH > 0 ? unallocBoxH + 12 : 0);
    const basisLines = includeBasis ? buildDimensionBasisLines(model) : [];
    const basisY = legendY + 34;
    const basisH = basisLines.length ? 28 + basisLines.length * 12 : 0;
    const titleBlockY = basisY + (basisH ? basisH + 10 : 0);
    const svgH = titleBlockY + 90;

    const widthLabel = model.spec.boardWidth
      ? `${model.spec.boardWidth} mm Configured Width`
      : 'Overall Width: Unknown (TBC)';
    const depthLabel = model.spec.enclosureDepth
      ? `Depth: ${model.spec.enclosureDepth}`
      : 'Depth: Unknown';
    const heightLabel = isCubic ? '2000 mm Modular Height' : 'Height: Unknown (Indicative)';

    const parts: string[] = [];
    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" style="font-family:${fontStack}">`
    );
    parts.push(`<rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#ffffff"/>`);

    // Width dimension line
    parts.push(`<line x1="${padX}" y1="26" x2="${padX + totalCabinetW}" y2="26" stroke="#334155" stroke-width="1"/>`);
    parts.push(`<line x1="${padX}" y1="19" x2="${padX}" y2="33" stroke="#334155" stroke-width="1"/>`);
    parts.push(`<line x1="${padX + totalCabinetW}" y1="19" x2="${padX + totalCabinetW}" y2="33" stroke="#334155" stroke-width="1"/>`);
    parts.push(
      `<text x="${padX + totalCabinetW / 2}" y="20" text-anchor="middle" font-size="11" font-weight="600" fill="#0f172a">${esc(widthLabel)} · ${esc(depthLabel)} · ${esc(isCubic ? 'Cubic Modular' : model.spec.enclosureType)}</text>`
    );

    // Height dimension line
    const midY = 44 + (plinthY - 30) / 2;
    parts.push(`<line x1="26" y1="44" x2="26" y2="${plinthY + 14}" stroke="#334155" stroke-width="1"/>`);
    parts.push(`<line x1="20" y1="44" x2="32" y2="44" stroke="#334155" stroke-width="1"/>`);
    parts.push(`<line x1="20" y1="${plinthY + 14}" x2="32" y2="${plinthY + 14}" stroke="#334155" stroke-width="1"/>`);
    parts.push(
      `<text x="18" y="${midY}" text-anchor="middle" font-size="10" font-weight="600" fill="#475569" transform="rotate(-90 18 ${midY})">${esc(heightLabel)}</text>`
    );

    // Outer Cabinet
    parts.push(
      `<rect x="${padX - 6}" y="44" width="${totalCabinetW + 12}" height="${cabinetH}" rx="4" fill="${isCubic ? '#e2e8f0' : '#f1f5f9'}" stroke="#334155" stroke-width="1.8"/>`
    );

    // Physical 3Ph+N Copper Busbars
    const busRef = model.busbarDevice ? model.refByItemId[model.busbarDevice.item.id] || 'BB1' : 'BB1';
    parts.push(`<rect x="${padX}" y="51" width="${totalCabinetW}" height="54" rx="3" fill="#fff7ed" stroke="#c2410c" stroke-width="1.3"/>`);
    for (let i = 0; i < tiers.length; i++) {
      parts.push(`<rect x="${padX + i * tW + tW / 2 - 4}" y="55" width="8" height="34" rx="1.5" fill="#7c2d12" opacity="0.25"/>`);
    }
    parts.push(`<rect x="${padX + 26}" y="57" width="${totalCabinetW - 38}" height="4.5" rx="1" fill="#dc2626"/>`);
    parts.push(`<rect x="${padX + 26}" y="64" width="${totalCabinetW - 38}" height="4.5" rx="1" fill="#d97706"/>`);
    parts.push(`<rect x="${padX + 26}" y="71" width="${totalCabinetW - 38}" height="4.5" rx="1" fill="#2563eb"/>`);
    parts.push(`<rect x="${padX + 26}" y="78" width="${totalCabinetW - 38}" height="4" rx="1" fill="#0f172a"/>`);
    parts.push(`<text x="${padX + 8}" y="61" font-size="7.5" font-weight="700" fill="#991b1b">L1</text>`);
    parts.push(`<text x="${padX + 8}" y="68" font-size="7.5" font-weight="700" fill="#92400e">L2</text>`);
    parts.push(`<text x="${padX + 8}" y="75" font-size="7.5" font-weight="700" fill="#1e40af">L3</text>`);
    parts.push(`<text x="${padX + 10}" y="82" font-size="7.5" font-weight="700" fill="#0f172a">N</text>`);
    parts.push(
      `<text x="${padX + totalCabinetW / 2}" y="98" text-anchor="middle" font-size="9.5" font-weight="700" fill="#9a3412">${esc(busRef)} · 3Ph+N COPPER BUSBAR — ${esc(model.spec.currentRating || 'Amps TBC')} · ${esc(model.spec.faultRating || 'kA TBC')} · Form ${esc(model.spec.form || 'TBC')}</text>`
    );

    // Tiers & Slots
    for (let ti = 0; ti < tiers.length; ti++) {
      const tier = tiers[ti];
      const x = padX + ti * tW;
      parts.push(`<rect x="${x + 3}" y="${tierRectY}" width="${tW - 6}" height="${tierRectH}" rx="2" fill="#ffffff" stroke="#94a3b8" stroke-width="1.1"/>`);
      parts.push(`<text x="${x + tW / 2}" y="${tierRectY + 15}" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">${isCubic ? `COL ${tier.tierNumber} · CUBIC` : `TIER ${tier.tierNumber}`}</text>`);
      parts.push(`<text x="${x + tW / 2}" y="${tierRectY + 26}" text-anchor="middle" font-size="8.5" fill="#64748b">${tier.usedSlots}/${tier.capacitySlots} slots</text>`);

      if (tier.slots.length === 0) {
        parts.push(`<text x="${x + tW / 2}" y="${tierRectY + tierRectH / 2}" text-anchor="middle" font-size="10" fill="#94a3b8">Spare / Cable Zone</text>`);
      } else {
        for (const slot of tier.slots) {
          const dev = slot.device;
          const y = tierRectY + 34 + slot.yOffsetPx;
          const refCode = model.refByItemId[dev.item.id] || 'DEV';
          const isConf = slot.status === 'confirmed';
          const label = dev.partCode.length > 14 ? `${dev.partCode.slice(0, 13)}…` : dev.partCode;
          parts.push(`<rect x="${x + 10}" y="${y}" width="${tW - 20}" height="${slot.heightPx}" rx="5" fill="#ffffff" stroke="${isConf ? '#059669' : '#64748b'}" stroke-width="1.15"/>`);
          parts.push(`<rect x="${x + 16}" y="${y + 10}" width="24" height="42" rx="2.5" fill="#1e293b"/>`);
          parts.push(`<rect x="${x + 21}" y="${y + 16}" width="14" height="12" rx="1.5" fill="${dev.role === 'incomer' ? '#ef4444' : dev.role === 'metering' ? '#38bdf8' : '#f8fafc'}"/>`);
          parts.push(`<text x="${x + 47}" y="${y + 21}" font-size="9.5" font-weight="700" fill="${isConf ? '#047857' : '#1d4ed8'}">${esc(refCode)} · ${isConf ? 'CONF' : 'IND'}</text>`);
          parts.push(`<text x="${x + 47}" y="${y + 35}" font-size="10.5" font-weight="600" fill="#0f172a">${esc(label)}</text>`);
          parts.push(`<text x="${x + 47}" y="${y + 49}" font-size="9" fill="#475569">Qty ${Number(dev.item.quantity)}${slot.associatedCount > 0 ? ` · +${slot.associatedCount} acc` : ` · ${esc(dev.role)}`}</text>`);
        }
      }
    }

    // Plinth
    parts.push(`<rect x="${padX - 6}" y="${plinthY}" width="${totalCabinetW + 12}" height="14" rx="2" fill="#334155"/>`);

    // Unallocated Components Panel
    if (unallocItems.length > 0) {
      parts.push(`<rect x="20" y="${unallocStartY}" width="${svgW - 40}" height="${unallocBoxH}" rx="5" fill="#fffbeb" stroke="#d97706" stroke-width="1.2"/>`);
      parts.push(`<text x="32" y="${unallocStartY + 18}" font-size="10" font-weight="700" fill="#92400e">UNALLOCATED COMPONENTS (${unallocItems.length}) — ${unallocItems.some(u => u.cause === 'depth') ? 'SEE REASONS IN THE BASIS PANEL' : `EXCEEDS CONFIGURED ${tiers.length}-TIER CAPACITY`}</text>`);
      const cardW = (svgW - 84) / 3;
      unallocItems.forEach((u, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx = 32 + col * (cardW + 10);
        const cy = unallocStartY + 26 + row * 42;
        const ref = model.refByItemId[u.device.item.id] || '';
        parts.push(`<rect x="${cx}" y="${cy}" width="${cardW}" height="34" rx="4" fill="#ffffff" stroke="#f59e0b" stroke-width="1"/>`);
        parts.push(`<text x="${cx + 8}" y="${cy + 14}" font-size="9.5" font-weight="700" fill="#0f172a">${esc(ref ? `${ref} · ` : '')}${esc(u.device.partCode.slice(0, 18))} (Qty ${Number(u.device.item.quantity)})</text>`);
        parts.push(`<text x="${cx + 8}" y="${cy + 27}" font-size="8.5" fill="#92400e">${u.cause === 'depth' ? 'Deeper than the configured enclosure' : `Needs ${u.requiredSlots} indicative slots`}</text>`);
      });
    }

    // Legend Strip
    parts.push(`<rect x="20" y="${legendY}" width="${svgW - 40}" height="24" rx="3" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>`);
    parts.push(`<text x="32" y="${legendY + 15}" font-size="9" font-weight="600" fill="#475569">LEGEND:  CONF = SLD confirmed + manufacturer-stated size  ·  IND = Indicative BOM Placement  ·  L1/L2/L3/N = 3Ph+N Copper Busbars  ·  +acc = Associated Accessories</text>`);

    if (basisLines.length) {
      parts.push(`<rect x="20" y="${basisY}" width="${svgW - 40}" height="${basisH}" rx="4" fill="#ffffff" stroke="#94a3b8" stroke-width="1"/>`);
      parts.push(`<text x="32" y="${basisY + 16}" font-size="10" font-weight="700" fill="#334155">${basisTitle}</text>`);
      basisLines.forEach((line, index) => {
        parts.push(`<text x="32" y="${basisY + 30 + index * 12}" font-size="9" fill="#334155">${esc(line)}</text>`);
      });
    }

    // Professional Chadwick Title Block
    parts.push(renderSvgTitleBlock(svgW, titleBlockY, meta, model.spec.summaryChips.join(' · ') || 'Spec TBC'));
    parts.push(`</svg>`);
    return parts.join('\n');
  }

  // SLD SVG
  const connections = model.topology.connections;
  const unconnected = model.topology.unconnectedDevices;
  const svgW = Math.max(860, Math.max(1, connections.length) * 144 + 120);
  const unconnStartY = 336;
  const unconnBoxH = unconnected.length > 0 ? 34 + Math.ceil(unconnected.length / 4) * 34 : 0;
  const legendY = unconnBoxH > 0 ? unconnStartY + unconnBoxH + 12 : 340;
  const titleBlockY = legendY + 34;
  const svgH = titleBlockY + 90;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" style="font-family:${fontStack}">`
  );
  parts.push(`<rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#ffffff"/>`);
  parts.push(
    `<text x="${svgW / 2}" y="22" text-anchor="middle" font-size="11" font-weight="700" fill="#334155">415V 3Ph+N INCOMING SUPPLY (${esc(model.spec.faultRating || 'Fault TBC')}) · TOPOLOGY: ${esc(model.topology.confidence.toUpperCase())}</text>`
  );
  parts.push(`<line x1="${svgW / 2}" y1="28" x2="${svgW / 2}" y2="54" stroke="#0f172a" stroke-width="2"${model.topology.incomerStatus === 'confirmed' ? '' : ' stroke-dasharray="4 3"'}/>`);

  // Main Incomer
  const incRef = model.incomerDevice ? model.refByItemId[model.incomerDevice.item.id] || 'Q0' : 'Q0';
  parts.push(`<rect x="${svgW / 2 - 125}" y="54" width="250" height="58" rx="6" fill="#ffffff" stroke="${model.topology.incomerStatus === 'confirmed' ? '#059669' : '#475569'}" stroke-width="1.5"/>`);
  parts.push(`<line x1="${svgW / 2 - 96}" y1="62" x2="${svgW / 2 - 96}" y2="74" stroke="#0f172a" stroke-width="1.8"/>`);
  parts.push(`<line x1="${svgW / 2 - 101}" y1="69" x2="${svgW / 2 - 91}" y2="79" stroke="#0f172a" stroke-width="1.6"/>`);
  parts.push(`<line x1="${svgW / 2 - 91}" y1="69" x2="${svgW / 2 - 101}" y2="79" stroke="#0f172a" stroke-width="1.6"/>`);
  parts.push(`<line x1="${svgW / 2 - 96}" y1="74" x2="${svgW / 2 - 84}" y2="94" stroke="#0f172a" stroke-width="1.8"/>`);
  parts.push(`<line x1="${svgW / 2 - 96}" y1="94" x2="${svgW / 2 - 96}" y2="106" stroke="#0f172a" stroke-width="1.8"/>`);
  parts.push(`<text x="${svgW / 2 - 70}" y="76" font-size="10.5" font-weight="700" fill="#1d4ed8">${esc(incRef)} · MAIN INCOMER (${esc(model.topology.incomerStatus.toUpperCase())})</text>`);
  parts.push(`<text x="${svgW / 2 - 70}" y="93" font-size="11" font-weight="600" fill="#0f172a">${esc(model.incomerDevice ? `${model.incomerDevice.partCode.slice(0, 18)} (×${Number(model.incomerDevice.item.quantity)})` : 'Not identified')}</text>`);

  parts.push(`<line x1="${svgW / 2}" y1="112" x2="${svgW / 2}" y2="146" stroke="#0f172a" stroke-width="2"/>`);
  if (model.spec.ctMetering === 'Yes') {
    parts.push(`<circle cx="${svgW / 2}" cy="129" r="7" fill="none" stroke="#1d4ed8" stroke-width="1.6"/>`);
    parts.push(`<text x="${svgW / 2 + 14}" y="133" font-size="10" font-weight="600" fill="#1d4ed8">CT1 (${esc(model.spec.currentRating || 'CT')})</text>`);
  }

  const busRef = model.busbarDevice ? model.refByItemId[model.busbarDevice.item.id] || 'BB1' : 'BB1';
  parts.push(`<rect x="36" y="146" width="${svgW - 72}" height="24" rx="4" fill="#fff7ed" stroke="#c2410c" stroke-width="2"/>`);
  parts.push(`<text x="${svgW / 2}" y="162" text-anchor="middle" font-size="11" font-weight="700" fill="#9a3412">${esc(busRef)} · MAIN COPPER BUSBAR · ${esc(model.spec.currentRating || 'TBC')} · ${esc(model.spec.faultRating || 'TBC')} · Form ${esc(model.spec.form || 'TBC')}</text>`);

  // Connections
  connections.forEach((conn, idx) => {
    const dev = model.devices.find((d) => d.item.id === conn.toItemId);
    if (!dev) return;
    const cx = connections.length === 1 ? svgW / 2 : 96 + idx * ((svgW - 192) / (connections.length - 1));
    const isConf = conn.status === 'confirmed';
    const refTag = model.refByItemId[dev.item.id] || `Q${idx + 1}`;
    const code = dev.partCode.length > 14 ? `${dev.partCode.slice(0, 13)}…` : dev.partCode;
    parts.push(`<line x1="${cx}" y1="170" x2="${cx}" y2="210" stroke="${isConf ? '#059669' : '#475569'}" stroke-width="1.8"${isConf ? '' : ' stroke-dasharray="4 3"'}/>`);
    parts.push(`<rect x="${cx - 60}" y="210" width="120" height="78" rx="6" fill="#ffffff" stroke="${isConf ? '#059669' : '#64748b'}" stroke-width="1.3"/>`);
    parts.push(`<text x="${cx}" y="229" text-anchor="middle" font-size="9.5" font-weight="700" fill="${isConf ? '#047857' : '#1d4ed8'}">${esc(refTag)} · ${isConf ? 'CONFIRMED' : 'INDICATIVE'}</text>`);
    parts.push(`<text x="${cx}" y="249" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">${esc(code)}</text>`);
    parts.push(`<text x="${cx}" y="268" text-anchor="middle" font-size="10.5" fill="#475569">Qty ${Number(dev.item.quantity)}</text>`);
    parts.push(`<line x1="${cx}" y1="288" x2="${cx}" y2="320" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="3 3"/>`);
  });

  // Unconfirmed Topology Panel
  if (unconnected.length > 0) {
    parts.push(`<rect x="20" y="${unconnStartY}" width="${svgW - 40}" height="${unconnBoxH}" rx="4" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.1" stroke-dasharray="4 3"/>`);
    parts.push(`<text x="32" y="${unconnStartY + 18}" font-size="9.5" font-weight="700" fill="#475569">UNCONFIRMED ELECTRICAL TOPOLOGY (${unconnected.length}) — NOT CONNECTED TO BUSBAR WITHOUT SLD CONFIRMATION</text>`);
    const cardW = (svgW - 94) / 4;
    unconnected.forEach((dev, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const cx = 32 + col * (cardW + 10);
      const cy = unconnStartY + 26 + row * 32;
      const ref = model.refByItemId[dev.item.id] || '';
      parts.push(`<rect x="${cx}" y="${cy}" width="${cardW}" height="26" rx="3" fill="#ffffff" stroke="#cbd5e1" stroke-width="1"/>`);
      parts.push(`<text x="${cx + 8}" y="${cy + 16}" font-size="9.5" font-weight="600" fill="#334155">${esc(ref ? `${ref} · ` : '')}${esc(dev.partCode.slice(0, 16))} (×${Number(dev.item.quantity)})</text>`);
    });
  }

  // Legend
  parts.push(`<rect x="20" y="${legendY}" width="${svgW - 40}" height="24" rx="3" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>`);
  parts.push(`<text x="32" y="${legendY + 15}" font-size="9" font-weight="600" fill="#475569">LEGEND:  Solid Green = Approved SLD Topology  ·  Dashed Grey = Indicative BOM Connection  ·  Dotted Panel = Unresolved Electrical Topology</text>`);

  parts.push(renderSvgTitleBlock(svgW, titleBlockY, meta, model.spec.summaryChips.join(' · ') || 'Spec TBC'));
  parts.push(`</svg>`);
  return parts.join('\n');
}

function renderSvgTitleBlock(
  svgW: number,
  y: number,
  meta: DrawingTitleBlockMeta,
  specLine: string
): string {
  const c1 = Math.round(svgW * 0.36);
  const c2 = Math.round(svgW * 0.68);
  return [
    `<rect x="20" y="${y}" width="${svgW - 40}" height="74" rx="4" fill="#f8fafc" stroke="#334155" stroke-width="1.2"/>`,
    `<line x1="${c1}" y1="${y}" x2="${c1}" y2="${y + 74}" stroke="#cbd5e1" stroke-width="1"/>`,
    `<line x1="${c2}" y1="${y}" x2="${c2}" y2="${y + 74}" stroke="#cbd5e1" stroke-width="1"/>`,
    `<text x="32" y="${y + 19}" font-size="10" font-weight="700" fill="#0f172a">${esc(meta.drawingTitle)}</text>`,
    `<text x="32" y="${y + 38}" font-size="9.5" fill="#475569">Project: ${esc(meta.projectRef)}</text>`,
    `<text x="32" y="${y + 57}" font-size="9.5" fill="#475569">Quote: ${esc(meta.quoteNumber)} (${esc(meta.revisionLabel)}) · ${esc(meta.dateStr)}</text>`,
    `<text x="${c1 + 12}" y="${y + 19}" font-size="10" font-weight="700" fill="#0f172a">${esc(meta.boardName)} (${esc(meta.boardType)})</text>`,
    `<text x="${c1 + 12}" y="${y + 38}" font-size="9.5" fill="#475569">${esc(specLine)}</text>`,
    `<text x="${c1 + 12}" y="${y + 57}" font-size="9" fill="#64748b">Dwg Ref: ${esc(meta.drawingRef)} · ${esc(meta.sheetLabel)}</text>`,
    `<text x="${c2 + 12}" y="${y + 20}" font-size="9.5" font-weight="700" fill="#b45309">Estimate drawing. Not for fabrication.</text>`,
    `<text x="${c2 + 12}" y="${y + 39}" font-size="9" fill="#475569">Not engineering approved or certified.</text>`,
    `<text x="${c2 + 12}" y="${y + 57}" font-size="9" fill="#475569">Refs consistent across Elevation, SLD &amp; BOM.</text>`,
  ].join('\n');
}

/**
 * Generates an A4 or A3 landscape technical PDF with vector engineering frame,
 * Chadwick title block, warning banner, and either an embedded high-DPI drawing
 * raster (in browser) or crisp vector summary block (in headless/Node tests).
 */
export function generateTechnicalDrawingPdfBytes(params: {
  board: Board;
  model: VisualBoardModel;
  drawingType: DrawingSheetType;
  meta: DrawingTitleBlockMeta;
  paperSize: DrawingPaperSize;
  imageDataUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
}): Uint8Array {
  const { model, drawingType, meta, paperSize, imageDataUrl, imageWidth, imageHeight } = params;
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: paperSize,
    compress: false,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  // Vector engineering border
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.45);
  doc.rect(8, 8, pageW - 16, pageH - 16);

  // Prominent indicative banner
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(217, 119, 6);
  doc.rect(12, 11, pageW - 24, 9, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(146, 64, 14);
  doc.text(
    'Estimate drawing. Not for fabrication. — Indicative Q2C layout only; not engineering approved.',
    pageW / 2,
    16.8,
    { align: 'center' }
  );

  // Drawing content area (strictly bounded above title block -> zero overlap)
  const contentTop = 23;
  const titleBlockH = 22;
  const titleBlockY = pageH - 11 - titleBlockH;
  const contentMaxH = titleBlockY - contentTop - 4;
  const contentMaxW = pageW - 28;

  if (imageDataUrl && imageWidth && imageHeight) {
    const ratio = Math.min(contentMaxW / imageWidth, contentMaxH / imageHeight);
    const drawW = imageWidth * ratio;
    const drawH = imageHeight * ratio;
    doc.addImage(
      imageDataUrl,
      'PNG',
      (pageW - drawW) / 2,
      contentTop + (contentMaxH - drawH) / 2,
      drawW,
      drawH
    );
  } else {
    // Pure vector summary fallback (used in headless/Node verification)
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(
      `${meta.boardName} — ${drawingType === 'elevation' ? 'Enclosure Layout' : 'Single-Line Diagram'} (${paperSize.toUpperCase()})`,
      16,
      contentTop + 8
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(
      `Tiers: ${model.placement.tiers.length} · Unallocated: ${model.placement.unallocatedDevices.length} · Topology: ${model.topology.confidence} · Unresolved: ${model.topology.unconnectedDevices.length}`,
      16,
      contentTop + 15
    );
  }

  // Professional Chadwick Engineering Title Block
  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.35);
  doc.rect(12, titleBlockY, pageW - 24, titleBlockH);
  const col1X = 12 + (pageW - 24) * 0.36;
  const col2X = 12 + (pageW - 24) * 0.70;
  doc.line(col1X, titleBlockY, col1X, titleBlockY + titleBlockH);
  doc.line(col2X, titleBlockY, col2X, titleBlockY + titleBlockH);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(meta.drawingTitle, 15, titleBlockY + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`Project: ${meta.projectRef}`, 15, titleBlockY + 12);
  doc.text(`Quote: ${meta.quoteNumber} (${meta.revisionLabel}) · Date: ${meta.dateStr}`, 15, titleBlockY + 18);

  doc.setFont('helvetica', 'bold');
  doc.text(`Board: ${meta.boardName} (${meta.boardType})`, col1X + 4, titleBlockY + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Spec: ${model.spec.enclosureType} · ${model.spec.currentRating || 'Amps TBC'} · ${model.spec.faultRating || 'kA TBC'} · Form ${model.spec.form || 'TBC'}`,
    col1X + 4,
    titleBlockY + 12
  );
  doc.text(
    `Ref: ${meta.drawingRef} · ${meta.sheetLabel} · ${paperSize.toUpperCase()}`,
    col1X + 4,
    titleBlockY + 18
  );

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(180, 83, 9);
  doc.text('Estimate drawing. Not for fabrication.', col2X + 4, titleBlockY + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Unallocated: ${model.placement.unallocatedDevices.length} · Unresolved topology: ${model.topology.unconnectedDevices.length}`,
    col2X + 4,
    titleBlockY + 12.5
  );
  doc.text('Refs match Elevation, SLD & BOM.', col2X + 4, titleBlockY + 18);

  if (drawingType === 'elevation') appendDimensionBasisPages(doc, model, meta);

  const ab = doc.output('arraybuffer');
  return new Uint8Array(ab);
}

/** Vector pages listing dimension provenance and unresolved constraints, legible even when the drawing is a raster. */
function appendDimensionBasisPages(doc: jsPDF, model: VisualBoardModel, meta: DrawingTitleBlockMeta) {
  const lines = buildDimensionBasisLines(model);
  if (!lines.length) return;
  let y = 0;
  const startPage = () => {
    doc.addPage();
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(basisTitle, 14, 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`${meta.boardName} · ${meta.drawingRef} · ${meta.revisionLabel} · Estimate drawing. Not for fabrication.`, 14, 22);
    y = 30;
  };
  startPage();
  const width = doc.internal.pageSize.getWidth() - 28;
  for (const line of lines) {
    // The built-in PDF fonts have no en dash or multiplication sign in every viewer.
    const wrapped = doc.splitTextToSize(line.replace(/×/g, 'x').replace(/–/g, '-'), width) as string[];
    if (y + wrapped.length * 4 > doc.internal.pageSize.getHeight() - 12) startPage();
    doc.text(wrapped, 14, y);
    y += wrapped.length * 4 + 1;
  }
}
