# Product Requirements

This document defines the authoritative functional, operational, and governance requirements for transforming Q2C from a manual switchboard estimating configurator into an AI-powered quote-to-order platform—starting with **Chadwick Switchboards** and expanding across **Cube Group** (**Bovara**, **Integra**, **Reagle**, and **T&G Sheetmetal**).

---

## 1. Capability Baseline Matrix

Status definitions:
- **Implemented:** In production code and covered by automated tests or verified paths.
- **Partially implemented:** Foundation or subset exists; key target capabilities remain incomplete.
- **Unverified:** Implemented or probed in part, but commercial, contractual, or real-world performance behaviour is not yet verified end-to-end.
- **Planned:** Designed/scoped for a future roadmap phase; not yet implemented.
- **Externally blocked:** Requires third-party written approval, credentials, or contract confirmation before enabling.

| Capability Area | Current Status | Grounded Repository Evidence & Gaps |
|---|---|---|
| Quote, Project, Client, Contact & Revision CRUD | **Implemented** | `/projects`, `/quote/[id]`, `QYY-NNNN` atomic sequence (`QuoteSequence`), `-A`/`-B` revisions, restore, public read-only `ShareLink`. |
| Manual Estimating Configurator (Classic & New Workspace) | **Implemented** | `NewWorkspaceShell` (3-stage Setup/Estimating/Review) & Classic builder, persisted per-user `workspacePreference`. Permanently retained. |
| Deterministic Pricing, Copper, Sheetmetal & Labour Engine | **Implemented** | `lib/pricing-calc.ts`, `lib/pricing-service.ts`, `lib/pricing.ts` (4.5% Custom sheetmetal uplift, 0% Cubic, copper weight × rate, quote overrides + `settingsSnapshot`). *Gap:* JS float arithmetic in `pricing-calc.ts` (target: `Decimal`). |
| Board-Config Sync & 7-Rule Component Automation | **Implemented** | `lib/board-item-service.ts`, `lib/busbar-mapping.ts`, `lib/automation.ts` (MCCB trip/base, MCB chassis→N/E links, ATS, MCCB accessories, control wiring, power meter deps, CT/WC metering). |
| Controlled Catalogue Refresh & Board Templates | **Implemented** | `lib/catalog-refresh.ts` (digest-verified transactional preview/apply), `BoardTemplate`, cross-board copy. |
| Light / Dark / System Themes | **Partially implemented** | Light mode implemented. `.dark` base tokens and `.dark .q2c-projects` exist in `app/globals.css`, but `.dark .q2c-estimating` is missing, form inputs hardcode `text-gray-900`, and no theme switcher or DB preference exists. |
| Workspace Layouts (Manual / Collaborative / AI-First) | **Partially implemented** | Manual workspace + slide-over `AiAssistantDrawer` exist. Persistent resizable/collapsible AI side panel and expanded AI-First workspace are **Planned** (Phase 2). |
| Official shadcn AI Elements & Genuine Tool Activity | **Partially implemented** | SSE streaming via OpenAI Responses API (`store: false`) exists in `/api/ai/assist` & `/api/ai/extract-sld`. However, `components/ui/ai/index.tsx` is a custom imitation (not official shadcn AI Elements) and server-side tool execution is limited to suggestion cards rather than validated multi-step tool calls. |
| SLD & Single-Document Extraction | **Partially implemented** | `/api/ai/extract-sld` (10 MB PDF/image/text, magic-byte check) + `SldExtractionReviewCard` extract single-board data with confidence labels. Multi-document tender packages, specifications, schedules, addenda, page/clause/coordinate traceability, conflict detection, and interactive annotations are **Planned** (Phase 3). |
| AI Application Tools & Autonomous Draft Execution | **Planned** | Server-side MCP server (`pages/api/mcp.ts`) exposes 4 basic tools (`search_catalog`, `search_projects`, `create_quote`, `create_board`), but in-app AI has no validated server-side tool registry, batch checkpointing, or autonomous single/multi-board drafting yet (Phases 4–6). |
| Automated Single-Board & Multi-Board Estimating (ChadGPT Capabilities) | **Planned** | Core ChadGPT estimating principles (catalogue-grounded BOMs, rule provenance, non-destructive overrides, no invented specs) are defined in domain rules and partially mirrored in Q2C automation, but end-to-end automated draft generation is not yet built (Phases 5–6). |
| Technical Drawings (SLD, GA, Front Elevation) & Exports | **Partially implemented** | `BoardDrawingsView` + `lib/visual-board-model.ts` (`isIndicative: true`) + `useDrawingMetadata` (ETIM overlay) + SVG & A4/A3 PDF export (`lib/drawing-export.ts`). Full GA/front-elevation positioning, clearance rules, and CAD/DXF export are **Planned** (Phase 7). |
| Engineering Review, Exceptions & Company Knowledge | **Partially implemented** | `lib/proactive-checks.ts`, `ProactiveChecksDrawer`, and basic `AiKnowledgeDoc` CRUD exist. Structured engineering exception workflows, approved rule versioning, historical example retrieval, and estimator correction learning are **Planned** (Phase 8). |
| Tender & BOM Exports (DOCX, PDF, CSV) | **Implemented** | Word tender DOCX (`lib/docx-generator.ts`), BOM PDF (`pdfmake`), BOM CSV (human & ERP). XLSX export and complete AI-drafted commercial assumptions/exclusions packages are **Planned** (Phase 9). |
| Customer Quotation Portal & Commercial Intelligence | **Partially implemented** | Read-only `/shared-quote/[token]` exists. Interactive customer portal, quotation acceptance/clarification, win/loss analytics, and margin intelligence are **Planned** (Phase 9). |
| Schneider Product Catalog V2 & NetPrice V1 Integration | **Implemented (read paths) / Externally blocked (bulk & write automation)** | Server client, rate limiter, reconciliation previews, sync job, pricing & lifecycle admin UI are built and read paths live-verified. Bulk scope sync, durable metadata/price retention, auto-apply, and GST/UOM confirmation are **Externally blocked** pending written Schneider approval (`docs/schneider/integration-notes.md`). |
| Hybrid Semantic Catalogue Retrieval (`pgvector`) | **Partially implemented / Externally blocked** | `lib/retrieval/` is built and unit-tested, but inert (unwired). Blocked on Schneider external-embedding rights and PostgreSQL `pgvector` extension provisioning. |
| Pipedrive CRM Integration | **Implemented (read sync) / Planned (automation)** | Read-only search, deal linking, CSV import, and quick/full sync (`ImportBatch`) are implemented. Automated bi-directional sync, webhook/deal-triggered estimating, and email/RFQ intake are **Planned** (Phase 10). |
| Email / RFQ Document Collection | **Planned** | No email ingestion, mailbox/webhook listener, or RFQ intake pipeline exists (Phase 10). |
| WorkGuru ERP Handover | **Partially implemented** | Read-only preview & duplicate verification (`/workguru-import`, `lib/workguru/`) are implemented. Live production project creation / handover with human approval is **Planned** (Phase 11). |
| Multi-Company Isolation (Cube Group) | **Planned** | Current schema and settings are single-tenant (Chadwick). Company-scoped isolation for Bovara, Integra, Reagle, and T&G Sheetmetal is **Planned** (Phase 12). |

