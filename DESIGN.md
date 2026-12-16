---
name: Chadwick Q2C
description: Estimating workspace, AI interface, and multi-theme design system
colors:
  brand-blue: "#2b95ff"
  action-light: "#0062b8"
  foreground: "#111827"
typography:
  body:
    fontFamily: "Inter, sans-serif"
  mono:
    fontFamily: "Geist Mono, monospace"
rounded:
  base: "0.625rem"
---

# Design System

## Overview

**Operate mode:** a compact, breathable working environment engineered for prolonged estimating sessions and high-trust AI collaboration. Design variance is `4/10`, motion intensity `5/10`, and density `7/10`. Inter and Chadwick blue remain the Chadwick identity. Avoid marketing-page treatments, decorative containers, and visual clutter.

## Theme System (Light, Dark, System)

### Target State (Phase 2)
- Support **Light**, **Dark**, and **System** theme modes selectable from the user account menu/preferences and persisted per user account (with non-blocking client hydration to avoid theme flash).
- All surfaces, text, borders, inputs, focus rings, tables, badges, drawers, AI elements, and drawing canvases must use semantic CSS tokens (`--background`, `--foreground`, `--card`, `--muted`, `--border`, `--q2c-*`) rather than hardcoded light-only Tailwind utilities (`bg-white`, `text-gray-900`, `border-slate-200`).
- **Brand & Contrast:**
  - Official Chadwick blue is `#2B95FF` (`--brand-chadwick`).
  - **Light mode:** Primary action buttons use accessible brand-derived blue (`#0062b8`, hover `#00549f`) with white text/icons for WCAG AA contrast. Use darker blue for text and focus rings on light surfaces.
  - **Dark mode:** Use dark neutral canvas/surface elevation tiers with `#2B95FF` / `#53a9ff` accents and high-contrast foreground tokens verified to WCAG AA (≥ 4.5:1 text, ≥ 3:1 UI/focus indicators).
- **Cube Group theming seam:** Centralise company brand tokens (`--brand-primary`, `--brand-action`, logo assets) so future Cube Group tenants (Bovara, Integra, Reagle, T&G Sheetmetal) can override brand identity without changing component styles.

### Current State (Phase 2A Implemented)
- **Light, Dark, and System themes:** Implemented application-wide across shared primitives, Projects, Settings, Profile, Login, Shared Quote, Administration, Analytics charts, Smart Catalogue, Classic and New Estimating Workspaces, Interactive Drawings, AI assistant drawer, and WorkGuru.
- **Persistence & early initialisation:** Persisted per user account via `User.themePreference` (`"light" | "dark" | "system"`, default `"system"`, migration `20261219_add_user_theme_preference`) and `GET`/`PATCH /api/user/preferences` (`Cache-Control: no-store`). `app/layout.tsx` renders server-loaded `data-theme-preference` with a static early-initialisation script (`THEME_INIT_SCRIPT`) before first paint, paired with `ThemeProvider` (`prefers-color-scheme` live listener, cross-tab `BroadcastChannel` sync, and auth session resync) and `ThemedToaster`.
- **Appearance controls:** Settings includes an **Appearance** tab (`components/Settings/AppearanceSelector.tsx`) with accessible Light, Dark, and System visual previews; the `Navbar` user menu also provides a compact quick switcher.
- **Semantic tokens, portals, media & print:** `app/globals.css` defines unified Light/Dark semantic tokens (including `.dark .q2c-estimating`, `.dark .q2c-projects`, status, chart, focus, selection, and `color-scheme`), removes hardcoded `@apply text-gray-900` input rules, and preserves existing microanimations and `prefers-reduced-motion: reduce`. Portaled overlays (`Dialog`, `DropdownMenu`, `Sheet`, `Tooltip`, `Popover`, `HoverCard`, `Select`, `Command`) inherit the active theme. `BrandLogo` preserves true manufacturer mark colours via a subtle dark-mode plate; `BoardDrawingsView` keeps crisp white engineering sheets inside themed chrome; `@media print` forces light readable document styling independently of active theme.
- **Remaining gaps:**
  - Phase 2B (replacing `components/ui/ai/index.tsx` with official shadcn AI Elements and implementing Manual / Collaborative / AI-First resizable layouts) is not yet implemented.
  - Live browser visual QA on populated authenticated quotes/projects/admin screens in both Light and Dark themes (plus 125–200% zoom) remains recommended as a human UAT pass, as no headless browser screenshot harness was executed against populated production data.
  - Cube Group per-company brand token overrides (`--brand-primary`, `--brand-action`, logos) are exposed as CSS seams and remain wired for Chadwick until Phase 12.

## Typography

