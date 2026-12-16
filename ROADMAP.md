# Development Roadmap

This roadmap defines the 12-phase transformation of Q2C from a manual switchboard estimating configurator into an AI-powered quote-to-order platform—delivering for **Chadwick Switchboards** first (Phases 1–11) and expanding across **Cube Group** (**Bovara**, **Integra**, **Reagle**, **T&G Sheetmetal**) in Phase 12.

---

## 1. Phase Dependency Overview

```mermaid
flowchart LR
  P1["1. Requirements & Architecture"] --> P2["2. UX, Dark Mode & Official AI UI"]
  P1 --> P3["3. Tender Document Intelligence"]
  P2 --> P4["4. AI Tools & Controlled Execution"]
  P3 --> P4
  P4 --> P5["5. Automated Single-Board Estimating (Milestone 1)"]
  P5 --> P6["6. Automated Multi-Board Estimating"]
  P5 --> P7["7. Technical Drawing Improvements"]
  P5 --> P8["8. Engineering Review & Company Knowledge"]
  P6 --> P9["9. Quotation & Commercial Intelligence"]
  P7 --> P9
  P8 --> P9
  P6 --> P10["10. Pipedrive & RFQ Automation"]
  P9 --> P10
  P9 --> P11["11. WorkGuru & Production Handover"]
  P10 --> P12["12. Cube Group Expansion"]
  P11 --> P12
```

---

## 2. Continuous Cross-Cutting Tracks

These run across **all 12 phases** rather than as isolated end-of-project gates:

- **Manual & Automated Testing:** Maintain green `npm run test:regression` (60+ suites) and `npm run test:integration` (23+ PostgreSQL suites), plus estimator manual UAT on real Chadwick quotes.
- **Security & RBAC Verification:** Audit every new route, AI tool, upload handler, and integration against RBAC, zero-retention AI policies, and credential/confidential-pricing boundaries.
- **Performance & AI Telemetry Benchmarking:** Track latency, token usage, USD cost, tool-error rates, and estimator override rates; optimise accuracy and turnaround without unnecessarily restricting model capability.
- **Supplier Integration Validation:** Progress Schneider Product Catalog V2 & NetPrice V1 gates (`docs/schneider/integration-notes.md`) as written Schneider confirmations arrive; validate additional suppliers as prioritised (OQ-07).
- **Estimator Feedback Loops:** Run structured review sessions with Chadwick estimators on real tender packages after every milestone to refine rules, UX ergonomics, and exception clarity.

---

## 3. Detailed Phase Plan

### Phase 1 — Product Requirements and Architecture
- **Status:** In progress (completing with this documentation suite).
- **Dependencies:** None.
- **Deliverables:** Authoritative `PRODUCT.md`, `DESIGN.md`, `PRODUCT-REQUIREMENTS.md`, `ARCHITECTURE.md`, `ROADMAP.md`, and `AGENTS.md` grounded in verified repository state; documented open questions register (OQ-01 to OQ-11).
- **Measurable Acceptance Criteria:**
  - All 6 master documents exist, are mutually consistent, and accurately distinguish implemented, partially implemented, unverified, planned, and externally blocked capabilities.
  - Zero application business-logic changes introduced during Phase 1.

### Phase 2 — Application Experience, Dark Mode and Official AI Interface
- **Status:** Partially implemented — **Phase 2A (Light, Dark & System Themes)**, **Phase 2B (Official shadcn AI Elements)** and **Phase 2C (persistent, resizable assistant panel)** implemented; **Phase 2D (full-screen AI-First workspace)** planned.
- **Dependencies:** Phase 1.
- **Phase 2A manual-test refinements (Implemented):** Compact estimating theme selector, always-visible revision hierarchy, semantic quantity controls and project borders, white drawing sheets, and consistent WorkGuru navigation status.
- **Phase 2A Deliverables (Implemented):**
  - Application-wide **Light**, **Dark**, and **System** themes persisted per user account (`User.themePreference`, migration `20261219_add_user_theme_preference`, `/api/user/preferences`), with early theme initialisation (`THEME_INIT_SCRIPT`), automatic OS `prefers-color-scheme` sync, and cross-tab sync.
  - Appearance selector in Settings with visual Light/Dark/System previews plus compact quick-switcher in `Navbar`.
  - Unified semantic Light/Dark tokens in `app/globals.css` (removing hardcoded light-only input rules and adding `.dark .q2c-estimating`), themed portaled overlays and `Sonner` notifications, dark-mode contrast plate for manufacturer logos (`BrandLogo`), themed chrome around crisp engineering drawing sheets (`BoardDrawingsView`), and `@media print` light document preservation.
  - Automated regression (`tests/regression/59-theme-system.test.ts`) and PostgreSQL integration (`tests/integration/24-theme-preference-db.test.ts`) coverage.
