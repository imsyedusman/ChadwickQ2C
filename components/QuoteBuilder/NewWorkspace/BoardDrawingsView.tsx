'use client';

import React, { useState, useRef } from 'react';
import { Download, FileText, Layers, GitBranch, AlertTriangle } from 'lucide-react';
import { jsPDF } from 'jspdf';
import type { Board } from '@/context/QuoteContext';
import type { VisualBoardModel, VisualBoardDevice } from '@/lib/visual-board-model';

interface BoardDrawingsViewProps {
  board: Board;
  model: VisualBoardModel;
  quoteNumber: string;
  projectRef: string;
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
}

export default function BoardDrawingsView({
  board,
  model,
  quoteNumber,
  projectRef,
  selectedItemId,
  onSelectItem,
}: BoardDrawingsViewProps) {
  const [drawingType, setDrawingType] = useState<'elevation' | 'sld'>('elevation');
  const svgRef = useRef<SVGSVGElement | null>(null);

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
        className="max-w-full h-auto select-none"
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
          onClick={() => model.busbarDevice && onSelectItem(model.busbarDevice.item.id)}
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
                    <g key={dev.item.id} className="cursor-pointer" onClick={() => onSelectItem(dev.item.id)}>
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
          Select any device to inspect and edit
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
        className="max-w-full h-auto select-none"
      >
        <rect x="0" y="0" width={svgW} height={svgH} fill="#ffffff" />

        <text x={svgW / 2} y="22" textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
          415V 3Ph+N INCOMING SUPPLY ({model.spec.faultRating || 'Fault TBC'})
        </text>
        <line x1={svgW / 2} y1="28" x2={svgW / 2} y2="54" stroke="#0f172a" strokeWidth="2" />

        {/* IEC Incomer Circuit Breaker Symbol */}
        <g
          className="cursor-pointer"
          onClick={() => model.incomerDevice && onSelectItem(model.incomerDevice.item.id)}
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
          onClick={() => model.busbarDevice && onSelectItem(model.busbarDevice.item.id)}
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
              <g className="cursor-pointer" onClick={() => onSelectItem(dev.item.id)}>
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

  return (
    <div className="space-y-4">
      <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs text-amber-900">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
        <span>
          <strong>Indicative Estimate Drawings:</strong> Generated from current BOM items and board configuration. Clearly distinct from engineering-approved workshop drawings.
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex bg-slate-200/70 p-0.5 rounded-lg">
          <button
            onClick={() => setDrawingType('elevation')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
              drawingType === 'elevation'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Enclosure Elevation</span>
          </button>
          <button
            onClick={() => setDrawingType('sld')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
              drawingType === 'sld'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Single-Line Diagram (SLD)</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download SVG</span>
          </button>
          <button
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Download PDF</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto flex justify-center">
        {drawingType === 'elevation' ? renderElevation() : renderSld()}
      </div>
    </div>
  );
}
