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

## Progressive Disclosure

- Keep interfaces calm, organised, and information-dense so estimators can scan their work without distraction.
- Keep essential information visible at all times. In estimating rows, prioritise component descriptions, part numbers, labour hours, costs, and quantities.
- Reveal secondary actions only when relevant, such as on hover or keyboard focus. Their appearance must not shift row content or obscure essential information.
- Avoid repetitive icons, unnecessary badges, and redundant labels. Do not reintroduce visual clutter that has already been removed from the workspace.

## Theme System (Light, Dark, System)

### Target State (Phase 2)
- Support **Light**, **Dark**, and **System** theme modes selectable from the shared theme toggle or Appearance settings and persisted per user account (with non-blocking client hydration to avoid theme flash).
- All surfaces, text, borders, inputs, focus rings, tables, badges, drawers, AI elements, and drawing canvases must use semantic CSS tokens (`--background`, `--foreground`, `--card`, `--muted`, `--border`, `--q2c-*`) rather than hardcoded light-only Tailwind utilities (`bg-white`, `text-gray-900`, `border-slate-200`).
- **Brand & Contrast:**
  - Official Chadwick blue is `#2B95FF` (`--brand-chadwick`).
  - Primary actions use `#0062B8` in both themes, `#00549F` on hover, and white foreground. Use `bg-primary hover:bg-primary-hover text-primary-foreground`.
  - Use `text-primary-emphasis` for links, `bg-primary-tint` and `border-primary-border` for subtle selections, and `ring-ring` for keyboard focus. These colors adapt to the theme. Keep disabled controls muted and preserve status colors, supplier marks, chart series, and white technical drawing sheets.
  - Colour roles are distinct. Reserve `bg-primary text-primary-foreground hover:bg-primary-hover` for primary actions. Use `bg-selection-bg` for selected rows and `bg-navigation-selected-bg` for active navigation. The light selection reference is `#F0F7FF`, with navigation at `#EAF4FF`. Their dark tokens use low-saturation navy surfaces. Use `bg-selection-hover` only for selected-row hover and neutral `bg-muted` for ordinary hover. Keep normal surfaces `bg-card` or `bg-background`, borders `border-border` or `border-input`, and keyboard focus `ring-ring`. Do not use action blue as a default selected, hover, quantity-control, tab, or row background.
- **Cube Group theming seam:** Centralise company brand tokens (`--brand-primary`, `--brand-action`, logo assets) so future Cube Group tenants (Bovara, Integra, Reagle, T&G Sheetmetal) can override brand identity without changing component styles.

### Current State (Phase 2A Implemented)
- **Light, Dark, and System themes:** Implemented application-wide across shared primitives, Projects, Settings, Profile, Login, Shared Quote, Administration, Analytics charts, Smart Catalogue, Classic and New Estimating Workspaces, Interactive Drawings, AI assistant panel, and WorkGuru.
- **Persistence & early initialisation:** Persisted per user account via `User.themePreference` (`"light" | "dark" | "system"`, default `"system"`, migration `20261219_add_user_theme_preference`) and `GET`/`PATCH /api/user/preferences` (`Cache-Control: no-store`). `app/layout.tsx` renders server-loaded `data-theme-preference` with a static early-initialisation script (`THEME_INIT_SCRIPT`) before first paint, paired with `ThemeProvider` (`prefers-color-scheme` live listener, cross-tab `BroadcastChannel` sync, and auth session resync) and `ThemedToaster`.
- **Appearance controls:** The shared shadcn theme toggle uses a Sun/Moon icon button and a Light, Dark, and System dropdown in the main navigation and New Estimating Workspace. Settings retains the larger theme previews. Both use the account theme provider.
- **Semantic tokens, portals, media & print:** `app/globals.css` defines unified Light/Dark semantic tokens (including primary action, theme-aware emphasis, status, chart, focus, selection, and `color-scheme`), removes hardcoded `@apply text-gray-900` input rules, and preserves existing microanimations and `prefers-reduced-motion: reduce`. Portaled overlays (`Dialog`, `DropdownMenu`, `Sheet`, `Tooltip`, `Popover`, `HoverCard`, `Select`, `Command`) inherit the active theme. `BrandLogo` preserves true manufacturer mark colours via a subtle dark-mode plate; `BoardDrawingsView` keeps crisp white engineering sheets inside themed chrome; `@media print` forces light readable document styling independently of active theme.
- **Remaining gaps:**
  - The full-screen AI-First workspace (Phase 2D) is not yet implemented.
  - Browser checks covered the sign-in route and shared controls in Light and Dark, including System following OS changes. Populated authenticated screens and 125?200% zoom remain part of manual acceptance testing.
  - Cube Group per-company brand token overrides (`--brand-primary`, `--brand-action`, logos) are exposed as CSS seams and remain wired for Chadwick until Phase 12.

## Typography