---

## 2. First Major Business Milestone

**Milestone (Phase 5):** Automatically generate a **substantially complete, reviewable switchboard estimate** from a real Chadwick Single Line Diagram (SLD) and specification, producing a catalogue-grounded board configuration, BOM, deterministic pricing, engineering exception list, and traceable source evidence ready for estimator review.

- **Evaluation target:** **2–3 minutes** end-to-end turnaround is a **target to evaluate and benchmark**, not a guaranteed SLA or hard product promise. Accuracy, traceability, and zero hallucinated part numbers/prices take precedence over raw speed.

---

## 3. Functional Requirements

### 3.1 Estimating Core & Workspace Continuity
- **FR-01 Permanent Manual Configurator:** All existing manual estimating capabilities (board setup, pre-selection, catalogue search/selection, quantity editing, costing overrides, revisions, exports) must remain permanently accessible and unimpaired.
- **FR-02 Unified Quotation State:** Manual, Collaborative, and AI-First workspace layouts must read from and write to the same underlying `Quote`, `Board`, `Item`, and `Settings` records in real time, allowing estimators to switch layouts mid-quote without data loss.
- **FR-03 Deterministic Core Preservation:** All pricing, copper busbar calculations, sheetmetal uplift, labour hours, consumables, overheads, engineering percentages, target margins, rounding, GST, and component automation rules must execute deterministically on the server.
- **FR-04 Financial Precision:** Migrate monetary and quantity calculations from IEEE 754 floating-point arithmetic to exact `Decimal` arithmetic (`ROUND_HALF_UP`), maintaining parity with the golden quotation regression baseline.
- **FR-05 Non-Destructive Estimator Overrides:** Estimator edits to BOM quantities, part substitutions, descriptions, or board parameters must be preserved across AI re-runs and deterministic rule re-evaluations unless explicitly reset by the estimator.

