# How catalogue search reads electrical requirements

Applies to AI Search in the Smart Catalogue, the AI assistant's catalogue suggestions and SLD device matching. The rules live in `lib/product-wording.ts` (reading) and `lib/product-constraints.ts` (judging).

Each result is **confirmed** (the catalogue wording or approved manufacturer data states every requirement) or **needs review**. A product that states something else is left out. An exact part number is always returned, with the mismatches listed.

"Confirmed" describes the wording only. It is not a compliance, coordination or suitability check.

## Assumptions for an estimator to confirm

None of these has been signed off.

### Current

| # | Assumption |
|---|---|
| 1 | A plain "250A" on a breaker is the rated or trip current. "400AF", "400A frame" and a family name such as "NSX250" are frame sizes. "250AT" is a trip current. |
| 2 | A device that states only its frame name (no current, no trip code) needs review. An accessory naming that frame is accepted. When the request names no device type, a frame name also counts. |
| 3 | A trip unit's stated amps is its rating. Lower dial settings are **not** assumed, so a 200A request does not match a 250A unit. |
| 4 | A setting range ("17-23A") covering the requested current needs review. It is confirmed only when the request states the same range. |
| 5 | On contactors a plain "32A" means the AC-3 rating. A product offering 32A only at AC-1 needs review. |
| 6 | A figure of 4,500A or more next to a smaller rating ("C 63A 10000A") is a breaking capacity. |
| 7 | "TM250D" and "TM125G" give trip currents of 250A and 125A when no other current is written. |

### Voltage and AC/DC

| # | Assumption |
|---|---|
| 8 | On a contactor, a voltage is the coil voltage if the request or product says "coil", or if it is DC in the request. A product voltage marked AC or DC is taken as its coil unless it follows "AC3" without a mark. |
| 9 | An AC or unmarked voltage on a contactor request is ambiguous: nothing is applied, and every result needs review. |
| 10 | 400V and 415V, and 230V and 240V, are **not** treated as the same (anything within 5% needs review). |
| 11 | A device rated above the requested voltage needs review. One rated only below it is left out. A stated band ("380 to 480V") covers every value inside it. |
| 12 | "50/60HZ" marks an AC coil. Coil voltage held only in a part-number suffix is **not** decoded; it needs review. |
| 13 | "Type A", "type AC" and "30mA AC" describe residual-current type, not the supply or trip curve. |

### Device form and terminology

| # | Assumption |
|---|---|
| 14 | Accessories (handles, releases, coils, contacts, covers, locks, mounting parts, kits for connection, add-on Vigi blocks) appear only when asked for. |
| 15 | "Basic frame", "basic breaker" and "without trip unit" are frames. Frames, trip units and composite assemblies are shown for a device request but always need review. |
| 16 | Shunt trip (MX), undervoltage (MN) and closing (XF) releases are not interchangeable. |
| 17 | Text after "with" or "c/w" describes what a device includes, not what it is. |
| 18 | NHP, IPD and Chadwick rows may be another maker's product, so database search reads them for a named maker and they need review. "Clipsal" against a Schneider row needs review. |
| 19 | "Breaker" alone is not read as MCB, MCCB or ACB. |
| 20 | Two different currents, poles or voltages in one request are not chosen between. |
| 21 | A manufacturer value Chadwick has not approved cannot confirm a product by itself. Where the description already states the value, the mapping changes nothing. |
| 22 | A trip unit with a pairing rule needs review, and the note names the base the automation adds. The board's variant decides which base that is. |

## Ordering

Products silent about a requirement, or matched on a request with no recognised device type, are listed after full matches. A product awaiting approval of a manufacturer value is labelled for review but keeps its evidence rank, so it can appear above a confirmed one.

## Not covered

- The Smart Catalogue's plain typed search and category filters are unchanged. These rules apply to AI Search.
- Trip curve is read for B, C, D, K and Z only.
- Frame sizes are read from NSX names, "AF" wording and accessory spans such as "400-630". Masterpact (NT, NW, MTZ) and CVS names are not read as frames.
- Utilisation categories other than AC-1 and AC-3, IP rating, earth-leakage type (A, AC, B) and interrupting standard (Icu against Icn) are not enforced.
- Catalogue descriptions are often cut at 40 characters. What is cut off is treated as not stated.
- Database retrieval still reads at most 300 rows per query before ranking.

## Checked against

The local catalogue backup (28,228 rows), by running 18 representative queries and reading the results. This found and led to fixes for several wrong confirmations. It is a reading of samples, not a measured accuracy figure; no estimator has supplied expected answers.

`scripts/benchmark-constraints.ts`, synthetic data only, k=10:

| Ranking | Precision@10 | Recall@10 | MRR | Violations | Wrong among confirmed |
|---|---|---|---|---|---|
| Before | 33/56 | 33/33 | 0.92 | 23/56 | no status |
| Now | 33/42 | 33/33 | 1.00 | 9/42 | 0/31 |

The synthetic products were written by the same author as the rules, so this measures consistency, not accuracy. The 9 remaining violations are products listed for review.
