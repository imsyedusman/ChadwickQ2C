const textFields = ['description', 'category', 'subcategory', 'meterType', 'notes'] as const;
const numberFields = ['unitPrice', 'labourHours'] as const;

type Editable = Record<(typeof textFields)[number], string | null> & Record<(typeof numberFields)[number], number> & { description: string };
export type ProductDraft = Record<(typeof textFields)[number] | (typeof numberFields)[number], string>;

export function productDraft(product: Editable): ProductDraft {
  return Object.fromEntries([...textFields, ...numberFields].map(field => [field, String(product[field] ?? '')])) as ProductDraft;
}

/** The fields that differ from the stored product, ready for `PUT /api/catalog/[id]`. */
export function productChanges(product: Editable, draft: ProductDraft) {
  const changes: Record<string, string | number> = {};
  if (!draft.description.trim()) return { changes, error: 'Description is required.' };
  for (const field of textFields) {
    if (draft[field] !== (product[field] ?? '')) changes[field] = draft[field];
  }
  for (const field of numberFields) {
    const value = Number(draft[field]);
    if (!draft[field].trim() || !Number.isFinite(value) || value < 0) {
      return { changes, error: `${field === 'unitPrice' ? 'Unit price' : 'Labour hours'} must be zero or more.` };
    }
    if (value !== product[field]) changes[field] = value;
  }
  return { changes, error: null as string | null };
}
