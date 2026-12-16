'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Download,
  FileText,
  Layers,
  GitBranch,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Scan,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowLeft,
  List,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import type { Board } from '@/context/QuoteContext';
import type { VisualBoardModel, VisualBoardDevice } from '@/lib/visual-board-model';
import {
  buildDimensionBasisLines,
  buildDrawingTitleBlockMeta,
  generateTechnicalDrawingPdfBytes,
  renderBoardDrawingSvgString,
  selectRecommendedPaperSize,
  type DrawingPaperSize,
} from '@/lib/drawing-export';
import {
  ZOOM_BUTTON_STEP,
  applyDrawingKeyboardShortcut,
  computeCenteredViewportAtZoom,
  computeFitToScreenViewport,
  panViewport,
  zoomAroundPoint,
  type DrawingViewportState,
} from '@/lib/drawing-viewport';

interface BoardDrawingsViewProps {
  board: Board;
  model: VisualBoardModel;
  quoteNumber: string;
  revision?: number;
  projectRef: string;
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
  compact?: boolean;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onBackToEstimating?: () => void;
  onOpenBom?: () => void;
}

export default function BoardDrawingsView({
  board,
  model,
  quoteNumber,
  revision = 0,
  projectRef,
  selectedItemId,
  onSelectItem,
  compact = false,
  sidebarCollapsed,
  onToggleSidebar,
  onBackToEstimating,
  onOpenBom,
}: BoardDrawingsViewProps) {
  const [drawingType, setDrawingType] = useState<'elevation' | 'sld'>('elevation');
  const [paperSize, setPaperSize] = useState<DrawingPaperSize>(() =>
    selectRecommendedPaperSize(model, 'elevation')
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewport, setViewport] = useState<DrawingViewportState>({ zoom: 1, panX: 0, panY: 0 });
  const [isPanning, setIsPanning] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
  });
  const suppressNextClickRef = useRef(false);

  // Intrinsic SVG dimensions (dynamic height to prevent any visual overlap or silent truncation)
  const contentSize = useMemo(() => {
    if (drawingType === 'elevation') {
      const tiers = model.placement.tiers;
      const tW = 192;
      const padX = 60;
      const maxSlotsHeight = tiers.reduce((max, t) => {
        const last = t.slots[t.slots.length - 1];
        const needed = last ? last.yOffsetPx + last.heightPx + 24 : 220;
        return Math.max(max, needed);
      }, 240);
      const unallocExtra =
        model.placement.unallocatedDevices.length > 0
          ? 54 + Math.ceil(model.placement.unallocatedDevices.length / 3) * 44
          : 0;
      return {
        width: Math.max(820, tiers.length * tW + padX * 2),
        height: 296 + maxSlotsHeight + unallocExtra,
      };
    }
    const connCount = Math.max(1, model.topology.connections.length);
    const unconnExtra =
      model.topology.unconnectedDevices.length > 0
        ? 64 + Math.ceil(model.topology.unconnectedDevices.length / 4) * 34
        : 0;
    return {
      width: Math.max(780, connCount * 144 + 120),
      height: 440 + unconnExtra,
    };
  }, [drawingType, model.placement.tiers, model.placement.unallocatedDevices.length, model.topology.connections.length, model.topology.unconnectedDevices.length]);

  const getContainerSize = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return { width: 960, height: compact ? 440 : 620 };
    return {
      width: el.clientWidth || 960,
      height: el.clientHeight || (compact ? 440 : 620),
    };
  }, [compact]);

  const fitToScreen = useCallback(() => {
    const { width, height } = getContainerSize();
    setViewport(
      computeFitToScreenViewport({
        containerWidth: width,
        containerHeight: height,
        contentWidth: contentSize.width,
        contentHeight: contentSize.height,
        padding: compact ? 20 : 32,
      })
    );
  }, [getContainerSize, contentSize.width, contentSize.height, compact]);

  const resetZoom = useCallback(() => {
    const { width, height } = getContainerSize();
    setViewport(
      computeCenteredViewportAtZoom({
        containerWidth: width,
        containerHeight: height,
        contentWidth: contentSize.width,
        contentHeight: contentSize.height,
        zoom: 1,
      })
    );
  }, [getContainerSize, contentSize.width, contentSize.height]);

  const stepZoom = useCallback(
    (delta: number) => {
      const { width, height } = getContainerSize();
      setViewport((prev) => zoomAroundPoint(prev, prev.zoom + delta, width / 2, height / 2));
    },
    [getContainerSize]
  );

  // Fit cleanly when drawing type, board, fullscreen, or sidebar width changes
  // (NEVER resets viewport when selectedItemId changes during component inspection!)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      fitToScreen();
    });
    return () => cancelAnimationFrame(id);
  }, [drawingType, board.id, isFullscreen, sidebarCollapsed, fitToScreen]);

  // Global keyboard shortcuts when fullscreen or canvas is focused
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const canvasFocused =
        canvasRef.current &&
        (document.activeElement === canvasRef.current ||
          canvasRef.current.contains(document.activeElement));
      if (!isFullscreen && !canvasFocused) return;

      const { width, height } = getContainerSize();
      const res = applyDrawingKeyboardShortcut(viewport, e.key, {
        containerWidth: width,
        containerHeight: height,
        contentWidth: contentSize.width,
        contentHeight: contentSize.height,
        isFullscreen,
      });
      if (!res.handled) return;
      e.preventDefault();
      if (res.action === 'exit_fullscreen') {
        setIsFullscreen(false);
      } else {
        setViewport(res.viewport);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, viewport, getContainerSize, contentSize.width, contentSize.height]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const anchorX = e.clientX - rect.left;
    const anchorY = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setViewport((prev) => zoomAroundPoint(prev, prev.zoom * factor, anchorX, anchorY));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    canvasRef.current?.focus();
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    const totalDist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (!drag.moved && totalDist > 4) {
      drag.moved = true;
      setIsPanning(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on synthetic pointer events
      }
    }
    if (drag.moved) {
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      setViewport((prev) => panViewport(prev, dx, dy));
    }
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    if (drag.moved) {
      suppressNextClickRef.current = true;
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 0);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    drag.active = false;
    drag.moved = false;
    setIsPanning(false);
  };

  const handleSelectDevice = (itemId: string) => {
    if (suppressNextClickRef.current) return;
    onSelectItem(itemId);
  };

  const titleBlockMeta = useMemo(
    () =>
      buildDrawingTitleBlockMeta({
        quoteNumber,
        revision,
        projectRef,
        boardName: board.name,
        boardType: board.type,
        drawingType,
      }),
    [quoteNumber, revision, projectRef, board.name, board.type, drawingType]
  );

  // Auto-recommend A4 vs A3 when switching board or drawing type
  useEffect(() => {
    setPaperSize(selectRecommendedPaperSize(model, drawingType));
  }, [board.id, drawingType, model.placement.tiers.length, model.topology.connections.length]);

  const basisLines = useMemo(() => buildDimensionBasisLines(model), [model]);

  const handleDownloadSvg = () => {
    const svgString = renderBoardDrawingSvgString({
      board,
      model,
      drawingType,
      meta: titleBlockMeta,
    });
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${titleBlockMeta.drawingRef}-${titleBlockMeta.revisionLabel.replace(/\s+/g, '')}-ESTIMATE.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = async () => {
    const svgString = renderBoardDrawingSvgString({
      board,
      model,
      drawingType,
      meta: titleBlockMeta,
      includeBasis: false,
    });
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('SVG load failed'));
        img.src = url;
      });
      const scale = paperSize === 'a3' ? 3 : 2.5;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      let pngData: string | undefined;
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        pngData = canvas.toDataURL('image/png');
      }

      const pdfBytes = generateTechnicalDrawingPdfBytes({
        board,
        model,
        drawingType,
        meta: titleBlockMeta,
        paperSize,
        imageDataUrl: pngData,
        imageWidth: img.width,
        imageHeight: img.height,
      });
      const pdfBlob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
      const pdfUrl = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = pdfUrl;
      a.download = `${titleBlockMeta.drawingRef}-${titleBlockMeta.revisionLabel.replace(/\s+/g, '')}-${paperSize.toUpperCase()}-ESTIMATE.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(pdfUrl);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const renderElevation = () => {
    const tiers = model.placement.tiers;
    const tW = 192;
    const padX = 60;
    const svgW = contentSize.width;
    const svgH = contentSize.height;
    const totalCabinetW = tiers.length * tW;
    const splitX = padX + Math.floor(tiers.length / 2) * tW;
    const isCubic = model.placement.arrangementStyle === 'cubic_modular';

    const maxTierSlotBodyH = tiers.reduce((max, t) => {
      const last = t.slots[t.slots.length - 1];
      const needed = last ? last.yOffsetPx + last.heightPx + 24 : 220;
      return Math.max(max, needed);
    }, 240);
    const tierRectY = 111;
    const tierRectH = maxTierSlotBodyH + 30;
    const cabinetH = tierRectY - 44 + tierRectH + 14;
    const plinthY = 44 + cabinetH;
    const unallocStartY = plinthY + (model.requiresShippingSplit ? 44 : 24);
    const unallocItems = model.placement.unallocatedDevices;
    const unallocBoxH =
      unallocItems.length > 0 ? 36 + Math.ceil(unallocItems.length / 3) * 44 : 0;
    const titleBlockY = unallocStartY + (unallocBoxH > 0 ? unallocBoxH + 16 : 0);

    let refCounter = 1;

    return (
      <svg
        ref={svgRef}
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        xmlns="http://www.w3.org/2000/svg"
        shapeRendering="geometricPrecision"
        textRendering="geometricPrecision"
        style={{
          width: `${Math.round(svgW * viewport.zoom)}px`,
          height: `${Math.round(svgH * viewport.zoom)}px`,
        }}
        className="block select-none bg-white shadow-sm rounded-lg border border-slate-200/80"
      >
        <rect x="0" y="0" width={svgW} height={svgH} fill="#ffffff" />

        {/* Overall Width Dimension Line */}
        <line x1={padX} y1="26" x2={padX + totalCabinetW} y2="26" stroke="#334155" strokeWidth="1" />
        <line x1={padX} y1="19" x2={padX} y2="33" stroke="#334155" strokeWidth="1" />
        <line x1={padX + totalCabinetW} y1="19" x2={padX + totalCabinetW} y2="33" stroke="#334155" strokeWidth="1" />
        <text x={padX + totalCabinetW / 2} y="20" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0f172a">
          {model.spec.boardWidth ? `${model.spec.boardWidth} mm Configured Width` : 'Overall Width: Unknown (TBC)'} · {model.spec.enclosureDepth ? `Depth: ${model.spec.enclosureDepth}` : 'Depth: Unknown'} · {isCubic ? 'Cubic Modular' : model.spec.enclosureType}
        </text>

        {/* Height Dimension Line (Left) */}
        <line x1="26" y1="44" x2="26" y2={plinthY + 14} stroke="#334155" strokeWidth="1" />
        <line x1="20" y1="44" x2="32" y2="44" stroke="#334155" strokeWidth="1" />
        <line x1="20" y1={plinthY + 14} x2="32" y2={plinthY + 14} stroke="#334155" strokeWidth="1" />
        <text
          x="18"
          y={44 + (plinthY - 30) / 2}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="600"
          fill="#475569"
          transform={`rotate(-90 18 ${44 + (plinthY - 30) / 2})`}
        >
          {isCubic ? '2000 mm Modular Height' : 'Height: Unknown (Indicative)'}
        </text>

        {/* Outer Cabinet Shell */}
        <rect
          x={padX - 6}
          y="44"
          width={totalCabinetW + 12}
          height={cabinetH}
          rx="4"
          fill={isCubic ? '#e2e8f0' : '#f1f5f9'}
          stroke="#334155"
          strokeWidth="1.8"
        />

        {/* Physical 3Ph+N Copper Busbar Assembly with Support Cleats */}
        <g
          className="cursor-pointer"
          onClick={() => model.busbarDevice && handleSelectDevice(model.busbarDevice.item.id)}
        >
          <rect
            x={padX}
            y="51"
            width={totalCabinetW}
            height="54"
            rx="3"
            fill="#fff7ed"
            stroke={model.busbarDevice && selectedItemId === model.busbarDevice.item.id ? '#2b95ff' : '#c2410c'}
            strokeWidth={model.busbarDevice && selectedItemId === model.busbarDevice.item.id ? '2.2' : '1.3'}
          />
          {tiers.map((t, idx) => (
            <rect
              key={`cleat-${t.tierNumber}`}
              x={padX + idx * tW + tW / 2 - 4}
              y="55"
              width="8"
              height="34"
              rx="1.5"
              fill="#7c2d12"
              opacity="0.25"
            />
          ))}
          <rect x={padX + 26} y="57" width={totalCabinetW - 38} height="4.5" rx="1" fill="#dc2626" />
          <rect x={padX + 26} y="64" width={totalCabinetW - 38} height="4.5" rx="1" fill="#d97706" />
          <rect x={padX + 26} y="71" width={totalCabinetW - 38} height="4.5" rx="1" fill="#2563eb" />
          <rect x={padX + 26} y="78" width={totalCabinetW - 38} height="4" rx="1" fill="#0f172a" />
          <text x={padX + 8} y="61" fontSize="7.5" fontWeight="700" fill="#991b1b">L1</text>
          <text x={padX + 8} y="68" fontSize="7.5" fontWeight="700" fill="#92400e">L2</text>
          <text x={padX + 8} y="75" fontSize="7.5" fontWeight="700" fill="#1e40af">L3</text>
          <text x={padX + 10} y="82" fontSize="7.5" fontWeight="700" fill="#0f172a">N</text>
          <text x={padX + totalCabinetW / 2} y="98" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#9a3412">
            3Ph+N COPPER BUSBAR — {model.spec.currentRating || 'TBC'} · {model.spec.faultRating || 'TBC'} · Form {model.spec.form || 'TBC'}
          </text>
        </g>

        {/* Physical Tiers / Modular Columns (Zero Silent Truncation, Zero Overlap) */}
        {tiers.map((tier, ti) => {
          const x = padX + ti * tW;
          return (
            <g key={tier.tierNumber}>
              <rect
                x={x + 3}
                y={tierRectY}
                width={tW - 6}
                height={tierRectH}
                rx="2"
                fill="#ffffff"
                stroke={isCubic ? '#64748b' : '#94a3b8'}
                strokeWidth="1.1"
              />
              <text x={x + tW / 2} y={tierRectY + 15} textAnchor="middle" fontSize="10" fontWeight="700" fill="#334155">
                {isCubic ? `COL ${tier.tierNumber} · CUBIC` : `TIER ${tier.tierNumber}`}
              </text>
              <text x={x + tW / 2} y={tierRectY + 26} textAnchor="middle" fontSize="8.5" fill="#64748b">
                {tier.usedSlots}/{tier.capacitySlots} slots
              </text>

              {tier.slots.length === 0 ? (
                <text x={x + tW / 2} y={tierRectY + tierRectH / 2} textAnchor="middle" fontSize="10" fill="#94a3b8">
                  Spare / Cable Zone
                </text>
              ) : (
                tier.slots.map((slot) => {
                  const dev: VisualBoardDevice = slot.device;
                  const y = tierRectY + 34 + slot.yOffsetPx;
                  const isSel = selectedItemId === dev.item.id;
                  const isConfirmed = slot.status === 'confirmed';
                  const refCode = model.refByItemId[dev.item.id] || `Q${refCounter++}`;
                  const label = dev.partCode.length > 14 ? `${dev.partCode.slice(0, 13)}…` : dev.partCode;

                  return (
                    <g key={slot.slotId} className="cursor-pointer" onClick={() => handleSelectDevice(dev.item.id)}>
                      <rect
                        x={x + 10}
                        y={y}
                        width={tW - 20}
                        height={slot.heightPx}
                        rx="5"
                        fill={isSel ? '#eff6ff' : '#ffffff'}
                        stroke={isSel ? '#2563eb' : isConfirmed ? '#059669' : '#64748b'}
                        strokeWidth={isSel ? '2.2' : '1.15'}
                      />
                      <rect x={x + 16} y={y + 10} width="24" height="42" rx="2.5" fill="#1e293b" />
                      <rect
                        x={x + 21}
                        y={y + 16}
                        width="14"
                        height="12"
                        rx="1.5"
                        fill={dev.role === 'incomer' ? '#ef4444' : dev.role === 'metering' ? '#38bdf8' : '#f8fafc'}
                      />
                      <circle cx={x + 28} cy={y + 39} r="3.2" fill="#94a3b8" />
                      <text x={x + 47} y={y + 21} fontSize="9.5" fontWeight="700" fill="#1d4ed8">
                        {refCode} · {isConfirmed ? 'CONF' : 'IND'}
                      </text>
                      <text x={x + 47} y={y + 35} fontSize="10.5" fontWeight="600" fill="#0f172a">
                        {label}
                      </text>
                      <text x={x + 47} y={y + 49} fontSize="9" fill="#475569">
                        Qty {Number(dev.item.quantity)}
                        {slot.associatedCount > 0 ? ` · +${slot.associatedCount} acc` : ` · ${dev.role}`}
                      </text>
                    </g>
                  );
                })
              )}
            </g>
          );
        })}

        {/* Plinth */}
        <rect x={padX - 6} y={plinthY} width={totalCabinetW + 12} height="14" rx="2" fill="#334155" />

        {model.requiresShippingSplit && (
          <g>
            <line x1={splitX} y1="36" x2={splitX} y2={plinthY + 26} stroke="#d97706" strokeWidth="1.8" strokeDasharray="5 4" />
            <text x={splitX} y={plinthY + 38} textAnchor="middle" fontSize="10" fontWeight="700" fill="#b45309">
              SHIPPING SPLIT ({model.spec.shippingSections} SECTIONS)
            </text>
          </g>
        )}

        {/* Unallocated Components Panel (Never silently dropped) */}
        {unallocItems.length > 0 && (
          <g>
            <rect
              x="20"
              y={unallocStartY}
              width={svgW - 40}
              height={unallocBoxH}
              rx="5"
              fill="#fffbeb"
              stroke="#d97706"
              strokeWidth="1.2"
            />
            <text x="32" y={unallocStartY + 18} fontSize="10" fontWeight="700" fill="#92400e">
              UNALLOCATED COMPONENTS ({unallocItems.length}) — {unallocItems.some(u => u.cause === 'depth') ? 'SEE DIMENSION BASIS BELOW' : `EXCEEDS CONFIGURED ${tiers.length}-TIER CAPACITY`}
            </text>
            {unallocItems.map((u, idx) => {
              const col = idx % 3;
              const row = Math.floor(idx / 3);
              const cardW = (svgW - 84) / 3;
              const cx = 32 + col * (cardW + 10);
              const cy = unallocStartY + 26 + row * 42;
              return (
                <g key={u.device.item.id} className="cursor-pointer" onClick={() => handleSelectDevice(u.device.item.id)}>
                  <rect x={cx} y={cy} width={cardW} height="34" rx="4" fill="#ffffff" stroke="#f59e0b" strokeWidth="1" />
                  <text x={cx + 8} y={cy + 14} fontSize="9.5" fontWeight="700" fill="#0f172a">
                    {u.device.partCode.slice(0, 20)} (Qty {Number(u.device.item.quantity)})
                  </text>
                  <text x={cx + 8} y={cy + 27} fontSize="8.5" fill="#92400e">
                    {u.cause === 'depth' ? 'Deeper than enclosure' : `Needs ${u.requiredSlots} slots`} · Click to inspect
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* Embedded Title Block */}
        <rect x="20" y={titleBlockY} width={svgW - 40} height="74" rx="4" fill="#f8fafc" stroke="#334155" strokeWidth="1.2" />
        <line x1={svgW * 0.4} y1={titleBlockY} x2={svgW * 0.4} y2={titleBlockY + 74} stroke="#cbd5e1" strokeWidth="1" />
        <line x1={svgW * 0.72} y1={titleBlockY} x2={svgW * 0.72} y2={titleBlockY + 74} stroke="#cbd5e1" strokeWidth="1" />

        <text x="32" y={titleBlockY + 20} fontSize="10.5" fontWeight="700" fill="#0f172a">
          {titleBlockMeta.drawingTitle}
        </text>
        <text x="32" y={titleBlockY + 39} fontSize="10" fill="#475569">
          Project: {titleBlockMeta.projectRef}
        </text>
        <text x="32" y={titleBlockY + 58} fontSize="10" fill="#475569">
          Quote: {titleBlockMeta.quoteNumber} ({titleBlockMeta.revisionLabel}) · {titleBlockMeta.dateStr}
        </text>

        <text x={svgW * 0.4 + 12} y={titleBlockY + 20} fontSize="10.5" fontWeight="700" fill="#0f172a">
          {titleBlockMeta.boardName} ({titleBlockMeta.boardType})
        </text>
        <text x={svgW * 0.4 + 12} y={titleBlockY + 39} fontSize="10" fill="#475569">
          {model.spec.summaryChips.join(' · ') || 'Spec TBC'}
        </text>
        <text x={svgW * 0.4 + 12} y={titleBlockY + 58} fontSize="9.5" fill="#64748b">
          Dwg Ref: {titleBlockMeta.drawingRef} · {titleBlockMeta.sheetLabel}
        </text>

        <text x={svgW * 0.72 + 12} y={titleBlockY + 21} fontSize="10" fontWeight="700" fill="#b45309">
          INDICATIVE ESTIMATE DRAWING
        </text>
        <text x={svgW * 0.72 + 12} y={titleBlockY + 40} fontSize="9.5" fill="#475569">
          Estimate drawing. Not for fabrication.
        </text>
        <text x={svgW * 0.72 + 12} y={titleBlockY + 58} fontSize="9.5" fill="#475569">
          Not engineering approved.
        </text>
      </svg>
    );
  };

  const renderSld = () => {
    const connections = model.topology.connections;
    const unconnected = model.topology.unconnectedDevices;
    const svgW = contentSize.width;
    const svgH = contentSize.height;
    const unconnStartY = 336;
    const unconnBoxH = unconnected.length > 0 ? 34 + Math.ceil(unconnected.length / 4) * 34 : 0;
    const titleBlockY = unconnBoxH > 0 ? unconnStartY + unconnBoxH + 14 : 356;

    return (
      <svg
        ref={svgRef}
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        xmlns="http://www.w3.org/2000/svg"
        shapeRendering="geometricPrecision"
        textRendering="geometricPrecision"
        style={{
          width: `${Math.round(svgW * viewport.zoom)}px`,
          height: `${Math.round(svgH * viewport.zoom)}px`,
        }}
        className="block select-none bg-white shadow-sm rounded-lg border border-slate-200/80"
      >
        <rect x="0" y="0" width={svgW} height={svgH} fill="#ffffff" />

        <text x={svgW / 2} y="22" textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
          415V 3Ph+N INCOMING SUPPLY ({model.spec.faultRating || 'Fault TBC'}) · TOPOLOGY: {model.topology.confidence.toUpperCase()}
        </text>
        <line
          x1={svgW / 2}
          y1="28"
          x2={svgW / 2}
          y2="54"
          stroke="#0f172a"
          strokeWidth="2"
          strokeDasharray={model.topology.incomerStatus === 'confirmed' ? undefined : '4 3'}
        />

        {/* IEC Incomer Circuit Breaker Symbol */}
        <g
          className="cursor-pointer"
          onClick={() => model.incomerDevice && handleSelectDevice(model.incomerDevice.item.id)}
        >
          <rect
            x={svgW / 2 - 125}
            y="54"
            width="250"
            height="58"
            rx="6"
            fill={model.incomerDevice && selectedItemId === model.incomerDevice.item.id ? '#eff6ff' : '#ffffff'}
            stroke={
              model.incomerDevice && selectedItemId === model.incomerDevice.item.id
                ? '#2563eb'
                : model.topology.incomerStatus === 'confirmed'
                ? '#059669'
                : '#475569'
            }
            strokeWidth="1.5"
          />
          <line x1={svgW / 2 - 96} y1="62" x2={svgW / 2 - 96} y2="74" stroke="#0f172a" strokeWidth="1.8" />
          <line x1={svgW / 2 - 101} y1="69" x2={svgW / 2 - 91} y2="79" stroke="#0f172a" strokeWidth="1.6" />
          <line x1={svgW / 2 - 91} y1="69" x2={svgW / 2 - 101} y2="79" stroke="#0f172a" strokeWidth="1.6" />
          <line x1={svgW / 2 - 96} y1="74" x2={svgW / 2 - 84} y2="94" stroke="#0f172a" strokeWidth="1.8" />
          <line x1={svgW / 2 - 96} y1="94" x2={svgW / 2 - 96} y2="106" stroke="#0f172a" strokeWidth="1.8" />

          <text x={svgW / 2 - 70} y="76" fontSize="11" fontWeight="700" fill="#1d4ed8">
            Q0 · MAIN INCOMER ({model.topology.incomerStatus.toUpperCase()})
          </text>
          <text x={svgW / 2 - 70} y="93" fontSize="11" fontWeight="600" fill="#0f172a">
            {model.incomerDevice ? `${model.incomerDevice.partCode.slice(0, 18)} (×${Number(model.incomerDevice.item.quantity)})` : 'Not identified'}
          </text>
        </g>

        <line x1={svgW / 2} y1="112" x2={svgW / 2} y2="146" stroke="#0f172a" strokeWidth="2" />

        {model.spec.ctMetering === 'Yes' && (
          <g>
            <circle cx={svgW / 2} cy="129" r="7" fill="none" stroke="#1d4ed8" strokeWidth="1.6" />
            <text x={svgW / 2 + 14} y="133" fontSize="10" fontWeight="600" fill="#1d4ed8">
              CT1 ({model.spec.currentRating || 'CT'})
            </text>
          </g>
        )}

        {/* Main Copper Busbar */}
        <g
          className="cursor-pointer"
          onClick={() => model.busbarDevice && handleSelectDevice(model.busbarDevice.item.id)}
        >
          <rect
            x="36"
            y="146"
            width={svgW - 72}
            height="24"
            rx="4"
            fill="#fff7ed"
            stroke="#c2410c"
            strokeWidth="2"
          />
          <text x={svgW / 2} y="162" textAnchor="middle" fontSize="11" fontWeight="700" fill="#9a3412">
            MAIN COPPER BUSBAR · {model.spec.currentRating || 'TBC'} · {model.spec.faultRating || 'TBC'} · Form {model.spec.form || 'TBC'}
          </text>
        </g>

        {/* Outgoing Connections (Solid = Confirmed SLD, Dashed = Indicative BOM) */}
        {connections.map((conn, idx) => {
          const dev = model.devices.find((d) => d.item.id === conn.toItemId);
          if (!dev) return null;
          const cx =
            connections.length === 1
              ? svgW / 2
              : 96 + idx * ((svgW - 192) / (connections.length - 1));
          const isSel = selectedItemId === dev.item.id;
          const isConfirmed = conn.status === 'confirmed';
          const refTag = model.refByItemId[dev.item.id] || `Q${idx + 1}`;
          const code = dev.partCode.length > 14 ? `${dev.partCode.slice(0, 13)}…` : dev.partCode;

          return (
            <g key={dev.item.id}>
              <line
                x1={cx}
                y1="170"
                x2={cx}
                y2="210"
                stroke={isConfirmed ? '#059669' : '#475569'}
                strokeWidth="1.8"
                strokeDasharray={isConfirmed ? undefined : '4 3'}
              />
              <g className="cursor-pointer" onClick={() => handleSelectDevice(dev.item.id)}>
                <rect
                  x={cx - 60}
                  y="210"
                  width="120"
                  height="78"
                  rx="6"
                  fill={isSel ? '#eff6ff' : '#ffffff'}
                  stroke={isSel ? '#2563eb' : isConfirmed ? '#059669' : '#64748b'}
                  strokeWidth={isSel ? '2.2' : '1.3'}
                />
                <text x={cx} y="229" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={isConfirmed ? '#047857' : '#1d4ed8'}>
                  {refTag} · {isConfirmed ? 'CONFIRMED' : 'INDICATIVE'}
                </text>
                <text x={cx} y="249" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0f172a">
                  {code}
                </text>
                <text x={cx} y="268" textAnchor="middle" fontSize="10.5" fill="#475569">
                  Qty {Number(dev.item.quantity)}
                </text>
              </g>
              <line x1={cx} y1="288" x2={cx} y2="320" stroke="#94a3b8" strokeWidth="1.3" strokeDasharray="3 3" />
            </g>
          );
        })}

        {/* Unconfirmed Electrical Connections Panel (Never fabricated onto busbar) */}
        {unconnected.length > 0 && (
          <g>
            <rect
              x="20"
              y={unconnStartY}
              width={svgW - 40}
              height={unconnBoxH}
              rx="4"
              fill="#f8fafc"
              stroke="#94a3b8"
              strokeWidth="1.1"
              strokeDasharray="4 3"
            />
            <text x="32" y={unconnStartY + 18} fontSize="9.5" fontWeight="700" fill="#475569">
              UNCONFIRMED ELECTRICAL TOPOLOGY ({unconnected.length}) — NOT CONNECTED TO BUSBAR WITHOUT SLD CONFIRMATION
            </text>
            {unconnected.map((dev, idx) => {
              const col = idx % 4;
              const row = Math.floor(idx / 4);
              const cardW = (svgW - 94) / 4;
              const cx = 32 + col * (cardW + 10);
              const cy = unconnStartY + 26 + row * 32;
              return (
                <g key={dev.item.id} className="cursor-pointer" onClick={() => handleSelectDevice(dev.item.id)}>
                  <rect x={cx} y={cy} width={cardW} height="26" rx="3" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
                  <text x={cx + 8} y={cy + 16} fontSize="9.5" fontWeight="600" fill="#334155">
                    {dev.partCode.slice(0, 18)} (×{Number(dev.item.quantity)})
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* Embedded Title Block */}
        <rect x="20" y={titleBlockY} width={svgW - 40} height="68" rx="4" fill="#f8fafc" stroke="#334155" strokeWidth="1.2" />
        <line x1={svgW * 0.42} y1={titleBlockY} x2={svgW * 0.42} y2={titleBlockY + 68} stroke="#cbd5e1" strokeWidth="1" />
        <line x1={svgW * 0.72} y1={titleBlockY} x2={svgW * 0.72} y2={titleBlockY + 68} stroke="#cbd5e1" strokeWidth="1" />

        <text x="32" y={titleBlockY + 19} fontSize="10.5" fontWeight="700" fill="#0f172a">
          {titleBlockMeta.drawingTitle}
        </text>
        <text x="32" y={titleBlockY + 37} fontSize="10" fill="#475569">
          Project: {titleBlockMeta.projectRef} · {titleBlockMeta.quoteNumber} ({titleBlockMeta.revisionLabel})
        </text>
        <text x="32" y={titleBlockY + 54} fontSize="10" fill="#475569">
          Date: {titleBlockMeta.dateStr}
        </text>

        <text x={svgW * 0.42 + 12} y={titleBlockY + 19} fontSize="10.5" fontWeight="700" fill="#0f172a">
          {titleBlockMeta.boardName}
        </text>
        <text x={svgW * 0.42 + 12} y={titleBlockY + 37} fontSize="10" fill="#475569">
          Dwg Ref: {titleBlockMeta.drawingRef} · {titleBlockMeta.sheetLabel}
        </text>
        <text x={svgW * 0.42 + 12} y={titleBlockY + 54} fontSize="9.5" fill="#64748b">
          Solid = SLD confirmed · Dashed = Indicative BOM
        </text>

        <text x={svgW * 0.72 + 12} y={titleBlockY + 20} fontSize="10" fontWeight="700" fill="#b45309">
          ESTIMATE DRAWING. NOT FOR FABRICATION.
        </text>
        <text x={svgW * 0.72 + 12} y={titleBlockY + 38} fontSize="9.5" fill="#475569">
          Not an engineered schematic.
        </text>
        <text x={svgW * 0.72 + 12} y={titleBlockY + 54} fontSize="9.5" fill="#475569">
          Topology: {model.topology.confidence}
        </text>
      </svg>
    );
  };

  const zoomPercent = Math.round(viewport.zoom * 100);

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-muted flex flex-col font-sans'
          : 'flex flex-col bg-card border border-border rounded-xl overflow-hidden font-sans'
      }
    >
      {/* Compact Single-Row Drawing Toolbar */}
      <div className="px-3 py-2 border-b border-border bg-card flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Navigation & Drawing Mode */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {!isFullscreen && onToggleSidebar && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onToggleSidebar}
              title={sidebarCollapsed ? 'Show workspace sidebar' : 'Collapse sidebar for full canvas'}
              className="h-7 px-2 text-xs text-foreground/85 border-border hover:bg-muted/60"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-3.5 h-3.5 mr-1" />
              ) : (
                <PanelLeftClose className="w-3.5 h-3.5 mr-1" />
              )}
              <span className="hidden sm:inline">{sidebarCollapsed ? 'Sidebar' : 'Expand'}</span>
            </Button>
          )}

          {onBackToEstimating && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setIsFullscreen(false);
                onBackToEstimating();
              }}
              className="h-7 px-2 text-xs font-medium text-foreground/85 hover:text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:bg-blue-950/40"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />
              <span>Estimating</span>
            </Button>
          )}

          {(onToggleSidebar || onBackToEstimating) && (
            <Separator orientation="vertical" className="h-4 mx-0.5 hidden sm:block" />
          )}

          {/* Segmented View Switcher: Enclosure Layout, SLD, BOM */}
          <div className="inline-flex bg-muted p-0.5 rounded-lg border border-border">
            <button
              type="button"
              onClick={() => setDrawingType('elevation')}
              className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-xs font-medium transition-colors ${
                drawingType === 'elevation'
                  ? 'bg-card text-blue-700 dark:text-blue-300 shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Enclosure Layout</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawingType('sld')}
              className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-xs font-medium transition-colors ${
                drawingType === 'sld'
                  ? 'bg-card text-blue-700 dark:text-blue-300 shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>SLD</span>
            </button>
            {onOpenBom && (
              <button
                type="button"
                onClick={() => {
                  setIsFullscreen(false);
                  onOpenBom();
                }}
                className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <List className="w-3.5 h-3.5" />
                <span>BOM</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Viewport Controls & Exports */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="inline-flex items-center rounded-lg border border-border bg-muted/50 p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => stepZoom(-ZOOM_BUTTON_STEP)}
              aria-label="Zoom out"
              title="Zoom out (-)"
              className="h-6 w-6 p-0 text-foreground/85 hover:bg-card"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </Button>
            <span
              className="px-1.5 text-[11px] font-semibold text-foreground/85 tabular-nums min-w-[42px] text-center"
              aria-label="Zoom level"
            >
              {zoomPercent}%
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => stepZoom(ZOOM_BUTTON_STEP)}
              aria-label="Zoom in"
              title="Zoom in (+)"
              className="h-6 w-6 p-0 text-foreground/85 hover:bg-card"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </Button>
            <Separator orientation="vertical" className="h-3.5 mx-0.5" />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={fitToScreen}
              title="Fit to screen (F)"
              className="h-6 px-2 text-[11px] font-medium text-foreground/85 hover:bg-card"
            >
              <Scan className="w-3 h-3 mr-1" />
              <span>Fit</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetZoom}
              title="Reset to 100% (0)"
              className="h-6 w-6 p-0 text-foreground/85 hover:bg-card"
              aria-label="Reset zoom"
            >
              <RotateCcw className="w-3 h-3" />
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen canvas'}
            className="h-7 px-2 text-xs text-foreground/85 border-border hover:bg-muted/60"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 mr-1" />
                <span>Exit fullscreen</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 mr-1" />
                <span className="hidden md:inline">Fullscreen</span>
              </>
            )}
          </Button>

          <Separator orientation="vertical" className="h-4 mx-0.5 hidden sm:block" />

          <select
            aria-label="PDF paper size"
            value={paperSize}
            onChange={(e) => setPaperSize(e.target.value as DrawingPaperSize)}
            className="h-7 px-2 rounded-md border border-input bg-card text-xs font-medium text-foreground/85"
            title="Select PDF sheet size"
          >
            <option value="a4">A4</option>
            <option value="a3">A3</option>
          </select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownloadSvg}
            title="Download SVG"
            aria-label="Download SVG"
            className="h-7 px-2.5 text-xs font-medium text-foreground border-input bg-card hover:bg-muted/60"
          >
            <Download className="w-3.5 h-3.5 mr-1" />
            <span>SVG</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleDownloadPdf}
            title="Download PDF"
            aria-label="Download PDF"
            className="h-7 px-2.5 text-xs font-semibold bg-primary hover:bg-[var(--brand-action-hover)] text-primary-foreground"
          >
            <FileText className="w-3.5 h-3.5 mr-1" />
            <span>PDF</span>
          </Button>
        </div>
      </div>

      {/* Interactive Zoom / Pan Canvas */}
      <div
        ref={canvasRef}
        tabIndex={0}
        role="region"
        aria-label={`${board.name} ${drawingType === 'elevation' ? 'Enclosure Layout' : 'Single-Line Diagram'} canvas`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
        className={`relative overflow-hidden select-none focus-visible:outline-2 focus-visible:outline-ring bg-muted/70 ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        } ${
          isFullscreen
            ? 'flex-1'
            : compact
            ? 'h-[440px]'
            : 'h-[calc(100vh-205px)] min-h-[540px]'
        }`}
        style={{
          backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        <div
          style={{
            transform: `translate3d(${viewport.panX}px, ${viewport.panY}px, 0)`,
            transformOrigin: '0 0',
          }}
          className="inline-block will-change-transform"
        >
          {drawingType === 'elevation' ? renderElevation() : renderSld()}
        </div>

        {/* Non-Intrusive Bottom Canvas HUD */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50/95 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-300 shadow-xs">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300 shrink-0" />
            <span>
              <strong className="font-semibold">Estimate drawing. Not for fabrication.</strong>
              {model.placement.unallocatedDevices.length > 0
                ? ` · ${model.placement.unallocatedDevices.length} unallocated`
                : ''}
            </span>
          </div>
          <div className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-md bg-card/90 border border-border text-[11px] text-muted-foreground shadow-xs">
            Scroll to zoom · Drag to pan · F fit · 0 reset · Arrows pan
          </div>
        </div>
      </div>
      {drawingType === 'elevation' && basisLines.length > 0 && (
        <details className="border-t border-border bg-card px-4 py-2 text-xs text-foreground/85">
          <summary className="cursor-pointer font-medium text-foreground">
            Dimension basis and unresolved constraints
          </summary>
          <ul className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto tabular-nums">
            {basisLines.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