- **Phase 2B Deliverables (Implemented):**
  - Custom `components/ui/ai/index.tsx` removed; the drawer composes official shadcn AI Elements patterns (see DESIGN.md).
  - Progressive Markdown streaming, stop, retry (including restored prompt turns), attachments, per-board history, collapsible real processing activity.
  - Regression coverage in `tests/regression/60-ai-elements.test.ts`.
- **Phase 2C Deliverables (Implemented):**
  - The modal assistant drawer is replaced by an official shadcn `Resizable` side panel (drawer below 1280px), toggled from the header **Assistant** button.
  - Conversation, draft, attachment, scroll position and active generation survive hide, resize, board switching and breakpoint changes; width and visibility are remembered per device.
  - Estimating layouts adapt to available width; the hidden state keeps the centred layout.
  - Regression coverage in `tests/regression/61-assistant-panel.test.ts`.
- **Phase 2C.1 Deliverables (Implemented):**
  - Assistant renamed **ChadGPT**; consistent response typography and list alignment.
  - Validated structured responses and component registry (metrics, cost breakdown, findings, product comparison, sources).
  - Finding severity, so confirmed conflicts never appear as successes (also applied to Proactive Checks).
  - Catalogue lookups limited to product requests; assistant **Add** increases the quantity on the board instead of replacing it.
  - Regression coverage in `tests/regression/62-chadgpt-responses.test.ts`.
  - Not included: autonomous estimating actions and the full-screen AI workspace.
- **Outstanding for Phase 2B acceptance:** UAT on a signed-in quote with a live OpenAI key (browser checks used a scripted stream).
- **Remaining Phase 2 Deliverables (Planned):**
  - **Phase 2D:** full-screen **AI-First** (expanded AI workspace) layout on the same underlying quotation.
  - Manual browser UAT visual check of populated screens across Light/Dark themes and 125–200% zoom.
- **Measurable Acceptance Criteria:**
  - *(Phase 2A met)* Theme selection persists across reloads/sessions/devices, avoids theme flash and hydration mismatches, reflects system preference changes automatically, preserves print/export readability, and maintains 100% green regression and integration coverage.
  - *(Phase 2B met)* Zero custom chat-element imitations remain; all AI UI uses official shadcn AI Elements patterns.
  - *(Layouts pending)* Switching between Manual, Collaborative, and AI-First layouts preserves unsaved UI context and live quote state with zero data loss.
  - Manual estimating keyboard shortcuts and regression tests remain 100% intact.

### Phase 3 — Tender Document Intelligence and Evidence Extraction
- **Status:** Planned (extends existing single-file `/api/ai/extract-sld` and `SldExtractionReviewCard`).
- **Dependencies:** Phase 1 (and OQ-11 object storage decision).
- **Deliverables:**
  - Multi-document tender package ingestion (SLDs, electrical specifications, switchboard schedules, tender documents, and addenda with version/supersession tracking).
  - Asynchronous extraction pipeline producing typed electrical requirements anchored to **original document, page number, clause/section, and drawing coordinates**.
  - Automated detection of **missing**, **ambiguous**, and **conflicting** requirements across documents and addenda.
  - Interactive document viewer with clickable annotations linked to requirements/BOM and a structured **Engineering Exception Register**.
- **Measurable Acceptance Criteria:**
  - Uploading a real multi-document Chadwick tender package produces extracted requirements where 100% of `explicit` fields link to a verifiable page/clause or drawing region.
  - Known deliberate conflicts (e.g., SLD vs specification vs addendum) and omitted mandatory parameters are surfaced as explicit exceptions rather than silently defaulted.
  - Estimators can click any citation to jump directly to the highlighted location in the source document.

