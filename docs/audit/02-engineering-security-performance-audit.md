# 02 — Engineering, Automation, Pricing, Database, Security & Performance Audit

All findings below are verified directly against source files in `ChadwickQ2C` (`file:line`). Previous audit findings have been re-verified and expanded.

---

## 1. P0 — Critical (Security, Financial Integrity, Broken Production Paths)

### 1.1 Security Vulnerabilities

1. **`/api/admin/**` Middleware RBAC Bypass (`proxy.ts:31-36`)**
   - `proxy.ts` enforces `userRole !== "ADMIN"` only on `pathname.startsWith("/admin")`, **not** `/api/admin`.
   - Any authenticated `VIEWER` or `ESTIMATOR` can call:
     - `app/api/admin/backup/quotes/route.ts:5-162` (zero auth checks — full quote dump via `GET`, destructive overwrite/delete of all quotes/boards via `POST`).
     - `app/api/admin/backup/catalog/route.ts:6-201` (zero auth checks — full catalog dump via `GET`, wipe/replace via `POST` `clearBeforeImport: true`).
     - `app/api/admin/pipedrive-import/route.ts:69-141` (zero auth checks on `GET`, `POST`, and `DELETE`).
     - `app/api/admin/pipedrive/settings/route.ts:6-64` & `app/api/admin/pipedrive/sync/route.ts:7-13` (session check only — any `VIEWER` can overwrite `Settings.pipedriveToken` or trigger full sync).

2. **Bulk Delete, Bulk Update & Item/Board IDOR Authorization Bypasses**
   - `app/api/quotes/route.ts:315-336` (`DELETE`) and `app/api/projects/route.ts:294-316` (`DELETE`): check `if (!session)` only — any `VIEWER` can permanently `deleteMany` arbitrary quotes/projects.
   - `app/api/quotes/bulk-update/route.ts:6-55` (`PATCH`): checks `if (!session)` only — any `VIEWER` can mutate arbitrary quote/project statuses.
   - `app/api/quotes/[id]/items/route.ts`, `app/api/quotes/[id]/items/[itemId]/route.ts`, `app/api/quotes/[id]/boards/[boardId]/route.ts`, `app/api/quotes/[id]/boards/[boardId]/items/route.ts`, `app/api/boards/[boardId]/refresh-catalog/route.ts`: **zero session/RBAC/ownership checks** and no verification that `boardId`/`itemId` belongs to `quoteId`.

3. **Mass Assignment in `PUT /api/quotes/[id]` (`app/api/quotes/[id]/route.ts:141-146`)**
   - Denylist filtering allows authenticated editors to overwrite `createdBy`, `quoteNumber`, `revision`, `revisionGroupId`, `status`, or pass nested Prisma relation writes (`project`, `client`, `contact`, `shareLinks`).

4. **MCP Server Auth Bypass When Env Var Unset (`pages/api/mcp.ts:17-22`, `proxy.ts:46,68`)**
   - `/api/mcp` bypasses NextAuth; `pages/api/mcp.ts:20` checks `authHeader !== \`Bearer ${apiKey}\``. If `MCP_API_KEY` is unset, `Authorization: Bearer undefined` authenticates and exposes `search_catalog`, `search_projects`, `create_quote`, and `create_board`. Also lacks timing-safe comparison (`crypto.timingSafeEqual`).

5. **`Settings.pipedriveToken` Exposed in `PUT /api/settings` & Non-Admin Access (`app/api/settings/route.ts:47,86`)**
   - Line 47 only blocks `role === 'VIEWER'`, letting `ESTIMATOR` modify global rates and `pipedriveToken`. Line 86 returns raw `settings` including `pipedriveToken` (unlike `GET` at line 36).

6. **Public Share Link Leaks Internal Cost/Profit Margin & Is Blocked by Proxy**
   - `app/api/public/quote/[token]/route.ts:54-55` returns full `boardTotals` and `grandTotals` (exposing `totalCost`, `profit`, `labourCost`, `overheadAmount`, `engineeringCost`, `materialCost` to external clients).
   - `proxy.ts:42-49,68` excludes `/shared-quote` but **not `/api/public`**, redirecting unauthenticated external share visitors' API calls to `/login`.

7. **Unprotected Debug Endpoint (`app/api/debug-db/route.ts:4-37`)**
   - No `ADMIN` check; exposes DB counts, categories, distinct brands, and 10 sample `CatalogItem` rows to any authenticated user.

### 1.2 Data & Financial Integrity

