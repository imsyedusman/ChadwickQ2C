'use client';

import React, { useState } from 'react';
import {
  Zap,
  Sliders,
  Gauge,
  ShieldAlert,
  LayoutGrid,
  List,
  GitBranch,
  Layers,
  X,
  Plus,
  Loader2,
} from 'lucide-react';
import type { Board, Item } from '@/context/QuoteContext';
import type { VisualBoardModel, VisualBoardDevice } from '@/lib/visual-board-model';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import { formatCurrency } from '@/lib/utils';

type VisualViewMode = 'elevation' | 'sld' | 'bom';
type DockRequirement = 'incomer' | 'feeder' | 'metering' | 'spd' | null;

interface CatalogPreviewItem {
  id: string;
  partNumber: string;
  description: string;
  brand?: string;
  category: string;
  subcategory: string;
  unitPrice: number;
  labourHours: number;
  isCopperPriced?: boolean;
  totalCopperWeightKgPerMeter?: number | null;
}

interface BoardVisualCanvasProps {
  board: Board;
  model: VisualBoardModel;
  boardSellRounded: number;
  copperPricePerKg: number;
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onOpenCatalog: (category?: 'Basics' | 'Switchboard' | 'Busbar', l1?: string, l2?: string) => void;
  onAddCatalogItem: (item: CatalogPreviewItem) => Promise<void>;
}

