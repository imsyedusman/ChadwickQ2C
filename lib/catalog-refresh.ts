import { createHash } from 'node:crypto';
import { calculateBusbarUnitPrice } from './pricing';

export interface RefreshItem {
  id: string; name: string; description: string | null; subcategory: string | null;
  unitPrice: number; labourHours: number; quantity: number;
}
export interface RefreshCatalogue {
  id: string; partNumber: string | null; description: string; subcategory: string | null; category: string | null;
  unitPrice: number; labourHours: number; isCopperPriced: boolean; totalCopperWeightKgPerMeter: number | null;
}
export interface RefreshLine {
  itemId: string; name: string; quantity: number; oldUnitPrice: number; newUnitPrice: number; oldLabourHours: number; newLabourHours: number;
  descriptionChanged: boolean; newDescription: string; newSubcategory: string | null; materialDelta: number; labourHoursDelta: number;
  /** A missing catalogue price is never written as zero. The line keeps its price. */
  held: 'MISSING_PRICE' | null;
}
export interface RefreshMetadata { itemId: string; description: string; subcategory: string | null }

const changed = (a: number, b: number) => Math.abs(a - b) > 0.001;
const round = (value: number) => Math.round(value * 1e6) / 1e6;

/** Pure plan for Refresh Catalogue Prices. The route applies exactly what it previews. */
export function planRefresh({ items, catalogue, copperPrice, isFormulaPriced }: {
  items: readonly RefreshItem[]; catalogue: readonly RefreshCatalogue[]; copperPrice: number; isFormulaPriced: (name: string) => boolean;
}) {
  const byPart = new Map<string, RefreshCatalogue[]>();
  for (const row of catalogue) if (row.partNumber) byPart.set(row.partNumber, [...(byPart.get(row.partNumber) ?? []), row]);
  const lines: RefreshLine[] = [];
  const metadata: RefreshMetadata[] = [];
  for (const item of items) {
    const matches = byPart.get(item.name);
    if (matches?.length !== 1) continue;
    const match = matches[0];
    if (isFormulaPriced(item.name)) {
      if (item.description !== match.description || item.subcategory !== match.subcategory) {
        metadata.push({ itemId: item.id, description: match.description, subcategory: match.subcategory });
      }
      continue;
    }
    const catalogueUnit = match.isCopperPriced
      ? calculateBusbarUnitPrice({ category: match.category, subcategory: match.subcategory, partNumber: match.partNumber,
        totalCopperWeightKgPerMeter: match.totalCopperWeightKgPerMeter, isCopperPriced: true, unitPrice: match.unitPrice }, { copperPrice }).toNumber()
      : match.unitPrice;
    const held = !Number.isFinite(catalogueUnit) || catalogueUnit <= 0 ? 'MISSING_PRICE' as const : null;
    const newUnitPrice = held ? item.unitPrice : catalogueUnit;
    const descriptionChanged = item.description !== match.description;
    if (!held && !changed(item.unitPrice, newUnitPrice) && !changed(item.labourHours, match.labourHours) && !descriptionChanged) continue;
    lines.push(line(item, match, newUnitPrice, descriptionChanged, held));
  }
  const digest = createHash('sha256').update(JSON.stringify([lines, metadata])).digest('hex');
  return { lines, metadata, digest };
}

function line(item: RefreshItem, match: RefreshCatalogue, newUnitPrice: number, descriptionChanged: boolean, held: RefreshLine['held']): RefreshLine {
  return {
    itemId: item.id, name: item.name, quantity: item.quantity, oldUnitPrice: item.unitPrice, newUnitPrice,
    oldLabourHours: item.labourHours, newLabourHours: match.labourHours, descriptionChanged, newDescription: match.description,
    newSubcategory: match.subcategory, materialDelta: round((newUnitPrice - item.unitPrice) * item.quantity),
    labourHoursDelta: round((match.labourHours - item.labourHours) * item.quantity), held,
  };
}
