# Repository Guidance

## Master Documentation

Read the relevant master document before proposing or implementing changes:

- [PRODUCT.md](PRODUCT.md) — Product vision, business objectives, users, and principles.
- [PRODUCT-REQUIREMENTS.md](PRODUCT-REQUIREMENTS.md) — Authoritative capability status, functional requirements, AI autonomy boundaries, and open questions.
- [DESIGN.md](DESIGN.md) — Operate-mode design system, Light/Dark/System themes, workspace layouts, and official shadcn AI Elements rules.
- [ARCHITECTURE.md](ARCHITECTURE.md) — Current and target technical architecture, data integrity, security, auditability, and multi-company isolation.
- [ROADMAP.md](ROADMAP.md) — 12-phase delivery plan, dependencies, acceptance criteria, and milestone targets.
- [docs/schneider/integration-notes.md](docs/schneider/integration-notes.md) — Schneider Product Catalog V2 and NetPrice V1 discovery, approval gates, and integration rules.

## Non-Negotiable Product & Engineering Rules

1. **Preserve the manual configurator.** Never remove, degrade, or block manual estimating workflows when adding AI capabilities. Manual, Collaborative, and AI-First layouts must operate on the same underlying quotation.
2. **Keep estimating deterministic.** Pricing, copper busbar pricing, sheetmetal uplift, labour hours, margins, rounding, and component automation execute through validated server-side engines. AI must never invent part numbers, costs, or silent technical defaults.
3. **Enforce AI autonomy and approval boundaries.** AI may prepare complete draft estimates via validated server-side tools without per-component approval, but consequential engineering overrides, protected commercial decisions, quotation release, live production handover (WorkGuru), and supplier catalogue/cost writes require authorised human approval and audit logging.
4. **Use official shadcn AI Elements.** Replace custom AI chat imitations with actual official shadcn AI Elements; do not build new bespoke chat primitives.
5. **Preserve catalogue IDs and historical quotation prices.** Never break `CatalogItem.id` stability or mutate saved quotation line prices, descriptions, or settings snapshots when catalogue costs or global settings change.
6. **Respect supplier integration & confidentiality rules.** For Schneider and other supplier catalogue work, follow [docs/schneider/integration-notes.md](docs/schneider/integration-notes.md). Use the verified Product Catalog buyer identity (`SCHNEIDER_CUSTOMER_ID`) and keep any NetPrice SAP account (`SCHNEIDER_NETPRICE_SAP_ACCOUNT`) separate. Never enable supplier retention, bulk sync, or auto-price-apply gates without written confirmation. Keep onboarding files, credentials, raw supplier responses, and confidential pricing out of Git, logs, fixtures, and Docker build contexts.
7. **Do not invent unknown domain rules.** Record unconfirmed engineering standards, commercial policies, or business processes in the Open Questions register in [PRODUCT-REQUIREMENTS.md](PRODUCT-REQUIREMENTS.md) rather than guessing.
8. **Verify before claiming completion.** Run `npm run test:regression` and, when database/server logic changes, `npm run test:integration` (using the disposable PostgreSQL harness if needed), plus `npm run lint` / type-checking as appropriate.
