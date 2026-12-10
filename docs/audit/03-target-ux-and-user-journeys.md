# 03 — Target Estimating UX, User Journeys & Screen Blueprints

## 1. Design Philosophy & Brand System (Impeccable Operate Mode)

Q2C is an **Operate-mode** industrial engineering workspace: scanability, precision, speed, and earned familiarity outrank decorative expression.

- **Brand Identity Preserved & Hardened:**
  - **Brand Accent:** `#2b95ff` (Chadwick Blue) for active selections, focus rings, progress indicators, and subtle highlights.
  - **Accessible Primary Action:** `#0066CC` (hover `#0052A3`) with `#FFFFFF` text (**5.6:1 contrast**, fixing the current 3.05:1 WCAG AA failure of white-on-`#2b95ff`).
  - **Surfaces:** Pure white `#FFFFFF` primary canvas; cool neutral `#F8FAFC` for sidebars/rails; `#E2E8F0` hairline borders (zero AI-slop `border-l-4` side tabs or `border-b-2` rounded-card clashes).
  - **Typography:** `Inter` (UI, labels, prose) + `Geist Mono` with `tabular-nums` (part numbers, ratings, quantities, currency, labour hours). Minimum body/data size `12px` (`text-xs`), never `9px`/`10px` low-contrast micro-text.
  - **Semantic State Palette (all >= 4.5:1 on surface):**
    - `Mandatory Incomplete / Error`: `#B91C1C` on `#FEF2F2`
    - `Engineering Warning / Review Needed`: `#B45309` on `#FFFBEB`
    - `Complete / Validated`: `#15803D` on `#F0FDF4`
    - `Auto-Selected (Rule Provenance)`: `#1D4ED8` on `#EFF6FF`
    - `Not Applicable (N/A)`: `#475569` on `#F1F5F9`

---

## 2. Core Architectural Shift: One Unified Workspace, Two Speeds

Retire the fragmented `Standard` vs `Estimator` views, the blocking 3-step `PreSelectionWizard` modal, the 60% `ItemSelection` overlay, and `SgSheetView`. Replace them with **one unified Quote Workspace** that adapts seamlessly between two interaction speeds:

| Capability | Guided Mode (Junior / Non-Engineer) | Fast Mode (Experienced Estimator) |
|---|---|---|
| **Board Setup** | Inline collapsible Guided Stepper with plain-English tooltips, recommended defaults, and live rule-impact preview | Compact inline Spec Bar (all key electrical params editable in 1 click, zero modal barrier) |
| **Navigation** | Linear "Next Incomplete Category" CTA + visible category checklist | Unrestricted random access via left Category Rail, `1`–`6` hotkeys, and `Cmd+K` jump |
| **Product Selection** | Filtered to **Compatible Products** first (matching board kA, frame, rating) with "Why compatible" chips | Instant inline Quick-Add (`A` or `/`) by part number, keyword, or natural language + bulk multi-select paste/add |
| **Auto-Selected Items** | Plain-English explanation cards ("Added 2x Terminal Shields for NSX250 per AS/NZS 61439 Form 3b") | Compact provenance chip (`Auto · Form 3b`) expandable via click or keyboard (`Space`/`Enter`, not hover-only) |
| **Validation** | Step-by-step fix prompts with 1-click "Add Recommended Item" | Live Validation Drawer listing all blockers/warnings with jump-to-line links |

Both modes share the **exact same underlying data model, lock semantics, decimal precision, and pricing engine**.

---

## 3. Component Category Governance (Eliminating Overlooked Items)

Every switchboard type (MSB, MDB, DB, CT Metering Enclosure, Tee-Off Box, etc.) defines a deterministic **Category Governance Matrix** structured around modular switchboard anatomy (aligned with `@chadwick/estimating-core`):

1. **Enclosure & Mechanical** (`Mandatory` for all boards) — Plinth/base, tiers, compartments, doors, gland plates, finish/IP.
2. **Main Busbar & Supports** (`Mandatory` for MSB/MDB/DB; `Optional` for remote meter panels) — Horizontal busbars, droppers, cleats/supports, insulation, fault bracing.
3. **Incomer & Main Switch** (`Mandatory` for MSB/MDB/DB) — ACB/MCCB/Isolator, trip unit + base, spreaders, handles, shields, interlocks.
4. **Metering & Authority Compliance** (`Mandatory` for MSB/CT Enclosure; `Optional` for DB) — CT chamber, test block, potential fuses, CTs, whole-current meters, power quality meters.
5. **Outgoing Distribution & Chassis** (`Mandatory` for MSB/MDB/DB; `N/A` allowed on single-incomer enclosures) — Encapsulated chassis, outgoing MCCBs/MCBs/RCBOs, neutral/earth links.
6. **Protection, Control & Ancillaries** (`Mandatory` for MSB/MDB; `Optional` for DB) — Surge diverter (SPD + backup fuses), PFR, control relays, wiring looms, labelling, testing, delivery/site reconnection.

