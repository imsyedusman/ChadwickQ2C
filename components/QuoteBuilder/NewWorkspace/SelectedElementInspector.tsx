'use client';

import React from 'react';
import { Info, ArrowUpRight, Lock } from 'lucide-react';
import type { Board, BoardTotals, Item } from '@/context/QuoteContext';
import { getSystemItemExplanation } from '@/lib/system-explanations';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import { formatCurrency } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import type { DrawingMetadata } from '@/lib/drawing-metadata';
import type { ResolvedComponentDimensions, UnresolvedConstraint } from '@/lib/drawing-placement';
import { ManufacturerDataPanel } from './ManufacturerDataPanel';

interface SelectedElementInspectorProps {
  board: Board;
  boardTotals: BoardTotals;
  selectedItem: Item | null;
  copperPricePerKg: number;
  onNavigateToEstimatingItem: (item: Item) => void;
  onOpenSettings: () => void;
  /** Manufacturer data and placement basis for the selected device, from the shared drawing model. */
  manufacturer?: DrawingMetadata | null;
  placement?: { dimensions: ResolvedComponentDimensions; unresolved: UnresolvedConstraint[] } | null;
}

export default function SelectedElementInspector({
  board,
  boardTotals,
  selectedItem,
  copperPricePerKg,
  onNavigateToEstimatingItem,
  onOpenSettings,
  manufacturer = null,
  placement = null,
}: SelectedElementInspectorProps) {
  const explanation = selectedItem ? getSystemItemExplanation(selectedItem, board.items) : null;

  const isCopper = Boolean(selectedItem?.isCopperPriced && selectedItem?.totalCopperWeightKgPerMeter);
  const qty = selectedItem ? Number(selectedItem.quantity) || 0 : 0;
  const unitLabour = selectedItem ? Number(selectedItem.labourHours) || 0 : 0;
  const totalLabour = unitLabour * qty;
  const effectiveUnitPrice = selectedItem
    ? isCopper
      ? computeBusbarPrice({
          copperWeightKgPerMeter: selectedItem.totalCopperWeightKgPerMeter!,
          isCopperPriced: true,
          length: 1,
          copperPricePerKg,
        }).unitPrice
      : Number(selectedItem.unitPrice) || 0
    : 0;

  return (
    <aside className="bg-card p-5 flex flex-col gap-5 h-full font-sans">
      {selectedItem ? (
        <>
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-foreground leading-snug">
                {selectedItem.description || selectedItem.name}
              </h2>
              <Badge
                variant="outline"
                className={
                  selectedItem.isSystemManaged
                    ? 'text-[10px] font-medium px-2 py-0.5 border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 shrink-0'
                    : 'text-[10px] font-medium px-2 py-0.5 border-border bg-muted/50 text-foreground/85 shrink-0'
                }
              >
                {selectedItem.isSystemManaged ? 'Auto-managed' : 'Manual'}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {selectedItem.partNumber || selectedItem.name}
              {selectedItem.subcategory ? ` · ${selectedItem.subcategory}` : ` · ${selectedItem.category}`}
            </p>
          </div>

          {explanation && (
            <div className="p-3 rounded-lg bg-muted/50 border border-border text-xs text-foreground/85 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-muted-foreground mt-0.5 shrink-0" />
              <div>
                <div className="font-medium text-foreground">{explanation.reason}</div>
                {explanation.calculation && (
                  <div className="text-muted-foreground mt-0.5">{explanation.calculation}</div>
                )}
              </div>
            </div>
          )}

          {/* Read-only component properties */}
          <div className="rounded-lg border border-border overflow-hidden">
            <div className="px-3.5 py-2 bg-muted/50 border-b border-border flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>Component Properties</span>
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Lock className="w-3 h-3" />
                Read-only
              </span>
            </div>
            <dl className="divide-y divide-border text-xs tabular-nums">
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Category</dt>
                <dd className="font-medium text-foreground text-right">{selectedItem.category}</dd>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Quantity</dt>
                <dd className="font-semibold text-foreground text-right">{qty}</dd>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">
                  Unit Price{isCopper ? ' (Copper rate)' : ''}
                </dt>
                <dd className="font-medium text-foreground text-right">
                  {formatCurrency(effectiveUnitPrice)}
                  {isCopper ? '/m' : ''}
                </dd>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Labour</dt>
                <dd className="font-medium text-foreground text-right">
                  {totalLabour.toFixed(1)}h{' '}
                  <span className="text-muted-foreground font-normal">({unitLabour.toFixed(1)}h/ea)</span>
                </dd>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-muted/50">
                <dt className="font-medium text-foreground/85">Line Total (ex GST)</dt>
                <dd className="font-semibold text-foreground text-right">
                  {formatCurrency(effectiveUnitPrice * qty)}
                </dd>
              </div>
            </dl>
          </div>

          <ManufacturerDataPanel data={manufacturer} dimensions={placement?.dimensions ?? null} constraints={placement?.unresolved ?? []} />

          <Button
            type="button"
            onClick={() => onNavigateToEstimatingItem(selectedItem)}
            className="w-full h-9 bg-primary hover:bg-[var(--brand-action-hover)] text-primary-foreground text-xs font-semibold justify-between px-3.5"
          >
            <span>Open in Estimating Sheet</span>
            <ArrowUpRight className="w-4 h-4" />
          </Button>

          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Quantities and item selections are managed in the Estimating Sheet so pricing and automation stay consistent.
          </p>
        </>
      ) : (
        <div className="text-xs text-muted-foreground py-6">
          Select any device on the Elevation, SLD, or BOM to inspect its properties and jump to its Estimating Sheet row.
        </div>
      )}

      {/* Quiet Board Cost Footer */}
      <div className="mt-auto pt-4 space-y-2 text-xs">
        <Separator className="mb-3" />
        <div className="flex justify-between text-muted-foreground">
          <span>{board.name} Material + Uplift</span>
          <span className="tabular-nums text-foreground font-medium">
            {formatCurrency(boardTotals.materialCost)}
          </span>
        </div>
        <div className="flex justify-between text-muted-foreground">
          <span>Labour ({boardTotals.labourHours.toFixed(1)}h)</span>
          <span className="tabular-nums text-foreground font-medium">
            {formatCurrency(boardTotals.labourCost)}
          </span>
        </div>
        <div className="flex justify-between text-sm font-semibold text-foreground pt-2 border-t border-border">
          <span>Board Sell (ex GST)</span>
          <span className="tabular-nums">{formatCurrency(boardTotals.sellPriceRounded)}</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenSettings}
          className="w-full mt-2 h-8 border-input text-xs font-medium text-foreground/85 hover:bg-muted/60"
        >
          Commercial Settings
        </Button>
      </div>
    </aside>
  );
}
