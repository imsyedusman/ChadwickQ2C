import { useState } from 'react';
import { useQuote } from '@/context/QuoteContext';
import { formatCurrency } from '@/lib/utils';
import FinancialsHeroCard from './FinancialsHeroCard';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip";

export default function CostingView() {
    const { totals, effectiveSettings } = useQuote();
    const [isDetailed, setIsDetailed] = useState(true);

    const {
        baseMaterialCost,
        labourHours,
        materialCost,
        labourCost,
        consumablesCost,
        sheetmetalUplift,
        overheadAmount,
        engineeringCost,
        totalCost,
        profit,
        sellPriceRounded,
    } = totals;

    // Calculate margin
    const marginPercent = sellPriceRounded > 0 ? (profit / sellPriceRounded) * 100 : 0;
    const targetMarginPercent = effectiveSettings.targetMarginPct;
    const hasDeviation = Math.abs(marginPercent - targetMarginPercent * 100) > 0.1;

    // Manufacturing breakdown
    const consumablesPctLabel = (effectiveSettings.consumablesPct * 100).toFixed(0);
    
    // % Contributions to Manufacturing Total (Total Cost)
    const getContribution = (val: number) => totalCost > 0 ? (val / totalCost) * 100 : 0;

    const materialPct = getContribution(baseMaterialCost + sheetmetalUplift + consumablesCost);
    const labourPct = getContribution(labourCost);
    const overheadPct = getContribution(overheadAmount);
    const engineeringPct = getContribution(engineeringCost);

    return (
        <TooltipProvider>
            <div className="flex flex-col">
                {/* Sticky Financials Hero Card */}
                <FinancialsHeroCard
                    title="Board Financials"
                    sellPrice={sellPriceRounded}
                    profit={profit}
                    marginPercent={marginPercent}
                    targetMarginPercent={targetMarginPercent}
                />

                <div className="p-4 space-y-6 pb-12">
                    {/* Visual Distribution Bar */}
                    <div className="space-y-2">
                        <div className="flex justify-between items-end mb-1">
                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Cost Distribution</span>
                            <span className="text-[10px] font-medium text-muted-foreground italic">Total Cost: {formatCurrency(totalCost, 0)}</span>
                        </div>
                        <div className="h-1 w-full flex rounded-full overflow-hidden bg-card border border-border shadow-sm">
                            <div style={{ width: `${materialPct}%` }} className="h-full bg-brand" title={`Material: ${materialPct.toFixed(1)}%`} />
                            <div style={{ width: `${labourPct}%` }} className="h-full bg-[#f43f5e]" title={`Labour: ${labourPct.toFixed(1)}%`} />
                            <div style={{ width: `${overheadPct}%` }} className="h-full bg-[#eab308]" title={`Overhead: ${overheadPct.toFixed(1)}%`} />
                            <div style={{ width: `${engineeringPct}%` }} className="h-full bg-[#14b8a6]" title={`Engineering: ${engineeringPct.toFixed(1)}%`} />
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                            <div className="flex items-center gap-1.5">
                                <div className="w-2 h-2 rounded-sm bg-brand"></div>
                                <span className="text-[10px] text-muted-foreground font-medium">Material</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <div className="w-2 h-2 rounded-sm bg-[#f43f5e]"></div>
                                <span className="text-[10px] text-muted-foreground font-medium">Labour</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <div className="w-2 h-2 rounded-sm bg-[#eab308]"></div>
                                <span className="text-[10px] text-muted-foreground font-medium">Overhead</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <div className="w-2 h-2 rounded-sm bg-[#14b8a6]"></div>
                                <span className="text-[10px] text-muted-foreground font-medium">Eng</span>
                            </div>
                        </div>
                    </div>

                    {/* Manufacturing Section */}
                    <div className="space-y-4">
                        <div className="flex items-center justify-between border-b border-border pb-2">
                            <h3 className="text-[11px] font-bold text-foreground uppercase tracking-widest text-primary-emphasis dark:text-primary-emphasis/80">Manufacturing</h3>
                            <button 
                                onClick={() => setIsDetailed(!isDetailed)}
                                className="text-[10px] font-medium text-primary-emphasis hover:text-primary-emphasis transition-colors uppercase tracking-wider"
                            >
                                {isDetailed ? 'Less' : 'More'}
                            </button>
                        </div>

                        <div className="space-y-2.5 text-sm">
                            {isDetailed && (
                                <div className="space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
                                    {/* Material Sub-Calculation Group */}
                                    <div className="bg-muted/50 rounded-lg p-2.5 space-y-2 border border-border">
                                        <div className="flex justify-between items-end mb-1">
                                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Material Build-up</span>
                                        </div>
                                        
                                        {/* Material Total (Raw) */}
                                        <Tooltip delayDuration={100}>
                                            <TooltipTrigger asChild>
                                                <div className="flex justify-between items-center text-muted-foreground cursor-help group/item">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="text-[13px] font-normal group-hover/item:text-primary-emphasis dark:text-primary-emphasis transition-colors">Material Total (Raw)</span>
                                                        <Info size={11} className="text-gray-300 group-hover/item:text-primary-emphasis" />
                                                    </div>
                                                    <span className="text-[13px] font-medium">{formatCurrency(baseMaterialCost, 0)}</span>
                                                </div>
                                            </TooltipTrigger>
                                            <TooltipContent side="left" className="max-w-[200px] py-1.5 px-2.5">
                                                <p className="text-[11px] leading-relaxed">Sum of all item costs before any adjustments</p>
                                            </TooltipContent>
                                        </Tooltip>

                                        {/* Material Uplift (Sheetmetal) */}
                                        {sheetmetalUplift > 0 && (
                                            <Tooltip delayDuration={100}>
                                                <TooltipTrigger asChild>
                                                    <div className="flex justify-between items-center text-muted-foreground pl-3 border-l-2 border-primary-border italic cursor-help group/item">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[12px] font-normal group-hover/item:text-primary-emphasis dark:text-primary-emphasis transition-colors">+ Material Uplift (Sheetmetal)</span>
                                                            <Info size={10} className="text-gray-300 group-hover/item:text-primary-emphasis" />
                                                        </div>
                                                        <span className="text-[12px] font-medium">{formatCurrency(sheetmetalUplift, 0)}</span>
                                                    </div>
                                                </TooltipTrigger>
                                                <TooltipContent side="left" className="max-w-[200px] py-1.5 px-2.5">
                                                    <p className="text-[11px] leading-relaxed">Additional percentage applied for sheetmetal costs</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        )}

                                        {/* Consumables */}
                                        {consumablesCost > 0 && (
                                            <Tooltip delayDuration={100}>
                                                <TooltipTrigger asChild>
                                                    <div className="flex justify-between items-center text-muted-foreground pl-3 border-l-2 border-primary-border italic cursor-help group/item">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[12px] font-normal group-hover/item:text-primary-emphasis dark:text-primary-emphasis transition-colors">+ Consumables ({consumablesPctLabel}%)</span>
                                                            <Info size={10} className="text-gray-300 group-hover/item:text-primary-emphasis" />
                                                        </div>
                                                        <span className="text-[12px] font-medium">{formatCurrency(consumablesCost, 0)}</span>
                                                    </div>
                                                </TooltipTrigger>
                                                <TooltipContent side="left" className="max-w-[200px] py-1.5 px-2.5">
                                                    <p className="text-[11px] leading-relaxed">Percentage added to cover consumables</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        )}

                                        {/* Final Material Total */}
                                        <Tooltip delayDuration={100}>
                                            <TooltipTrigger asChild>
                                                <div className="flex justify-between items-center pt-1.5 border-t border-border text-foreground/85 cursor-help group/item">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="text-[13px] font-bold group-hover/item:text-primary-emphasis dark:text-primary-emphasis transition-colors">Final Material Total</span>
                                                        <Info size={12} className="text-gray-300 group-hover/item:text-primary-emphasis" />
                                                    </div>
                                                    <span className="text-[13px] font-bold">{formatCurrency(baseMaterialCost + sheetmetalUplift + consumablesCost, 0)}</span>
                                                </div>
                                            </TooltipTrigger>
                                            <TooltipContent side="left" className="max-w-[200px] py-1.5 px-2.5">
                                                <p className="text-[11px] leading-relaxed">Raw material + uplift + consumables</p>
                                            </TooltipContent>
                                        </Tooltip>
                                    </div>

                                    <div className="flex justify-between items-center text-muted-foreground pt-1 px-1">
                                        <span className="text-[13px] font-normal">Labour Total ({labourHours.toFixed(1)}h)</span>
                                        <span className="text-[13px] font-medium">{formatCurrency(labourCost, 0)}</span>
                                    </div>
                                </div>
                            )}
                            <div className="flex justify-between items-center pt-2 border-t-2 border-border px-1">
                                <span className="text-[13px] font-bold text-foreground uppercase tracking-tight">Manufacturing Total</span>
                                <span className="text-[13px] font-bold text-foreground">{formatCurrency(baseMaterialCost + sheetmetalUplift + consumablesCost + labourCost, 0)}</span>
                            </div>
                        </div>
                    </div>

                {/* Costs Breakdown */}
                <div className="space-y-2.5 text-sm pt-4 border-t border-border">
                    <div className="flex justify-between items-center text-muted-foreground">
                        <span className="text-[13px] font-normal">Overhead</span>
                        <span className="text-[13px] font-medium">{formatCurrency(overheadAmount, 0)}</span>
                    </div>
                    <div className="flex justify-between items-center text-muted-foreground">
                        <span className="text-[13px] font-normal">Engineering</span>
                        <span className="text-[13px] font-medium">{formatCurrency(engineeringCost, 0)}</span>
                    </div>
                </div>

                {/* Pricing Summary */}
                <div className="space-y-4 pt-6 border-t border-border">
                    <div className="space-y-2 px-0.5">
                        <div className="flex justify-between items-center text-muted-foreground">
                            <span className="text-[12px] font-medium">Base Selling Price</span>
                            <span className="text-[12px] font-medium">{formatCurrency(totalCost, 0)}</span>
                        </div>
                        <div className="flex justify-between items-center text-muted-foreground">
                            <div className="flex items-center gap-2">
                                <span className="text-[12px] font-medium">Margin</span>
                                <span className="text-[10px] font-bold text-primary-emphasis dark:text-primary-emphasis/80 bg-primary-tint px-1.5 py-0.5 rounded border border-primary-border">
                                    {marginPercent.toFixed(1)}%
                                </span>
                                {hasDeviation && (
                                    <span className="text-[9px] font-bold text-gray-300 uppercase tracking-tighter">
                                        (Target: {(targetMarginPercent * 100).toFixed(1)}%)
                                    </span>
                                )}
                            </div>
                            <span className="text-[12px] font-medium">+{formatCurrency(profit, 0)}</span>
                        </div>
                    </div>

                    <div className="pt-4 border-t border-dashed border-border flex justify-between items-end">
                        <div className="flex flex-col">
                            <span className="text-sm font-bold text-foreground leading-none mb-1 text-primary-emphasis">Selling Price</span>
                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest leading-none">ex GST</span>
                        </div>
                        <span className="text-3xl font-black text-foreground tracking-tighter leading-none">{formatCurrency(sellPriceRounded, 0)}</span>
                    </div>
                </div>
            </div>
        </div>
        </TooltipProvider>
    );
}
