# 01 — Product, UX, Accessibility & Frontend Audit

## 1. Root Cause Analysis: Why Q2C Behaves as a Rigid Configurator & Why Estimators Overlook Components

Estimators report poor usability and missed components not because Q2C lacks features, but because the **interaction architecture actively hides board state, fragments workflows across incompatible modes, and provides false completeness signals**:

### 1.1 Everything Starts Hidden or Behind Modals
- **Collapsed-by-default BOM (`P0`):** In default `standard` mode (`context/QuoteContext.tsx:210`), `components/QuoteBuilder/BoardContent.tsx` defaults every master category (`line 994`) and every nested subcategory (`lines 697, 846`) to collapsed (`collapsedSections[key] !== false`). Auto-generated `Basics`, `Switchgear`, and `Busbars` are invisible until manually expanded level by level.
- **Full-screen 3-step Wizard Modal (`P1`):** Creating or editing any board parameter forces `components/QuoteBuilder/PreSelectionWizard.tsx:1217-1328` over the entire workspace, obscuring the BOM and live pricing. Step 2 ("Functional", `lines 813-1214`) packs 14+ controls (13 current ratings, 5 fault ratings, 8 forms, 3 expandable metering blocks, SPD, ACBs, drawing ref, 2 note fields).
- **60% Overlay Catalog Drawer + 3-Click Gating (`P1`):** `components/QuoteBuilder/ItemSelection.tsx` lives inside a `w-[60%]` overlay (`app/quote/[id]/page.tsx:428-454`) that covers the BOM and costing rail. Worse, `ItemSelection.tsx:628-657` refuses to display products until the user clicks through `L1 -> L2 -> L3`, resetting `items` to `[]` at each intermediate step.
- **Collapsed Quote Metadata Header (`P2`):** `app/quote/[id]/page.tsx:30, 89-96` hides Project, Client, Quote Number, and Status behind a collapsed header bar. `ShareDialog` (`page.tsx:31, 457-461`) has no visible trigger button in `page.tsx`.

### 1.2 False Completeness & Zero Engineering Validation
- **Misleading Green "Ready" Indicator (`P0`):** `components/QuoteBuilder/BoardList.tsx:125-138` marks any board with `>= 1` item and `width <= 4000mm` as green ("Ready") — even when switchgear, busbars, metering, or protection are completely missing or unreviewed.
- **Detached, Fragile Review Checklist (`P1`):** The `reviewedCategories` checklist is buried at the bottom of the scrollable right-hand `GrandTotalView.tsx:378-414`, uses 5 Estimator-mode labels (`Basic`, `Switchgears`, `Switches`, `Busbars`, `Misc`) that do not match default `BoardContent` labels (`Basics`, `Switchgears`, `Busbars`, `Other / Additional Items`), and is **completely wiped to `[]` on any single item add, edit, or delete** (`context/QuoteContext.tsx:491, 533, 573`).
- **No Electrical Compatibility or Missing-Item Checks (`P0`):** Aside from a single hardcoded NSX100 rotary handle ghost row (`BoardContent.tsx:737-755, 866-892`), width > 4000mm check (`PreSelectionWizard.tsx:491`), and CT > Board rating warning (`line 969`), there is no validation of breaker kA vs board fault rating, breaker frame vs busbar/chassis rating, enclosure compartment capacity, or missing mandatory categories.

### 1.3 Fragmented Modes & Silent State Corruption
- **Standard vs Estimator Mode Parity Failure (`P0`):**
  - `components/QuoteBuilder/EstimatorBoardContent.tsx` adds board search, expanded sections, and per-section `+ Add` buttons, **but**:
    - Ignores `isQtyLocked` (`lines 78-105`), allowing direct edits to locked system-managed Basics.
    - Uses `parseInt(e.target.value)` (`line 89`), silently truncating decimal copper busbar lengths (e.g., `2.5m` -> `2`).
    - Drops `ManualItemForm` editing for `Other` items and drops `SystemItemHoverCard`.
