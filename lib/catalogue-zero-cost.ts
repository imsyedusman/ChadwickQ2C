import { Prisma, type PrismaClient } from '@prisma/client';

export class ZeroCostError extends Error {
  constructor(readonly code: 'NOT_FOUND' | 'NOT_ZERO' | 'COMPOSITE' | 'REASON_REQUIRED') { super(code); this.name = 'ZeroCostError'; }
}

type Db = Pick<PrismaClient, 'catalogItem' | 'catalogueZeroCostDecision'>;

/** Zero-cost products nobody has reviewed. Composites are excluded: they are priced from their components. */
export async function listAmbiguousZeros(db: Pick<PrismaClient, 'catalogItem'>, { take = 50 }: { take?: number } = {}) {
  const where: Prisma.CatalogItemWhereInput = { unitPrice: 0, components: { equals: Prisma.DbNull }, zeroCostDecision: { is: null } };
  const [total, rows] = await Promise.all([
    db.catalogItem.count({ where }),
    db.catalogItem.findMany({ where, take: Math.min(Math.max(take, 1), 100_000), orderBy: [{ category: 'asc' }, { partNumber: 'asc' }, { id: 'asc' }],
      select: { id: true, brand: true, partNumber: true, description: true, category: true, updatedAt: true } }),
  ]);
  return { total, rows };
}

/** Records a decision. It never changes a price, a quote line or any calculation. */
export async function decideZeroCost(db: Db, actor: string, { catalogueId, intentional, reason }: { catalogueId: string; intentional: boolean; reason: string }) {
  const trimmed = reason.trim();
  if (!trimmed || trimmed.length > 500) throw new ZeroCostError('REASON_REQUIRED');
  const row = await db.catalogItem.findUnique({ where: { id: catalogueId }, select: { unitPrice: true, components: true } });
  if (!row) throw new ZeroCostError('NOT_FOUND');
  if (row.unitPrice !== 0) throw new ZeroCostError('NOT_ZERO');
  if (row.components !== null) throw new ZeroCostError('COMPOSITE');
  return db.catalogueZeroCostDecision.upsert({
    where: { catalogueId }, create: { catalogueId, intentional, reason: trimmed, actorId: actor },
    update: { intentional, reason: trimmed, actorId: actor, decidedAt: new Date() },
  });
}
