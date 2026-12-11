/** Names as stored by scripts/seed-auth.ts. */
export const permissionCategories: Record<string, string[]> = {
  'Quotes': ['quotes:view_all', 'quotes:edit_any', 'quotes:delete'],
  'Catalogue': ['catalog:manage'],
  'User management': ['users:manage', 'roles:manage'],
  'Administration': ['admin:view_analytics', 'audit:view'],
  'System': ['settings:manage'],
};