### 3.2 Application Experience, Themes & Official AI Interface
- **FR-06 Theme Support:** Support **Light**, **Dark**, and **System** themes across the entire application (Projects, Classic & New Estimating Workspaces, Drawings, AI Workspace, Admin), persisted to the user's account profile.
- **FR-07 Official shadcn AI Elements:** Replace custom AI chat primitives (`components/ui/ai/index.tsx`) with official shadcn AI Elements.
- **FR-08 Persistent & Expanded AI Surfaces:** Provide (a) a persistent, resizable, collapsible AI side panel docked beside the estimating workspace (Collaborative layout) and (b) an expanded AI-First workspace, both sharing conversation and run context per quote/board.
- **FR-09 Genuine Streaming & Real Tool Activity:** Stream assistant responses genuinely in real time and render actual server-side tool invocations (arguments summary, status, duration, changed records) with abort/retry controls and restrained microanimations.

### 3.3 Tender Document Intelligence & Evidence Extraction
- **FR-10 Multi-Document Ingestion:** Ingest complete tender packages containing SLDs (PDF/CAD-exported PDF/images), electrical specifications (PDF/DOCX), switchboard schedules (PDF/XLSX), and tender addenda, tracking document version and addendum supersession order.
- **FR-11 Source Traceability:** Every extracted electrical requirement (designation, form of separation, IP rating, fault withstand kA/1s, busbar rating, incomer, metering, outgoing circuits, spares, finish, location) must store provenance linking to exact document ID, page number, clause/section reference, and/or drawing bounding-box coordinates.
- **FR-12 Gap, Ambiguity & Conflict Detection:** Automatically detect and classify:
  - **Missing** mandatory parameters (never silently invent defaults).
  - **Ambiguous** specifications or illegible drawing details.
  - **Conflicting** requirements across documents (e.g., SLD vs specification vs schedule vs addendum).
- **FR-13 Interactive Annotations & Exception Management:** Provide an interactive document viewer with clickable requirement highlights/annotations linked to board parameters and BOM lines, plus a structured **Engineering Exception Register** where estimators can resolve, waive (with reason), or convert items into client RFIs/assumptions/exclusions.

### 3.4 AI Application Tools & Automated Estimating
- **FR-14 Validated Server-Side Tooling:** AI executes application operations exclusively through typed, RBAC-authorised, server-side tools backed by the same domain services as the UI. Every tool validates inputs, checks permissions, enforces invariants, and logs execution.
- **FR-15 Autonomous Draft Preparation:** AI may create and populate complete draft boards and multi-board estimates (board setup, catalogue-grounded BOM selections, deterministic automation reconciliation, pricing calculation, exception logging) **without requiring human approval for every individual component**.
- **FR-16 Strict Catalogue Grounding:** Every BOM line must resolve to a verified `CatalogItem.id`. Unmatched equipment must be surfaced as an explicit unmapped exception/RFI—never assigned `$0` or a fabricated part number.
- **FR-17 Single-Board & Multi-Board Estimating:**
  - Single-board: Convert an SLD + specification into a complete reviewable board estimate.
  - Multi-board: Parse full tender packages, discover all switchboards and schedules, detect inter-board relationships/common specs/addenda, and generate a structured multi-board quotation with per-board completeness and exception summaries.

### 3.5 Technical Drawings
- **FR-18 Drawing Accuracy & Layout:** Upgrade SLD, General Arrangement (GA), and Front Elevation generation from indicative placeholders to dimension-aware layouts using verified manufacturer ETIM dimensions, enclosure tier/compartment constraints, busbar/CT chamber rules, and explicit flagging of unresolved dimensions.
- **FR-19 Drawing Exports:** Produce clean, title-blocked SVG and A4/A3 PDF exports suitable for customer tender submissions, with future path to CAD-compatible exports (e.g., DXF) where required by estimators.

### 3.6 Engineering Review, Company Knowledge & Quotation Output
- **FR-20 Company Knowledge & Learning Loop:** Capture versioned, approved company engineering rules, standard exclusions/assumptions, historical reference estimates, and estimator corrections (what was changed and why) to improve future draft accuracy without silently altering approved rules.
- **FR-21 Complete Draft Quotations:** Automatically assemble draft commercial quotations combining priced boards, traceable assumptions, exclusions, RFI lists, technical schedules, and supporting drawings into the Chadwick tender template.
- **FR-22 Customer Portal & Commercial Intelligence:** Evolve read-only share links into an interactive customer quotation portal (viewing, clarifications, acceptance) and provide commercial intelligence (quote turnaround, hit rate, margin distribution, estimator effort, AI accuracy/override rate).

