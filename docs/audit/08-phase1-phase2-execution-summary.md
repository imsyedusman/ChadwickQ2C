# 08 — Phase 1 & Phase 2 Execution Summary, Baseline & Remaining Risks

**Completed:** 2026-12-10  
**Scope:** Repository hygiene, isolated disposable PostgreSQL test DB, Phase 1 security fixes, Phase 2 confirmed defect & performance fixes.  
**Preservation Guarantee:** Zero changes to estimating rules, pricing formulas, copper math, sheetmetal uplift, historical quote behaviour, or UI layout.

---

## 1. Repository Hygiene & Secret Scan
- **Tracked Files:** Reduced from **671** to **365** (`305` clutter/dump/debug/temp/backup files + `audit-failures.json` safely untracked via `git rm --cached`; local copies preserved on disk).
- **Updated Exclusion Files:** `.gitignore`, `.dockerignore`, `eslint.config.mjs`, `tsconfig.json`.
- **Full Git History Secret Scan:** Streamed `git log --all -p` across all commits for OpenAI/Stripe keys, AWS keys, Private Keys, GitHub tokens, and Google API keys -> **0 hits (`[]`)**.

---

## 2. Verified Fixes (Phase 1 Security + Phase 2 Defects & Performance)

### Security (Phase 1)
- `lib/api-auth.ts` + `proxy.ts`: Enforced `ADMIN` RBAC on `/api/admin/**` (HTTP 403 JSON) and excluded `/api/public/**` from login redirect for external share links.
- Added `requireAdmin()` to `app/api/admin/backup/quotes/route.ts`, `backup/catalog/route.ts`, `pipedrive-import/route.ts`, `pipedrive/settings/route.ts`, `pipedrive/sync/route.ts`, `app/api/debug-db/route.ts`.
- Added `hasPermission('quotes:delete')` to bulk `DELETE` in `app/api/quotes/route.ts` and `app/api/projects/route.ts`.
- Added `canEditQuote` + ownership checks to `app/api/quotes/bulk-update/route.ts`, `quotes/[id]/boards/[boardId]/route.ts`, `quotes/[id]/items/route.ts`, `quotes/[id]/items/[itemId]/route.ts`, `quotes/[id]/boards/[boardId]/items/route.ts`, `boards/[boardId]/refresh-catalog/route.ts`.
- Replaced open denylist with `ALLOWED_QUOTE_UPDATE_FIELDS` allowlist in `PUT app/api/quotes/[id]/route.ts`.
- Hardened `pages/api/mcp.ts` (fail closed `503` when `MCP_API_KEY` unset; `crypto.timingSafeEqual`).
- Restricted `PUT app/api/settings/route.ts` to `ADMIN` and stripped `pipedriveToken` from response.
- Stripped internal cost/margin/profit/overhead/labourCost from `app/api/public/quote/[token]/route.ts`.
- Hardened `app/api/templates/download/route.ts` (`.docx` allowlist, `path.resolve` prefix check, sanitized `Content-Disposition`).

### Defects & Performance (Phase 2)
- **Quantity & Labour Integrity:** Fixed `Prisma.Decimal` string concatenation (`Number(existingItem.quantity)`) in `boards/[boardId]/items/route.ts`; fixed `labourHours = 0` drop in `items/[itemId]/route.ts`; fixed `aggregateBoardItems` (`lib/board-comparison.ts`) multiplying `labourHours * qty`.
- **Pricing Display Consistency:** Fixed `SlimCostingRail.tsx` to compute gross margin (`profit / sellPriceRounded`); added `computeBusbarPrice` to `BoardComposition.tsx`; switched `app/api/public/quote/[token]/route.ts` to `calculateQuoteTotalsServerSide`.
- **Automation & Cloning Integrity:** Added ATS orphan cleanup to `AutomationService.applyAtsRules` and removed duplicate `applyAdditionalControlWiringRules` call in `applyGeneralControlRules`; cloned `manualQuantity`, `requiredQty`, `dependencySources`, `autoAdded`, `isIncluded`, `mergeable` in quote `revision`, quote `duplicate`, and board `duplicate` routes; fixed unawaited `params.id` in `DELETE boards/[boardId]/route.ts`.
- **Broken Endpoints & Singletons:** Replaced `new PrismaClient()` with `@/lib/prisma` in `lib/automation.ts`, `app/api/templates/route.ts`, `app/api/templates/[id]/route.ts`, `lib/db-health.ts`; fixed `AuditLog.timestamp` and `Role.rolePermissions` queries in `app/api/admin/audit/route.ts` and `permissions/route.ts`; rewrote `app/api/quotes/[id]/export/route.ts` to render and stream a binary `.docx` `Buffer` server-side.
- **Performance:** Batched `enrichItems` + `getGlobalSettings` once per page in `GET /api/quotes` (eliminating 27+ N+1 queries and unused `quote.count()`); eliminated double `enrichItems()` in `GET /api/quotes/[id]`; parallelized `/api/settings` + `/api/quotes/[id]` in `QuoteContext.tsx`.

---

## 3. Verification Results

| Check | Result | Notes |
|---|---|---|
| `npm run test:regression` | **53/53 PASS** | 33 Phase 0 estimating + 9 security + 11 Phase 2 defect/perf tests (`11,132.96 ms`). |
| `tests/integration/run-with-disposable-pg.ps1` | **3/3 PASS** | Ephemeral PostgreSQL 18.4 (`127.0.0.1:55432/q2c_test`), `prisma db push` (`523 ms`), full automation + ATS orphan cleanup + server pricing + revisions (`6,258.94 ms`). |
| `npx tsc --noEmit` | **PASS (0 errors)** | Clean across all application and test files. |
| `npm run build` | **PASS (exit 0)** | Next.js `16.1.2` Turbopack production build. |
| `npm run lint` | **1,043 problems (680 errors, 363 warnings)** | Down from `1,326` (`898` errors) after excluding `scratch/`, `tmp/`, `scripts/`; remaining errors are pre-existing `@typescript-eslint/no-explicit-any` and `no-unused-vars` in legacy `app/`, `components/`, `lib/`. |

---

## 4. Remaining Unresolved Risks
1. **Remaining Application ESLint Debt:** `680` pre-existing `@typescript-eslint/no-explicit-any` errors in `app/`, `components/`, `lib/`, and `tests/`.
2. **Deferred Structural Pricing/Schema Items (Intentional Phase 3+):** `Board.isOptional`, `Quote.globalDiscount`, `Quote.globalContingency`, `Item.isIncluded`, `settingsSnapshot` separation from `mccbOverrides`, `decimal.js` migration, and `GET /api/quotes` persisted summary totals.
3. **Full HTTP End-to-End Test Coverage:** API routes are verified by source-level security assertions, TypeScript, Next.js build, and DB-layer integration tests; spinning up a live Next.js test server for HTTP-level RBAC/IDOR integration tests remains a valuable Phase 3 addition.
