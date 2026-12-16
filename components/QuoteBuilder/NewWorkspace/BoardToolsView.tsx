'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Layers,
  Wrench,
  Box,
  PieChart,
} from 'lucide-react';
import type { Board, BoardTotals } from '@/context/QuoteContext';
import { formatCurrency } from '@/lib/utils';
import {
  aggregateBoardComposition,
  aggregateWorkshopActivities,
  computeItemMaterialCost,
  CUBIC_ENCLOSURE_SUBCATEGORY,
  type WorkspaceBoardToolId,
} from '@/lib/board-tools';

interface BoardToolsViewProps {
  tool: WorkspaceBoardToolId;
  board: Board;
  boardTotals: BoardTotals | null;
  copperPricePerKg: number;
  onBackToEstimating: () => void;
}

export default function BoardToolsView({
  tool,
  board,
  boardTotals,
  copperPricePerKg,
  onBackToEstimating,
}: BoardToolsViewProps) {
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Record<string, boolean>>({});

  const sheetmetalItems = useMemo(
    () => (board.items || []).filter((item) => Boolean(item.isSheetmetal)),
    [board.items]
  );

  const cubicItems = useMemo(
    () =>
      (board.items || []).filter(
        (item) => item.subcategory === CUBIC_ENCLOSURE_SUBCATEGORY
      ),
    [board.items]
  );

  const workshopGroups = useMemo(
    () => aggregateWorkshopActivities(board.items || [], copperPricePerKg),
    [board.items, copperPricePerKg]
  );

  const compositionGroups = useMemo(
    () => aggregateBoardComposition(board.items || [], copperPricePerKg),
    [board.items, copperPricePerKg]
  );

  const totalBoardLabour = boardTotals?.labourHours ?? 0;
  const totalBoardMaterial = boardTotals?.baseMaterialCost ?? 0;

  const toggleGroup = (key: string) => {
    setExpandedGroupKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (tool === 'sheetmetal') {
    const baseSubtotal = boardTotals?.sheetmetalSubtotal ?? 0;
    const uplift = boardTotals?.sheetmetalUplift ?? 0;
    const quotedTotal = baseSubtotal + uplift;

    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">
                Sheetmetal Summary — {board.name}
              </h2>
              <p className="text-xs text-muted-foreground">
                Custom enclosure sheetmetal items with standard 4.5% uplift applied.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onBackToEstimating}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Estimating</span>
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-border bg-muted/50 p-3.5">
              <div className="text-xs text-muted-foreground">Base Sheetmetal</div>
              <div className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                {formatCurrency(baseSubtotal)}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                {sheetmetalItems.length} sheetmetal {sheetmetalItems.length === 1 ? 'item' : 'items'}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-muted/50 p-3.5">
              <div className="text-xs text-muted-foreground">Sheetmetal Uplift (4.5%)</div>
              <div className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                {formatCurrency(uplift)}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Applied automatically for Custom boards
              </div>
            </div>
            <div className="rounded-lg border border-blue-200 dark:border-blue-800/60 bg-blue-50/60 dark:bg-blue-950/40 p-3.5">
              <div className="text-xs font-medium text-blue-700 dark:text-blue-300">Quoted Sheetmetal Total</div>
              <div className="mt-1 text-lg font-semibold text-blue-900 dark:text-blue-300 tabular-nums">
                {formatCurrency(quotedTotal)}
              </div>
              <div className="text-[11px] text-blue-700 dark:text-blue-300/80 mt-0.5">
                Included in board material cost
              </div>
            </div>
          </div>

          {sheetmetalItems.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
              No sheetmetal items are currently selected on this board.
            </div>
          ) : (
            <div className="border border-border rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Item</th>
                    <th className="text-right font-medium px-3 py-2.5 w-20">Qty</th>
                    <th className="text-right font-medium px-3 py-2.5 w-28">Unit</th>
                    <th className="text-right font-medium px-3 py-2.5 w-24">Labour</th>
                    <th className="text-right font-medium px-4 py-2.5 w-28">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sheetmetalItems.map((item) => {
                    const qty = Number(item.quantity) || 0;
                    const total = computeItemMaterialCost(item, copperPricePerKg);
                    const labour = qty * (Number(item.labourHours) || 0);
                    return (
                      <tr key={item.id} className="hover:bg-muted/60">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-foreground">
                            {item.description || item.name}
                          </div>
                          <div className="text-[11px] text-muted-foreground">{item.name}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-foreground/85">
                          {qty}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                          {formatCurrency(Number(item.unitPrice) || 0)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                          {labour.toFixed(1)} hrs
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-foreground">
                          {formatCurrency(total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (tool === 'cubic') {
    const cubicSubtotal = boardTotals?.cubicSubtotal ?? 0;

    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Box className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">
                Cubic Summary — {board.name}
              </h2>
              <p className="text-xs text-muted-foreground">
                Cubic switchboard enclosure tiers, compartments and allowances.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onBackToEstimating}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Estimating</span>
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-border bg-muted/50 p-3.5">
              <div className="text-xs text-muted-foreground">Base Cubic Enclosures</div>
              <div className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                {formatCurrency(cubicSubtotal)}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                {cubicItems.length} Cubic {cubicItems.length === 1 ? 'item' : 'items'}
              </div>
            </div>
            <div className="rounded-lg border border-blue-200 dark:border-blue-800/60 bg-blue-50/60 dark:bg-blue-950/40 p-3.5">
              <div className="text-xs font-medium text-blue-700 dark:text-blue-300">Quoted Cubic Total</div>
              <div className="mt-1 text-lg font-semibold text-blue-900 dark:text-blue-300 tabular-nums">
                {formatCurrency(cubicSubtotal)}
              </div>
              <div className="text-[11px] text-blue-700 dark:text-blue-300/80 mt-0.5">
                No sheetmetal uplift applied to Cubic enclosures
              </div>
            </div>
          </div>

          {cubicItems.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
              No Cubic enclosure items are currently selected on this board.
            </div>
          ) : (
            <div className="border border-border rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Item</th>
                    <th className="text-right font-medium px-3 py-2.5 w-20">Qty</th>
                    <th className="text-right font-medium px-3 py-2.5 w-28">Unit</th>
                    <th className="text-right font-medium px-3 py-2.5 w-24">Labour</th>
                    <th className="text-right font-medium px-4 py-2.5 w-28">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {cubicItems.map((item) => {
                    const qty = Number(item.quantity) || 0;
                    const total = computeItemMaterialCost(item, copperPricePerKg);
                    const labour = qty * (Number(item.labourHours) || 0);
                    return (
                      <tr key={item.id} className="hover:bg-muted/60">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-foreground">
                            {item.description || item.name}
                          </div>
                          <div className="text-[11px] text-muted-foreground">{item.name}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-foreground/85">
                          {qty}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                          {formatCurrency(Number(item.unitPrice) || 0)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                          {labour.toFixed(1)} hrs
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-foreground">
                          {formatCurrency(total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Shared percentage helper
  const safePct = (value: number, total: number) =>
    total > 0 ? Math.min(100, (value / total) * 100) : 0;

  if (tool === 'composition') {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden font-sans">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <PieChart className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">
                Board Composition — {board.name}
              </h2>
              <p className="text-xs text-muted-foreground tabular-nums">
                {board.items.length} items · {totalBoardLabour.toFixed(1)} hrs total labour ·{' '}
                {formatCurrency(totalBoardMaterial)} base material
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onBackToEstimating}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Estimating</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {compositionGroups.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
              Add items to this board to view its cost and labour composition.
            </div>
          ) : (
            <div className="space-y-2.5">
              {compositionGroups.map((group) => {
                const costPct = safePct(group.materialCost, totalBoardMaterial);
                const labPct = safePct(group.labourHours, totalBoardLabour);
                const expandKey = `comp:${group.key}`;
                const isExpanded = Boolean(expandedGroupKeys[expandKey]);

                return (
                  <div
                    key={group.key}
                    className="border border-border rounded-lg overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(expandKey)}
                      className="w-full px-4 py-3 bg-card hover:bg-muted/60 transition-colors text-left"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                          )}
                          <span className={`w-2 h-2 rounded-full shrink-0 ${group.dotColor}`} />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-foreground truncate">
                              {group.label}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {group.description}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-5 shrink-0 tabular-nums text-xs">
                          <div className="text-right">
                            <div className="text-[11px] text-muted-foreground">Items</div>
                            <div className="font-medium text-foreground/85">{group.items.length}</div>
                          </div>
                          <div className="text-right min-w-[78px]">
                            <div className="text-[11px] text-muted-foreground">Labour</div>
                            <div className="font-semibold text-foreground">
                              {group.labourHours.toFixed(1)} hrs{' '}
                              <span className="font-normal text-muted-foreground">
                                ({labPct.toFixed(0)}%)
                              </span>
                            </div>
                          </div>
                          <div className="text-right min-w-[100px]">
                            <div className="text-[11px] text-muted-foreground">Material</div>
                            <div className="font-semibold text-foreground">
                              {formatCurrency(group.materialCost)}{' '}
                              <span className="font-normal text-muted-foreground">
                                ({costPct.toFixed(0)}%)
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 grid grid-cols-2 gap-3 pl-6">
                        <div className="h-1 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full ${group.dotColor}`}
                            style={{ width: `${labPct}%` }}
                          />
                        </div>
                        <div className="h-1 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full ${group.dotColor} opacity-60`}
                            style={{ width: `${costPct}%` }}
                          />
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-border bg-muted/50">
                        <table className="w-full text-xs">
                          <tbody className="divide-y divide-border">
                            {group.items.map((item) => {
                              const qty = Number(item.quantity) || 0;
                              const cost = computeItemMaterialCost(item, copperPricePerKg);
                              const labour = qty * (Number(item.labourHours) || 0);
                              return (
                                <tr key={item.id}>
                                  <td className="pl-10 pr-3 py-2">
                                    <div className="font-medium text-foreground">
                                      {item.description || item.name}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">{item.name}</div>
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground w-20">
                                    × {qty}
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground w-24">
                                    {labour.toFixed(1)} hrs
                                  </td>
                                  <td className="px-4 py-2 text-right tabular-nums font-medium text-foreground w-28">
                                    {formatCurrency(cost)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Workshop Activities view

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">
              Workshop Activities — {board.name}
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              {board.items.length} items · {totalBoardLabour.toFixed(1)} hrs total labour ·{' '}
              {formatCurrency(totalBoardMaterial)} base material
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onBackToEstimating}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60 shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Estimating</span>
        </button>
      </div>

      <div className="p-5 space-y-4">
        {workshopGroups.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
            Add items to this board to view the workshop activity breakdown.
          </div>
        ) : (
          <div className="space-y-2.5">
            {workshopGroups.map((group) => {
              const costPct = safePct(group.materialCost, totalBoardMaterial);
              const labPct = safePct(group.labourHours, totalBoardLabour);
              const isExpanded = Boolean(expandedGroupKeys[group.key]);

              return (
                <div
                  key={group.key}
                  className="border border-border rounded-lg overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.key)}
                    className="w-full px-4 py-3 bg-card hover:bg-muted/60 transition-colors text-left"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                        )}
                        <span className={`w-2 h-2 rounded-full shrink-0 ${group.dotColor}`} />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-foreground truncate">
                            {group.label}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {group.description}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-5 shrink-0 tabular-nums text-xs">
                        <div className="text-right">
                          <div className="text-[11px] text-muted-foreground">Items</div>
                          <div className="font-medium text-foreground/85">{group.items.length}</div>
                        </div>
                        <div className="text-right min-w-[78px]">
                          <div className="text-[11px] text-muted-foreground">Labour</div>
                          <div className="font-semibold text-foreground">
                            {group.labourHours.toFixed(1)} hrs{' '}
                            <span className="font-normal text-muted-foreground">
                              ({labPct.toFixed(0)}%)
                            </span>
                          </div>
                        </div>
                        <div className="text-right min-w-[100px]">
                          <div className="text-[11px] text-muted-foreground">Material</div>
                          <div className="font-semibold text-foreground">
                            {formatCurrency(group.materialCost)}{' '}
                            <span className="font-normal text-muted-foreground">
                              ({costPct.toFixed(0)}%)
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-2.5 grid grid-cols-2 gap-3 pl-6">
                      <div className="h-1 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full ${group.dotColor}`}
                          style={{ width: `${labPct}%` }}
                        />
                      </div>
                      <div className="h-1 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full ${group.dotColor} opacity-60`}
                          style={{ width: `${costPct}%` }}
                        />
                      </div>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-border bg-muted/50">
                      <table className="w-full text-xs">
                        <tbody className="divide-y divide-border">
                          {group.items.map((item) => {
                            const qty = Number(item.quantity) || 0;
                            const cost = computeItemMaterialCost(item, copperPricePerKg);
                            const labour = qty * (Number(item.labourHours) || 0);
                            return (
                              <tr key={item.id}>
                                <td className="pl-10 pr-3 py-2">
                                  <div className="font-medium text-foreground">
                                    {item.description || item.name}
                                  </div>
                                  <div className="text-[11px] text-muted-foreground">{item.name}</div>
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums text-muted-foreground w-20">
                                  × {qty}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums text-muted-foreground w-24">
                                  {labour.toFixed(1)} hrs
                                </td>
                                <td className="px-4 py-2 text-right tabular-nums font-medium text-foreground w-28">
                                  {formatCurrency(cost)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