### 3.7 CRM, RFQ & ERP Lifecycle Automation
- **FR-23 Pipedrive & RFQ Automation:** Automate Pipedrive synchronisation, deal-triggered quote creation, RFQ email/attachment ingestion, document classification, and status updates (while gating customer-facing communications and commercial commitments).
- **FR-24 WorkGuru Production Handover:** Extend existing read-only WorkGuru preview/verification into gated live production handover (creating WorkGuru projects, tasks, and BOM/cost handoffs) strictly after authorised human approval.

### 3.8 Cube Group Multi-Company Expansion
- **FR-25 Shared Intelligence, Isolated Operations:** Share core platform services, document intelligence, and AI orchestration across Cube Group while strictly isolating per company (Chadwick, Bovara, Integra, Reagle, T&G Sheetmetal):
  - Product catalogues and supplier accounts/pricing.
  - Estimating rules, labour rates, markups, and commercial settings.
  - Knowledge bases, historical examples, and tender templates.
  - CRM/ERP credentials and integration mappings.
  - User access and audit logs.

---

## 4. AI Autonomy Boundaries & Human Approval Matrix

| Action Category | Examples | Autonomy Level | Required Control |
|---|---|---|---|
| **Read & Analysis** | Read tender PDFs/SLDs, search catalogue, inspect board/quote, detect conflicts, run proactive checks | **Autonomous** | RBAC quote/catalogue read check; zero-retention AI provider policy (`store: false`). |
| **Draft Estimate Preparation** | Create draft quote/boards, set explicit board config, add catalogue-grounded BOM items, run 7-rule automation, recalculate pricing, generate draft drawings/assumptions/exclusions, log exceptions | **Autonomous (Draft)** | Server-side tool validation; tagged with AI run provenance; non-destructive to estimator overrides; **full batch undo/rollback**. |
| **Consequential Engineering Overrides** | Waiving AS/NZS 61439/authority compliance checks, accepting unverified dimensions/ratings, substituting discontinued or non-compliant switchgear, overriding fault-withstand/thermal rules | **Human Approval Required** | Explicit approval by authorised Estimator/Senior Estimator with mandatory reason code and audit log entry. |
| **Protected Commercial Decisions** | Changing global/quote margins below threshold (`minMarginAlertPct`), applying discounts/contingencies, overriding labour/overhead/copper rates, repricing existing quotes | **Human Approval Required** | Role-based permission check, before/after commercial delta preview, mandatory approval & audit trail. |
| **Quotation Release & External Sending** | Marking quote as Issued/Approved, sending quotation or RFIs to customer, publishing to customer portal, updating external CRM deal value/stage to Sent/Won | **Human Approval Required** | Authorised human sign-off on pre-release checklist (zero unresolved critical exceptions, zero unpriced/unmapped items). |
| **Live Production Handover** | Creating live projects/jobs/BOMs in WorkGuru | **Human Approval Required** | Duplicate/verification pass + explicit authorised handover approval + immutable handover snapshot. |
| **Supplier Catalogue & Cost Writes** | Activating/retiring SKUs, approving NetPrice updates, bulk sync, modifying company estimating rules | **Human Approval Required (+ External Gates)** | Admin RBAC + written supplier retention/commercial gates (`docs/schneider/integration-notes.md`) + transactional rollback history. |

---

## 5. Non-Functional Requirements

### 5.1 AI Cost, Performance & Quality Policy
- **Capability over cost-cutting:** Prioritise estimating accuracy, engineering reliability, business value, and turnaround over minimising AI token spend. Do not artificially downgrade reasoning models where accuracy suffers.
- **Full telemetry:** Log model, intent/workflow stage, input/output tokens, estimated USD cost, latency, tool calls, fallback triggers, and estimator override/acceptance rates per run (`AiUsageLog` + run traces).

### 5.2 Data Integrity & Immutability
- Preserve existing `CatalogItem.id` values and historical `Quote` / `Board` / `Item` pricing snapshots; never silently mutate historical quotes when catalogue costs or global settings change.
- Require optimistic concurrency/version checks on batch AI mutations, catalogue refreshes, and supplier sync rollbacks.

