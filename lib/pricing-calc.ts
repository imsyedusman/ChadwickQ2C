/**
 * Pure, browser-safe pricing calculation helpers.
 * Zero Prisma / database imports so client components (QuoteContext)
 * can compute optimistic totals without bundling @prisma/client.
 */
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';

export interface DecimalLike {
    toNumber?: () => number;
    toString(): string;
}

export interface PricingItem {
    name?: string;
    quantity: string | number | DecimalLike;
    unitPrice: number;
    labourHours: number;
    isSheetmetal?: boolean;
    subcategory?: string | null;
    isCopperPriced?: boolean;
    totalCopperWeightKgPerMeter?: number | null;
    isCatalogMatch?: boolean;
}

export interface PricingBoard {
    id: string;
    config?: any;
    items: PricingItem[];
}

export interface PricingSettings {
    labourRate: number;
    consumablesPct: number;
    overheadPct: number;
    engineeringPct: number;
    targetMarginPct: number;
    gstPct: number;
    roundingIncrement: number;
    copperPricePerKg: number;
}

export interface PricingBoardTotals {
    baseMaterialCost: number;
    materialCost: number;
    labourHours: number;
    labourCost: number;
    consumablesCost: number;
    costBase: number;
    overheadAmount: number;
    engineeringCost: number;
    totalCost: number;
    profit: number;
    sellPrice: number;
    sellPriceRounded: number;
    sheetmetalSubtotal: number;
    sheetmetalUplift: number;
    cubicSubtotal: number;
}

export interface PricingGrandTotals extends PricingBoardTotals {
    gst: number;
    finalSellPrice: number;
}

export function calculateBoardTotals(items: PricingItem[], settings: PricingSettings, isCustomBoard: boolean): PricingBoardTotals {
    const getQty = (i: PricingItem) => Number(i.quantity) || 0;

    const getItemTotalPrice = (item: PricingItem) => {
        const qty = getQty(item);
        if (item.isCopperPriced && item.totalCopperWeightKgPerMeter) {
            const copperResult = computeBusbarPrice({
                copperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
                isCopperPriced: true,
                length: qty,
                copperPricePerKg: settings.copperPricePerKg
            });
            return copperResult.totalPrice;
        }
        return item.unitPrice * qty;
    };

    console.log(`[Pricing] Calculating Board Totals. Items: ${items.length}, Custom: ${isCustomBoard}`);

    const sheetmetalSubtotal = items.reduce((sum, item) => {
        if (item.isSheetmetal) {
            const price = getItemTotalPrice(item);
            const qty = getQty(item);

            console.log(`[Pricing] Sheetmetal Item: ${item.name || 'Unknown'} | Qty: ${qty} | UnitPrice: ${Number(item.unitPrice).toFixed(2)} | TotalPrice: ${price.toFixed(2)} | Match: ${item.isCatalogMatch !== false}`);

            return sum + price;
        }

        if (item.name?.startsWith('1B-') && !item.isSheetmetal) {
            console.warn(`[Pricing] WARNING: 1B Item ${item.name} is NOT flagged as Sheetmetal! Skipping.`);
        }

        return sum;
    }, 0);

    if (sheetmetalSubtotal > 0) {
        console.log(`[Pricing] Final Sheetmetal Subtotal: ${sheetmetalSubtotal.toFixed(2)}`);
    }

    const CUBIC_SUBCATEGORY = 'Cubic Switchboard Enclosures (includes busbar supports)';
    const cubicSubtotal = items.reduce((sum, item) => {
        if (item.subcategory === CUBIC_SUBCATEGORY) {
            return sum + getItemTotalPrice(item);
        }
        return sum;
    }, 0);

    const customSheetmetalUplift = isCustomBoard ? sheetmetalSubtotal * 0.045 : 0;
    const cubicEnclosureUplift = 0;
    const sheetmetalUplift = customSheetmetalUplift + cubicEnclosureUplift;

    const baseMaterialCost = items.reduce((sum, item) => {
        if (item.subcategory === 'Price Adjustment') return sum;
        return sum + getItemTotalPrice(item);
    }, 0);

    const materialCost = baseMaterialCost + sheetmetalUplift;

    console.log(`[Pricing Debug] CUBIC Subtotal: ${cubicSubtotal.toFixed(2)}`);
    console.log(`[Pricing Debug] Sheetmetal Subtotal: ${sheetmetalSubtotal.toFixed(2)}`);
    console.log(`[Pricing Debug] Sheetmetal Uplift: ${sheetmetalUplift.toFixed(2)}`);
    console.log(`[Pricing Debug] Material Cost (inc uplift): ${materialCost.toFixed(2)}`);

    const labourHours = items.reduce((sum, item) => {
        if (item.subcategory === 'Price Adjustment') return sum;
        return sum + (item.labourHours * getQty(item));
    }, 0);

    const labourRate = settings.labourRate || 0;
    const labourCost = labourHours * labourRate;
    const consumablesCost = materialCost * settings.consumablesPct;
    const costBase = materialCost + labourCost + consumablesCost;
    const overheadAmount = costBase * settings.overheadPct;
    const engineeringCost = costBase * settings.engineeringPct;
    const totalCost = costBase + overheadAmount + engineeringCost;

    const marginFactor = 1 - settings.targetMarginPct;
    const preAdjustmentSellPrice = marginFactor > 0 ? totalCost / marginFactor : totalCost;

    const priceAdjustmentsTotal = items.reduce((sum, item) => {
        if (item.subcategory === 'Price Adjustment') {
            const up = Number(item.unitPrice) || 0;
            const q = Number(item.quantity) || 0;
            return sum + (up * q);
        }
        return sum;
    }, 0);

    const sellPrice = preAdjustmentSellPrice + priceAdjustmentsTotal;

    const rInc = settings.roundingIncrement;
    const preAdjustmentRounded = (rInc && rInc > 0) ? Math.round(preAdjustmentSellPrice / rInc) * rInc : preAdjustmentSellPrice;
    const sellPriceRounded = preAdjustmentRounded + priceAdjustmentsTotal;
    const profit = sellPriceRounded - totalCost;

    return {
        baseMaterialCost,
        materialCost,
        labourHours,
        labourCost,
        consumablesCost,
        costBase,
        overheadAmount,
        engineeringCost,
        totalCost,
        profit,
        sellPrice,
        sellPriceRounded,
        sheetmetalSubtotal,
        sheetmetalUplift,
        cubicSubtotal
    };
}

