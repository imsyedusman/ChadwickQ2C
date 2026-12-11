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
import { jsPDF } from 'jspdf';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import type { Board } from '@/context/QuoteContext';
import type { VisualBoardModel, VisualBoardDevice } from '@/lib/visual-board-model';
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

  // Intrinsic SVG dimensions (preserved verbatim for placement & export)
  const contentSize = useMemo(() => {
    if (drawingType === 'elevation') {
      const tiers = model.elevationTiers;
      const tW = 178;
      const padX = 60;
      return {
        width: Math.max(820, tiers.length * tW + padX * 2),
        height: 548,
      };
    }
    const branches = model.branchDevices.slice(0, 8);
    return {
      width: Math.max(780, branches.length * 140 + 120),
      height: 440,
    };
  }, [drawingType, model.elevationTiers, model.branchDevices]);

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

  const todayStr = new Date().toLocaleDateString('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svgRef.current);
    const blob = new Blob([raw], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${quoteNumber || 'Quote'}-${board.name}-${drawingType}-INDICATIVE.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = async () => {
    if (!svgRef.current) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    // Outer engineering border
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.4);
    doc.rect(8, 8, pageW - 16, pageH - 16);

    // Prominent Indicative Banner
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(217, 119, 6);
    doc.rect(12, 11, pageW - 24, 9, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(146, 64, 14);
    doc.text(
      'INDICATIVE ESTIMATE DRAWING ONLY — NOT ENGINEERING-APPROVED WORKSHOP DRAWING — DO NOT USE FOR CONSTRUCTION',
      pageW / 2,
      16.8,
      { align: 'center' }
    );

    // Render SVG into canvas -> PNG -> PDF
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgRef.current);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('SVG load failed'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.width * 2;
      canvas.height = img.height * 2;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0);
        const pngData = canvas.toDataURL('image/png');
        const maxW = pageW - 28;
        const maxH = pageH - 58;
        const ratio = Math.min(maxW / img.width, maxH / img.height);
        const drawW = img.width * ratio;
        const drawH = img.height * ratio;
        doc.addImage(pngData, 'PNG', (pageW - drawW) / 2, 24, drawW, drawH);
      }
    } finally {
      URL.revokeObjectURL(url);
    }

    // Engineering Title Block at bottom
    const tbY = pageH - 30;
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.35);
    doc.rect(12, tbY, pageW - 24, 19);
    doc.line(105, tbY, 105, tbY + 19);
    doc.line(195, tbY, 195, tbY + 19);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text('CHADWICK SWITCHBOARDS — INDICATIVE ESTIMATE', 15, tbY + 6);
    doc.setFont('helvetica', 'normal');
    doc.text(`Project: ${projectRef || 'TBC'}`, 15, tbY + 11.5);
    doc.text(`Quote: ${quoteNumber || 'Draft'} · Date: ${todayStr}`, 15, tbY + 16.5);

    doc.setFont('helvetica', 'bold');
    doc.text(`Board: ${board.name} (${board.type || 'Switchboard'})`, 109, tbY + 6);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Spec: ${model.spec.enclosureType} · ${model.spec.ipRating || 'IP TBC'} · ${model.spec.currentRating || 'Amps TBC'} · ${model.spec.faultRating || 'kA TBC'}`,
      109,
      tbY + 11.5
    );
    doc.text(
      `Form: ${model.spec.form ? `Form ${model.spec.form}` : 'TBC'} · Width: ${model.spec.boardWidth ? `${model.spec.boardWidth}mm` : 'TBC'}`,
      109,
      tbY + 16.5
    );

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(180, 83, 9);
    doc.text('STATUS: INDICATIVE ONLY', 199, tbY + 7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text('Derived from BOM items.', 199, tbY + 12);
    doc.text('Not for workshop fabrication.', 199, tbY + 16.5);

    doc.save(`${quoteNumber || 'Quote'}-${board.name}-${drawingType}-INDICATIVE.pdf`);
  };

  const renderElevation = () => {
    const tiers = model.elevationTiers;
    const tW = 178;
    const padX = 60;
    const svgW = Math.max(820, tiers.length * tW + padX * 2);
    const svgH = 548;
    const totalCabinetW = tiers.length * tW;
    const splitX = padX + Math.floor(tiers.length / 2) * tW;
    const isCubic = model.spec.enclosureType === 'Cubic';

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
          {model.spec.boardWidth ? `${model.spec.boardWidth} mm Overall Width` : 'Overall Width TBC'} · Depth {model.spec.enclosureDepth}
        </text>

        {/* Height Dimension Line (Left) */}
        <line x1="26" y1="44" x2="26" y2="394" stroke="#334155" strokeWidth="1" />
        <line x1="20" y1="44" x2="32" y2="44" stroke="#334155" strokeWidth="1" />
        <line x1="20" y1="394" x2="32" y2="394" stroke="#334155" strokeWidth="1" />
        <text
          x="18"
          y="219"
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="600"
          fill="#475569"
          transform="rotate(-90 18 219)"
        >
          2000 mm Indicative Height
        </text>

        {/* Outer Cabinet Shell */}
        <rect
          x={padX - 6}
          y="44"
          width={totalCabinetW + 12}
          height="336"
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
          {/* Insulated Busbar Support Cleats */}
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
          {/* Physical Copper Phase Bars (L1, L2, L3, N) */}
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

        {/* Tiers */}
        {tiers.map((tier, ti) => {
          const x = padX + ti * tW;
          return (
            <g key={tier.tierNumber}>
              <rect x={x + 3} y="111" width={tW - 6} height="252" rx="2" fill="#ffffff" stroke="#94a3b8" strokeWidth="1.1" />
              <text x={x + tW / 2} y="126" textAnchor="middle" fontSize="10" fontWeight="700" fill="#475569">
                TIER {tier.tierNumber}
              </text>

              {tier.devices.length === 0 ? (
                <text x={x + tW / 2} y="236" textAnchor="middle" fontSize="10.5" fill="#94a3b8">
                  Spare / Cable Zone
                </text>
              ) : (
                tier.devices.slice(0, 3).map((dev: VisualBoardDevice, di: number) => {
                  const y = 136 + di * 72;
                  const isSel = selectedItemId === dev.item.id;
                  const refCode =
                    dev.role === 'incomer'
                      ? 'Q0'
                      : dev.role === 'metering'
                      ? `M${di + 1}`
                      : dev.role === 'spd'
                      ? 'SPD1'
                      : `Q${refCounter++}`;
                  const label = dev.partCode.length > 13 ? `${dev.partCode.slice(0, 12)}…` : dev.partCode;

                  return (
                    <g key={dev.item.id} className="cursor-pointer" onClick={() => handleSelectDevice(dev.item.id)}>
                      <rect
                        x={x + 10}
                        y={y}
                        width={tW - 20}
                        height="62"
                        rx="5"
                        fill={isSel ? '#eff6ff' : '#ffffff'}
                        stroke={isSel ? '#2b95ff' : '#64748b'}
                        strokeWidth={isSel ? '2.2' : '1.1'}
                      />
                      <rect x={x + 16} y={y + 10} width="26" height="42" rx="2.5" fill="#1e293b" />
                      <rect
                        x={x + 22}
                        y={y + 16}
                        width="14"
                        height="12"
                        rx="1.5"
                        fill={dev.role === 'incomer' ? '#ef4444' : dev.role === 'metering' ? '#38bdf8' : '#f8fafc'}
                      />
                      <circle cx={x + 29} cy={y + 39} r="3.5" fill="#94a3b8" />
                      <text x={x + 49} y={y + 23} fontSize="10" fontWeight="700" fill="#1466c2">
                        {refCode}
                      </text>
                      <text x={x + 49} y={y + 37} fontSize="10.5" fontWeight="600" fill="#0f172a">
                        {label}
                      </text>
                      <text x={x + 49} y={y + 50} fontSize="9.5" fill="#475569">
                        Qty {Number(dev.item.quantity)} · {dev.role}
                      </text>
                    </g>
                  );
                })
              )}
            </g>
          );
        })}

        {/* Plinth */}
        <rect x={padX - 6} y="380" width={totalCabinetW + 12} height="14" rx="2" fill="#334155" />

        {model.requiresShippingSplit && (
          <g>
            <line x1={splitX} y1="36" x2={splitX} y2="412" stroke="#d97706" strokeWidth="1.8" strokeDasharray="5 4" />
            <text x={splitX} y="426" textAnchor="middle" fontSize="10" fontWeight="700" fill="#b45309">
              SHIPPING SPLIT ({model.spec.shippingSections} SECTIONS)
            </text>
          </g>
        )}

        {/* Embedded Title Block (Zero Overlap — Clear 24px margin below plinth/split) */}
        <rect x="20" y="454" width={svgW - 40} height="74" rx="4" fill="#f8fafc" stroke="#334155" strokeWidth="1.2" />
        <line x1={svgW * 0.4} y1="454" x2={svgW * 0.4} y2="528" stroke="#cbd5e1" strokeWidth="1" />
        <line x1={svgW * 0.72} y1="454" x2={svgW * 0.72} y2="528" stroke="#cbd5e1" strokeWidth="1" />

        <text x="32" y="474" fontSize="10.5" fontWeight="700" fill="#0f172a">
          CHADWICK SWITCHBOARDS — ELEVATION
        </text>
        <text x="32" y="493" fontSize="10" fill="#475569">
          Project: {projectRef || 'TBC'}
        </text>
        <text x="32" y="512" fontSize="10" fill="#475569">
          Quote: {quoteNumber || 'Draft'} · Date: {todayStr}
        </text>

        <text x={svgW * 0.4 + 12} y="474" fontSize="10.5" fontWeight="700" fill="#0f172a">
          {board.name} ({board.type || 'Switchboard'})
        </text>
        <text x={svgW * 0.4 + 12} y="493" fontSize="10" fill="#475569">
          {model.spec.summaryChips.join(' · ') || 'Spec TBC'}
        </text>
        <text x={svgW * 0.4 + 12} y="512" fontSize="9.5" fill="#64748b">
          Select any device to inspect details
        </text>

        <text x={svgW * 0.72 + 12} y="475" fontSize="10" fontWeight="700" fill="#b45309">
          INDICATIVE ESTIMATE DRAWING
        </text>
        <text x={svgW * 0.72 + 12} y="494" fontSize="9.5" fill="#475569">
          Not engineering approved.
        </text>
        <text x={svgW * 0.72 + 12} y="512" fontSize="9.5" fill="#475569">
          Not for workshop fabrication.
        </text>
      </svg>
    );
  };

  const renderSld = () => {
    const branches = model.branchDevices.slice(0, 8);
    const svgW = Math.max(780, branches.length * 140 + 120);
    const svgH = 440;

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
          415V 3Ph+N INCOMING SUPPLY ({model.spec.faultRating || 'Fault TBC'})
        </text>
        <line x1={svgW / 2} y1="28" x2={svgW / 2} y2="54" stroke="#0f172a" strokeWidth="2" />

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
            stroke={model.incomerDevice && selectedItemId === model.incomerDevice.item.id ? '#2b95ff' : '#475569'}
            strokeWidth="1.5"
          />
          {/* IEC X-contact CB symbol */}
          <line x1={svgW / 2 - 96} y1="62" x2={svgW / 2 - 96} y2="74" stroke="#0f172a" strokeWidth="1.8" />
          <line x1={svgW / 2 - 101} y1="69" x2={svgW / 2 - 91} y2="79" stroke="#0f172a" strokeWidth="1.6" />
          <line x1={svgW / 2 - 91} y1="69" x2={svgW / 2 - 101} y2="79" stroke="#0f172a" strokeWidth="1.6" />
          <line x1={svgW / 2 - 96} y1="74" x2={svgW / 2 - 84} y2="94" stroke="#0f172a" strokeWidth="1.8" />
          <line x1={svgW / 2 - 96} y1="94" x2={svgW / 2 - 96} y2="106" stroke="#0f172a" strokeWidth="1.8" />

          <text x={svgW / 2 - 70} y="76" fontSize="11" fontWeight="700" fill="#1466c2">
            Q0 · MAIN INCOMER
          </text>
          <text x={svgW / 2 - 70} y="93" fontSize="11" fontWeight="600" fill="#0f172a">
            {model.incomerDevice ? `${model.incomerDevice.partCode.slice(0, 18)} (×${Number(model.incomerDevice.item.quantity)})` : 'Not selected yet'}
          </text>
        </g>

        <line x1={svgW / 2} y1="112" x2={svgW / 2} y2="146" stroke="#0f172a" strokeWidth="2" />

        {/* CT Ring Symbol if CT Metering = Yes */}
        {model.spec.ctMetering === 'Yes' && (
          <g>
            <circle cx={svgW / 2} cy="129" r="7" fill="none" stroke="#1466c2" strokeWidth="1.6" />
            <text x={svgW / 2 + 14} y="133" fontSize="10" fontWeight="600" fill="#1466c2">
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

        {/* Outgoing Branches */}
        {branches.map((dev, idx) => {
          const cx =
            branches.length === 1 ? svgW / 2 : 96 + idx * ((svgW - 192) / (branches.length - 1));
          const isSel = selectedItemId === dev.item.id;
          const refTag =
            dev.role === 'metering'
              ? `M${idx + 1}`
              : dev.role === 'spd'
              ? `SPD${idx + 1}`
              : dev.role === 'ats'
              ? `ATS${idx + 1}`
              : `Q${idx + 1}`;
          const code = dev.partCode.length > 14 ? `${dev.partCode.slice(0, 13)}…` : dev.partCode;

          return (
            <g key={dev.item.id}>
              <line x1={cx} y1="170" x2={cx} y2="210" stroke="#334155" strokeWidth="1.8" />
              <g className="cursor-pointer" onClick={() => handleSelectDevice(dev.item.id)}>
                <rect
                  x={cx - 60}
                  y="210"
                  width="120"
                  height="78"
                  rx="6"
                  fill={isSel ? '#eff6ff' : '#ffffff'}
                  stroke={isSel ? '#2b95ff' : '#64748b'}
                  strokeWidth={isSel ? '2.2' : '1.3'}
                />
                <text x={cx} y="229" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1466c2">
                  {refTag} · {dev.role.toUpperCase()}
                </text>
                <text x={cx} y="249" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0f172a">
                  {code}
                </text>
                <text x={cx} y="268" textAnchor="middle" fontSize="10.5" fill="#475569">
                  Qty {Number(dev.item.quantity)}
                </text>
              </g>
              <line x1={cx} y1="288" x2={cx} y2="322" stroke="#94a3b8" strokeWidth="1.3" strokeDasharray="3 3" />
            </g>
          );
        })}

        {/* Embedded Title Block */}
        <rect x="20" y="356" width={svgW - 40} height="68" rx="4" fill="#f8fafc" stroke="#334155" strokeWidth="1.2" />
        <line x1={svgW * 0.42} y1="356" x2={svgW * 0.42} y2="424" stroke="#cbd5e1" strokeWidth="1" />
        <line x1={svgW * 0.72} y1="356" x2={svgW * 0.72} y2="424" stroke="#cbd5e1" strokeWidth="1" />

        <text x="32" y="375" fontSize="10.5" fontWeight="700" fill="#0f172a">
          CHADWICK SWITCHBOARDS — SINGLE-LINE DIAGRAM
        </text>
        <text x="32" y="393" fontSize="10" fill="#475569">
          Project: {projectRef || 'TBC'} · Quote: {quoteNumber || 'Draft'}
        </text>
        <text x="32" y="410" fontSize="10" fill="#475569">
          Date: {todayStr}
        </text>

        <text x={svgW * 0.42 + 12} y="375" fontSize="10.5" fontWeight="700" fill="#0f172a">
          {board.name}
        </text>
        <text x={svgW * 0.42 + 12} y="393" fontSize="10" fill="#475569">
          {model.spec.currentRating || 'TBC'} · {model.spec.faultRating || 'TBC'} · Form {model.spec.form || 'TBC'}
        </text>
        <text x={svgW * 0.42 + 12} y="410" fontSize="9.5" fill="#64748b">
          Component references (Q0, Q1...) are indicative
        </text>

        <text x={svgW * 0.72 + 12} y="376" fontSize="10" fontWeight="700" fill="#b45309">
          INDICATIVE ESTIMATE SLD
        </text>
        <text x={svgW * 0.72 + 12} y="394" fontSize="9.5" fill="#475569">
          Not an engineered schematic.
        </text>
        <text x={svgW * 0.72 + 12} y="410" fontSize="9.5" fill="#475569">
          Not for workshop fabrication.
        </text>
      </svg>
    );
  };

  const zoomPercent = Math.round(viewport.zoom * 100);

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-slate-100 flex flex-col font-sans'
          : 'flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden font-sans'
      }
    >
      {/* Compact Single-Row Drawing Toolbar */}
      <div className="px-3 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Navigation & Drawing Mode */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {!isFullscreen && onToggleSidebar && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onToggleSidebar}
              title={sidebarCollapsed ? 'Show workspace sidebar' : 'Collapse sidebar for full canvas'}
              className="h-7 px-2 text-xs text-slate-700 border-slate-200 hover:bg-slate-50"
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
              className="h-7 px-2 text-xs font-medium text-slate-700 hover:text-blue-700 hover:bg-blue-50"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />
              <span>Estimating</span>
            </Button>
          )}

          {(onToggleSidebar || onBackToEstimating) && (
            <Separator orientation="vertical" className="h-4 mx-0.5 hidden sm:block" />
          )}

          {/* Segmented View Switcher: Enclosure Layout, SLD, BOM */}
          <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/80">
            <button
              type="button"
              onClick={() => setDrawingType('elevation')}
              className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-xs font-medium transition-colors ${
                drawingType === 'elevation'
                  ? 'bg-white text-blue-700 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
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
                  ? 'bg-white text-blue-700 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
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
                className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
              >
                <List className="w-3.5 h-3.5" />
                <span>BOM</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Viewport Controls & Exports */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => stepZoom(-ZOOM_BUTTON_STEP)}
              aria-label="Zoom out"
              title="Zoom out (-)"
              className="h-6 w-6 p-0 text-slate-700 hover:bg-white"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </Button>
            <span
              className="px-1.5 text-[11px] font-semibold text-slate-700 tabular-nums min-w-[42px] text-center"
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
              className="h-6 w-6 p-0 text-slate-700 hover:bg-white"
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
              className="h-6 px-2 text-[11px] font-medium text-slate-700 hover:bg-white"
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
              className="h-6 w-6 p-0 text-slate-700 hover:bg-white"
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
            className="h-7 px-2 text-xs text-slate-700 border-slate-200 hover:bg-slate-50"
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

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownloadSvg}
            title="Download SVG"
            aria-label="Download SVG"
            className="h-7 px-2.5 text-xs font-medium text-slate-800 border-slate-300 bg-white hover:bg-slate-50"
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
            className="h-7 px-2.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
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
        className={`relative overflow-hidden select-none focus:outline-none bg-slate-100/80 ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        } ${
          isFullscreen
            ? 'flex-1'
            : compact
            ? 'h-[440px]'
            : 'h-[calc(100vh-205px)] min-h-[540px]'
        }`}
        style={{
          backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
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
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50/95 border border-amber-200/90 text-[11px] text-amber-900 shadow-xs">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>
              <strong className="font-semibold">Indicative Estimate Drawing</strong> — not for workshop fabrication
            </span>
          </div>
          <div className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-md bg-white/90 border border-slate-200 text-[11px] text-slate-500 shadow-xs">
            Scroll to zoom · Drag to pan · F fit · 0 reset · Arrows pan
          </div>
        </div>
      </div>
    </div>
  );
}
