# 05 — Revised Prioritised Implementation Plan & Acceptance Criteria

> **Non-Negotiable Principle (Revised):** Preservation of existing estimating and business logic is mandatory. Do **not** rewrite, consolidate, or replace stable logic unnecessarily. Every phase after Phase 0 is gated by the Phase 0 regression suite and golden-master baselines.

---

## Phase 0 — Regression Protection (IMPLEMENTED FIRST)

**Goal:** Lock down existing estimating behaviour, pricing, automation, BOM, descriptions, revisions, and historical quote compatibility in an isolated, zero-production-write test suite before any production code is touched.

| # | Workstream | Deliverables | Acceptance Criteria |
|---|---|---|---|
| **0.1** | **Business Rules Inventory** | `docs/audit/06-business-rules-inventory.md` | All pricing formulas, settings precedence, copper/sheetmetal rules, busbar/CT mappings, MCCB/ATS/GC/power-meter automation, BOM consolidation, descriptions, and revision/override semantics documented; **intentional behaviour** explicitly separated from **confirmed defects**. |
| **0.2** | **Isolated Test Environment** | `tests/regression/register-paths.js`, `tests/regression/helpers/isolation-guard.ts`, `package.json` (`test:regression` script) | Runs purely in-memory with zero production DB writes (`DATABASE_URL` write guard active); reuses existing `ts-node` + `tsconfig.test.json` + Node built-in `node:test` (zero new dependencies). |
| **0.3** | **Golden-Master Fixtures** | `tests/regression/fixtures/*.json` | Representative fixtures for Custom MSB, Cubic MSB, Outdoor Stainless, DB, CT Active/Spare, Copper Busbars, Price Adjustments, Quote Overrides, Settings Snapshot, Legacy/Historical Quotes (`4000A`/`63kA`, legacy `formRating`, legacy `ctRating`), MCCB/ATS/GC/Power Meter, BOM/CSV, Descriptions, and Revisions/Duplicates. |
| **0.4** | **Regression Test Suites** | `tests/regression/*.test.ts` | Automated tests covering pricing, copper, labour, margins, rounding, MCCB pairing/accessories, busbars, enclosures, BOM, descriptions, revisions, manual overrides, and historical quote compatibility; confirmed defects isolated as explicit characterization tests. |
| **0.5** | **Baseline & Regression Gate** | `docs/audit/07-regression-baseline-and-gate.md` | Fresh test run recorded with pass/fail counts, unverified DB-coupled scenarios listed, and mandatory PR/release regression gate policy defined preventing unexplained changes to estimating outputs. |

---

## Phase 1 — Emergency Security & Broken Production Endpoints (Gated by Phase 0)

| # | Workstream | Target Files | Acceptance Criteria |
|---|---|---|---|
| **1.1** | **Enforce RBAC on `/api/admin/**`, bulk routes & item/board routes** | `proxy.ts`, `app/api/admin/**`, `app/api/quotes/**`, `app/api/projects/**`, `app/api/boards/**` | `proxy.ts` blocks non-`ADMIN` on `/api/admin/*`; all quote/board/item mutations enforce `canEditQuote()` + ownership; `VIEWER` gets HTTP 403 on all writes; Phase 0 regression suite remains 100% green. |
| **1.2** | **Fix Mass Assignment, MCP Auth, Settings Token Leak & Debug Route** | `app/api/quotes/[id]/route.ts`, `pages/api/mcp.ts`, `app/api/settings/route.ts`, `app/api/debug-db/route.ts`, `app/api/templates/download/route.ts` | Zod allowlist on `PUT /api/quotes/[id]`; `pages/api/mcp.ts` fails closed when `MCP_API_KEY` unset + `timingSafeEqual`; `PUT /api/settings` requires `ADMIN` & strips `pipedriveToken`; `/api/debug-db` gated/removed; safe template download headers. |
| **1.3** | **Fix Public Share Link Security & Proxy Access** | `proxy.ts`, `app/api/public/quote/[token]/route.ts` | Public `/api/public/quote/[token]` accessible without login, strips internal cost/profit/overhead fields, and matches `calculateQuoteTotalsServerSide` sell totals. |
| **1.4** | **Fix Confirmed Broken Endpoints** | `boards/[boardId]/items/route.ts`, `boards/[boardId]/route.ts`, `export/route.ts`, `admin/audit/route.ts`, `admin/permissions/route.ts`, `lib/automation.ts` | Fix `Decimal` string concat (`"1"+1="11"`), unawaited `params` in board delete, broken server DOCX route, admin `audit`/`permissions` schema queries, and replace raw `new PrismaClient()` with `@/lib/prisma`. |

---