### Phase 4 — AI Application Tools and Controlled Execution
- **Status:** Planned (unifies in-app AI execution with deterministic services and `pages/api/mcp.ts`).
- **Dependencies:** Phases 2 and 3.
- **Deliverables:**
  - Typed, RBAC-authorised, server-side AI tool registry (`lib/ai/tools/`) delegating strictly to deterministic Q2C services (quote/board/item CRUD, board config sync, 7-rule automation, pricing calculation, catalogue search, exception logging).
  - Autonomy tier enforcement (`read`, `draft_write`, `approval_required`) with human approval cards for consequential engineering overrides and protected commercial actions.
  - Server-side `AiRun` provenance, `AiRunCheckpoint` batch undo/rollback with optimistic conflict detection, and complete AI cost/latency/tool telemetry.
  - Consolidate raw SQL AI tables (`AiSettings`, `AiUsageLog`, `AiKnowledgeDoc`) onto typed Prisma models and migrate `lib/pricing-calc.ts` to `Decimal` precision (`ROUND_HALF_UP`) with golden-quote parity.
- **Measurable Acceptance Criteria:**
  - Every mutating AI tool rejects unauthorised users (`403`), invalid inputs (`400`), and ungrounded part numbers.
  - One-click server-side undo cleanly reverts a multi-step AI batch without erasing prior manual estimator edits; conflicting concurrent edits are flagged rather than overwritten.
  - Pricing engine migration to `Decimal` passes 100% of golden quotation regression tests.

### Phase 5 — Automated Single-Board Estimating *(First Major Business Milestone)*
- **Status:** Planned (converges ChadGPT estimating capabilities into Q2C).
- **Dependencies:** Phase 4 (and OQ-01, OQ-02, OQ-04 baseline inputs).
- **Deliverables:**
  - End-to-end automated single-board estimating workflow: ingest SLD + specification → extract grounded requirements → create/configure draft board → populate catalogue-grounded BOM without per-component approval → execute deterministic busbar/CT/sheetmetal/7-rule automation → calculate deterministic pricing → surface engineering exceptions, unmapped items, and assumptions/exclusions.
  - Non-destructive estimator override preservation across AI re-runs (`EffectiveBomLine` provenance).
  - Benchmark harness evaluating accuracy, completeness, exception quality, cost, and turnaround on real Chadwick single-board tenders.
- **First Major Business Milestone & Measurable Acceptance Criteria:**
  - Given a real Chadwick SLD and specification, Q2C automatically generates a **substantially complete, reviewable single-board estimate** with zero hallucinated part numbers and zero invented `$0` prices.
  - Every generated BOM line carries clear source/rule provenance; every missing, ambiguous, or unmapped item appears in the Engineering Exception Register.
  - **Evaluation target:** Measure end-to-end turnaround against a **2–3 minute target** (explicitly an evaluation benchmark, not a guaranteed capability), alongside BOM accuracy and estimator correction rate on a test set of real Chadwick jobs.

### Phase 6 — Automated Multi-Board Tender Estimating
- **Status:** Planned.
- **Dependencies:** Phase 5.
- **Deliverables:**
  - Tender-wide board discovery across multi-page schedules, multiple SLDs, and specifications.
  - Cross-board propagation of shared tender specifications, site conditions, finish/IP standards, and addendum changes.
  - Bounded parallel per-board draft generation with quote-level completeness dashboard, exception roll-up, and per-board or whole-quote batch undo.
- **Measurable Acceptance Criteria:**
  - Multi-board tender packages generate a structured quote containing all identified boards, consistent global/shared specs, per-board deterministic pricing, and a consolidated exception/RFI register.
  - Re-running after an addendum highlights only impacted boards/parameters while preserving estimator overrides on unaffected boards.

### Phase 7 — Technical Drawing Improvements
- **Status:** Planned (upgrades existing `BoardDrawingsView`, `lib/visual-board-model.ts`, `lib/drawing-placement.ts`, `lib/drawing-export.ts`).
- **Dependencies:** Phase 5 (and OQ-01, OQ-05).
- **Deliverables:**
  - Dimension-aware SLD, General Arrangement (GA), and Front Elevation generation grounded in verified ETIM dimensions and Chadwick enclosure/compartment/busbar/CT rules.
  - Accurate component positioning, tier allocation, clearance validation, and explicit visual distinction between verified and unresolved dimensions.
  - Upgraded customer-ready SVG and A4/A3 PDF exports (plus CAD/DXF export if confirmed in OQ-05).
- **Measurable Acceptance Criteria:**
  - Drawings for benchmarked boards accurately reflect board topology, tier layout, and verified ETIM device dimensions with zero overlapping components.
  - Exported A4/A3 PDFs and SVGs pass estimator review for tender submission clarity and title-block/provenance completeness.

