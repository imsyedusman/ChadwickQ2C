# Q2C administration phase one

## Existing architecture

Q2C had 16 App Router administration pages with a shared application navbar and a separate card index at `/admin`. The proxy gates administration pages and APIs to ADMIN. Individual APIs also enforce their existing role or permission checks. The admin pages manage team access, catalogue configuration, costing, templates, Pipedrive, AI, analytics, audit, backup and reset. The Basics and Busbars editors share `components/Admin/CatalogManager.tsx`. The old `/admin/settings` page also edits automatic inclusion for Basics. It remains addressable and Basics is the single navigation entry for that work.

The new segment layout keeps the application navbar and adds grouped links, a sticky desktop rail with a saved preference, and a mobile navigation sheet. The workspace sits in the same centred container as the application navbar, split about one quarter navigation to three quarters content. The overview shows the current setup, recent catalogue imports and recent activity, read from the database. Its hierarchy comes from the estimating workspace, using Inter, slate surfaces, even text sizes and restrained blue for current and focused states. The reusable layer provides headers, a toolbar wrapper, tables and route loading and error states. The audit log uses the shared empty and loading states as an example. Existing modules remain usable under their existing URLs.

## External catalogues

`/admin/catalog` has four URL-addressable views (`?view=products|sync|imports|history`). Products is the default.

| View | Behaviour |
| --- | --- |
| Products | Server-side search, sort, filtering and pagination (50 rows) through `/api/admin/catalogue/products`. Filters cover manufacturer, category and subcategory. A panel edits or deletes one product. Brand export, per-spelling deletion and category maintenance sit under Manage brands. |
| Supplier sync | Read-only Schneider preview of up to 20 references, with settings check, token test, progress, cancellation, lifecycle findings and per-field decisions. Decisions are not saved and nothing is written to products. |
| Excel imports | The existing upload, column mapping, comparison and confirmation sequence. |
| History | `CatalogImport` rows, with 500-row batches read as one import, and `CATALOGUE` audit entries. |

Manufacturer spellings are grouped by the reviewed list in `lib/catalogue-brands.ts`. Stored values are unchanged. Add a spelling there only after checking it names the same manufacturer.

Not built: applying supplier changes, price updates, scheduled synchronisation and saved or stale previews. The `20261211_supplier_foundation` migration is separate and a preview works without it. Confirm Schneider limits and retention conditions before going further.

## Phase-one audit

Chromium was tested with synthetic sessions and catalogue fixture data. The overview fitted at 320, 390, 768 and 1440 pixels, and the External Catalogues upload view fitted at 390 pixels. The audit caught and prompted fixes for fragment history after using the skip link, tablet overflow in the application navbar, and the narrow Excel import step indicator.

| Area | Result |
| --- | --- |
| Accessibility | 3/4. Scoped axe scans reported zero violations in the overview, desktop navigation and mobile drawer. Keyboard navigation, Escape, focus return, sidebar preference after reload and browser Back passed. Physical devices and assistive technologies were outside this check. |
| Performance | 3/4. The overview now runs read-only database queries on each load. There are no new runtime dependencies. No performance profile was recorded for the legacy modules. |
| Theming | 3/4. The shell inherits the workspace's Inter typography and light slate and blue palette. Dark mode was outside this check. |
| Responsive layout | 4/4 for the tested shell, overview and initial catalogue upload view. Dense tables and populated forms in other modules remain candidates for their own pass. |
| Implementation integrity | 4/4 for the scoped phase-one components. Impeccable's source detector reported zero findings. Existing shadcn Button, Sheet, Tooltip and Alert components were reused, and the New York Table was taken from the official registry. |

Authenticated administrators received HTTP 200 for direct links to External Catalogues, Legacy Catalogue Settings and Audit Log. The estimator page request redirected and the estimator admin API request returned HTTP 403. The unauthenticated page request redirected to sign-in. The browser audit exercised fixture reads and navigation only.

## Changed files

- `app/admin/layout.tsx`, `page.tsx`, `loading.tsx` and `error.tsx` provide the shared route chrome and state boundaries.
- `app/admin/audit/page.tsx`, `basics/page.tsx`, `busbars/page.tsx` and `catalog/page.tsx` adopt shared presentation where appropriate.
- `components/Admin/AdminShell.tsx`, `AdminNavigation.tsx`, `AdminPrimitives.tsx`, `lib/admin-navigation.ts` and `components/ui/table.tsx` hold the reusable layout and navigation.
- `components/Shared/Navbar.tsx` switches to its compact menu earlier on admin routes. The catalogue views live in `components/Catalogue/`.
- `tests/regression/29-admin-navigation.test.ts` covers route inventory, current links, accessible primitives, shared layout and page/API role enforcement.