### Category States & Non-Destructive Review
Each category on a board holds an explicit status:
- `MISSING` (Red) — Mandatory category has 0 items or unresolved P0 validation blocker.
- `NEEDS_REVIEW` (Amber) — Items exist (or were auto-added/edited since last sign-off) and require estimator confirmation.
- `COMPLETE` (Green) — All mandatory requirements met, zero P0 blockers, reviewed by estimator.
- `OPTIONAL_EMPTY` (Neutral) — Optional category with no items; does not block quote completion.
- `NOT_APPLICABLE` (Slate) — Estimator explicitly marked N/A **with a required short reason** (e.g., `"Client supplying free-issue CT chamber"`, `"Direct-fed DB — no main busbar"`), recorded in audit trail and surfaced in final quote exclusions/assumptions.

**Key Fix:** Editing an item in *Outgoing Distribution* only transitions *Outgoing Distribution* (and any category with a newly triggered dependency) to `NEEDS_REVIEW` — **never** wiping sign-off on unrelated categories.

---

## 4. Completeness, Dependency Validation & Automatic Selection Explanations

- **True Board Completeness Score (`0–100%`):** Replaces the broken `items.length >= 1` green dot in `BoardList.tsx:125-138`. Computed deterministically from:
  - `(Mandatory Categories COMPLETE or N/A) / (Total Mandatory Categories)` AND `0 P0 Engineering Blockers`.
- **Deterministic Dependency & Compatibility Rules:**
  - Every auto-added line carries structured provenance: `ruleId`, `plainEnglishReason`, `engineeringStandard` (e.g. `AS/NZS 61439.2` / `Ausgrid NS148` / `Chadwick Rule`), `triggeringFieldOrItem`, and `quantityFormula` (e.g., `"2 per NSX250 MCCB (Line & Load)"`).
  - **Non-Destructive Overrides (`BomLineOverride`):** Estimators can override an auto-selected quantity or swap/exclude an accessory with a required reason code. Rule re-evaluations preserve the override and display an `Overridden` badge (with 1-click "Restore Rule Default") instead of silently overwriting or locking inconsistently.
  - **Live Compatibility Alerts:** Flag breaker kA < board fault rating, incomer rating > busbar rating, missing MCCB base/handle/shield, missing SPD backup fuses, CT rating mismatch, or shipping split > 4000mm with 1 section.
  - **Compatible Product Recommendations:** When adding to a category (e.g., Incomer on a `630A / 36kA / Form 3b` board), the picker ranks compatible catalog items first (`630A >= 36kA` frames) and offers 1-click bundle add (breaker + base + rotary handle + terminal shields).

---

## 5. Productivity Features: Templates, Reuse, Bulk Ops, Shortcuts, Autosave & Revision Diff

- **Board Templates & Historical Quote Reuse:**
  - Save any validated board as a reusable **Company Board Template** (e.g., *"Std 630A Indoor Custom MSB — Ausgrid CT"*).
  - **"Reuse from Past Quote"** drawer: search won/recent quotes by rating, client, or board type; preview BOM + updated catalog prices before cloning into the active quote.
- **Bulk Operations:**
  - Checkbox multi-select across BOM rows (`Shift+Click` range select) for bulk quantity update, bulk delete, bulk move to optional, or bulk catalog price refresh.
  - **Bulk Quick-Add / Paste List:** Paste part numbers + quantities (e.g., from a switchboard schedule) -> instant catalog matching + fuzzy/AI suggestion for unmatched rows -> single transactional commit.
- **Keyboard Shortcuts (Global in Quote Workspace):**
  - `Cmd/Ctrl + K`: Command Palette (quotes, boards, templates, actions)
  - `/`: Focus inline product search
  - `A`: Quick-add item to active category
  - `1`–`6`: Jump directly to Component Categories 1–6
  - `[` / `]`: Previous / Next Board
  - `V`: Toggle Guided / Fast mode
  - `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z`: Undo / Redo (client command stack synced with server mutations)
  - `Esc`: Close any popover, modal, or inline search
  - `?`: Open Keyboard Shortcuts legend