- **Cubic Material Option Mismatch & Silent Depth Mutation (`P0`):**
  - `PreSelectionWizard.tsx:348` returns `['Powder Coated Mild Steel']` for Cubic, while `useEffect` at `lines 410-413` forces `config.material = 'Mild Steel'`, leaving no card visually selected.
  - `PreSelectionWizard.tsx:431-459` silently overwrites `enclosureDepth` whenever `currentRating` or `includesAcbs` changes, with zero user feedback.
- **`SgSheetView` Silent Clear Failure (`P1`):** `components/QuoteBuilder/SgSheetView.tsx:41-47` only calls `onAdd` when `finalQty > 0`; clearing a cell to `0` or blank does **not** remove the item. It also hides unit prices, labour hours, and search, and renders dead `"Not found in catalog"` blocks (`lines 135-154`).
- **Contradictory Lock Affordances (`P1`):** `BoardContent.tsx:417-418` hardcodes `isDeleteLocked = false` (leaving lines `596-615` as dead code), `ItemSelection.tsx:64,160,234` locks all `isAutoManaged` items, and `ItemBadges.tsx:59,69` renders a `<LockIcon>` even on unlocked items.
- **Markup vs Margin Discrepancy (`P0`):** `components/QuoteBuilder/SlimCostingRail.tsx:11` computes `profit / totalCost` (markup on cost) and labels it Margin, whereas `CostingView.tsx:32` and `GrandTotalView.tsx:56` compute `profit / sellPriceRounded` (gross margin on sell).

---

## 2. Nielsen's 10 Usability Heuristics Evaluation

| # | Heuristic | Score | Key Evidence |
|---|-----------|-------|--------------|
| 1 | Visibility of System Status | **2/4** | Autosave badge exists (`page.tsx:157-161`), but `BoardList.tsx:125-138` shows false green "Ready" states, `PreSelectionWizard.tsx:431-459` mutates depth silently, and `SgSheetView.tsx:41-47` ignores clears silently. |
| 2 | Match Between System & Real World | **2/4** | `SystemItemHoverCard.tsx:96-115` exposes internal `RULE:` and `HANDLER:` identifiers; `SlimCostingRail.tsx:11` mislabels markup as Margin; category names drift across views. |
| 3 | User Control & Freedom | **1/4** | Zero Undo/Redo; no `Escape` to close drawer (`page.tsx:428`) or wizard (`PreSelectionWizard.tsx:1217`); single item edit wipes all `reviewedCategories`. |
| 4 | Consistency & Standards | **1/4** | Broken parity between `Standard` and `Estimator` modes; conflicting lock logic between `BoardContent` and `ItemSelection`; native `alert()`/`confirm()` (`BoardList.tsx:78,103,121`, `BoardContent.tsx:258,300,308,949`, `GrandTotalView.tsx:141,162`) mixed with `sonner` toasts. |
| 5 | Error Prevention | **1/4** | No electrical compatibility validation; `parseInt` truncates decimal busbars (`EstimatorBoardContent.tsx:89`); `SgSheetView` ignores `0`; no warning before review-state wipe. |
| 6 | Recognition Rather Than Recall | **1/4** | All BOM sections collapsed by default; 3-level catalog drill-down hides products; wizard hides auto-generated item consequences; review checklist detached from BOM. |
| 7 | Flexibility & Efficiency of Use | **2/4** | `Cmd+K` (`CommandPalette.tsx:25`) and `/` catalog search (`ItemSelection.tsx:345`) exist, but no Quote Builder shortcuts, no bulk operations, no inline quick-add, no spreadsheet arrow navigation. |
| 8 | Aesthetic & Minimalist Design | **2/4** | Clean light neutral base, undermined by `text-[9px]`/`text-[10px]` micro-text, duplicated Profit/Margin block in `FinancialsHeroCard.tsx:45-72`, and 14-control Wizard Step 2. |
| 9 | Help Users Diagnose & Recover from Errors | **1/4** | `PreSelectionWizard.tsx:507` shows generic `"Please complete all required fields."` without field highlighting; `QuoteContext.tsx:464,496,536,578,603,668` swallows API failures to `console.error` with no user notification. |
| 10 | Help & Documentation | **2/4** | `SystemItemHoverCard` is hover-only (unreachable on keyboard/touch); no shortcut legend, onboarding guidance, or plain-English engineering rationale for auto-added rules. |

