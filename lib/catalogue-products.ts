import type { Prisma, PrismaClient } from '@prisma/client';
import { groupBrands, spellingsFor } from './catalogue-brands';
import { noBrand } from './catalogue-query';
import type { CatalogueQuery } from './catalogue-query';

const select = {
  id: true, brand: true, partNumber: true, description: true, category: true, subcategory: true,
  unitPrice: true, labourHours: true, notes: true, meterType: true, updatedAt: true,
} satisfies Prisma.CatalogItemSelect;

type Filter = 'brand' | 'category' | 'subcategory';

function filters(query: CatalogueQuery, omit: Filter[] = []): Prisma.CatalogItemWhereInput {
  const and: Prisma.CatalogItemWhereInput[] = [];
  if (query.search) {
    const contains = { contains: query.search, mode: 'insensitive' as const };
    and.push({ OR: [{ partNumber: contains }, { description: contains }, { subcategory: contains }, { category: contains }] });
  }
  if (query.brand && !omit.includes('brand')) {
    and.push(query.brand === noBrand
      ? { OR: [{ brand: null }, { brand: '' }] }
      : { brand: { in: spellingsFor(query.brand) } });
  }
  if (query.category && !omit.includes('category')) and.push({ category: query.category });
  if (query.subcategory && !omit.includes('subcategory')) {
    and.push({ OR: [{ subcategory: query.subcategory }, { subcategory: { startsWith: query.subcategory + ' > ' } }] });
  }
  return { AND: and };
}

function ordering(query: CatalogueQuery): Prisma.CatalogItemOrderByWithRelationInput[] {
  const field = query.sort ?? 'partNumber';
  const nullable = field === 'partNumber' || field === 'brand' || field === 'category';
  return [
    { [field]: nullable ? { sort: query.direction, nulls: 'last' } : query.direction },
    { id: 'asc' },
  ];
}

export async function listProducts(db: Pick<PrismaClient, 'catalogItem'>, query: CatalogueQuery) {
  const where = filters(query);
  // Without an explicit sort, exact part-number matches lead the results.
  const exact: Prisma.CatalogItemWhereInput | null = query.search && !query.sort
    ? { partNumber: { equals: query.search, mode: 'insensitive' } } : null;
  const [total, exactTotal] = await Promise.all([
    db.catalogItem.count({ where }),
    exact ? db.catalogItem.count({ where: { AND: [where, exact] } }) : 0,
  ]);
  const pages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, pages);
  const skip = (page - 1) * query.pageSize;
  const orderBy = ordering(query);

  const leading = exact && skip < exactTotal
    ? await db.catalogItem.findMany({ where: { AND: [where, exact] }, orderBy, skip, take: query.pageSize, select })
    : [];
  const rest = leading.length < query.pageSize
    ? await db.catalogItem.findMany({
      // `NOT equals` alone would drop rows with a null part number.
      where: exact ? { AND: [where, { OR: [{ partNumber: null }, { NOT: exact }] }] } : where,
      orderBy, skip: Math.max(0, skip - exactTotal), take: query.pageSize - leading.length, select,
    })
    : [];

  const [brandRows, categoryRows, subcategoryRows, allBrands] = await Promise.all([
    db.catalogItem.groupBy({ by: ['brand'], where: filters(query, ['brand']), _count: { _all: true } }),
    db.catalogItem.groupBy({ by: ['category'], where: filters(query, ['category', 'subcategory']), _count: { _all: true } }),
    db.catalogItem.groupBy({ by: ['subcategory'], where: filters(query, ['subcategory']), _count: { _all: true } }),
    db.catalogItem.groupBy({ by: ['brand'], _count: { _all: true } }),
  ]);

  const paths = new Map<string, number>();
  for (const row of subcategoryRows) {
    const parts = row.subcategory?.split(' > ') ?? [];
    parts.forEach((_, index) => {
      const path = parts.slice(0, index + 1).join(' > ');
      paths.set(path, (paths.get(path) ?? 0) + row._count._all);
    });
  }
  const catalogue = groupBrands(allBrands.map(row => ({ brand: row.brand, count: row._count._all })));

  return {
    items: [...leading, ...rest],
    total, page, pageSize: query.pageSize,
    brands: groupBrands(brandRows.map(row => ({ brand: row.brand, count: row._count._all }))),
    categories: categoryRows.flatMap(row => row.category ? [{ value: row.category, count: row._count._all }] : [])
      .sort((a, b) => a.value.localeCompare(b.value)),
    subcategories: [...paths].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value)),
    summary: {
      products: catalogue.reduce((sum, group) => sum + group.count, 0),
      manufacturers: catalogue.filter(group => group.name !== null).length,
    },
    /** Every stored spelling, for brand management. */
    catalogue,
  };
}

export type ProductList = Awaited<ReturnType<typeof listProducts>>;
export type Product = ProductList['items'][number];