- **Debounced Autosave & Conflict Safety:**
  - Replace all per-keystroke `PUT` calls with `400ms` debounced saves + flush on `onBlur` / route exit.
  - Show explicit state pill (`Saved 2s ago`, `Saving…`, `Offline / Retry` with toast + retry button — never silently swallow errors to `console.error`).
- **Semantic Revision & Board Comparisons:**
  - Upgrade `BoardComparisonModal` into a full-width, horizontally responsive **Revision & Board Diff View** showing: Spec changes (`config` diff), Added/Removed/Qty-Changed BOM lines, Price/Margin delta (`Δ Material`, `Δ Labour`, `Δ Sell`), and Engineering Flag delta.

---

## 6. End-to-End User Journeys

### Journey A: Guided Estimation (Non-Engineer / Junior Estimator)
```mermaid
flowchart LR
    A[Create / Open Quote] --> B[Choose Source: Blank / Template / Past Quote / Upload SLD]
    B --> C[Guided Board Setup<br/>Plain-English steps + Live Rule Preview]
    C --> D[Auto-Populated Baseline BOM<br/>with Explanations]
    D --> E[Walk Mandatory Categories 1..6<br/>Compatible Product Picks + N/A Reasons]
    E --> F[Resolve Validation Flags<br/>0 P0 Blockers]
    F --> G[Live Pricing & Margin Check]
    G --> H[Final Validation Gate<br/>Export DOCX / BOM PDF / Share]
```

### Journey B: Fast-Path Tender (Experienced Estimator)
```mermaid
flowchart LR
    A[Open Quote / Cmd+K] --> B[Clone Past Board or Template]
    B --> C[Edit Inline Spec Bar<br/>Instant Rule Diff Preview]
    C --> D[Jump Categories via 1..6<br/>Inline Quick-Add or Bulk Paste]
    D --> E[Review Changed Categories Only<br/>Override w/ Reason if Needed]
    E --> F[Compare vs Rev A<br/>Verify Margin & Engineering Flags]
    F --> G[Sign Off & Export]
```

---

## 7. Screen Blueprints

See the interactive, brand-preserving HTML prototype at [`docs/audit/designs/proposed-estimating-workspace.html`](./designs/proposed-estimating-workspace.html).

### Layout Topology (Responsive 3-Pane + Adaptive Breakpoints)
1. **Compact Persistent Header (`48px`):** Quote No (`Q26-0240`), Revision selector (`Rev B` + `Compare`), Project/Client breadcrumb (click to edit inline), Mode toggle (`Guided` | `Fast`), Autosave status pill, Undo/Redo, and primary `Validate & Export` CTA (`#0066CC`).
2. **Left Navigation Rail (`260px`, collapsible on `<1280px`, drawer on `<1024px`):**
   - **Boards List:** Each board shows true Completeness % ring (`e.g. 83% · 1 blocker`) and live Ex-GST total. `+ Add Board` opens choice of Blank, Template, Past Quote, or SLD Upload.
   - **Active Board Category Checklist (1–6):** Mandatory/Optional/N/A badges, item counts, and 1-click jump.
3. **Center Estimating Canvas (`minmax(0, 1fr)`):**
   - **Inline Board Spec Strip:** Collapsible electrical summary (`MSB · Indoor · Custom · 800A · 36kA · Form 3b · IP42 · Ausgrid CT`) — click any chip to edit inline with a live "Rule Impact Preview" banner before applying.
   - **Category-Grouped BOM (Expanded by default for active/incomplete categories):** Clean table with `tabular-nums`, inline quick-add row at the bottom of every category, `Auto` provenance pills (click/Enter for plain-English explanation + override), inline decimal qty edit (debounced), and bulk-select checkboxes.
4. **Right Live Pricing & Validation Rail (`320px`, collapsible to slim summary bar with correct Gross Margin %):**
   - **Single Financials Hero Card (no duplicated profit blocks):** Ex-GST Sell, Inc-GST Total, Gross Margin % (`profit / sellPriceRounded`), Labour Hours, Copper $/kg indicator.
   - **Engineering Validation Panel:** Grouped `P0 Blockers` (blocks final sign-off), `P1 Warnings` (requires acknowledgement), and `Assumptions / N/A Reasons`.
   - **Final Quote Validation Gate:** Pre-export checklist verifying 0 P0 blockers, 0 unmapped/zero-price catalog items, margin >= `minMarginAlertPct`, and all mandatory categories Complete or N/A.