---

## 3. Impeccable Technical UI Audit & Deterministic Detector Findings

### 3.1 Deterministic `impeccable detect` Results
Executed `impeccable detect --json` across `components/QuoteBuilder`, `components/Dashboard`, and `app/quote`:
- `components/Dashboard`: **0 findings**
- `app/quote`: **0 findings**
- `components/QuoteBuilder`: **7 warnings**:
  - `side-tab` (thick `border-l-4` / `border-l-2` AI-slop accent): `BoardList.tsx:233`, `EstimatorBoardContent.tsx:46`, `PreSelectionWizard.tsx:992`.
  - `border-accent-on-rounded` (`border-b-2` clashing with rounded card corners): `SgSheetView.tsx:332, 343, 354, 365`.

### 3.2 Accessibility (WCAG 2.1 AA) — Score: 1/4
- **P0 — Non-semantic clickable `<div>`s (SC 2.1.1, 4.1.2):** `app/quote/[id]/page.tsx:89-96`, `BoardList.tsx:204-225, 229-295`, `EstimatorBoardContent.tsx:158-162, 533-536`, `BoardComposition.tsx:146-152, 328-334`.
- **P0 — Inaccessible Modals & Drawers (SC 2.1.2, 2.4.3, 4.1.2):** `PreSelectionWizard.tsx:1217-1328` (imports Radix `Dialog` but renders raw `<div className="fixed inset-0 z-50">`) and `app/quote/[id]/page.tsx:428-454` (raw `<div>` drawer) have no `role="dialog"`, `aria-modal="true"`, focus trap, or `Escape` key handler.
- **P0 — Primary Button Contrast Failure (SC 1.4.3):** `app/globals.css:21` overrides `--color-blue-600: #2b95ff`. White text (`#FFFFFF`) on `#2b95ff` yields **3.05:1** contrast (fails 4.5:1 AA minimum for normal text).
- **P1 — Low-Contrast Micro-Text (SC 1.4.3):** `text-gray-300` (1.47:1) and `text-gray-400` (2.54:1) used on white surfaces in `Navbar.tsx:132-154`, `FinancialsHeroCard.tsx:28-76`, `CostingView.tsx:63-233`, `GrandTotalView.tsx:186-372`, `BoardContent.tsx:337,569,578`, and `BoardComparisonModal.tsx:259-262`.
- **P1 — Hover-Only Actions & Explanations (SC 2.1.1, 1.4.13):** Delete/Edit/Dismiss controls use `opacity-0 group-hover:opacity-100` without `group-focus-within:opacity-100` (`BoardContent.tsx:617,1038,1185`, `EstimatorBoardContent.tsx:121`, `BoardList.tsx:264-266`). `SystemItemHoverCard.tsx:58` wraps a non-focusable `<div>`.
- **P1 — Missing `aria-label` & Unassociated `<label>` Elements (SC 1.3.1, 4.1.2):** Icon-only buttons across `page.tsx`, `BoardContent.tsx`, `EstimatorBoardContent.tsx`, `ItemSelection.tsx`, `PreSelectionWizard.tsx`, and `Navbar.tsx`; unassociated `<label>` elements in `page.tsx:181-294`, `PreSelectionWizard.tsx:546-1203`, `QuoteCostingOverrides.tsx:66`, and `BoardComparisonModal.tsx:104,119`.

