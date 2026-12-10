# 04 — AI (OpenAI), ChadGPT Shared Engine & Schneider API Architecture

## 1. Core Architectural Principle: Deterministic Core, Probabilistic Assist

To avoid hallucinated part numbers, non-reproducible pricing, and duplicated engineering engines between **Q2C** and **ChadGPT**, enforce a strict two-layer boundary:

```mermaid
flowchart TB
    subgraph AI["Probabilistic Assist Layer (OpenAI API)"]
        A1[SLD / Spec PDF & Image Extraction]
        A2[Natural Language Board Config]
        A3[Semantic + Attribute Catalog Search]
        A4[Missing-Item & Anomaly Copilot]
        A5[Plain-English Engineering Explanations]
    end

    subgraph CORE["Shared Deterministic Core (@chadwick/estimating-core)"]
        C1[BoardConfig Schema & Validator]
        C2[Modular Rule Pipeline & Provenance]
        C3[Compatibility & Completeness Engine]
        C4[Commercial Pricing Engine<br/>decimal.js ROUND_HALF_UP]
        C5[Non-Destructive BomLineOverride Resolver]
    end

    subgraph DATA["Grounded Data & External Systems"]
        D1[(PostgreSQL / Prisma<br/>CatalogItem + Rules + Quotes)]
        D2[Schneider Electric API<br/>Staged Catalog Sync]
        D3[Pipedrive CRM Sync]
        D4[WorkGuru Integration<br/>Separate Write Workstream]
    end

    AI -- "Structured JSON proposals<br/>(with confidence + RFIs)" --> CORE
    CORE -- "Deterministic BOM, totals,<br/>flags & provenance" --> D1
    D2 -- "Admin-approved sync" --> D1
    D3 <--> D1
    D1 -- "CanonicalBOM contract" --> D4
```

**Non-Negotiable Rules:**
1. OpenAI **never** calculates prices, margins, copper weights, or labour totals.
2. OpenAI **never** invents SKUs; every suggested part must resolve via exact `partNumber`/`catalogueProductId` lookup against `CatalogItem`, or emit an explicit `UNMAPPED_CATALOGUE_PRODUCT` flag.
3. All engineering rules, compatibility checks, and commercial pricing live **once** in `@chadwick/estimating-core` and are consumed by both Q2C and ChadGPT.

---

## 2. Shared Capabilities with ChadGPT (`@chadwick/estimating-core`)

Rather than maintaining Q2C's 1,758-line `lib/board-item-service.ts` + 1,301-line `lib/automation.ts` + float-based `lib/pricing.ts` separately from ChadGPT:

| Capability | Current Q2C State | Shared Target (`@chadwick/estimating-core`) |
|---|---|---|
| **Board Configuration Contract** | Unvalidated `Board.config` JSON string; silent field mutations | Versioned Zod `BoardConfig` schema with explicit `unconfirmed` / RFI states (no silent magic defaults) |
| **Rule Execution Pipeline** | Split across `board-item-service.ts` & `automation.ts` with order bugs and missing orphan cleanup | Single ordered pure `evaluateRules(context)` pipeline emitting `TargetBomLine[]` with `ruleId`, `ruleVersion`, `reason`, `standardRef`, `sourceBoardFields` |
| **Override Management** | `mccbOverrides` stuffed inside `Quote.settingsSnapshot`; inconsistent locks | First-class `BomLineOverride` table/model reconciled via `EffectiveBomLine` (survives rule re-runs without losing estimator edits) |
| **Commercial Pricing** | IEEE 754 JS `number` math; duplicated in `QuoteContext`, `ExportService`, `BoardComposition` | Pure `calculateCommercialPricing()` using `decimal.js` with `Decimal.ROUND_HALF_UP`, money serialized as decimal strings |
| **Catalogue Grounding** | Substring `partNumber`/`name` fallback in `lib/enrichment.ts` | Strict `findRequiredCatalogueProduct()` by stable ID/`partNumber`; missing items emit `CATALOGUE_PRODUCT_REQUIRED` instead of `$0` |
| **MCP / Agent Surface** | `pages/api/mcp.ts` exposes 4 tools directly over Q2C services | Both Q2C UI and ChadGPT invoke the same domain services; MCP becomes a thin authenticated adapter over shared services |

**Migration Strategy:** Extract pure functions first (pricing + copper math + busbar mapping + validation rules) into `@chadwick/estimating-core` (workspace package or versioned private npm package), run shadow parity tests comparing legacy Q2C totals vs core `Decimal` totals on historical quotes, then retire legacy `lib/pricing.ts` and `lib/board-item-service.ts` incrementally.

---

## 3. OpenAI API Opportunities (High-ROI, Low-Risk Use Cases)

