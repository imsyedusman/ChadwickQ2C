export const sortFields = ['partNumber', 'description', 'brand', 'category', 'unitPrice', 'labourHours', 'updatedAt'] as const;
export type SortField = (typeof sortFields)[number];
export const noBrand = '__none';
export const defaultPageSize = 50;
const maxPageSize = 200;

export interface CatalogueQuery {
  search: string;
  brand: string;
  category: string;
  subcategory: string;
  /** `null` means relevance while searching, part number otherwise. */
  sort: SortField | null;
  direction: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

function positive(value: string | null, fallback: number): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

export function parseCatalogueQuery(params: Pick<URLSearchParams, 'get'>): CatalogueQuery {
  const text = (name: string) => (params.get(name) ?? '').trim().slice(0, 200);
  const sort = params.get('sort') as SortField;
  return {
    search: text('search'),
    brand: text('brand'),
    category: text('category'),
    subcategory: text('subcategory'),
    sort: sortFields.includes(sort) ? sort : null,
    direction: params.get('direction') === 'desc' ? 'desc' : 'asc',
    page: positive(params.get('page'), 1),
    pageSize: Math.min(positive(params.get('pageSize'), defaultPageSize), maxPageSize),
  };
}

export function catalogueSearchParams(query: CatalogueQuery): URLSearchParams {
  const params = new URLSearchParams();
  for (const name of ['search', 'brand', 'category', 'subcategory'] as const) {
    if (query[name]) params.set(name, query[name]);
  }
  if (query.sort) params.set('sort', query.sort);
  if (query.direction === 'desc') params.set('direction', 'desc');
  if (query.page > 1) params.set('page', String(query.page));
  if (query.pageSize !== defaultPageSize) params.set('pageSize', String(query.pageSize));
  return params;
}
