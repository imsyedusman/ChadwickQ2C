export const catalogueViews = ['products', 'sync', 'pricing', 'imports', 'history'] as const;
export type CatalogueView = (typeof catalogueViews)[number];
