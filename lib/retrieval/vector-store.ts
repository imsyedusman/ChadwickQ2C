import type { CatalogItem, PrismaClient } from '@prisma/client';
import { planEmbeddingWork, type EmbeddableProduct } from './embedding-content';
import type { SemanticSource } from './hybrid';
import type { EmbeddingProvider } from './providers';

type RawDatabase = Pick<PrismaClient, '$queryRawUnsafe' | '$executeRawUnsafe' | 'catalogItem'>;

/** Splits a plain SQL script (no dollar quoting) into the statements Prisma can execute one at a time. */
export const statements = (sql: string) => sql.replace(/^\s*--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean);

/** pgvector storage in the optional `retrieval` schema. All values are bound parameters. */
export function pgVectorStore(db: RawDatabase, provider: EmbeddingProvider) {
  const literal = (vector: number[]) => `[${vector.join(',')}]`;

  async function ready(): Promise<boolean> {
    const [table] = await db.$queryRawUnsafe<{ present: boolean }[]>(`select to_regclass('retrieval.product_embedding') is not null as present`);
    if (!table?.present) return false;
    const [rows] = await db.$queryRawUnsafe<{ present: boolean }[]>('select exists(select 1 from retrieval.product_embedding where model = $1) as present', provider.model);
    return Boolean(rows?.present);
  }

  return {
    /**
     * Embeds only new or changed rows. `maxProducts` is required so a caller cannot embed a whole catalogue by
     * accident. `removeMissing` is only safe when `products` is the complete set that should be searchable.
     */
    async sync(products: readonly EmbeddableProduct[], options: { maxProducts: number; removeMissing?: boolean; batchSize?: number }) {
      if (products.length > options.maxProducts) throw new Error(`Refusing to embed: ${products.length} products is more than ${options.maxProducts}`);
      const existing = await db.$queryRawUnsafe<{ catalogue_id: string; content_hash: string }[]>(
        'select catalogue_id, content_hash from retrieval.product_embedding where model = $1', provider.model);
      const plan = planEmbeddingWork(products, new Map(existing.map(row => [row.catalogue_id, row.content_hash])), provider.model, provider.dimensions);
      let tokens = 0;
      const size = options.batchSize ?? 96;
      for (let start = 0; start < plan.embed.length; start += size) {
        const batch = plan.embed.slice(start, start + size);
        const result = await provider.embed(batch.map(entry => entry.text));
        tokens += result.tokens;
        for (const [index, entry] of batch.entries()) {
          await db.$executeRawUnsafe(
            `insert into retrieval.product_embedding (catalogue_id, model, content_hash, embedding) values ($1, $2, $3, $4::text::retrieval.vector)
             on conflict (catalogue_id, model) do update set content_hash = excluded.content_hash, embedding = excluded.embedding, updated_at = now()`,
            entry.id, provider.model, entry.hash, literal(result.vectors[index]));
        }
      }
      const removed = options.removeMissing ? plan.remove : [];
      for (const id of removed) await db.$executeRawUnsafe('delete from retrieval.product_embedding where catalogue_id = $1 and model = $2', id, provider.model);
      return { embedded: plan.embed.length, removed: removed.length, unchanged: plan.unchanged, tokens };
    },

    semanticSource(): SemanticSource<CatalogItem> {
      return {
        available: ready,
        async nearest(query, limit, signal) {
          const { vectors } = await provider.embed([query], signal);
          // The join drops vectors whose catalogue row no longer exists.
          const near = await db.$queryRawUnsafe<{ id: string }[]>(
            `select c.id from retrieval.product_embedding e join "CatalogItem" c on c.id = e.catalogue_id
             where e.model = $1 order by e.embedding operator(retrieval.<=>) $2::text::retrieval.vector limit $3::int`,
            provider.model, literal(vectors[0]), limit);
          const rows = new Map((await db.catalogItem.findMany({ where: { id: { in: near.map(row => row.id) } } })).map(row => [row.id, row]));
          return near.map(row => rows.get(row.id)).filter((row): row is CatalogItem => Boolean(row));
        },
      };
    },
  };
}
