/** Downloads the existing Excel export for all products, one stored brand or one manufacturer. */
export async function downloadExport(scope: { brand?: string; manufacturer?: string }) {
  const params = new URLSearchParams({ export: 'true', ...scope });
  const response = await fetch('/api/catalog?' + params);
  if (!response.ok) throw new Error('Export failed');
  const url = window.URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `catalog_export_${(scope.brand ?? scope.manufacturer ?? 'all').replace(/[^a-z0-9]/gi, '_').toLowerCase()}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}
