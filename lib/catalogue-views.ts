export const catalogueViews = ['products', 'sync', 'imports', 'history'] as const;
export type CatalogueView = (typeof catalogueViews)[number];
