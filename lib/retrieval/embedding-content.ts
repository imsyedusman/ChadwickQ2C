import { createHash } from 'node:crypto';

/** Bump when the text layout changes, so stored vectors are regenerated. */
export const EMBEDDING_TEMPLATE_VERSION = 1;

export interface EmbeddableProduct {
  id: string;
  partNumber?: string | null;
  brand?: string | null;
  category?: string | null;
  subcategory?: string | null;
  description: string;
  deviceType?: string | null;
  specifications?: readonly { label: string; value: string }[];
}

/**
 * The only text ever sent to an embedding provider. An explicit list of descriptive fields: prices, costs, labour
 * and notes cannot reach it by being present on the row.
 */
export function embeddingText(product: EmbeddableProduct): string {
  return [
    product.brand, product.partNumber, product.deviceType,
    [product.category, product.subcategory].filter(Boolean).join(' > '),
    product.description,
    ...(product.specifications ?? []).map(spec => `${spec.label}: ${spec.value}`),
  ].map(part => part?.trim()).filter(Boolean).join('\n').slice(0, 2000);
}

export function embeddingHash(text: string, model: string, dimensions: number): string {
  return createHash('sha256').update(JSON.stringify([EMBEDDING_TEMPLATE_VERSION, model, dimensions, text])).digest('hex');
}

/** Compares current rows with stored hashes, so only new or changed products are embedded and orphans are removed. */
export function planEmbeddingWork(products: readonly EmbeddableProduct[], stored: ReadonlyMap<string, string>, model: string, dimensions: number) {
  const embed: { id: string; text: string; hash: string }[] = [];
  const seen = new Set<string>();
  for (const product of products) {
    seen.add(product.id);
    const text = embeddingText(product);
    const hash = embeddingHash(text, model, dimensions);
    if (stored.get(product.id) !== hash) embed.push({ id: product.id, text, hash });
  }
  return { embed, remove: [...stored.keys()].filter(id => !seen.has(id)), unchanged: products.length - embed.length };
}
