# Technical Architecture

This document describes the **current-state** architecture of Q2C (grounded in the existing repository) and the **target-state** architecture required to deliver the 12-phase roadmap—preserving the deterministic estimating core while introducing evidence-grounded AI automation, controlled tool execution, and future Cube Group multi-company isolation.

---

## 1. Current-State Architecture (Verified Baseline)

### 1.1 Application Stack
- **Framework:** Next.js `16.1.2` (App Router for all UI and REST/SSE routes; single Pages Router route `pages/api/mcp.ts` for MCP), React `19.2.3`, TypeScript `5.9.3`.
- **Styling & UI:** Tailwind CSS v4, shadcn/ui (`new-york`, Radix primitives), `lucide-react`, `cmdk`, `sonner`, `react-resizable-panels`.
- **Database:** PostgreSQL via Prisma `5.22.0` (`prisma/schema.prisma`, 44 migrations through `20261218_supplier_sync_scope`).
- **Authentication & RBAC:** NextAuth v4 (`CredentialsProvider`, `bcryptjs`, JWT strategy with 24h TTL), Next.js `proxy.ts` route guard, normalized `Role` / `Permission` / `RolePermission` / `UserPermission` tables (`lib/permissions.ts`, `lib/api-auth.ts`).
- **Testing:** Node native test runner (`node --test`) — 60 isolated regression tests (`tests/regression/`) and 23 serial PostgreSQL integration tests (`tests/integration/`, with disposable PostgreSQL cluster script).

### 1.2 Core Subsystems (Current State)
- **Deterministic Estimating Core:**
  - `lib/pricing-service.ts` (`calculateQuoteTotalsServerSide`) + `lib/pricing-calc.ts` + `lib/pricing.ts` + `lib/enrichment.ts`.
  - Settings precedence: Quote overrides → `Quote.settingsSnapshot` → Global `Settings` → `DEFAULT_SETTINGS`.
  - `lib/board-item-service.ts`, `lib/busbar-mapping.ts`, and `lib/automation.ts` (7 idempotent server-only reconciliation rules: MCCB trip/base, MCB chassis→N/E links, ATS, MCCB accessories, control wiring, power meter deps, CT/WC metering).
- **AI Layer (Current):**
  - OpenAI Responses API (`lib/openai-responses.ts`) with `store: false`, structured JSON Schema outputs, SSE streaming (`/api/ai/assist`, `/api/ai/extract-sld`), routine vs reasoning model routing, and deterministic fallback when AI is disabled/unavailable.
  - Per-user/quote/board conversations (`AiConversation`, `AiMessage`); raw SQL tables `AiSettings`, `AiUsageLog`, `AiKnowledgeDoc`.
  - ChadGPT chat UI composed from official shadcn AI Elements patterns: `AiAssistantDrawer.tsx` + `ResponseBlocks.tsx` + `SldExtractionReviewCard.tsx`.
  - Structured responses (`lib/ai-blocks.ts`): see §3.1.
  - Stateless Streamable HTTP MCP server (`pages/api/mcp.ts`, Bearer `MCP_API_KEY`) exposing 4 tools (`search_catalog`, `search_projects`, `create_quote`, `create_board`).
- **Drawing Engine (Current):**
  - `lib/visual-board-model.ts` (`isIndicative: true`), `lib/drawing-placement.ts`, `lib/drawing-export.ts` (SVG + A4/A3 PDF via `jspdf`), `BoardDrawingsView.tsx`, and runtime ETIM dimension overlay via `POST /api/catalog/drawing-metadata`.
- **External Integrations (Current):**
  - **Schneider (`lib/suppliers/`):** OAuth, Product Catalog V2, NetPrice V1, rate limiter, reconciliation previews, sync job, pricing/lifecycle admin UI. All retention/bulk/auto-apply gates default **OFF** (`docs/schneider/integration-notes.md`).
  - **Pipedrive (`lib/pipedrive.ts`, `lib/pipedrive-import.ts`):** Read-only search, deal linking, CSV/API sync with `ImportBatch` tracking.
  - **WorkGuru (`lib/workguru/`):** Phase 1 read-only preview & duplicate verification.
  - **Exports:** Tender DOCX (`docxtemplater`), BOM PDF (`pdfmake`), BOM CSV, Drawing SVG/PDF.