| Use Case | OpenAI Capability | Input -> Structured Output | Deterministic Guardrail |
|---|---|---|---|
| **1. SLD & Tender Spec Extraction** | Vision + Structured Outputs (`gpt-4o` / `gpt-5` JSON Schema) | PDF/PNG SLD + spec pages -> `BoardConfig` draft + outgoing circuit schedule + `confidence` per field + `rfiQuestions[]` | Missing fields stay `unconfirmed` (never guessed); estimator reviews highlighted diff before `evaluateRules()` runs. |
| **2. Natural Language Board Configuration** | Structured Outputs | *"Outdoor 1250A 50kA Form 3b custom stainless MSB with Ausgrid CT metering and 2x 250A MCCB feeders"* -> `BoardConfig` patch + candidate circuit intents | Validated by Zod `BoardConfig` schema + wizard/engineering rules; previewed before commit. |
| **3. Intelligent Catalogue Search** | Embeddings (`text-embedding-3-small` + `pgvector`) + structured filters | *"250A 3P electronic trip 36kA MCCB"* -> hybrid vector + SQL filter on `brand`, `amperage`, `faultRatingKa`, `poles`, `frame` | Returns **only** real `CatalogItem` rows; compatibility badges computed deterministically against active board spec. |
| **4. Missing-Item & Anomaly Detection** | Structured Outputs review pass over `(BoardConfig, EffectiveBomLine[], SpecText)` | Detects cross-document omissions (e.g., spec mentions *"Generator changeover interlock"* or *"Power quality meter with Modbus"* absent from BOM) | Surfaced strictly as **advisory P1/P2 Review Suggestions** with evidence quotes; never auto-mutates BOM without click. |
| **5. Plain-English Engineering Explanations** | Lightweight LLM synthesis (cached by `ruleId` + board context) | Converts deterministic rule provenance + AS/NZS 61439 references into clear explanations for junior estimators or client tender notes | Grounded strictly in rule metadata + `knowledge/estimating-rules/*.md`; deterministic fallback template always available offline. |

**Cost & Privacy Controls:**
- Zero-data-retention (ZDR) OpenAI API enterprise tier; strip client PII/pricing margins from prompts where not needed (SLDs and catalog queries do not need commercial margins).
- Cache embeddings on `CatalogItem` update and cache rule explanations by `(ruleId, configHash)`.

---

## 4. Schneider Electric API Integration Strategy (Credentials Available, Untested)

Schneider Electric is Q2C's primary switchgear brand (`lib/catalog-server.ts:17`). Because credentials exist but are untested, follow a **staged, non-destructive integration**:

1. **Stage 0 — Credential & Sandbox Discovery (Read-Only):**
   - Verify OAuth2 / API key auth, rate limits, and available endpoints (Product Catalogue / ETIM technical attributes / Price & Availability / Lifecycle Status / Accessories & Spare Parts) in an isolated script/sandbox outside production.
2. **Stage 1 — Attribute & Lifecycle Enrichment (High Value for Compatibility Engine):**
   - Enrich `CatalogItem` with structured electrical metadata currently missing in Q2C (`ratedCurrentA`, `breakingCapacityKa`, `poles`, `frameSize`, `tripUnitType`, `lifecycleStatus: ACTIVE | END_OF_LIFE | OBSOLETE`, `replacementPartNumber`, `mandatoryAccessories[]`).
   - Immediately powers **End-of-Life warnings** in Quote Validation and **data-driven compatibility recommendations** (replacing hardcoded SKU arrays in `lib/automation.ts:8-100`).
3. **Stage 2 — Staged Pricing Sync (Never Auto-Mutate Active Quotes):**
   - Scheduled/manual admin job fetches Schneider trade/net prices into a **`CatalogSyncStaging`** table -> Admin reviews price diffs (`+X%`, new SKUs, discontinued SKUs) -> explicit Approve updates `CatalogItem` + logs `CatalogImport`.
   - Active/sent quotes remain protected by frozen `settingsSnapshot` and explicit `refresh-catalog` opt-in.
4. **Stage 3 — Real-Time Availability Check (Optional):**
   - On-demand stock/lead-time badge at Final Quote Validation (cached with short TTL, graceful fallback if API is unreachable).

---

## 5. WorkGuru Write Integration Boundary

- **Current State:** Phase 1 strictly read-only (`lib/workguru/workguru-client.ts`, `lib/workguru/preview-service.ts`, `app/workguru-import/page.tsx`).
- **Boundary:** WorkGuru write/create mutations remain a **separate workstream**. To keep that workstream clean and decoupled, Q2C should freeze a stable **`WorkGuruHandoffContract`** sourced from `@chadwick/estimating-core`'s `CanonicalBOM` + deterministic `workshop-categorization` + `calculateCommercialPricing()`, ensuring WorkGuru never depends on Q2C's UI state or legacy float math.