### Phase 8 — Engineering Review and Company Knowledge
- **Status:** Planned (upgrades `ProactiveChecksDrawer` and `AiKnowledgeDoc`).
- **Dependencies:** Phase 5 (and OQ-01, OQ-02).
- **Deliverables:**
  - Structured, versioned, approval-gated company engineering rules library (AS/NZS 61439, supply authority rules, Chadwick standards) and historical reference estimates.
  - Estimator correction capture: log why an estimator modified an AI-selected part, board parameter, or exception, with a senior-estimator curation workflow to promote validated patterns into company knowledge.
  - Hybrid search/retrieval across approved company knowledge and historical examples (using `pgvector` where permitted; lexical + structured fallback always active).
- **Measurable Acceptance Criteria:**
  - Estimators can review and resolve engineering exceptions with auditable reason codes; hard-blocking exceptions prevent unapproved quote release.
  - Promoted company rules and curated examples measurably reduce repeat estimator corrections on subsequent test tenders without silently mutating deterministic rules.

### Phase 9 — Quotation and Commercial Intelligence
- **Status:** Planned (extends DOCX/PDF/CSV exports and `/shared-quote/[token]`).
- **Dependencies:** Phases 6, 7, and 8 (and OQ-03, OQ-04).
- **Deliverables:**
  - Complete draft quotation assembly: priced schedules, traceable assumptions, exclusions, RFI register, and supporting drawings into Chadwick tender templates (DOCX/PDF, plus XLSX BOM export if needed).
  - Authorised human sign-off workflow for protected commercial decisions and quotation release.
  - Interactive customer quotation portal (evolving read-only share links to support structured review, clarifications, and acceptance).
  - Commercial intelligence dashboards (turnaround time, margin health, win/loss trends, AI accuracy/override rates, estimator capacity).
- **Measurable Acceptance Criteria:**
  - Draft quotation packages generate with zero unresolved critical exceptions or unpriced items prior to release approval.
  - Protected commercial overrides and quotation releases are strictly gated by RBAC approval and fully logged in `AuditLog`.

### Phase 10 — Pipedrive and RFQ Automation
- **Status:** Planned (extends existing read-only `lib/pipedrive.ts` and `ImportBatch`).
- **Dependencies:** Phases 6 and 9 (and OQ-08).
- **Deliverables:**
  - Automated Pipedrive synchronisation (scheduled/webhook-driven deal, organisation, contact, and status sync with idempotent conflict handling).
  - Automated RFQ intake: email and document collection into `TenderPackage`, automated classification, and deal-triggered draft estimating.
  - Controlled write-back of approved quotation summaries/statuses to Pipedrive (no unapproved external commercial commitments).
- **Measurable Acceptance Criteria:**
  - Qualifying Pipedrive deals or RFQ emails automatically create a linked Project, Quote, and `TenderPackage` and trigger draft preparation without manual re-keying.
  - Duplicate webhooks/emails are handled idempotently with zero duplicate quotes or corrupted deal links.

### Phase 11 — WorkGuru and Production Handover
- **Status:** Planned (extends existing read-only `lib/workguru/` preview & verification).
- **Dependencies:** Phase 9 (and OQ-03, OQ-09).
- **Deliverables:**
  - Live WorkGuru production handover workflow: pre-flight validation & duplicate check → authorised human approval → idempotent creation of WorkGuru projects, tasks, and BOM/cost handoffs.
  - Immutable handover snapshot and failure-recovery diagnostics linking Q2C quotes to WorkGuru project IDs.
- **Measurable Acceptance Criteria:**
  - Live WorkGuru handover cannot execute without passing duplicate/integrity verification and receiving explicit authorised human approval.
  - Re-triggering or retrying a handover is idempotent and records full audit provenance.

### Phase 12 — Cube Group Expansion
- **Status:** Planned.
- **Dependencies:** Phases 10 and 11 (and OQ-10).
- **Deliverables:**
  - Multi-company tenant isolation (`companyId` scoping across catalogues, pricing settings, estimating rules, knowledge bases, templates, CRM/ERP credentials, quotes, and audit logs).
  - Reusable AI orchestration and document intelligence shared across Cube Group with company-specific rule packs and brand themes.
  - Staged onboarding for **Bovara**, **Integra**, **Reagle**, and **T&G Sheetmetal**.
- **Measurable Acceptance Criteria:**
  - Automated tenant-isolation integration tests prove zero cross-company data leakage (quotes, catalogues, confidential supplier pricing, AI knowledge, or credentials).
  - At least one non-Chadwick Cube Group company operates end-to-end on the shared platform with its own isolated catalogue, rules, branding, and pricing settings.