### 1.3 Known Technical Debt & Architectural Gaps
1. **Dark mode gaps:** `app/globals.css` lacks `.dark .q2c-estimating`, hardcodes `@apply text-gray-900` on form controls, and has no theme provider or persisted user preference (Phase 2).
2. **Floating-point pricing:** `lib/pricing-calc.ts` uses JS `number` arithmetic instead of `Decimal` (whereas `calculateBusbarUnitPrice` uses `Prisma.Decimal`). Must migrate to `Decimal` (`ROUND_HALF_UP`) without breaking golden quotation parity.
3. **Raw SQL AI tables:** `AiSettings`, `AiUsageLog`, and `AiKnowledgeDoc` are read/written via raw SQL; should be consolidated onto typed Prisma access as AI orchestration expands.
4. **Undo scope:** Current undo (`lib/estimator-productivity.ts`) is client-side only (depth 15, manual edits). AI batch operations require server-side checkpoints and transactional undo.
5. **Inert hybrid retrieval:** `lib/retrieval/` is uncoupled from API routes and `pgvector` is not in Prisma migrations (externally blocked on Schneider embedding rights + DB extension).
6. **Orphaned UI code:** `BoardVisualCanvas.tsx` is unused (superseded by `BoardDrawingsView.tsx`).
7. **Single-tenant schema:** No `companyId` scoping exists yet for Cube Group expansion (Phase 12).

---

## 2. Target Architecture Overview

```mermaid
flowchart TB
  subgraph UI["Web UI (Next.js App Router + Tailwind v4 + Official shadcn AI Elements)"]
    L1["Manual Layout"]
    L2["Collaborative Layout (Resizable AI Panel)"]
    L3["AI-First Workspace"]
    DV["Document & Annotation Viewer + Drawings Canvas"]
  end

  subgraph API["API & Streaming Layer (Next.js Route Handlers + SSE + RBAC/Proxy)"]
    REST["Domain REST APIs"]
    AISTREAM["AI Orchestrator & Streaming API"]
    MCP["External MCP Endpoint (/api/mcp)"]
  end

  subgraph ORCH["Reusable AI Intelligence & Orchestration Layer"]
    ROUTER["Model & Workflow Router (Accuracy-First)"]
    DOCPIPE["Tender Document Intelligence & Conflict Pipeline"]
    TOOLS["Validated Server-Side Tool Registry"]
    GATES["Autonomy & Human Approval Gatekeeper"]
    TELEM["AI Cost, Latency & Accuracy Telemetry"]
  end

  subgraph CORE["Deterministic Estimating & Domain Core (Company-Isolated)"]
    PRICING["Deterministic Pricing Engine (Decimal)"]
    AUTO["Board Config & Component Automation Engine"]
    DRAW["Dimension-Aware SLD / GA / Elevation Engine"]
    KNOW["Company Rules, Knowledge & Correction Store"]
    UNDO["Server-Side Run Checkpoints & Undo"]
  end

  subgraph DATA["Persistence & Storage"]
    PG["PostgreSQL (Prisma + Audit + Evidence + Snapshots)"]
    OBJ["Object Storage (Tender PDFs, Drawings, Exports)"]
  end

  subgraph EXT["External Integrations (Company-Scoped)"]
    SE["Schneider & Supplier Catalogues"]
    PD["Pipedrive CRM & Email/RFQ Intake"]
    WG["WorkGuru ERP Handover"]
  end

  UI --> API
  AISTREAM --> ORCH
  MCP --> TOOLS
  REST --> CORE
  ORCH --> TOOLS
  TOOLS --> GATES
  GATES --> CORE
  DOCPIPE --> OBJ
  DOCPIPE --> PG
  CORE --> PG
  CORE --> EXT
```

---

## 3. Architectural Layers & Key Decisions

### 3.1 Workspace, Theme & Official AI Interface (Phase 2)
- **Theme Management:** Introduce `next-themes` (`attribute="class"`, `defaultTheme="system"`, `enableSystem`) synchronised with a new `User.themePreference` (`"light" | "dark" | "system"`) column via `/api/user/preferences`. Remove hardcoded light-only text/background classes from `app/globals.css` and estimating/drawing components.
- **Unified Workspace Shell:** Refactor `NewWorkspaceShell` to support three layout modes persisted per user (`manual`, `collaborative`, `ai_first`) via `react-resizable-panels`, all bound to the same `QuoteContext` and quote/board APIs.
- **Generative UI (implemented, Phase 2C.1):**
  - The model returns `summary` (Markdown) plus `blocks: [{ type, findingIds }]`, constrained by the Responses JSON Schema. It chooses views; it cannot supply values, rows or markup.
  - The server validates blocks with `resolveBlocks` against deterministic data on the same response (`findings`, `costSummary`, `costBreakdown`, `groundedCatalogSuggestions`, `citations`). Unknown types and ids, empty blocks and duplicates are dropped; findings about the question itself and conflicts cannot be omitted from a findings view.
  - The client renders through a fixed registry (`ResponseBlocks.tsx`). Stored replies without `blocks` are converted by `responseView`, and unknown severities never render as success.
  - Findings carry a stable `id` and a `severity` (`conflict`, `warning`, `missing_info`, `info`, `pass`) separate from their proof `status`.
  - Catalogue lookups run only for product requests, per term naming a device or part number; ranking and constraint enforcement are unchanged.
  - Citations list only the Q2C rules behind what the reply shows.