- **Inter** is the primary UI face; **Geist Mono** is used for part numbers, drawing references, telemetry, and code/rule IDs where appropriate.
- Use tabular numerals (`tabular-nums`) for all unit costs, labour hours, quantities, margins, percentages, and totals.
- Never rely on truncation or hover `title` attributes alone to convey a product description or part number.

## Workspace Layouts

All three layouts operate on the **same underlying quotation and board state** (`QuoteContext` + server persistence) without losing context when switching:

1. **Manual Layout:** Full-width estimating workspace (Classic or New Estimating 25/75 navigation-to-content split on desktop). AI panel collapsed to an unobtrusive toggle rail.
2. **Collaborative Layout:** Persistent, resizable, collapsible AI side panel docked beside the active estimating workspace using `react-resizable-panels`. Panel width and collapsed state persist per user.
3. **AI-First Layout:** Expanded AI workspace prioritising tender ingestion, evidence review, multi-board drafting, and interactive annotations, with one-click jump/split into the underlying board BOM, costing, or drawings.

### Estimating Grid & Navigation Rules
- Place material and labour totals alongside category titles.
- Allocate numeric columns only the width their values and controls require, preserving maximum width for descriptions and part numbers.
- Allow navigation labels to wrap rather than truncate; keep button labels intact.

## Official AI Interface (shadcn AI Elements)

### Standard
- Use **official shadcn AI Elements** (installed from the official registry) rather than custom imitations.
- **Current baseline gap:** [components/ui/ai/index.tsx](components/ui/ai/index.tsx) (931 lines) is a custom local imitation and must be replaced in Phase 2 with official shadcn AI Elements.

### AI UX Requirements
- **Genuine streaming:** Token-by-token prose streaming and live structured state updates over SSE/streaming protocol, with immediate stop/abort and retry controls.
- **Real tool activity:** Display actual server-side tool invocations (name, inputs summary, running/succeeded/failed state, duration, affected entities) in collapsible tool-call blocks — never fabricated progress messages.
- **Citations & evidence:** Link extracted requirements and AI claims directly to source document page, clause, or drawing bounding region; clicking a citation opens/highlights the source in the document viewer.
- **Draft vs Approval UX:**
  - Routine draft-building actions (extracting requirements, populating a draft board, running deterministic automation) execute smoothly with a clear summary and one-click undo/revert.
  - Consequential actions (engineering overrides, protected commercial changes, quotation release, live WorkGuru push) render explicit approval cards showing before/after impact and require authorised human confirmation.
- **Exception & Confidence Semantics:** Consistently distinguish `Explicit` (verified in source), `Inferred` (derived by rule/AI), `Ambiguous`, `Missing`, and `Conflict` with accessible colour + icon + text labels (never colour alone).

## Components & Estimating Controls

- Prefer shared shadcn/ui primitives (`components/ui/*`) and semantic styles.
- Catalogue rows align description, part number, unit cost, labour hours, and quantity with explicit units. Use a single clear selection control with direct numeric entry.
- Show automation status (`Auto`, rule provenance, dependency links) as understated metadata; surface full rule justification in the inspector on demand.
- Keep supplier price freshness in product details and administration, not estimating selection rows; always surface actionable cost, lifecycle (discontinued/replacement), and technical warnings in context.
- **Interactive Document Annotations (Phase 3+):** Support pinned highlights, bounding boxes on SLDs/PDFs, requirement-to-BOM trace links, and exception resolution controls without obscuring source drawings.
- **Technical Drawings (Phase 7+):** Interactive zoom/pan/fit/fullscreen canvas (`BoardDrawingsView`) with synced element inspector, clear distinction between verified ETIM dimensions and indicative placeholders, and clean A4/A3 PDF & SVG export typography.

## Interaction & Motion

- Preserve keyboard shortcuts (global command palette, catalogue search, quick quantity entry, undo `Ctrl/Cmd+Z`).
- Use `--motion-fast` (`140ms`), `--motion-base` (`220ms`), `--motion-slow` (`300ms`), and `--motion-ease` (`cubic-bezier(0.22, 1, 0.36, 1)`).
- Apply restrained, purposeful microanimations to panel resize/collapse, streaming message appearance, tool-state transitions, overlay entry/exit, and exception highlights. Avoid decorative loops or distracting motion.
- Strictly honour `prefers-reduced-motion: reduce` and preserve keyboard focus when drawers, dialogs, or AI panels open, resize, or close.

## Responsive Design

- Desktop-first (`>= 1280px` optimal for Collaborative split; `1024px–1279px` graceful panel collapse/overlay).
- At smaller widths, prioritise description, part number, unit cost, labour, and quantity; use deliberate horizontal scrolling or stacked rows rather than clipping data.
- Validate all primary views at desktop, laptop, and mobile widths, 125–200% zoom, large text, and both Light and Dark themes.