### 5.3 Security & Confidentiality
- Enforce server-side authentication (`next-auth` JWT + `proxy.ts`) and granular RBAC (`lib/permissions.ts`) on every UI route, API route, MCP endpoint, and AI tool call.
- Never allow AI tools to bypass `requireQuoteEditAccess` or RBAC permissions.
- Enforce zero-data-retention / `store: false` on external AI inference providers; never log raw supplier NetPrice payloads, credentials, or confidential tender files in application logs.
- Validate all uploaded tender files (size limits, MIME/magic-byte validation, malware/sanitisation controls before storage).

### 5.4 Auditability, Recovery & Undo
- **Audit trail:** Every AI run, tool call, human approval, engineering exception resolution, commercial override, quote revision, and external handover must record `actorId`, `aiRunId` (if AI-initiated), timestamp, entity, reason, and before/after state.
- **Undo & Recovery:**
  - Preserve client-side per-board undo (`Ctrl/Cmd+Z`) for manual edits.
  - Introduce **server-side AI batch checkpoints & one-click undo/rollback** so an estimator can revert an entire AI drafting run (or individual AI tool batch) cleanly without losing prior manual work.
  - Preserve immutable Quote Revisions (`-A`, `-B`) for major checkpoints and pre-release freezes.

---

## 6. Open Questions Register

Unknown engineering requirements, business processes, and third-party dependencies are recorded here rather than invented:

| ID | Category | Open Question | Owner / Blocking Phase |
|---|---|---|---|
| **OQ-01** | Engineering | What are Chadwick's authoritative internal rules for enclosure tier/compartment sizing, busbar temperature-rise tables, 50kA+ bracing centres, and supply-authority CT chamber clearances (Ausgrid, Endeavour, Essential, others)? | Chadwick Engineering (Phase 5 & 7) |
| **OQ-02** | Engineering | Which engineering exceptions are hard-blocking (cannot release quote) vs soft-warning (estimator can waive with reason)? | Chadwick Senior Estimators (Phase 5 & 8) |
| **OQ-03** | Commercial | Which roles have authority to approve protected commercial overrides (margin floor, discounts, rate overrides), quote release, and live WorkGuru handover? | Chadwick Management (Phase 4, 9, 11) |
| **OQ-04** | Commercial | What is Chadwick's standard library of quotation assumptions, exclusions, and RFI templates, and how do they map to missing tender parameters? | Chadwick Estimating (Phase 5 & 9) |
| **OQ-05** | Drawings | Are CAD-native exports (e.g., DXF/DWG) required for tender submission, or are dimension-verified SVG + A4/A3 PDF GAs/elevations/SLDs sufficient? | Chadwick Drafting / Estimating (Phase 7) |
| **OQ-06** | Supplier (Schneider) | Pending written Schneider confirmation: durable retention rights for catalogue metadata/ETIM/prices/asset URLs, external embedding rights (for `pgvector`), API rate limits/quotas, full-scope listing/truncation, AU GST treatment, default `netPriceUOM`, and full AU `commercialStatus` vocabulary (`docs/schneider/integration-notes.md`). | Schneider Electric / Admin (Continuous) |
| **OQ-07** | Supplier (Other) | Which non-Schneider suppliers (e.g., NHP, IPD, ABB, Socomec, Carlo Gavazzi) require API/EDI integration vs managed Excel/CSV imports? | Procurement / Admin (Continuous) |
| **OQ-08** | CRM / RFQ | What mailbox/inbox architecture (Microsoft 365 / Graph API, shared estimating inbox, Pipedrive email sync) and deal-stage triggers govern incoming RFQs? | Sales / IT (Phase 10) |
| **OQ-09** | ERP (WorkGuru) | What exact WorkGuru project, task, cost-centre, and BOM payload schema is required for live production handover, and what rollback/cancellation behaviour is needed if a handover fails mid-flight? | Production / WorkGuru Admin (Phase 11) |
| **OQ-10** | Cube Group | How do Bovara, Integra, Reagle, and T&G Sheetmetal differ from Chadwick in product structure (non-switchboard manufacturing vs sheetmetal vs switchgear), pricing formulas, ERP/CRM stack, and data-sharing boundaries? | Cube Group Leadership (Phase 12) |
| **OQ-11** | Infrastructure | What object storage service (e.g., S3-compatible / Cloudflare R2 / Azure Blob) and background job runner will host multi-file tender PDFs, drawings, and long-running AI extraction jobs in production? | Engineering / DevOps (Phase 3) |