- **Official shadcn AI Elements (UI implemented):** Keep composing from the shadcn registry. Remaining: typed tool-call lifecycle events (`tool_start`, `tool_progress`, `tool_result`, `tool_error`, `approval_required`) over SSE.

### 3.2 Tender Document Intelligence & Evidence Pipeline (Phase 3)
- **Document Storage:** Store uploaded tender packages (SLDs, specifications, schedules, addenda) in private object storage (exact provider tracked in OQ-11), with PostgreSQL metadata (`TenderPackage`, `TenderDocument`, SHA-256 hash, document type, revision/addendum order, processing status).
- **Extraction Pipeline:** Asynchronous job execution for multi-page documents (avoiding serverless/request timeouts), producing:
  - `ExtractedRequirement` records with typed values, confidence (`explicit`, `inferred`, `ambiguous`, `missing`, `conflict`), and **immutable source anchors** (`documentId`, `pageNumber`, `clauseRef`, normalised `boundingBox` coordinates).
  - Cross-document reconciliation pass detecting addendum overrides and SLD-vs-spec-vs-schedule conflicts.
  - `DocumentAnnotation` and `EngineeringException` records linked to `Board` and `Item` entities.

### 3.3 Validated Server-Side AI Tool Execution (Phase 4)
- **Single Execution Boundary:** Every state-changing AI action invokes a typed server-side tool in `lib/ai/tools/` that delegates directly to existing domain services (`lib/board-item-service.ts`, `lib/automation.ts`, `lib/pricing-service.ts`, `lib/quote-service.ts`). AI never writes raw SQL or bypasses domain validation.
- **Shared with MCP:** `pages/api/mcp.ts` and the in-app AI orchestrator share the same underlying validated tool handlers and permission checks.
- **Draft vs Approval Enforcement:**
  - Each tool declares its autonomy tier (`read`, `draft_write`, `approval_required`).
  - `draft_write` tools execute within an `AiRun` transaction/checkpoint, tagging created/modified records with `aiRunId` and preserving estimator-locked overrides.
  - `approval_required` tools create a persisted `ApprovalRequest` (before/after diff, impact summary, required permission) and pause until an authorised human approves via the UI/API.
- **Batch Undo & Recovery:** Every mutating `AiRun` captures a compensating `AiRunCheckpoint` (ordered before/after entity snapshots + optimistic revision checks). One-click undo reverts the run atomically, refusing silent overwrite if a human subsequently edited an affected record (offering selective revert or conflict review).

### 3.4 Deterministic Estimating Core & ChadGPT Convergence (Phases 5–6)
- **Bringing ChadGPT into Q2C:** Converge ChadGPT's modular assembly composition, rule provenance (`sourceType`, `ruleId`, `ruleVersion`, `reason`, `sourceBoardFields`), non-destructive estimator overrides (`EffectiveBomLine` semantics), and `Decimal` commercial pricing directly into Q2C's deterministic core—eliminating any split-brain between standalone ChadGPT and Q2C.
- **Strict Catalogue Grounding:** All AI-proposed components resolve against `CatalogItem` by exact `id` or `partNumber` + canonical manufacturer. Unmapped items become explicit `EngineeringException` entries rather than `$0` or phantom lines.
- **Multi-Board Orchestration (Phase 6):** A quote-level orchestrator parses the tender package into a board register, runs per-board extraction and deterministic rule evaluation in bounded parallel batches, applies shared tender specifications/addenda, and produces a unified multi-board draft quote with roll-up completeness and exception metrics.

