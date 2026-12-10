# 07 — Phase 0 Regression Baseline, Coverage & Gate Policy

**Baseline Recorded:** 2026-12-10  
**Command:** `npm run test:regression`  
**Runtime:** Node.js `v26.2.0` + `ts-node v10.9.2` + `tsconfig.test.json` (zero new packages installed)  
**Isolation Guarantee:** `tests/regression/register-paths.js` overrides `DATABASE_URL` to `postgresql://isolated-test-blocked:5432/q2c_no_prod_writes` and sets `Q2C_TEST_ISOLATED=1` before any application module loads. Zero production reads or writes occurred.

---

## 1. Baseline Test Results

| Metric | Value |
|---|---|
| **Total Tests** | **33** |
| **Passed** | **33** |
| **Failed** | **0** |
| **Skipped / Cancelled** | **0** |
| **Duration** | **5,699.87 ms** |
| **Exit Code** | **0** |

### Suite Breakdown

| Suite File | Tests | Status | Covered Domains |
|---|---|---|---|
| `tests/regression/01-pricing-copper-margins-rounding.test.ts` | 9 | 9/9 PASS | Isolation guard; `computeBusbarPrice` (decimal lengths); `calculateBusbarUnitPrice` (missing-weight throw + static fallback); Golden Master 1 (Custom 800A MSB + 4.5% sheetmetal uplift + copper + Price Adjustment); Golden Master 2 (Cubic 1600A MSB + 0% uplift + frozen snapshot); `roundingIncrement=0` & `targetMarginPct>=1` edge cases; Price Adjustment bypass; multi-board GST aggregation; `[DEFECT CHARACTERIZATION]` `Board.isOptional` currently summed. |
| `tests/regression/02-busbars-enclosures-ct-overrides.test.ts` | 7 | 7/7 PASS | Isolation guard; `getCurrentBand` (all 9 bands + >3200A `null`); `getBusbarPartNumber` (Custom `BB-*` incl. `3200A->BB-3000A`, Cubic `BBC-*`); `getLabourPartNumber` (`1000A->CT-1200A`); `getCtTypeFromRating` (`S`/`T`/`W`/`U`); `addCtItems` Active mode (multi-assembly `ctAssemblies`, `meterPanel=Yes`, `deletedSkus` override) & Spare mode; `isAutoManaged`, `isFormulaPriced`, `isPermanentManualCategory`, `resolveCostCategory` & `isCleatItem`. |
| `tests/regression/03-mccb-ats-control-dependencies.test.ts` | 6 | 6/6 PASS | Isolation guard; `ACCESSORY_MAP`, `getAccessoryType`, `getAccessoryFrame`; `ATS_BREAKER_GROUPS` & `ATS_ACCESSORIES`; `GENERAL_CONTROL_SKUS`, `GENERAL_CONTROL_WIRING_MAP`, `CONTROL_WIRING_CONTACTORS`; `POWER_METER_DEPENDENCIES`; `SYSTEM_RULES` provenance completeness (all 11 rules). |
| `tests/regression/04-bom-consolidation-csv-workshop.test.ts` | 5 | 5/5 PASS | Isolation guard; `consolidateItems` (merge by `partNumber+unitPrice`, non-mergeable separation, `pricingWarning` on price conflict, canonical sort); `generateCanonicalBOM` (Price Adjustment exclusion, brand lookup); `generateCSV` (`Switchboard->Switchgear`, `erp` vs `human` summary); `resolveWorkshopActivity` (WorkGuru workshop activities + cleats); `aggregateBoardItems` + `[DEFECT CHARACTERIZATION]` per-unit `labourHours` sum bug. |
| `tests/regression/05-descriptions-revisions-historical.test.ts` | 6 | 6/6 PASS | Isolation guard; `generateDescriptionBullets` (MSB AS61439 + no duplicate `kA`/`A`); historical legacy quote (`4000A`/`63kA`, legacy `formRating`, IP56 Outdoor Stainless); `syncDescriptionWithDraft` (preserves manual & edited bullets, appends new system bullets); `generateRevisionNumber` (`-A -> -B -> -Z -> -AA` via in-memory mock client); `formatQuoteNumber` (independent duplicate suffix suppression), `formatCurrency`, `formatQuantity`, `normalizeProjectName`. |

### Additional Confirmed Defect Discovered During Phase 0
- **`lib/board-comparison.ts:82,90` (`aggregateBoardItems`):** Sums per-unit `item.labourHours` (`2.5 + 2.5 = 5`) instead of multiplying `item.labourHours * quantity` (`7.5`). Characterized in `04-bom-consolidation-csv-workshop.test.ts` (not fixed in Phase 0).

### Existing Legacy Scripts in `tests/` (Not Executed)
- `tests/final-verification.ts`, `tests/verify-project-api.ts`, `tests/list-all-cats.ts` instantiate raw `new PrismaClient()` against `DATABASE_URL` and perform live DB creates/deletes. They were **intentionally not executed** to guarantee zero production writes.

---

## 2. Unverified Scenarios & Remaining Risks

| Unverified Scenario | Why Unverified in Phase 0 | Risk & Next Step |
|---|---|---|
| **DB-coupled `syncBoardItems` & `AutomationService` mutations** | `lib/board-item-service.ts` and `lib/automation.ts` execute direct Prisma queries (`lib/automation.ts:4` constructs raw `new PrismaClient()`), requiring an isolated disposable PostgreSQL test database. | Medium–High: Full end-to-end DB mutation regression (composites, tiers, MCCB trip/base cascade, ATS, general control) requires spinning up an isolated PostgreSQL test container/schema in Phase 1/2 before modifying automation code. |
| **Live historical quote replay against real DB rows** | No production DB reads/writes allowed in Phase 0; historical compatibility verified via synthetic legacy fixtures (`4000A`/`63kA`, `formRating`, `ctRating`). | Medium: Once a read-only anonymized staging dump is available, export 20–50 real historical quotes into `tests/regression/fixtures/historical-snapshots.json` and run parity assertions. |
| **API route RBAC, IDOR & transactional HTTP integration** | Requires Next.js test server + isolated PostgreSQL test DB. | High (Phase 1): Add HTTP integration tests for every Phase 1 security fix using TDD red-green against an isolated test DB. |
| **PDF (`pdfmake`) & DOCX (`docxtemplater`) binary exports** | Binary snapshot comparison deferred; CSV & description bullet logic are covered. | Low–Medium: Add buffer/text-extraction snapshot tests before touching `lib/bom-exporters/pdf.ts` or `lib/docx-generator.ts`. |

---

## 3. Mandatory Regression Gate Policy

All future changes (Phases 1–5 and any hotfix) must obey this gate:

1. **Mandatory Gate Command:** Run `npm run test:regression` locally and in CI before merge. Exit code must be `0` with `0` failures.
2. **Zero Unexplained Estimating Drift:** Any failure in `tests/regression/fixtures/golden-quotations.json` assertions blocks merge.
3. **Controlled Golden-Master Updates:** Updating a golden-master expected value is permitted **only** when:
   - The change corresponds to an explicitly approved defect fix or business-rule change (referenced by issue/PR ID in `06-business-rules-inventory.md`).
   - A before/after numeric diff of affected golden scenarios is documented in the PR description.
   - Any `[DEFECT CHARACTERIZATION]` test is flipped to an intentional-behaviour assertion via TDD red-green in the same PR that fixes the defect.
4. **Isolation Invariant:** `tests/regression/**` must never require or touch production `DATABASE_URL`. Any future DB-backed integration suite must live under `tests/integration/` and require an explicit `TEST_DATABASE_URL` distinct from production.
