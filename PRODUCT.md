# Product

<!-- impeccable:product-schema 1 -->

## Platform

Web application (Next.js / React / PostgreSQL) for desktop-first switchboard estimating, quotation management, and quote-to-order operations.

## Vision

Transform Q2C from a manual switchboard estimating configurator into an AI-powered quote-to-order platform.

Roll out for **Chadwick Switchboards** first, then expand across **Cube Group** (**Bovara**, **Integra**, **Reagle**, and **T&G Sheetmetal**) using shared AI orchestration with isolated company-specific estimating rules, catalogues, pricing, and integrations.

## Business Objectives

- Increase estimating capacity without proportional headcount growth.
- Reduce quotation turnaround time on single-board and multi-board tenders.
- Preserve institutional estimating and engineering knowledge inside the platform.
- Reduce operational dependence on individual senior estimators while keeping human estimators in final technical and commercial control.

## Users

- **Estimators (primary):** Build, review, override, and price switchboard quotations across prolonged working sessions, using manual, collaborative, or AI-first workflows.
- **Senior Estimators / Approvers:** Review engineering exceptions, protected commercial overrides, and quotations prior to release or production handover.
- **Sales & Project Coordinators:** Manage projects, CRM deal linkage (Pipedrive), RFQ intake, and customer quotation delivery.
- **Administrators:** Manage users, roles/permissions, catalogues, supplier synchronisation, global costing settings, AI configuration, templates, and audit trails.
- **Customers (planned):** Review shared quotations, assumptions, exclusions, and supporting drawings via customer portals.

## Operating Context

Q2C organises commercial work by **Project → Quote (with Revisions) → Board → BOM Items & Drawings**. All three workspace layouts—**Manual**, **Collaborative** (estimating workspace with persistent AI side panel), and **AI-First** (expanded AI workspace)—operate on the same underlying quotation, board configuration, catalogue, and deterministic pricing engine.

## Core Capabilities & Non-Negotiable Constraints

- **Permanent manual configurator:** The manual estimating workspace is permanently retained; AI augments and accelerates estimating without removing direct manual control.
- **Deterministic commercial & engineering core:** Pricing, copper calculation, sheetmetal uplift, labour hours, margins, rounding, and component automation execute deterministically on the server. AI never invents part numbers, costs, or silent specification defaults.
- **Evidence-grounded AI:** Tender extraction (SLDs, specifications, schedules, addenda) traces requirements back to original pages, clauses, and drawing locations, explicitly surfacing missing, ambiguous, and conflicting items.
- **Human approval for consequential actions:** Authorised human approval is mandatory for consequential engineering overrides, protected commercial decisions, quotation release, live production handover (WorkGuru), and supplier catalogue/cost writes.
- **Data integrity & confidentiality:** Preserve existing `CatalogItem` identities and historical quotation prices/snapshots. Follow [Schneider API discovery and integration notes](docs/schneider/integration-notes.md) for supplier credentials, retention gates, and confidential pricing.
- **AI capability & telemetry:** Prioritise estimating accuracy, business value, and turnaround over minimising AI expenditure; track AI usage, latency, and cost without unnecessarily restricting model capability.

## Brand Commitments

For Chadwick: **Inter** typography and official Chadwick blue (`#2B95FF`, WCAG AA primary action `#0062b8` on light surfaces). The interface character is calm, dense, legible, and responsive ("Operate mode") with Light, Dark, and System themes. Future Cube Group companies will apply company-specific brand tokens through the same semantic design system.

## Product Principles

- Keep the information needed to estimate (descriptions, part numbers, unit costs, labour, quantities, totals) visible at the point of decision.
- Support repeated, high-speed work with compact controls, keyboard shortcuts, and undoable actions.
- Surface consequential exceptions, assumptions, and provenance clearly; disclose secondary detail on demand.
- Automate complete draft preparation without forcing per-component approval, while gating high-impact technical and commercial decisions behind explicit human sign-off.

## Accessibility & Inclusion

Preserve keyboard productivity and accessibility across Manual, Collaborative, and AI-First layouts; verify focus management, accessible names, WCAG AA contrast (in Light and Dark themes), and `prefers-reduced-motion` behaviour on every change.

## Master Documentation Suite

- [PRODUCT-REQUIREMENTS.md](PRODUCT-REQUIREMENTS.md) — Current vs target capabilities, functional requirements, AI autonomy boundaries, and open questions.
- [DESIGN.md](DESIGN.md) — Operate-mode design system, theme architecture, workspace layouts, and official shadcn AI Elements guidance.
- [ARCHITECTURE.md](ARCHITECTURE.md) — Current and target technical architecture, data integrity, security, auditability, and multi-company isolation.
- [ROADMAP.md](ROADMAP.md) — 12-phase delivery plan, dependencies, measurable acceptance criteria, and the first major business milestone.
- [AGENTS.md](AGENTS.md) — Operational rules and verification standards for contributors and AI agents.
