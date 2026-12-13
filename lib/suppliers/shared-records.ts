import type { Prisma } from '@prisma/client';
import { schneiderManufacturer } from '../catalogue-brands';

/**
 * The supplier and manufacturer rows are shared by every Schneider writer, so two first writes can arrive together.
 * `skipDuplicates` inserts with ON CONFLICT DO NOTHING, which waits for the other insert instead of failing on it.
 */
export async function ensureSupplier(db: Pick<Prisma.TransactionClient, 'supplier'>) {
  const key = 'schneider-electric';
  await db.supplier.createMany({ data: [{ key, name: 'Schneider Electric' }], skipDuplicates: true });
  return db.supplier.findUniqueOrThrow({ where: { key } });
}

export async function ensureManufacturer(db: Pick<Prisma.TransactionClient, 'manufacturer'>) {
  const key = schneiderManufacturer.manufacturerKey;
  await db.manufacturer.createMany({ data: [{ key, name: 'Schneider Electric' }], skipDuplicates: true });
  return db.manufacturer.findUniqueOrThrow({ where: { key } });
}