## Phase 2 — Targeted Defect Fixes & Performance (Preserve Stable Logic)

| # | Workstream | Target Files | Acceptance Criteria |
|---|---|---|---|
| **2.1** | **Fix Confirmed Estimating & Automation Defects Only** | `SlimCostingRail.tsx`, `BoardComposition.tsx`, `lib/automation.ts`, `lib/board-item-service.ts`, `revision/route.ts`, `duplicate/route.ts` | Fix `SlimCostingRail` margin formula, `BoardComposition` copper busbar cost, ATS orphan cleanup, missing `partNumber` on auto-added items, `extraForDoorsOver` type mismatch, CT busbar/insulation ordering, shared MCCB base cascade delete, and full item field cloning. **Every fix requires TDD red-green + golden-master approval.** |
| **2.2** | **Query & Context Performance Optimization** | `app/api/quotes/route.ts`, `app/api/quotes/[id]/route.ts`, `app/api/admin/analytics/route.ts`, `context/QuoteContext.tsx` | Eliminate `GET /api/quotes` N+1 storm, double `enrichItems()`, unbounded analytics load, and un-debounced keystroke API writes. Zero changes to calculated totals. |
| **2.3** | **Repository Hygiene** | Repo root & `scratch/` | Archive/remove 60+ ad-hoc debug scripts and log artifacts from root without touching production code. |

---

## Phase 3 — Additive Guided Estimator View & Category Governance (IMPLEMENTED)

> **Additive Principle:** Preserve existing `Standard` and `Estimator` views, workflows, and default (`standard`) behaviour unchanged. Add `Guided` as a third opt-in view sharing the exact same quote data, APIs, pricing engine, and automation.

| # | Workstream | Target Files | Acceptance Criteria |
|---|---|---|---|
| **3.1** | **3-Way View Selector & Preference Persistence** | `context/QuoteContext.tsx`, `components/QuoteBuilder/ViewModeToggle.tsx`, `BoardContent.tsx`, `EstimatorBoardContent.tsx` | `Standard` remains default; switching between `Standard`, `Estimator`, and `Guided` is seamless on the same quote data and persists per-quote and globally in `localStorage`. |
| **3.2** | **Grounded Category Completeness & Review Flags** | `lib/guided-estimator.ts` | Reuses `resolveCostCategory`, `computeBusbarPrice`, and `getSystemItemExplanation`; tracks `Reviewed`, `Needs Review`, `Not Applicable (with reason stored in Board.descriptionOptions)`, and `No Items`; surfaces only real Q2C review flags without inventing external rules or schema migrations. |
| **3.3** | **Accessible Guided Estimator Workspace** | `components/QuoteBuilder/GuidedBoardContent.tsx`, `tests/regression/08-guided-estimator.test.ts` | Visible 5-category navigation, completeness progress bar, inline catalog search & quick-add, clickable plain-English auto-selection explanations, contextual recommendations, live board costing, and progressive disclosure for advanced tender description preview. Zero `impeccable detect` warnings; all 56+ existing tests pass. |

---

## Phase 4 — Estimator Productivity (Templates, Reuse, Bulk Ops, Shortcuts, Autosave & Diff)

| # | Workstream | Acceptance Criteria |
|---|---|---|
| **4.1** | **Board Templates & Historical Quote Reuse** | Save/instantiate reusable board templates; import boards from historical quotes with refreshed catalog prices. |
| **4.2** | **Bulk Operations, Shortcuts & Undo/Redo** | `Shift+Click` bulk ops, bulk paste, full keyboard navigation (`Cmd+K`, `/`, `A`, `1–6`, `Cmd+Z`, `Esc`, `?`), debounced autosave with visible error/retry. |
| **4.3** | **Semantic Revision & Board Diff** | Responsive side-by-side Spec, BOM, Price/Margin, and Validation diff. |

---

## Phase 5 — Additive AI Assist, Shared ChadGPT Contracts & Schneider API

| # | Workstream | Acceptance Criteria |
|---|---|---|
| **5.1** | **Additive ChadGPT Contract Alignment** | Share schemas/contracts with ChadGPT without replacing stable Q2C logic unless 100% parity is proven against Phase 0 golden masters and historical quotes. |
| **5.2** | **OpenAI Assist (Strict Deterministic Guardrails)** | SLD/spec extraction, NL config, hybrid catalog search, missing-item copilot, and plain-English explanations — all proposals validated deterministically before commit. |
| **5.3** | **Schneider Electric API Integration** | Sandbox verification -> electrical attribute & EOL enrichment -> admin-approved staged pricing sync (never mutating frozen quotes). WorkGuru write integration remains a separate workstream. |