8. **`Prisma.Decimal` String Concatenation Bug (`app/api/quotes/[id]/boards/[boardId]/items/route.ts:93-94`)**
   - `existingItem.quantity + (quantity || 1)` coerces `Prisma.Decimal` to string (`"1" + 1 = "11"`), corrupting item quantity and cost.

9. **Unawaited `params` Promise Breaks `DELETE /api/quotes/[id]/boards/[boardId]` (`route.ts:106,114`)**
   - Deletes the board at line 108, then queries `where: { id: (params as any).id }` (`undefined` because `params` is a `Promise`), throwing HTTP 500 after deletion with no rollback.

10. **Server-Side DOCX Export Route Is Broken (`app/api/quotes/[id]/export/route.ts:93-105`)**
    - Invokes `ExportService.generateQuoteDocument` -> `DocxGenerator.generate` (`lib/docx-generator.ts:3,61,66,93,98`), which calls browser-only `file-saver` (`saveAs`), `type: "blob"`, and relative `fetch('/api/templates/download?...')` on the server, and returns JSON instead of a binary DOCX stream.

11. **Broken Admin Routes Due to Schema Drift**
    - `app/api/admin/audit/route.ts:16-18`: queries `orderBy: { createdAt }` and `include: { user }`, but `AuditLog` (`prisma/schema.prisma:234-242`) has `timestamp` and no `user` relation -> always HTTP 500.
    - `app/api/admin/permissions/route.ts:16`: includes `permissions: true`, but `Role` (`prisma/schema.prisma:170-178`) defines `rolePermissions` -> always HTTP 500.

12. **Inaccurate Public Quote & Admin Analytics Pricing**
    - `app/api/public/quote/[token]/route.ts:40`: skips `enrichItems()` (missing dynamic copper & `isSheetmetal` uplift).
    - `app/api/admin/analytics/route.ts:59,68-78`: ignores `settingsSnapshot`, skips `enrichItems()`, breaks on `0` overrides due to truthy `if (quote.override...)`, and computes `0 / 0 = NaN` for `winRate`.

---

## 2. P1 — Major (Automation, Pricing, DB Integrity, Performance)

### 2.1 Automation & Rules Engine
- **Multiple `new PrismaClient()` instances:** `lib/automation.ts:4`, `app/api/templates/route.ts:6`, `app/api/templates/[id]/route.ts:6`, `lib/db-health.ts:3` bypass the singleton in `lib/prisma.ts` (bypassing cleat middleware and risking connection pool exhaustion).
- **Missing ATS orphan cleanup:** `lib/automation.ts:933-1049` (`applyAtsRules`) creates/updates ATS accessories (`LOGIC_PANEL`, `PFR`, `BUSBAR_250`/`400`) but never deletes them when ATS breakers are removed.
- **Missing `partNumber` on auto-added items:** `lib/board-item-service.ts:1739-1755` and `lib/board-service.ts:214-225` omit `partNumber` on `Item.create`, breaking downstream rules that match strictly on `item.partNumber`.
- **`extraForDoorsOver` type mismatch:** `lib/board-service.ts:52-57` normalizes to `'Yes'`/`'No'`, but `lib/board-item-service.ts:1381` checks `=== true`, so `1B-DOORS` never triggers for `createBoard()` boards.
- **CT busbar / `Busbar Insulation` ordering bug:** `lib/board-item-service.ts:1130-1194,1354` calculates insulation before adding CT dropper busbars (`baseBusbars`), under-calculating on first sync.
- **Site reconnection rule bug:** `lib/board-item-service.ts:1118` checks `boardWidth > 4000` without checking `shippingSections > 1`.
- **Silent legacy escape hatch:** `lib/board-item-service.ts:254-257` silently skips all automation for `4000A` or `63kA` boards with no UI warning.
- **Shared MCCB base cascade-delete bug:** `lib/automation.ts:644-669` attaches an aggregated base to only the *first* trip unit's `parentItemId`; deleting that single trip unit cascades (`schema.prisma:307`) and deletes the base for all remaining trip units.
- **Double execution:** `applyAdditionalControlWiringRules` runs inside `applyGeneralControlRules` (`lib/automation.ts:1177`) and is then called again immediately in `runBoardAutomationReconciliation` (`line 233`) and item routes.
- **Non-transactional concurrent writes:** `lib/board-item-service.ts:1602-1757` and `lib/automation.ts` run multi-step read-then-write mutations outside transactions.
- **Incomplete/dead schema fields:** `manualQuantity`/`requiredQty`/`dependencySources` are used only for `POWER_METER_DEP`; `Item.isIncluded` has 0 usages; `Item.mergeable` is never set to `false`.