- **Inter** is the primary UI face; **Geist Mono** is used for part numbers, drawing references, telemetry, and code/rule IDs where appropriate.
- Use tabular numerals (`tabular-nums`) for all unit costs, labour hours, quantities, margins, percentages, and totals.
- Never rely on truncation or hover `title` attributes alone to convey a product description or part number.

## Workspace Layouts

All three layouts operate on the **same underlying quotation and board state** (`QuoteContext` + server persistence) without losing context when switching:

1. **Manual Layout:** Full-width estimating workspace (Classic or New Estimating 25/75 navigation-to-content split on desktop). AI panel collapsed to an unobtrusive toggle rail.
2. **Collaborative Layout (Phase 2C, implemented):** Persistent, resizable, collapsible AI side panel docked beside the active estimating workspace (see below). Panel width and visibility are remembered per device.
3. **AI-First Layout:** Expanded AI workspace prioritising tender ingestion, evidence review, multi-board drafting, and interactive annotations, with one-click jump/split into the underlying board BOM, costing, or drawings.

### Assistant Panel
- **Component:** official shadcn `Resizable` (`components/ui/resizable.tsx`, `react-resizable-panels` v4), composed in `AssistantDock.tsx`.
- **Docked (`>= 1280px`):** default 420px, 360 to 720px, and the workspace never narrows below 840px. Drag the handle (or use arrow keys on it) to resize; drag it closed, use the panel close button, or use the header **Assistant** button to hide it. The page keeps normal document scrolling and the panel stays in view.
- **Drawer (`< 1280px`):** the same panel as an overlay; Escape, the backdrop or the close button hide it. It starts closed on each visit.
- **State:** one mounted conversation per visited board. Hiding, resizing, switching boards or crossing the breakpoint never remounts it, so messages, draft text, attachment, scroll position and a running reply are kept. Leaving the quote or the New Workspace ends them; saved history reloads.
- **Adaptive workspace:** estimating layouts respond to the width of their container (`@container`), not the viewport. Do not use viewport breakpoints for content inside the workspace panel.

### ChadGPT Responses (Phase 2C.1)
- **Name:** the assistant is **ChadGPT** in every user-facing string. File names, routes, storage keys and API identifiers keep their existing names.
- **Type scale (Inter):** 14px body, lists, tables and product names; 16px section headings (Markdown headings included); 12px secondary metadata; 24px key metrics. Tabular numerals for figures.
- **Lists:** markers sit outside the text so wrapped lines align.
- **Views, only when the request needs them:** Markdown, financial metrics, cost breakdown bars (`--chart-1`, directly labelled), findings by severity, catalogue comparison table, sources and evidence. A short answer is Markdown alone. Prose never repeats what a view shows.
- **Severity:** `Conflicts`, `To check`, `Missing information`, `Rules applied`, `Checks passed`, each with a heading, icon and semantic `--status-*` colour. A green tick only ever means a check ran and passed.
- **Disclosure:** problems are open; passed checks and rules, largest items, match reasons and sources are collapsed. The "AI not available" notice appears on the latest reply only.
- **Suggestions:** at most three short, wrapping buttons; hidden while the composer has text. No horizontal scrolling.
- **Narrow panel:** metrics reflow with `auto-fit`; the product table keeps three columns at 360px with an icon Add button.

### Estimating Grid & Navigation Rules
- Place material and labour totals alongside category titles.
- Allocate numeric columns only the width their values and controls require, preserving maximum width for descriptions and part numbers.
- Allow navigation labels to wrap rather than truncate; keep button labels intact.

## Official AI Interface (shadcn AI Elements)

### Standard
- Use **official shadcn AI Elements** (installed from the official registry) rather than custom imitations.
- **Implemented (Phase 2B):** AI Elements are copy-in compositions of shadcn primitives, not a package. The Radix `radix-vega` registry items are installed by URL, because the project's `new-york` style has no `trace` item. Do not let an install overwrite the Chadwick `button.tsx`.

| Official pattern | Composition used |
|---|---|
| Chat | `MessageScroller` (`autoScroll`, user turns as scroll anchors, jump-to-end button) |
| Message | `Message`, `Bubble variant="muted"`, `MessageFooter` with tooltip Copy/Retry; replies in `components/markdown.tsx` (Streamdown, raw HTML and images disabled) |
| Prompt Input | `InputGroup`, `Attachment`, attach / send / stop buttons; Enter sends, Shift+Enter adds a line |
| Reasoning and Tool | `Trace` of real server activity, open while running |
| Sources | Collapsed `Trace` of rule references (no URLs, so no links) |
| Suggestion | Up to three wrapping outline buttons derived from board state |
| Loading | `Spinner` |
| Approvals | `Item` rows |
| Product recommendations | Comparison table (`ResponseBlocks.tsx`) |

- **Conversation content rules:** never show model identifiers, API names, token counts or timings. Wording lives in `lib/ai-presentation.ts`; telemetry stays persisted. Secondary message actions appear on hover or focus except on the latest reply.
- **Not shown:** reasoning summaries. The backend does not request them, so only processing activity is displayed. Never synthesise reasoning or progress.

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
