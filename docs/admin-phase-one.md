# Q2C administration phase one

## Existing architecture

Q2C had 16 App Router administration pages with a shared application navbar and a separate card index at `/admin`. The proxy gates administration pages and APIs to ADMIN. Individual APIs also enforce their existing role or permission checks. The admin pages manage team access, catalogue configuration, costing, templates, Pipedrive, AI, analytics, audit, backup and reset. The Basics and Busbars editors share `components/Admin/CatalogManager.tsx`. The old `/admin/settings` page also edits automatic inclusion for Basics. It remains addressable and Basics is the single navigation entry for that work.

The new segment layout keeps the application navbar and adds grouped links, a sticky desktop rail with a saved preference, and a mobile navigation sheet. The overview prioritises routine work in one compact table alongside maintenance shortcuts. Its hierarchy comes from the estimating workspace, using Inter, slate surfaces, even text sizes and restrained blue for current and focused states. The reusable layer provides headers, a toolbar wrapper, tables and route loading and error states. The audit log uses the shared empty and loading states as an example. Existing modules remain usable under their existing URLs.

## External catalogues next phase

The current `/admin/catalog` route renders `components/Catalog/CatalogManager.tsx`. It combines brand inventory, catalogue search, Excel parsing and mapping, compare and upload, brand export and deletion, and category maintenance. Catalogue imports already record `CatalogImport` entries. Supplier reconciliation currently has a separate read-only CLI and private preview report.

Keep `/admin/catalog` as the entry point with four URL-addressable views.

| View | Scope |
| --- | --- |
| Products | Make a server-paginated product table the default. Filter by manufacturer, reference, category, source and lifecycle. In details, show manufacturer fields, Chadwick-managed fields and field overrides beside each other. Preserve exact part numbers and existing catalogue IDs. Keep bulk deletion and category maintenance out of routine editing. |
| Supplier synchronisation | Show configured sources, scope, latest preview and its coverage. Review proposed changes, identity conflicts, discontinued items, replacements and stale previews before an authorised approval step. Keep price and activation approvals explicit. Confirm Schneider limits and retention conditions before expanding beyond controlled preview queries. |
| Excel imports | Retain internal and non-Schneider imports. Use the existing upload, mapping and compare steps in a focused sequence, with clear counts for new, changed, unchanged and blocked rows before confirmation. Preserve Excel exports in Products. |
| History | Show Excel import records and future supplier runs by actor, date, supplier and result. Link to permitted previews and approval events. Keep confidential price data and reports behind the appropriate access checks. |

Use the existing permissions and server-side checks when exposing each operation. Start with product browsing and import history, then surface supplier previews after data and access rules are confirmed.

## Phase-one audit

Chromium was tested with synthetic sessions and catalogue fixture data. The overview fitted at 320, 390, 768 and 1440 pixels, and the External Catalogues upload view fitted at 390 pixels. The audit caught and prompted fixes for fragment history after using the skip link, tablet overflow in the application navbar, and the narrow Excel import step indicator.

| Area | Result |
| --- | --- |
| Accessibility | 3/4. Scoped axe scans reported zero violations in the overview, desktop navigation and mobile drawer. Keyboard navigation, Escape, focus return, sidebar preference after reload and browser Back passed. Physical devices and assistive technologies were outside this check. |
| Performance | 3/4. The overview reads a local route list. There are no new runtime dependencies or business-data requests. No performance profile was recorded for the legacy modules. |
| Theming | 3/4. The shell inherits the workspace's Inter typography and light slate and blue palette. Dark mode was outside this check. |
| Responsive layout | 4/4 for the tested shell, overview and initial catalogue upload view. Dense tables and populated forms in other modules remain candidates for their own pass. |
| Implementation integrity | 4/4 for the scoped phase-one components. Impeccable's source detector reported zero findings. Existing shadcn Button, Sheet, Tooltip and Alert components were reused, and the New York Table was taken from the official registry. |

Authenticated administrators received HTTP 200 for direct links to External Catalogues, Legacy Catalogue Settings and Audit Log. The estimator page request redirected and the estimator admin API request returned HTTP 403. The unauthenticated page request redirected to sign-in. The browser audit exercised fixture reads and navigation only.

## Changed files

- `app/admin/layout.tsx`, `page.tsx`, `loading.tsx` and `error.tsx` provide the shared route chrome and state boundaries.
- `app/admin/audit/page.tsx`, `basics/page.tsx`, `busbars/page.tsx` and `catalog/page.tsx` adopt shared presentation where appropriate.
- `components/Admin/AdminShell.tsx`, `AdminNavigation.tsx`, `AdminPrimitives.tsx`, `lib/admin-navigation.ts` and `components/ui/table.tsx` hold the reusable layout and navigation.
- `components/Shared/Navbar.tsx` switches to its compact menu earlier on admin routes. `components/Catalog/CatalogManager.tsx` wraps the existing import step indicator on narrow screens.
- `tests/regression/29-admin-navigation.test.ts` covers route inventory, current links, accessible primitives, shared layout and page/API role enforcement.