export function calculateQuoteTotals(boards: PricingBoard[], settings: PricingSettings): { boardTotals: Record<string, PricingBoardTotals>, grandTotals: PricingGrandTotals } {
    const allBoardTotals: Record<string, PricingBoardTotals> = {};
    const boardResults = boards.map(board => {
        let config: any = {};
        if (board.config) {
            try {
                config = typeof board.config === 'string' ? JSON.parse(board.config) : board.config;
            } catch { /* ignore */ }
        }
        const isBoardCustom = config?.enclosureType === 'Custom';
        const totals = calculateBoardTotals(board.items || [], settings, isBoardCustom);
        if (board.id) {
            allBoardTotals[board.id] = totals;
        }
        return totals;
    });

    const grandTotalBase = boardResults.reduce((acc, curr) => ({
        baseMaterialCost: acc.baseMaterialCost + curr.baseMaterialCost,
        materialCost: acc.materialCost + curr.materialCost,
        labourHours: acc.labourHours + curr.labourHours,
        labourCost: acc.labourCost + curr.labourCost,
        consumablesCost: acc.consumablesCost + curr.consumablesCost,
        costBase: acc.costBase + curr.costBase,
        overheadAmount: acc.overheadAmount + curr.overheadAmount,
        engineeringCost: acc.engineeringCost + curr.engineeringCost,
        totalCost: acc.totalCost + curr.totalCost,
        profit: acc.profit + curr.profit,
        sellPrice: acc.sellPrice + curr.sellPrice,
        sellPriceRounded: acc.sellPriceRounded + curr.sellPriceRounded,
        sheetmetalSubtotal: acc.sheetmetalSubtotal + curr.sheetmetalSubtotal,
        sheetmetalUplift: acc.sheetmetalUplift + curr.sheetmetalUplift,
        cubicSubtotal: acc.cubicSubtotal + curr.cubicSubtotal
    }), {
        baseMaterialCost: 0, materialCost: 0, labourHours: 0, labourCost: 0, consumablesCost: 0,
        costBase: 0, overheadAmount: 0, engineeringCost: 0, totalCost: 0, profit: 0,
        sellPrice: 0, sellPriceRounded: 0, sheetmetalSubtotal: 0, sheetmetalUplift: 0, cubicSubtotal: 0
    });

    const gst = grandTotalBase.sellPriceRounded * settings.gstPct;
    const finalSellPrice = grandTotalBase.sellPriceRounded + gst;

    const grandTotals = {
        ...grandTotalBase,
        gst,
        finalSellPrice
    };

    return { boardTotals: allBoardTotals, grandTotals };
}