### 2.2 Pricing & Financial Integrity
- **`settingsSnapshot` conflict:** `QuoteContext.tsx:611-648` tries to reset global defaults by sending `settingsSnapshot: null`, which `PUT /api/quotes/[id]` (`route.ts:143,149-151`) strips and blocks. Meanwhile `items` routes mutate `settingsSnapshot` to store `mccbOverrides`/`cleatOverrides` inside the frozen pricing JSON. `lib/board-item-service.ts:282-289` and `refresh-catalog/route.ts:34-41` ignore `settingsSnapshot` when resolving `copperPricePerKg`.
- **Dead commercial fields:** `Quote.globalDiscount`, `Quote.globalContingency`, and `Board.isOptional` are defined in `prisma/schema.prisma` but ignored by `lib/pricing.ts` and `lib/pricing-service.ts`.
- **IEEE 754 float math:** `lib/pricing.ts:108-283` and `utils/pricing/copperPricing.ts:35-36` cast `Decimal` to JS `number` and use `Float` columns throughout (diverging from ChadGPT's `decimal.js` + `ROUND_HALF_UP` standard).
- **`ExportService` fallback divergence:** `lib/export-service.ts:25,53-105` expects `boardTotals` as an array (server returns `Record<string, PricingBoardTotals>`) and its fallback omits copper pricing, Custom 4.5% sheetmetal uplift, and `Price Adjustment` exclusion.
- **Cannot set `labourHours` to `0`:** `app/api/quotes/[id]/items/[itemId]/route.ts:54` (`labourHours || undefined`) silently drops `0`.

### 2.3 Database Integrity & API Consistency
- **Dual divergent item-creation endpoints:** `app/api/quotes/[id]/items/route.ts` vs `app/api/quotes/[id]/boards/[boardId]/items/route.ts` differ on duplicate handling, catalog enrichment, and automation hooks.
- **Incomplete item cloning:** `revision/route.ts:94-113`, `duplicate/route.ts:164-183`, and `boards/[boardId]/duplicate/route.ts:67-87` drop `manualQuantity`, `requiredQty`, `dependencySources`, `autoAdded`, `parentItemId`, `isIncluded`, and `mergeable`, and never remap `settingsSnapshot.mccbOverrides` IDs.

### 2.4 Performance Bottlenecks
- **`GET /api/quotes` N+1 storm (`app/api/quotes/route.ts:79-138`):** Runs an unused `quote.count()`, fetches all boards and items for 27 quotes, and runs 27 parallel `calculateQuoteTotalsServerSide()` calls (54+ extra DB queries per page).
- **Unbounded analytics query (`app/api/admin/analytics/route.ts:29-37`):** Loads every non-trash quote, board, and item in the entire database into memory.
- **Double enrichment (`app/api/quotes/[id]/route.ts:43,53`):** Calls `enrichItems()` twice per `GET`.
- **Automation N+1 & re-fetch loops:** `runBoardAutomationReconciliation` (`lib/automation.ts:203-246`) re-fetches `board + items + quote` 7–8 times sequentially with `catalogItem.findFirst` inside loops; `syncBoardItems` re-fetches board items up to 5 times; `PATCH /api/catalog` (`app/api/catalog/route.ts:474,524`) runs sequential per-row updates in loops.

---

## 3. P2 — Minor (Hardening, Consistency, Hygiene)
1. **`Content-Disposition` injection risk (`app/api/templates/download/route.ts:16,33`):** Raw `filename` interpolation in header, no `.docx` extension allowlist, no `path.resolve` prefix check.
2. **Invalid `bulk-update` allowlist fields (`app/api/quotes/bulk-update/route.ts:21-25`):** Lists `'notes'` and `'total'`, which do not exist on `Quote`.
3. **Unwrapped `JSON.parse(board.config)`:** `lib/automation.ts:564`, `lib/pricing-service.ts:41`, `items/route.ts:139`, `items/[itemId]/route.ts:84,281`.
4. **Hot-path console log flooding:** 40+ `console.log` calls per pricing/sync cycle in `lib/pricing.ts`, `lib/enrichment.ts`, and `lib/board-item-service.ts`.
5. **Inconsistent API error contracts & Prisma error leakage:** Mixed JSON/plain-text error responses exposing raw `error.message`.
6. **Fallback admin attribution on `POST /api/quotes` (`route.ts:181-190`):** Falls back to default admin user instead of returning HTTP 401 when session user resolution fails.
7. **Repository hygiene:** 60+ ad-hoc `debug-*.ts`, `script_debug*.ts`, `test-*.txt`, `out.json`, `diff.sql`, `verify-*.ts` artifacts in root and `scratch/`.