export default function BoardVisualCanvas({
  board,
  model,
  boardSellRounded,
  copperPricePerKg,
  selectedItemId,
  onSelectItem,
  onOpenCatalog,
  onAddCatalogItem,
}: BoardVisualCanvasProps) {
  const [view, setView] = useState<VisualViewMode>('elevation');
  const [activeDock, setActiveDock] = useState<DockRequirement>(null);
  const [dockItems, setDockItems] = useState<CatalogPreviewItem[]>([]);
  const [dockLoading, setDockLoading] = useState(false);
  const [dockQuery, setDockQuery] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);

  const loadRequirementMatches = async (req: DockRequirement, customSearch?: string) => {
    if (!req) {
      setActiveDock(null);
      return;
    }
    setActiveDock(req);
    setDockLoading(true);
    try {
      const searchMap: Record<Exclude<DockRequirement, null>, { category: string; search: string }> = {
        incomer: { category: 'Switchboard', search: customSearch || 'NSX630' },
        feeder: { category: 'Switchboard', search: customSearch || 'NSX250' },
        metering: { category: 'Switchboard', search: customSearch || 'Meter' },
        spd: { category: 'Switchboard', search: customSearch || 'Surge' },
      };
      const target = searchMap[req];
      const params = new URLSearchParams({
        category: target.category,
        search: target.search,
        limit: '8',
      });
      const res = await fetch(`/api/catalog?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        const rows = Array.isArray(json) ? json : json.data || json.items || [];
        setDockItems(rows.slice(0, 8));
      } else {
        setDockItems([]);
      }
    } catch {
      setDockItems([]);
    } finally {
      setDockLoading(false);
    }
  };

  const handleDockClick = (req: Exclude<DockRequirement, null>) => {
    if (activeDock === req) {
      setActiveDock(null);
      return;
    }
    setDockQuery('');
    loadRequirementMatches(req);
  };

  const handleQuickAdd = async (item: CatalogPreviewItem) => {
    setAddingId(item.id);
    try {
      await onAddCatalogItem(item);
      setActiveDock(null);
    } finally {
      setAddingId(null);
    }
  };

  const getItemUnitPrice = (item: Item) => {
    if (item.isCopperPriced && item.totalCopperWeightKgPerMeter) {
      return computeBusbarPrice({
        copperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
        isCopperPriced: true,
        length: 1,
        copperPricePerKg,
      }).unitPrice;
    }
    return Number(item.unitPrice) || 0;
  };

  const renderElevationSvg = () => {
    const tiers = model.elevationTiers;
    const tW = 172;
    const padX = 34;
    const svgW = Math.max(540, tiers.length * tW + padX * 2);
    const splitX = padX + Math.floor(tiers.length / 2) * tW;
    const isCubic = model.spec.enclosureType === 'Cubic';

    return (
      <svg
        width={svgW}
        height={404}
        viewBox={`0 0 ${svgW} 404`}
        className="max-w-full h-auto select-none"
        role="img"
        aria-label={`Indicative enclosure elevation for ${board.name}`}
      >
        <line x1={padX} y1={22} x2={padX + tiers.length * tW} y2={22} stroke="#94a3b8" strokeWidth="1.2" />
        <text x={svgW / 2} y={15} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#475569">
          {model.spec.boardWidth ? `${model.spec.boardWidth} mm W` : 'Width TBC'} · {model.spec.enclosureDepth} D ·{' '}
          {model.spec.enclosureType}
        </text>

        {/* Cabinet Shell */}
        <rect
          x={padX - 6}
          y={36}
          width={tiers.length * tW + 12}
          height={322}
          rx={6}
          fill={isCubic ? '#e2e8f0' : '#f1f5f9'}
          stroke="#475569"
          strokeWidth="1.75"
        />

        {/* Busbar Chamber */}
        <g
          className="cursor-pointer"
          onClick={() => model.busbarDevice && onSelectItem(model.busbarDevice.item.id)}
        >
          <rect
            x={padX}
            y={44}
            width={tiers.length * tW}
            height={34}
            rx={4}
            fill="#fff7ed"
            stroke={
              model.busbarDevice && selectedItemId === model.busbarDevice.item.id ? '#2b95ff' : '#ea580c'
            }
            strokeWidth={
              model.busbarDevice && selectedItemId === model.busbarDevice.item.id ? '2.4' : '1.4'
            }
          />
          <line x1={padX + 14} y1={56} x2={padX + tiers.length * tW - 14} y2={56} stroke="#c2410c" strokeWidth="2.4" />
          <line x1={padX + 14} y1={63} x2={padX + tiers.length * tW - 14} y2={63} stroke="#ea580c" strokeWidth="2.4" />
          <text x={svgW / 2} y={73} textAnchor="middle" fontSize="10" fontWeight="600" fill="#9a3412">
            MAIN BUSBAR · {model.spec.currentRating || 'Rating TBC'} · {model.spec.faultRating || 'Fault TBC'}
          </text>
        </g>

        {/* Tiers */}
        {tiers.map((tier, ti) => {
          const x = padX + ti * tW;
          return (
            <g key={tier.tierNumber}>
              <rect
                x={x + 3}
                y={86}
                width={tW - 6}
                height={250}
                rx={3}
                fill="#ffffff"
                stroke="#cbd5e1"
                strokeWidth="1.2"
              />
              <text x={x + tW / 2} y={102} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#526074">
                TIER {tier.tierNumber}
              </text>

              {tier.devices.length === 0 ? (
                <text x={x + tW / 2} y={210} textAnchor="middle" fontSize="11" fill="#94a3b8">
                  Available / Cable Zone
                </text>
              ) : (
                tier.devices.slice(0, 3).map((dev: VisualBoardDevice, di: number) => {
                  const y = 112 + di * 72;
                  const isSelected = selectedItemId === dev.item.id;
                  const isMeter = dev.role === 'metering';
                  const isSpd = dev.role === 'spd';
                  const isIncomer = dev.role === 'incomer';
                  const shortCode = dev.partCode.length > 14 ? `${dev.partCode.slice(0, 13)}…` : dev.partCode;

                  return (
                    <g
                      key={dev.item.id}
                      className="cursor-pointer"
                      onClick={() => onSelectItem(dev.item.id)}
                    >
                      <rect
                        x={x + 11}
                        y={y}
                        width={tW - 22}
                        height={62}
                        rx={6}
                        fill={isSelected ? '#eff6ff' : '#ffffff'}
                        stroke={isSelected ? '#2b95ff' : '#94a3b8'}
                        strokeWidth={isSelected ? '2.2' : '1.2'}
                      />
                      {/* Indicative Device Illustration */}
                      {isMeter ? (
                        <g>
                          <rect x={x + 19} y={y + 13} width={30} height={26} rx={3} fill="#0f172a" />
                          <rect x={x + 23} y={y + 17} width={22} height={11} rx={1.5} fill="#38bdf8" />
                          <circle cx={x + 25} cy={y + 34} r={1.4} fill="#94a3b8" />
                          <circle cx={x + 31} cy={y + 34} r={1.4} fill="#94a3b8" />
                          <circle cx={x + 37} cy={y + 34} r={1.4} fill="#94a3b8" />
                        </g>
                      ) : isSpd ? (
                        <g>
                          <rect x={x + 21} y={y + 12} width={26} height={36} rx={2} fill="#f1f5f9" stroke="#64748b" />
                          <rect x={x + 25} y={y + 17} width={4.5} height={25} rx={1} fill="#ef4444" />
                          <rect x={x + 31.5} y={y + 17} width={4.5} height={25} rx={1} fill="#ef4444" />
                          <rect x={x + 38} y={y + 17} width={4.5} height={25} rx={1} fill="#2b95ff" />
                        </g>
                      ) : (
                        <g>
                          <rect x={x + 19} y={y + 10} width={28} height={42} rx={3} fill="#334155" />
                          <rect
                            x={x + 26}
                            y={y + 16}
                            width={14}
                            height={13}
                            rx={2}
                            fill={isIncomer ? '#ef4444' : '#f8fafc'}
                          />
                          <circle cx={x + 33} cy={y + 40} r={4} fill="#94a3b8" stroke="#1e293b" strokeWidth="1" />
                        </g>
                      )}
                      <text x={x + 56} y={y + 26} fontSize="11" fontWeight="600" fill="#0f172a">
                        {shortCode}
                      </text>
                      <text x={x + 56} y={y + 42} fontSize="10.5" fill="#475569">
                        {dev.role.toUpperCase()} · ×{Number(dev.item.quantity)}
                      </text>
                    </g>
                  );
                })
              )}
              {tier.devices.length > 3 && (
                <text x={x + tW / 2} y={331} textAnchor="middle" fontSize="10" fill="#526074">
                  +{tier.devices.length - 3} more in BOM
                </text>
              )}
            </g>
          );
        })}

        {/* Plinth Base */}
        <rect x={padX - 6} y={358} width={tiers.length * tW + 12} height={14} rx={2} fill="#334155" />

        {model.requiresShippingSplit && (
          <g>
            <line
              x1={splitX}
              y1={30}
              x2={splitX}
              y2={382}
              stroke="#d97706"
              strokeWidth="1.8"
              strokeDasharray="5 4"
            />
            <text x={splitX} y={396} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#b45309">
              INDICATIVE SHIPPING SPLIT ({model.spec.shippingSections} SECTIONS)
            </text>
          </g>
        )}
      </svg>
    );
  };

  const renderSldSvg = () => {
    const branches = model.branchDevices.slice(0, 8);
    const w = Math.max(660, branches.length * 136 + 120);

    return (
      <svg
        width={w}
        height={348}
        viewBox={`0 0 ${w} 348`}
        className="max-w-full h-auto select-none"
        role="img"
        aria-label={`Indicative single-line diagram for ${board.name}`}
      >
        <text x={w / 2} y={18} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#475569">
          Incoming Supply ({model.spec.faultRating || 'Fault TBC'})
        </text>
        <line x1={w / 2} y1={26} x2={w / 2} y2={54} stroke="#0f172a" strokeWidth="2" />

        {model.incomerDevice ? (
          <g className="cursor-pointer" onClick={() => onSelectItem(model.incomerDevice!.item.id)}>
            <rect
              x={w / 2 - 115}
              y={54}
              width={230}
              height={54}
              rx={8}
              fill={selectedItemId === model.incomerDevice.item.id ? '#eff6ff' : '#ffffff'}
              stroke={selectedItemId === model.incomerDevice.item.id ? '#2b95ff' : '#94a3b8'}
              strokeWidth={selectedItemId === model.incomerDevice.item.id ? '2.2' : '1.4'}
            />
            <line x1={w / 2 - 86} y1={65} x2={w / 2 - 86} y2={76} stroke="#0f172a" strokeWidth="1.8" />
            <line x1={w / 2 - 86} y1={76} x2={w / 2 - 76} y2={92} stroke="#0f172a" strokeWidth="1.8" />
            <text x={w / 2 - 60} y={77} fontSize="12" fontWeight="600" fill="#0f172a">
              {model.incomerDevice.partCode.slice(0, 18)}
            </text>
            <text x={w / 2 - 60} y={94} fontSize="11" fill="#475569">
              Main Incomer · Qty {Number(model.incomerDevice.item.quantity)}
            </text>
          </g>
        ) : (
          <g className="cursor-pointer" onClick={() => handleDockClick('incomer')}>
            <rect
              x={w / 2 - 115}
              y={54}
              width={230}
              height={54}
              rx={8}
              fill="#f8fafc"
              stroke="#cbd5e1"
              strokeDasharray="4 3"
              strokeWidth="1.4"
            />
            <text x={w / 2} y={85} textAnchor="middle" fontSize="12" fontWeight="500" fill="#526074">
              + Select Main Incomer
            </text>
          </g>
        )}

        <line x1={w / 2} y1={108} x2={w / 2} y2={144} stroke="#0f172a" strokeWidth="2" />

        {/* Main Busbar */}
        <g
          className="cursor-pointer"
          onClick={() => model.busbarDevice && onSelectItem(model.busbarDevice.item.id)}
        >
          <rect
            x={36}
            y={144}
            width={w - 72}
            height={24}
            rx={5}
            fill="#fff7ed"
            stroke={
              model.busbarDevice && selectedItemId === model.busbarDevice.item.id ? '#2b95ff' : '#ea580c'
            }
            strokeWidth="2"
          />
          <text x={w / 2} y={160} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#9a3412">
            MAIN BUSBAR · {model.spec.currentRating || 'TBC'} · Form {model.spec.form || 'TBC'}
          </text>
        </g>

        {branches.length === 0 ? (
          <text x={w / 2} y={240} textAnchor="middle" fontSize="12.5" fill="#526074">
            Use the dock below to add outgoing feeders, metering, or surge protection.
          </text>
        ) : (
          branches.map((dev, idx) => {
            const cx =
              branches.length === 1 ? w / 2 : 96 + idx * ((w - 192) / (branches.length - 1));
            const isSel = selectedItemId === dev.item.id;
            const code = dev.partCode.length > 14 ? `${dev.partCode.slice(0, 13)}…` : dev.partCode;
            return (
              <g key={dev.item.id}>
                <line x1={cx} y1={168} x2={cx} y2={208} stroke="#334155" strokeWidth="1.8" />
                <g className="cursor-pointer" onClick={() => onSelectItem(dev.item.id)}>
                  <rect
                    x={cx - 60}
                    y={208}
                    width={120}
                    height={74}
                    rx={8}
                    fill={isSel ? '#eff6ff' : '#ffffff'}
                    stroke={isSel ? '#2b95ff' : '#94a3b8'}
                    strokeWidth={isSel ? '2.2' : '1.3'}
                  />
                  <text x={cx} y={228} textAnchor="middle" fontSize="10" fontWeight="600" fill="#526074">
                    {dev.role.toUpperCase()}
                  </text>
                  <text x={cx} y={248} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0f172a">
                    {code}
                  </text>
                  <text x={cx} y={266} textAnchor="middle" fontSize="10.5" fill="#475569">
                    Qty {Number(dev.item.quantity)}
                  </text>
                </g>
                <line x1={cx} y1={282} x2={cx} y2={316} stroke="#94a3b8" strokeWidth="1.3" strokeDasharray="3 3" />
              </g>
            );
          })
        )}
      </svg>
    );
  };

  const renderBomTable = () => (
    <div className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-border text-xs font-medium text-muted-foreground">
            <th className="py-2.5 px-3">Component</th>
            <th className="py-2.5 px-3">Part Number</th>
            <th className="py-2.5 px-3">Source</th>
            <th className="py-2.5 px-3 text-right">Qty</th>
            <th className="py-2.5 px-3 text-right">Unit</th>
            <th className="py-2.5 px-3 text-right">Labour</th>
            <th className="py-2.5 px-3 text-right">Line Cost</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-[13px]">
          {board.items.map((item) => {
            const unit = getItemUnitPrice(item);
            const qty = Number(item.quantity) || 0;
            const isSel = selectedItemId === item.id;
            return (
              <tr
                key={item.id}
                onClick={() => onSelectItem(item.id)}
                className={`cursor-pointer transition-colors ${
                  isSel ? 'bg-primary/10' : 'hover:bg-muted/60'
                }`}
              >
                <td className="py-2.5 px-3 font-medium text-foreground">
                  {item.description || item.name}
                </td>
                <td className="py-2.5 px-3 text-muted-foreground tabular-nums">
                  {item.partNumber || item.name}
                </td>
                <td className="py-2.5 px-3 text-muted-foreground">
                  {item.isSystemManaged ? 'Auto' : 'Manual'}
                </td>
                <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{qty}</td>
                <td className="py-2.5 px-3 text-right tabular-nums text-foreground/85">
                  {formatCurrency(unit)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                  {((Number(item.labourHours) || 0) * qty).toFixed(1)}h
                </td>
                <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-foreground">
                  {formatCurrency(unit * qty)}
                </td>
              </tr>
            );
          })}
          {board.items.length === 0 && (
            <tr>
              <td colSpan={7} className="py-12 text-center text-sm text-muted-foreground">
                No components on this board yet. Use the dock below or open Catalogue to add items.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="relative flex flex-col flex-1 px-6 pt-5 pb-24 bg-background overflow-x-auto">
      {/* Canvas Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex bg-muted p-0.5 rounded-lg" role="tablist" aria-label="Board view">
          {[
            { id: 'elevation' as const, label: 'Enclosure Elevation', icon: Layers },
            { id: 'sld' as const, label: 'Single-Line Diagram', icon: GitBranch },
            { id: 'bom' as const, label: `Detailed BOM (${board.items.length})`, icon: List },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = view === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                onClick={() => setView(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                  active
                    ? 'bg-card text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="text-xs text-muted-foreground tabular-nums">
          Select any device to inspect · {board.name} Sell:{' '}
          <strong className="text-foreground">{formatCurrency(boardSellRounded)}</strong> ex GST
        </div>
      </div>

      {/* Main Visual Stage */}
      <div className="relative flex-1 bg-white border border-slate-200 rounded-xl p-6 flex flex-col items-center justify-center min-h-[460px] overflow-x-auto">
        {view !== 'bom' && (
          <div className="absolute top-3 right-4 text-[11px] font-medium text-muted-foreground bg-muted px-2.5 py-1 rounded-full">
            Indicative {view === 'elevation' ? 'Elevation' : 'SLD'} — derived from BOM
          </div>
        )}
        {view === 'elevation' && renderElevationSvg()}
        {view === 'sld' && renderSldSvg()}
        {view === 'bom' && renderBomTable()}
      </div>

      {view !== 'bom' && (
        <p className="mt-2 text-[11.5px] text-muted-foreground text-center">{model.indicativeNotice}</p>
      )}

      {/* Visual Requirement Popover */}
      {activeDock && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[560px] max-w-[92vw] bg-card border border-input rounded-xl shadow-xl p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h3 className="text-sm font-semibold text-foreground">
              {activeDock === 'incomer' && 'Add Main Incomer'}
              {activeDock === 'feeder' && 'Add Outgoing Feeder Breaker'}
              {activeDock === 'metering' && 'Add Power Metering'}
              {activeDock === 'spd' && 'Add Surge Protection / ATS'}
            </h3>
            <button
              onClick={() => setActiveDock(null)}
              className="p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close selector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 mb-3">
            <input
              type="text"
              value={dockQuery}
              onChange={(e) => setDockQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadRequirementMatches(activeDock, dockQuery);
              }}
              placeholder="Refine rating or part (e.g. 400A, PM5340, ATS)..."
              className="flex-1 h-8 px-2.5 text-xs border border-input rounded-md focus:outline-none focus:border-ring"
            />
            <button
              onClick={() => loadRequirementMatches(activeDock, dockQuery)}
              className="h-8 px-3 text-xs font-medium border border-input rounded-md hover:bg-muted"
            >
              Filter
            </button>
            <button
              onClick={() => {
                setActiveDock(null);
                if (activeDock === 'metering') onOpenCatalog('Switchboard', 'Miscellaneous', 'Power Metering');
                else if (activeDock === 'feeder' || activeDock === 'incomer') onOpenCatalog('Switchboard', 'Circuit Breakers', 'MCCB');
                else onOpenCatalog('Switchboard');
              }}
              className="h-8 px-3 text-xs font-medium text-foreground/85 hover:bg-muted rounded-md"
            >
              Full Filters →
            </button>
          </div>

          {dockLoading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Searching Chadwick catalogue...</span>
            </div>
          ) : dockItems.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No matching catalogue items found. Try refining your search or open the full Catalogue.
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
              {dockItems.map((it) => (
                <div key={it.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground truncate">{it.description}</div>
                    <div className="text-[11.5px] text-muted-foreground tabular-nums">
                      {it.partNumber} {it.brand ? `· ${it.brand}` : ''} · {formatCurrency(it.unitPrice)} ·{' '}
                      {it.labourHours}h
                    </div>
                  </div>
                  <button
                    disabled={addingId === it.id}
                    onClick={() => handleQuickAdd(it)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50 shrink-0"
                  >
                    {addingId === it.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                    <span>Add</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Floating Bottom Requirement Dock */}
      <div
        role="toolbar"
        aria-label="Add components by requirement"
        className="sticky bottom-5 mx-auto mt-5 bg-card border border-input rounded-xl p-1.5 shadow-lg inline-flex items-center gap-1 flex-wrap z-30"
      >
        {[
          { id: 'incomer' as const, label: 'Incomer', icon: Zap },
          { id: 'feeder' as const, label: 'Feeder Breaker', icon: Sliders },
          { id: 'metering' as const, label: 'Metering', icon: Gauge },
          { id: 'spd' as const, label: 'Surge / ATS', icon: ShieldAlert },
        ].map((btn) => {
          const Icon = btn.icon;
          const active = activeDock === btn.id;
          return (
            <button
              key={btn.id}
              onClick={() => handleDockClick(btn.id)}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium transition-colors ${
                active
                  ? 'bg-primary text-primary-foreground font-semibold'
                  : 'text-foreground/85 hover:bg-muted hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{btn.label}</span>
            </button>
          );
        })}
        <span className="w-px h-5 bg-border mx-1" />
        <button
          onClick={() => {
            setActiveDock(null);
            onOpenCatalog('Switchboard');
          }}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium text-foreground/85 hover:bg-muted hover:text-foreground transition-colors"
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>Catalogue</span>
        </button>
      </div>
    </section>
  );
}