### 3.5 Technical Drawings Engine (Phase 7)
- Upgrade `lib/visual-board-model.ts` and `lib/drawing-placement.ts` from indicative layouts to constraint-driven GA, Front Elevation, and SLD layout models:
  - Consume verified manufacturer ETIM dimensions (`ProductTechnicalAttribute`) and enclosure geometry rules (tier widths/heights/depths, busbar zones, CT chambers, cable zones).
  - Explicitly distinguish **verified** vs **estimated/unresolved** dimensions on both interactive canvas and exports.
  - Retain deterministic SVG + A4/A3 PDF export (`lib/drawing-export.ts`), with a modular exporter seam for CAD/DXF if confirmed in OQ-05.

### 3.6 Knowledge, Learning & Retrieval (Phase 8)
- **Versioned Company Rules:** Promote `AiKnowledgeDoc` into structured, versioned, approval-gated `CompanyRule` and `StandardClause` records (engineering rules, supply authority rules, standard assumptions/exclusions).
- **Estimator Correction Capture:** Record structured diffs whenever an estimator overrides an AI-proposed board parameter, component, or exception resolution (reason + context), feeding curated, approved examples into retrieval/prompting without silently mutating deterministic rules.
- **Hybrid Retrieval:** Use exact part number + structured ETIM attribute filters + PostgreSQL full-text search by default. Enable `pgvector` semantic retrieval (`lib/retrieval/`) only for permitted content (company knowledge, historical quotes, and supplier data only if written embedding rights are granted).

### 3.7 Integrations Architecture (Phases 9–11)
- **Schneider & Suppliers:** Maintain the supplier-agnostic adapter model (`Manufacturer`, `ManufacturerProduct`, `SupplierProduct`, `SupplierSyncRun`) and strict feature/approval gates (`docs/schneider/integration-notes.md`).
- **Pipedrive & RFQ Intake (Phase 10):** Evolve `lib/pipedrive.ts` with idempotent webhook/polling sync, automated deal-to-project/draft-quote triggers, and an email/document ingestion pipeline that attaches RFQ files to a `TenderPackage` for automated draft preparation.
- **WorkGuru Handover (Phase 11):** Extend `lib/workguru/` from read-only preview to a two-phase gated handover (`preview & verify` → `human approval` → `idempotent push` with immutable `WorkGuruHandover` audit record).

### 3.8 Multi-Company Isolation for Cube Group (Phase 12)
- Introduce a `Company` tenant entity (`chadwick`, `bovara`, `integra`, `reagle`, `tg-sheetmetal`) with mandatory `companyId` scoping enforced at the repository/service layer (and PostgreSQL Row-Level Security where appropriate):
  - **Shared across Cube Group:** Application shell, auth core, document intelligence pipeline, AI orchestration & tool framework, telemetry, drawing engine framework.
  - **Strictly isolated per company:** `CatalogItem` & supplier accounts/prices, `Settings` & pricing formulas/rules, `CompanyRule` & knowledge bases, `Template`s, `Project`/`Quote`/`Board` data, CRM/ERP credentials, and `AuditLog` partitions.
- Design Phase 2–11 modules cleanly (avoiding hardcoded `"Chadwick"` strings in business logic or singleton `id="global"` assumptions where avoidable) so Phase 12 tenant scoping is additive rather than a rewrite.

---

## 4. Security, Auditability & Data Integrity Controls

| Control Area | Architectural Mechanism |
|---|---|
| **Authentication & RBAC** | NextAuth JWT + `proxy.ts` + server-side `requirePermission` / `requireQuoteEditAccess` enforced identically on UI routes, REST APIs, AI tool calls, and MCP endpoints. |
| **AI Data Privacy** | `store: false` on OpenAI Responses API; zero raw supplier NetPrice payloads in prompts or logs; PII/confidential tender files stored encrypted at rest in private object storage with short-lived signed URLs. |
| **Upload & Content Safety** | Magic-byte validation, file-size limits, sanitised HTML/Markdown rendering, allowlisted external asset hosts (`trusted-hosts.ts`). |
| **Historical Quote Integrity** | `Quote.settingsSnapshot` freezes commercial settings; `Item` lines store point-in-time prices/descriptions; catalogue refreshes require explicit preview + digest verification. |
| **Auditability** | Unified audit log covering user actions, `AiRun` tool executions, approval decisions, supplier syncs (`SupplierSyncRun`), and external handovers. |
| **Recovery & Undo** | Client undo stack for rapid manual edits; server-side `AiRunCheckpoint` transactional rollback for AI batches; immutable `Quote` revisions (`-A`, `-B`); transactional supplier sync rollback. |
| **AI Telemetry** | Every AI run logs model, stage, tokens, USD cost, latency, tool calls, fallbacks, and estimator override rate—enabling accuracy and turnaround benchmarking without artificially crippling model selection. |
