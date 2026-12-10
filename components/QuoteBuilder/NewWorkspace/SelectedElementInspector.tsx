'use client';

import React, { useState, useEffect } from 'react';
import { Trash2, Info, Plus, Minus } from 'lucide-react';
import type { Board, BoardTotals, Item } from '@/context/QuoteContext';
import { getSystemItemExplanation } from '@/lib/system-explanations';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import { formatCurrency } from '@/lib/utils';

interface SelectedElementInspectorProps {
  board: Board;
  boardTotals: BoardTotals;
  selectedItem: Item | null;
  copperPricePerKg: number;
  onUpdateItem: (itemId: string, updates: Partial<Item>) => Promise<void>;
  onRemoveItem: (itemId: string) => Promise<void>;
  onOpenSettings: () => void;
}

export default function SelectedElementInspector({
  board,
  boardTotals,
  selectedItem,
  copperPricePerKg,
  onUpdateItem,
  onRemoveItem,
  onOpenSettings,
}: SelectedElementInspectorProps) {
  const [qty, setQty] = useState<string>('1');
  const [unitPrice, setUnitPrice] = useState<string>('0');
  const [labourHours, setLabourHours] = useState<string>('0');

  useEffect(() => {
    if (selectedItem) {
      setQty(String(Number(selectedItem.quantity) || 1));
      setUnitPrice(String(Number(selectedItem.unitPrice) || 0));
      setLabourHours(String(Number(selectedItem.labourHours) || 0));
    }
  }, [selectedItem?.id, selectedItem?.quantity, selectedItem?.unitPrice, selectedItem?.labourHours]);

  const explanation = selectedItem ? getSystemItemExplanation(selectedItem, board.items) : null;

  const isCopper = Boolean(selectedItem?.isCopperPriced && selectedItem?.totalCopperWeightKgPerMeter);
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
    <aside className="bg-white border-l border-slate-200 p-5 flex flex-col gap-5">
      {selectedItem ? (
        <>
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 leading-snug">
              {selectedItem.description || selectedItem.name}
            </h2>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {selectedItem.partNumber || selectedItem.name} · {selectedItem.category} ·{' '}
              {selectedItem.isSystemManaged ? 'Auto-managed' : 'Manual'}
            </p>
          </div>

          {explanation && (
            <div className="p-3 rounded-lg bg-slate-100 text-xs text-slate-700 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-slate-500 mt-0.5 shrink-0" />
              <div>
                <div className="font-medium text-slate-900">{explanation.reason}</div>
                {explanation.calculation && (
                  <div className="text-slate-600 mt-0.5">{explanation.calculation}</div>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-600">Quantity</label>
              <div className="inline-flex items-center border border-slate-300 rounded-md bg-white h-9">
                <button
                  type="button"
                  disabled={Boolean(selectedItem.isSystemManaged) || Number(selectedItem.quantity) <= 1}
                  onClick={() =>
                    onUpdateItem(selectedItem.id, {
                      quantity: Math.max(1, (Number(selectedItem.quantity) || 1) - 1),
                    })
                  }
                  className="w-8 h-full flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  aria-label="Decrease quantity"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={qty}
                  disabled={Boolean(selectedItem.isSystemManaged)}
                  onChange={(e) => setQty(e.target.value)}
                  onBlur={() => {
                    const parsed = parseFloat(qty);
                    if (!isNaN(parsed) && parsed > 0 && parsed !== Number(selectedItem.quantity)) {
                      onUpdateItem(selectedItem.id, { quantity: parsed });
                    }
                  }}
                  className="w-full h-full px-1 text-center text-sm font-semibold tabular-nums border-x border-slate-200 disabled:bg-slate-100 disabled:text-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={Boolean(selectedItem.isSystemManaged)}
                  onClick={() =>
                    onUpdateItem(selectedItem.id, {
                      quantity: (Number(selectedItem.quantity) || 1) + 1,
                    })
                  }
                  className="w-8 h-full flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  aria-label="Increase quantity"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-600">
                Unit Price ($){isCopper ? ' · Cu' : ''}
              </label>
              <input
                type="number"
                step="0.01"
                value={isCopper ? effectiveUnitPrice.toFixed(2) : unitPrice}
                disabled={isCopper}
                onChange={(e) => setUnitPrice(e.target.value)}
                onBlur={() => {
                  const parsed = parseFloat(unitPrice);
                  if (!isCopper && !isNaN(parsed) && parsed !== Number(selectedItem.unitPrice)) {
                    onUpdateItem(selectedItem.id, { unitPrice: parsed });
                  }
                }}
                className="h-9 px-2.5 rounded-md border border-slate-300 text-sm tabular-nums disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div className="flex flex-col gap-1 col-span-2">
              <label className="text-xs font-medium text-slate-600">Labour Hours (per unit)</label>
              <input
                type="number"
                min="0"
                step="0.1"
                value={labourHours}
                onChange={(e) => setLabourHours(e.target.value)}
                onBlur={() => {
                  const parsed = parseFloat(labourHours);
                  if (!isNaN(parsed) && parsed >= 0 && parsed !== Number(selectedItem.labourHours)) {
                    onUpdateItem(selectedItem.id, { labourHours: parsed });
                  }
                }}
                className="h-9 px-2.5 rounded-md border border-slate-300 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200">
            <div className="text-xs text-slate-600 tabular-nums">
              Line Total{' '}
              <strong className="text-slate-900">
                {formatCurrency(effectiveUnitPrice * (Number(selectedItem.quantity) || 0))}
              </strong>
            </div>
            {!selectedItem.isSystemManaged && (
              <button
                onClick={() => onRemoveItem(selectedItem.id)}
                className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:bg-red-50 px-2 py-1.5 rounded-md transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="text-xs text-slate-500 py-6">
          Select any device on the Elevation, SLD, or BOM to inspect and edit its quantities, rates, and provenance.
        </div>
      )}

      {/* Quiet Board Cost Footer */}
      <div className="mt-auto pt-4 border-t border-slate-200 space-y-2 text-xs">
        <div className="flex justify-between text-slate-600">
          <span>{board.name} Material + Uplift</span>
          <span className="tabular-nums text-slate-900 font-medium">
            {formatCurrency(boardTotals.materialCost)}
          </span>
        </div>
        <div className="flex justify-between text-slate-600">
          <span>Labour ({boardTotals.labourHours.toFixed(1)}h)</span>
          <span className="tabular-nums text-slate-900 font-medium">
            {formatCurrency(boardTotals.labourCost)}
          </span>
        </div>
        <div className="flex justify-between text-sm font-semibold text-slate-900 pt-2 border-t border-slate-100">
          <span>Board Sell (ex GST)</span>
          <span className="tabular-nums">{formatCurrency(boardTotals.sellPriceRounded)}</span>
        </div>
        <button
          onClick={onOpenSettings}
          className="w-full mt-2 h-8 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          Costing &amp; Overrides
        </button>
      </div>
    </aside>
  );
}
