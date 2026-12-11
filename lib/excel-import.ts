import { classifyCatalogItem } from './catalog-service';

export type FieldStrategy = 'ALWAYS_UPDATE' | 'FILL_MISSING' | 'IGNORE' | 'PREFER_EXISTING';

export interface ImportItem {
  brand: string;
  category: string;
  subcategory: string;
  partNumber: string;
  description: string;
  unitPrice: number | null;
  labourHours: number | null;
  meterType?: string | null;
}

const fieldAliases: Record<string, string[]> = {
  partNumber: ['Material Reference', 'Part Number', 'Part No', 'Reference'],
  description: ['Description', 'Product Description', 'Desc'],
  unitPrice: ['Price Break 1', 'Unit Price', 'Price', 'Cost', 'Rate'],
  labourHours: ['HOURS', 'Labour', 'Labour Hours', 'Hrs'],
  category1: ['CATEGORY 1', 'Category', 'Cat'],
  category2: ['CATEGORY 2', 'Subcategory', 'Sub'],
  category3: ['CATEGORY 3', 'Detail', 'Type'],
};

export function suggestMapping(headers: readonly string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const [field, aliases] of Object.entries(fieldAliases)) {
    const match = headers.find(header =>
      aliases.some(alias => header.toLowerCase().includes(alias.toLowerCase())) || header.toLowerCase() === field.toLowerCase());
    if (match) mapping[field] = match;
  }
  return mapping;
}

export function mapImportRows(rows: readonly Record<string, unknown>[], mapping: Record<string, string>, manualBrand: string): ImportItem[] {
  const text = (value: unknown) => (value ? String(value) : '');
  return rows.map(row => {
    const partNumber = row[mapping.partNumber];
    const description = row[mapping.description];
    const price = row[mapping.unitPrice];
    const labour = row[mapping.labourHours];
    const classification = classifyCatalogItem(
      text(description), text(partNumber),
      text(row[mapping.category1]), text(row[mapping.category2]), text(row[mapping.category3]),
      manualBrand,
    );
    return {
      brand: classification.brand,
      category: classification.category,
      subcategory: classification.subcategory,
      partNumber: text(partNumber).trim(),
      // Falls back to the part number when the description is missing.
      description: text(description || partNumber).trim(),
      unitPrice: price ? parseFloat(String(price).replace(/[$,]/g, '')) : null,
      labourHours: labour ? parseFloat(String(labour)) : null,
      meterType: classification.meterType,
    };
  }).filter(item => item.partNumber);
}

export function strategiesForImport(strategies: Record<string, FieldStrategy>, mapping: Record<string, string>) {
  const result: Record<string, FieldStrategy> = { ...strategies };
  for (const field of ['description', 'unitPrice', 'labourHours', 'category1', 'category2', 'category3']) {
    if (!mapping[field]) result[field] = 'IGNORE';
  }
  return result;
}
