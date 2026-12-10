# Chadwick Q2C — Comprehensive Product, UX, Engineering, Performance & Security Audit

**Audit Date:** 2026-12-10  
**Scope:** Read-only audit of `ChadwickQ2C` codebase, architecture, estimating workflows, automation, pricing, database integrity, API surface, security, performance, accessibility, and AI/integration strategy.  
**Constraints Respected:** Zero modifications to application code, production data, or external systems. No secrets accessed or exposed.

---

## Audit Provenance & Methodology

- **Process & Orchestration (Superpowers):** Parallel isolated subagent investigation (UX/Frontend Auditor, Engineering/Security Auditor, Live Browser Inspector).
- **UI/UX Critique & Technical Audit (Impeccable):** Operate-mode design evaluation, Nielsen's 10 Usability Heuristics, 5-dimension Technical UI Audit, and deterministic `impeccable detect` static scan (`components/QuoteBuilder`, `components/Dashboard`, `app/quote`).
- **Domain Standard (ChadGPT Estimating):** Cross-checked against `@chadwick/estimating-core` principles (catalogue grounding, `decimal.js` `ROUND_HALF_UP`, rule provenance, non-destructive `BomLineOverride`, AS/NZS 61439 compliance evidence).
- **Live Browser Inspection Status:** **Blocked by environment.** The Chrome browser subagent attempted to connect to `http://localhost:3000` and received `ENOENT` on `C:\Users\SyedUsman\AppData\Local\Google\Chrome\User Data\DevToolsActivePort` (Chrome remote debugging is not enabled). No fabricated screenshots were produced. To capture live screenshots into `docs/audit/screenshots/`, launch Chrome with remote debugging enabled (`chrome://inspect/#remote-debugging`), ensure the local Q2C server is running with isolated test data, and re-run the browser inspection pass.

---

## Executive Health Scorecard

### Technical UI Audit (Impeccable 5-Dimension Score)

| # | Dimension | Score | Key Verified Finding |
|---|-----------|-------|----------------------|
| 1 | Accessibility (WCAG AA) | **1/4** | Raw `<div>` modals/drawers without ARIA/Escape/focus trap; clickable `<div>` cards; white-on-`#2b95ff` buttons fail AA contrast (3.05:1); widespread `text-gray-300`/`400` micro-text. |
| 2 | Performance | **1/4** | Monolithic `QuoteContext` re-render storm; un-debounced API writes on every keystroke; 54+ N+1 DB queries per `/api/quotes` page; unbounded full-DB load in `/api/admin/analytics`. |
| 3 | Theming | **1/4** | `:root` in `app/globals.css:106` overwrites Chadwick `#2b95ff` `--primary` with near-black; hardcoded hexes; broken `.dark` tokens with hardcoded `bg-white`/`text-gray-900`. |
| 4 | Responsive Design | **1/4** | Fixed `320px minmax(0,1fr) 360px` grid; 24px viewport height mismatch; clipped `BoardComparisonModal` grid; disabled mobile nav on quote pages. |
| 5 | Implementation Integrity | **1/4** | Dual conflicting board views (`Standard` vs `Estimator`), conflicting lock rules, markup vs margin bug in `SlimCostingRail`, 7 `impeccable detect` slop warnings in `QuoteBuilder`. |
| **Total** | | **5/20** | **Critical — Fundamental architectural & UX overhaul required** |

### Nielsen Usability Heuristics Summary
- **Average Score:** **1.5 / 4.0** (Severe usability friction in User Control [1/4], Consistency [1/4], Error Prevention [1/4], Recognition over Recall [1/4], and Error Recovery [1/4]).

### Engineering & Security Summary
- **12 P0 Critical Issues:** Unprotected `/api/admin/**` backup/import/Pipedrive endpoints (`proxy.ts` only guards `/admin` pages); bulk-delete/update RBAC bypasses; mass assignment in `PUT /api/quotes/[id]`; `Bearer undefined` MCP auth bypass; `Settings.pipedriveToken` leak in `PUT /api/settings`; public share link leaks internal cost/profit and is blocked by `proxy.ts`; `Prisma.Decimal` string concatenation bug (`"1" + 1 = "11"`); broken server-side DOCX export; broken `DELETE /api/quotes/[id]/boards/[boardId]`; broken admin `audit` and `permissions` routes.
- **22 P1 Major Issues:** Multiple `new PrismaClient()` instances; missing ATS orphan cleanup; `syncBoardItems` omitting `partNumber`; `extraForDoorsOver` string vs boolean mismatch; CT busbar/insulation ordering bug; shared MCCB base cascade-delete bug; `settingsSnapshot` mutation conflict; dead `globalDiscount`/`globalContingency`/`Board.isOptional`/`Item.isIncluded` fields; IEEE 754 float math in pricing; incomplete item cloning on revision/duplicate; severe N+1 queries.

---

## Deliverable Index

1. [**01 — Product, UX, Accessibility & Frontend Audit**](./01-product-ux-audit.md) — Root-cause analysis of overlooked components, Nielsen 10 Heuristics, Impeccable detector & 5-dimension audit, and explicit challenges to incumbent workflows.
2. [**02 — Engineering, Automation, Pricing, DB, Security & Performance Audit**](./02-engineering-security-performance-audit.md) — Line-by-line P0/P1/P2 findings across automation, financial math, schema integrity, API consistency, security, and query performance.
3. [**03 — Target Estimating UX, User Journeys & Screen Blueprints**](./03-target-ux-and-user-journeys.md) — Dual-speed (Guided + Fast) unified workspace, Mandatory/Optional/N/A category governance, completeness & validation engine, keyboard/autosave/comparison specs, and Mermaid user journeys.
4. [**04 — AI (OpenAI), ChadGPT Shared Engine & Schneider API Architecture**](./04-ai-architecture-and-integrations.md) — Deterministic vs probabilistic boundary, shared `@chadwick/estimating-core` adoption, OpenAI SLD/spec extraction & search opportunities, Schneider API integration plan, and WorkGuru boundary.
5. [**05 — Revised Prioritised Implementation Plan & Acceptance Criteria**](./05-implementation-plan.md) — Preservation-first roadmap starting with **Phase 0 (Regression Protection)**, followed by security/integrity fixes, targeted defect/perf fixes, unified UX, productivity, and additive AI/ChadGPT/Schneider integrations.
6. [**06 — Business Rules, Calculations, Automation & Overrides Inventory**](./06-business-rules-inventory.md) — Phase 0 inventory distinguishing intentional business behaviour from confirmed defects.
7. [**07 — Regression Baseline, Coverage & Gate Policy**](./07-regression-baseline-and-gate.md) — Recorded Phase 0 baseline test results, coverage matrix, unverified scenarios, remaining risks, and the mandatory regression gate.
8. [**08 — Phase 1 & Phase 2 Execution Summary**](./08-phase1-phase2-execution-summary.md) — Verified repository hygiene, disposable DB results, security fixes, Phase 2 defect/perf fixes, and remaining risks.
9. [**Interactive Proposed Screen Design Mockup**](./designs/proposed-estimating-workspace.html) — Self-contained HTML/CSS prototype demonstrating the redesigned Chadwick Q2C Estimating Workspace (Guided & Fast modes, Mandatory/Optional/N/A categories, live completeness, validation, and pricing rail).