### 3.3 Frontend Performance & State — Score: 1/4
- **P0 — Monolithic `QuoteContext` (`context/QuoteContext.tsx:792-841`):** 38+ fields and 14 un-memoized callbacks recreate the context value on every state change; `calculateTotals()` (`lines 400-445`) runs synchronously on every render.
- **P0 — Un-debounced Keystroke API Writes:** `PUT /api/quotes/${quoteId}` fires on every character in `quoteNumber` (`page.tsx:241`) and `QuoteCostingOverrides.tsx:91`; `PUT /api/quotes/${quoteId}/items/${itemId}` fires on every keystroke in `EstimatorBoardContent.tsx:88-93`.
- **P1 — Redundant Fetch Waterfalls & Full Page Reloads:**
  - `QuoteContext.tsx:251-263` sequentially awaits `/api/settings` then `/api/quotes/${quoteId}` instead of `Promise.all`.
  - Board creation triggers 4 redundant GETs (`BoardList.tsx:52-59` + `QuoteContext.tsx:459`).
  - `BoardContent.tsx:956` and `EstimatorBoardContent.tsx:491` call `window.location.reload()` after catalog price refresh.
  - `SgSheetView.tsx:68,89` fetches `take=100000` catalog items into an un-invalidated module cache.
  - `BoardComposition.tsx:91` omits `computeBusbarPrice`, causing copper busbar costs to diverge from `totals.baseMaterialCost`.

### 3.4 Theming & Responsive Design — Score: 1/4
- **P1 — Token Conflict (`app/globals.css`):** `@theme inline` defines `--primary: #2b95ff`, but `:root` (`line 106`) overwrites `--primary: oklch(0.205 0 0)` (near-black). `.dark` tokens exist (`lines 133-165`) but are broken by hardcoded `bg-white`/`bg-gray-50`/`text-gray-900` across layouts and components.
- **P1 — Rigid Layout & Clipping:** `app/quote/[id]/page.tsx:86` uses `h-[calc(100vh-64px)]` while `Navbar.tsx:51` shrinks to `h-10` (40px), leaving a 24px gap. Inline `320px minmax(0,1fr) 360px` (`page.tsx:333`) cramps 1024–1280px viewports. `BoardComparisonModal.tsx:201-203,252` clips columns below ~950px.

---

## 4. Challenging Existing Design Decisions (Retire vs Retain)

| Incumbent Pattern | Verdict | Rationale |
|---|---|---|
| **Dual `Standard` vs `Estimator` board views** | **RETIRE** | Maintaining two separate renderers (`BoardContent` + `EstimatorBoardContent`) caused severe feature/lock/decimal drift. Replace with one unified workspace + progressive Guided/Fast density controls. |
| **Excel-style `SgSheetView` grid** | **RETIRE** | Explicitly no longer required; hides prices/labour, fails silently on clear, and requires 100k-row fetches. Replace with fast inline quick-add + bulk multi-select + keyboard navigation. |
| **3-step blocking `PreSelectionWizard` modal** | **RETIRE** | Hides BOM and pricing while configuring. Replace with an inline/split **Board Specification Panel** with live rule-impact preview (and an optional Guided Stepper overlay only for first-time/non-engineer board creation). |
| **60% slide-over `ItemSelection` drawer with 3-click leaf gating** | **RETIRE** | Obscures BOM and forces 3 clicks before seeing a single product. Replace with a **docked/inline Category-Scoped Product Picker** with instant search, electrical attribute filters, and compatible recommendations. |
| **Board-wide `reviewedCategories` wipe on any edit** | **RETIRE** | Punishes iterative estimating. Replace with per-category status (`Mandatory`, `Optional`, `N/A + reason`) where edits only invalidate the *affected* category's review sign-off. |
| **Chadwick Brand Identity (`#2b95ff`, Inter, Geist Mono, clean light industrial workspace)** | **RETAIN & FIX** | Keep `#2b95ff` as brand accent/selection/active indicator; introduce `#0066CC` (5.6:1 contrast with white) for primary filled buttons and fix `:root` token drift. |
