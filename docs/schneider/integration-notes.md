# Schneider API discovery for Q2C

Production discovery on 11 December 2026. The Q2C comparison used a PostgreSQL read-only transaction. It confirmed 28,280 catalogue rows, including 28,096 tagged Schneider. The live sample consisted of two existing commercial references, LC1D09M7 and TPRST025. Response bodies and purchasing amounts were kept in memory. The probes covered OAuth, bounded catalogue detail and price lookups.

## Access and configuration

| Probe | Result |
|---|---|
| Postman Token API with the original Basic client credentials and form-encoded client credentials grant | HTTP 200, bearer token, 3,599 seconds to expiry |
| Postman Get ProductsData with the original enabled query and headers | HTTP 200 for LC1D09M7, ETIM 9, all data |
| Same catalogue detail query with only the appended country suffix removed | HTTP 401, “Unauthorized access for the Supplier and Buyer.” |
| Catalogue detail for TPRST025 with the verified buyer identifier | HTTP 200 |
| Postman Product-NetPrice-V1 with the original query | HTTP 200 for TPRST025, AUD |
| LC1D09M7 quantity 1 with optional SAP account supplied | HTTP 200, same unit net price as the request with the account omitted |

The collection uses the production base URL from the local environment and hard-codes the catalogue query as `customerid={{customer_name}}_AU`. Its `customer_name` is `Chadwick Switchboards Pty Ltd AU`, so the literal buyer identifier is `Chadwick Switchboards Pty Ltd AU_AU`. The suffix is applied by the collection template. Both APIs accepted the same OAuth credentials. The observed 401 occurs at catalogue supplier/buyer authorization. The previous numeric buyer attempt and the new unsuffixed control distinguish this from an OAuth failure.

`SCHNEIDER_CUSTOMER_ID` in the ignored root environment holds the verified Product Catalog buyer identifier. The optional numeric SAP account is retained separately in the ignored private onboarding directory for explicit NetPrice use. The supplier ID and ID types remain the onboarded values used by Postman. Pass the buyer name as a query parameter so URL encoding handles its spaces. Acquire tokens server-side, refresh ahead of expiry and keep tokens in memory. Treat a supplier/buyer 401 as a configuration or entitlement issue and surface it with safe diagnostics.

The collection's Get Products call has its date filter disabled and would request the entire buyer scope. Its Get ProductsDelta example can also return an unbounded set. Neither was sent. The bounded detail and price requests reproduced the collection's enabled fields and authentication, using a fresh token.

## Product Catalog V2

| Evidence | LC1D09M7 | TPRST025 |
|---|---|---|
| Manufacturer part number | Exact existing Q2C match | Exact existing Q2C match |
| Manufacturer name and brand | Schneider Electric | Schneider Electric |
| ETIM 9 class and feature count | EC000066, 21 | EC001605, 88 |
| First packing level dimensions and mass | 11.5 × 9.2 × 5 cm, 340 g | 13 × 11 × 3 cm, 767 g |
| Packing levels | 3 | 2 |
| Lifecycle code and valid-from date | `others`, 2008-01-01 | `others`, 2020-04-20 |
| Substitutions | Empty | Empty |
| Relationship counts | 32 accessories, 3 cross-sells, 1 spare part | 6 accessories, 3 cross-sells |
| Media | 17 entries, 55 HTTPS sources | 11 entries, 26 HTTPS sources |
| Existing Q2C description exact-match after trimming | Neither catalogue short nor long description matches | Neither catalogue short nor long description matches |

The payload contains supplier, manufacturer and alternate identifiers, GTIN, localized descriptions, long HTML, series and remarks, structured ETIM feature IDs and values, packaging and logistics, status, relationships and media. Keep packaging dimensions and weights keyed by packing level and order unit. Product dimensions require a mapped product feature with a known semantic and unit. The measured packaging values alone do not establish bare-product dimensions. Expose image, technical illustration, instruction sheet, catalogue, guide, environmental document, CAD and other asset links by type and language. Both samples included product images, instruction sheets and CAD. File bodies and link lifetimes were outside the probe.

Both samples carry lifecycle metadata. The schema uses `others` for unmapped statuses, including discontinued offers with an expiry date. Interpret it with `commercialStatus` and `expirationDate` after Schneider confirms the buyer-specific mapping. The YAML defines substitution groups with successor references, replacement details and quantities, distinct from accessory and spare-part edges. A live discontinued product with a populated replacement group is still needed to validate those fields and status mapping. [Product Catalog API](https://api-explorer.se.com/en/api/product-catalog-v2)

## NetPrice V1

- Both existing SKUs returned AUD, MOQ 1, no warnings or errors and totals consistent with unit net price multiplied by quantity. LC1D09M7 returned the same unit price at quantities 1 and 20. This sample establishes only those two points. Include quantity and pricing basis in the lookup key.
- Both NetPrice descriptions matched the existing Q2C descriptions after trimming. The observed supplier unit net prices differed from both stored Q2C unit costs. This supports a preview and separate cost approval. The numeric differences are confidential.
- Default price dates included UTC times close to request time. TPRST025 with explicit AUD and a previous-day `price-date` returned HTTP 200 with a timestamp on that UTC date. The sample establishes a returned date, with contractual historical pricing and reprice semantics still to confirm.
- Live samples omitted `netPriceUOM` and `standardLeadTime`. The spec defines those optional fields without establishing the lead-time unit or the pack-to-each conversion. Store missing values as unknown. NetPrice exposed no GST field. Confirm AU GST treatment with Schneider before automating cost approvals or tax handling. Standard lead time, if later supplied, needs a unit and definition. Delivery promises require separate availability evidence.
- NetPrice is a single-reference GET in the local contract. Quantity, account, currency and requested date may affect results. Capture the returned price date, currency, quantities and price basis separately from retrieval time. [Product NetPrice API](https://api-explorer.se.com/en/api/product-netprice-v1)

## Limits, freshness and storage

- Catalogue detail accepted two repeated `product-reference` parameters and returned both in a different order than requested. Match results by exact manufacturer reference. The local contract has no paging cursor, maximum reference count or numerical quota. Neither API was load-tested. Both specs document HTTP 429. Confirm requests per second and per day, concurrency, maximum references and URL length, partial failures and supported paging or export before expanding. Use bounded concurrency, timeouts and jittered retries. Honour `Retry-After` when present.
- Catalogue delta uses `date-of-reference` with `change-type` of `new`, `update`, `delete`, `pep` or `all`. A date query takes precedence over reference detail, so adding a SKU cannot bound the delta. Confirm inclusive boundaries, timezone, retention, late updates, replay/truncation, delete meaning and whether changes are scoped to the authorized buyer. After confirmation, overlap date windows, deduplicate by product/event and advance checkpoints only after a full run persists. Treat removals as review signals and reconcile against a supplier-approved snapshot or export.
- Catalogue detail returned `Cache-Control: public, max-age=604800` and gzip. The unsuffixed 401 also carried the public cache header. Keep buyer-scoped results private and exclude errors from caching. NetPrice returned `no-store, max-age=36000`. Apply `no-store` to HTTP caching and keep raw responses out of logs, shared caches and storage. Obtain written approval covering durable normalized prices and history, permitted catalogue storage and redistribution, freshness, and use of external asset URLs or indexing before enabling those features.
- Decoded response sizes were 18,598 and 20,378 bytes for all-data singletons, 38,827 bytes for two references, 4,678 bytes for an ETIM-only singleton and 307–339 bytes for NetPrice. The all-data decoded product objects were 18,448 and 20,228 bytes after removing the response envelope. Gzip transfer size was unmeasured.
- At the sample mean of 19,338 JSON bytes per product, 28,096 matching supplier products would represent about 543 MB (518 MiB) of decoded product JSON for one snapshot. A single 323-byte price response per current Schneider SKU would be about 9.1 MB of JSON for one logical observation set. These illustrate payload scale using two SKUs. PostgreSQL storage depends on typed columns, JSONB representation, TOAST, indexes, relationship fan-out and retention. Size a representative approved pilot using `pg_column_size` and `pg_total_relation_size`, then budget separate space for history, indexes and backups.

## Proposed supplier-agnostic integration

1. **Identity and ingestion.** Use supplier adapters for authenticated detail, price and optional scope/delta discovery behind normalized contracts. Maintain canonical manufacturers and a reviewed alias table. Match by canonical manufacturer plus exact commercial part number, preserving the existing `CatalogItem.id`. Preserve leading zeros, case and punctuation. Treat whitespace cleanup, unknown aliases, duplicates and nonmatching supplier or GTIN identifiers as explicit candidates for review. Record supplier mappings and upstream IDs independently so several suppliers can carry one manufacturer product.
2. **Supplier fields and Chadwick overrides.** Store the supplier's latest manufacturer display name and short/long descriptions alongside provenance, source locale and revision. Q2C currently has a brand and description on the catalogue item. Materialize the accepted value through the existing catalogue read path. Automatically advance opted-in supplier-managed fields, with an explicit per-field override, reason, author and timestamp for genuine Chadwick edits. On the initial run compare exact and harmless normalized text, use import provenance and prior baseline where available, and review substantive unmatched differences in a bulk preview. A difference alone is insufficient evidence of customization. Preserve internal category, labour, estimating notes and item rules unless explicitly mapped and approved.
3. **Lifecycle and technical data.** Stage unmatched references as inactive candidates until reviewed and approved. Record supplier status, interpreted lifecycle, effective dates and reason. Retire items from new selection while retaining IDs and quotation references. Store manufacturer replacements and accessories as directed typed relations with quantities where supplied. Present successors for estimator review, including compatibility and availability. Keep typed technical attribute definitions and values in PostgreSQL with ETIM version, taxonomy identifiers, normalized units and original text. Keep sparse supplier extensions and provenance in JSONB. Sanitize long HTML. Store metadata and validated external HTTPS asset URLs by type and locale, with allowlisted hosts and accessible links or image fallback. Fetch files on demand where supplier terms allow.
4. **Prices and quotation integrity.** Subject to retention permission, persist access-controlled normalized supplier price observations and history keyed by supplier, account scope, SKU, quantity, UOM, currency and pricing dates. Use decimal amounts and record tax treatment and source. Publish separately approved catalogue costs with effective dates and approval provenance. Apply costs only to future selections or intentional, audited quote repricing. Quote lines should retain their selected description, part number, unit cost, selling price and pricing basis as historical snapshots. Audit all quote-building, copy, export and reprice paths against this rule before enabling updates.
5. **Preview, approval and rollback.** Stage validated normalized changes with hashes, idempotency keys and run provenance. Produce dry-run field diffs, candidate activations, retirement signals, relationship changes, cost changes and validation errors. Allow configurable field-level auto-apply for approved low-risk changes. Gate price, first-time mappings, ambiguous identity, activation and retirement behind role-based approval. Apply transactionally with a version check against the preview. Record actor, reason and before/after values. Roll back via a compensating revision with a conflict check so intervening edits and historical quotes are preserved.
6. **Discovery, search and Smart Catalogue.** Build on shared canonical PostgreSQL product and technical data for Q2C and ChadGPT, with permission-aware access and purchasing data restricted. Use exact part number, structured filters and full-text search first. Later add pgvector embeddings for permitted product content and fuse semantic and lexical results while prioritizing exact part numbers. Resolve local, approved SVG brand assets through manufacturer aliases. Maintain a visible brand name fallback for missing assets. Use empty alt text for a decorative logo beside the visible name and an accessible manufacturer label for a logo-only control. Retain Excel imports for internal and non-Schneider products through the existing workflow and record Excel provenance to avoid supplier updates overwriting internally managed fields.

## Before automation

Ask Schneider to confirm the buyer-specific limits and supported way to request scope or bounded deltas, and provide a known Australian discontinued SKU with a populated substitution. Confirm lifecycle status mapping, price UOM and conversion, GST, price-date and quantity-tier semantics, MOQ versus order increments, lead-time units and durable retention or display rights for catalogue, prices and URLs.

The checked-in documentation candidates are the official public Markdown extracts and YAML specifications in this directory. The authentication PDF, original Postman export and optional SAP account are local under `docs/schneider/private/`. Git has an explicit exclusion for that directory and for Postman credential export formats. The root Docker ignore excludes `docs` and `.env*` from a Docker context using this repository root. Credentials, raw pricing responses and account numbers belong outside tracked files, logs and container build contexts.

## Supplier foundation implementation

The additive `20261211_supplier_foundation` migration creates manufacturers and exact aliases, canonical manufacturer products, external supplier references, text policies, technical attributes, assets, relationships, commercial price observations and audit records. Deploy through `prisma migrate deploy` and regenerate Prisma Client. Use the migration for deployments because it adds PostgreSQL integrity checks beyond the Prisma schema.

An optional unique catalogue link lives on the manufacturer product. The matching helper returns an existing catalogue ID only for an exact part number and an explicitly mapped brand, and returns review results for ambiguous or unmapped candidates. There is no backfill. Without a text policy, existing text is preserved. A mismatch is flagged for review. An explicit policy can follow the upstream field or supply a Chadwick override with an actor and reason. The current catalogue, cost and quotation read paths remain independent of the supplier data.

The Schneider client is server-side and is exercised with synthetic responses. Instantiate it once per process and account configuration to reuse the in-memory token and request throttle. It accepts distinct Catalogue buyer and optional NetPrice SAP account settings. When explicit SAP scoping is needed, inject `SCHNEIDER_NETPRICE_SAP_ACCOUNT` from a private environment or secret store. The client uses the configured production or QA Schneider origin, with a default 12-second exchange timeout, 250 ms minimum interval, two transient retries, ten detail references per request and a 2 MiB decoded response limit. These are local defaults. The log callback receives operation, attempt, error code and status only.

Store account scopes using opaque internal keys. NetPrice observations stay separate from approved catalogue costs. A numeric `netPriceUOM` is kept as a source value, with the verified UOM and price basis left unset. GST treatment remains unverified. The client performs no persistence or asset fetch. Confirm retention rights, asset display policy, supplier limits, and lifecycle and commercial interpretation before connecting a storage or update workflow.

Audit runs and ordered changes hold idempotency keys, approval and application metadata, before/after values, revisions and references to a run being compensated. ChadGPT can use the canonical identities and indexed typed values under its own access controls. The schema has no embedding dependency.

## Read-only reconciliation previews

Run the Schneider preview from the repository root with an explicit list of up to 20 commercial references. In PowerShell set `$env:TS_NODE_COMPILER_OPTIONS = '{"module":"commonjs","moduleResolution":"node"}'`, then run `node -r ts-node/register scripts/preview-schneider.ts LC1D09M7 TPRST025`. The optional `--verify-net-price` flag adds one quantity-one NetPrice check after a complete preview with a match. The command prints only aggregate results and puts the detailed JSON in a newly created private system-temp directory outside Git. Net prices and raw API responses are excluded from both outputs.

The engine uses sequential batches of five by default. It preserves exact part-number spelling and uses reviewed aliases to establish manufacturer identity. Only explicit references are queried. Omitted supplier responses are unreturned, failed batches are unavailable, and unstarted references remain visible after cancellation, authorization failure or exhausted rate limits. The request counters distinguish planned and attempted logical catalogue batches from actual transport attempts, which include OAuth, retries and any optional price check.

Q2C stores the manufacturer display name in the catalogue brand field. The preview compares it with the upstream manufacturer name and compares the legacy description with the applicable locale's supplier descriptions. Exact equality makes a field a supplier-managed candidate. Differing unclassified text and competing upstream descriptions require review. Existing overrides are protected. Composite rows, identity conflicts and duplicates cannot produce text updates. Explicit discontinuation, substitution groups and documented follow-up links produce review items. Expiry dates, omissions and accessory relationships alone provide no evidence of discontinuation or replacement.

The read-only snapshot covers the requested catalogue rows, existing canonical links and relevant aliases and policies. The baseline fingerprint includes each full catalogue row without reporting protected amounts or rule data. The freshness guard rejects incomplete and changed previews. The command has no write entry point.

In production, one diagnostic catalogue request confirmed the lowercase legacy brand spelling needed an explicit alias. A second bounded run then used one OAuth request, one detail request for two references and one successful AUD NetPrice check. Both references matched exact Q2C IDs. Four display-text fields were flagged for review. Two normalized product objects totalled 30,496 JSON bytes. Extrapolating those two samples across 28,096 catalogue rows gives about 428 MB of normalized JSON, with PostgreSQL overhead, compression, indexes and history outside that estimate. The sample provided no live discontinued or replacement examples.

## Controlled metadata synchronisation

Apply the supplier foundation and replay migrations before enabling writes. Keep `SCHNEIDER_METADATA_RETENTION_APPROVED` unset until the supplier has approved retention of metadata, asset URLs and audit history. Supplier sync can still preview live references while writes are disabled.

Select the metadata groups and independent text decisions for exact catalogue matches, enter a reason, and apply within ten minutes of the preview. Preview tickets live in the process that created them. A restart, expiry or catalogue change requires a fresh preview. The manufacturer name policy uses the canonical record and preserves the legacy brand identifier. The description policy can update the catalogue description for future selections. Normalized Schneider metadata lives under the `schneider` key of canonical specifications. Dimensions use documented net measurements and relationships require a verified target in the same preview.

A failed or cancelled transaction leaves the product changes unapplied. History records the outcome and allows an administrator to roll back a completed run. Rollback checks each affected product for subsequent edits and rejects the entire rollback on conflict.

## Supplier discovery and lifecycle review

Supplier sync looks up up to 20 exact references per preview. Search the results by reference or description, review selected observations in batches, and use the reviewed-product filters to find candidates and recorded lifecycle statuses. A missing response, expired supplier record or generic commercial status does not establish discontinuation. The review records explicit status evidence, retrieval time and supplier replacement references.

A candidate can be activated after Schneider confirms current status and an administrator approves category, subcategory, labour, material cost and estimating configuration. The standalone activation form leaves automation and formula pricing assignments to their existing workflows. Manufacturer text is the default, with independent Chadwick overrides. Activation does not consume NetPrice values.

Classic and New Estimating display discontinued notices when identity is known. Replacement references come from Schneider follow-up records and substitutions. History can reverse a lifecycle review or an unused activation. Activation rollback is blocked once the new catalogue row is referenced or edited. Writes use the same retention approval gate as metadata synchronisation.

## Supplier pricing management

Apply the `20261214_supplier_pricing` migration first. The External catalogues **Pricing** tab checks up to 20 exact part numbers at quantity one. Checks are live read-only NetPrice requests, run one at a time. A check stops on an authorisation or rate-limit error and reports the remaining references as not started.

- **Gates, all off by default.** `SCHNEIDER_PRICE_RETENTION_APPROVED=true` stores observations and allows approvals. Without it, results are shown once and cannot be approved. `SCHNEIDER_AUTO_PRICE_APPLY_APPROVED=true` allows automatic application. Set it only after Schneider confirms commercial semantics and retention rights. `SCHNEIDER_NETPRICE_TAX_TREATMENT` (`TAX_EXCLUSIVE`, `TAX_INCLUSIVE` or `EXEMPT`) and `SCHNEIDER_NETPRICE_UOM_CONFIRMED` (for example `EA`, price basis one) record written confirmations. Without them GST and unit of measure stay unverified. An unset `SCHNEIDER_NETPRICE_SAP_ACCOUNT` means unknown account context. The account is stored only as a hashed key.
- **Approved cost versus supplier price.** `CatalogItem.unitPrice` stays the approved cost. A supplier net price is evidence only. List price is never used as a cost. A missing, zero or negative price is never treated as zero. Comparisons show the absolute and percentage change against the approved cost, with no percentage when there is no approved cost. Other currencies and quantity tiers are not compared.
- **Freshness.** It uses the older of the retrieval time and the supplier's price date. Approval requires an observation retrieved within 24 hours.
- **Approval.** Individual and bulk approvals run in one transaction under the catalogue lock. They check that the catalogue cost and update time are unchanged since the page loaded, and that no newer observation exists. Hard blockers reject the whole request: copper-priced, composite, formula-priced and busbar rows, GST-inclusive or non-AUD prices, and quantity tiers. Unverified GST, unit of measure or account context needs an explicit per-request acknowledgement. Automatic application never accepts an unverified item. Every approval writes a `CatalogueCostApproval` row and a `CATALOGUE_COST` change under a `price:` run. History rolls a run back only if each cost and its update time are unchanged since the run.
- **Policies.** Each product is Manual, Approval required or Automatic. Automatic needs both a percentage and an absolute threshold, and a manual exception always excludes the product. Anything outside the thresholds falls back to approval.
- **Quotations.** Approving a cost changes only future selections. Existing quote lines keep their saved prices. Refresh Catalogue Prices now previews each line change and the effect on board and quote totals through the standard pricing engine. It applies the previewed changes in one transaction, rejects a changed board, and keeps a line's price when the catalogue price is zero.

## Record: live supplier fixture in Git history (2026-12-12)

- **What:** `tests/regression/fixtures/etim-live-sample.json` held live Schneider Product Catalog ETIM features (codes, names, units, values) for 10 products. It held no prices, credentials or account numbers.
- **Added:** commit `d09444a`. **Replaced** by the synthetic `etim-synthetic-sample.json` in commit `f519adc`. Both commits are on `origin/main`, so the old content remains retrievable from history by anyone with repository access.
- **Why it matters:** no written Schneider approval for durable storage or redistribution is recorded (see "Before automation").
- **Decision:** history is deliberately not rewritten and nothing is force-pushed.
- **Revisit:** when Schneider answers the retention question. If storage or redistribution is refused, purge the file from history (coordinated rewrite of `main`, every clone re-fetched) or restrict repository access as Schneider requires.
- **Rule:** fixtures use synthetic values. Raw supplier responses stay outside tracked files and are deleted after use. The five temporary `q2c-etim-sample-*` folders were deleted on 2026-12-12.

## Manual synchronisation (Sync now)

One administrator-started job per supplier. Nothing is scheduled. Code: `lib/suppliers/sync-job.ts`; endpoint: `/api/admin/catalogue/schneider-sync`.

### Approval gates

All are off unless the variable is exactly `true`. Turn one on only when the matching permission or commercial meaning is confirmed in writing.

| Variable | Off means |
| --- | --- |
| `SCHNEIDER_BULK_SYNC_APPROVED` | Sync now is unavailable, so no scope or delta query is ever sent. Targeted checks of up to 20 references still work. |
| `SCHNEIDER_METADATA_RETENTION_APPROVED` | A run reads and counts. No Schneider content or review item is saved, and no checkpoint is set, so every run is full. |
| `SCHNEIDER_METADATA_AUTO_APPLY_APPROVED` | Routine supplier details wait in the review queue. |
| `SCHNEIDER_PRICE_RETENTION_APPROVED` | No price requests are made by a sync. |
| `SCHNEIDER_AUTO_PRICE_APPLY_APPROVED` | Every price change needs approval. |

### Full and incremental runs

- **Full** (no checkpoint, or asked for): one scope query without product references, then details and price for every catalogue Schneider product that is in the list. Catalogue products missing from the list are queued as "no longer listed"; listed references the catalogue lacks are queued as new products. Nothing is created, retired or deleted.
- **Incremental:** one query with `date-of-reference` (the previous completed run's start, less one day) and `change-type=all`. It processes catalogue products reported new or updated, products that failed since that checkpoint, and products added or edited in Q2C since. `DELETE` is queued for review. Prices are refreshed only for those products; run a full sync to refresh all prices.
- The checkpoint moves only when a run completes with a readable list and retention approved. Rolling a run back clears its checkpoint.
- A detail request never carries a date, and a date query never carries a product reference (Schneider ignores references when a date is present).

### Operation verification matrix

| Operation | Documented by Schneider | Tested synthetically | Verified against live API |
| --- | --- | --- | --- |
| `POST /token` (OAuth client credentials) | Yes (Postman + auth PDF) | Yes (`27-supplier-foundation`, `54-schneider-sync-now`) | **Yes** (11 Dec 2026: HTTP 200, bearer token, 3,599 s TTL) |
| `GET /products` detail (`product-reference`, `etim-version=ETIM-9.0`, `data-filtering=all`) | Yes (`Product-Catalog-V2-2.8.yaml` Set 2 + Postman) | Yes (`27-supplier-foundation`, `28-supplier-reconciliation`, `08`–`15`, `22`–`23` DB tests) | **Yes** (11 Dec 2026: HTTP 200 for `LC1D09M7` and `TPRST025`, single and 2-reference batch; 401 buyer-auth control verified) |
| `GET /products` full buyer scope (identity params only, no `product-reference`) | Yes (`Product-Catalog-V2-2.8.yaml` info + Postman `Get Products` with date disabled) | Yes (`55-schneider-listing`, `22` & `23` DB tests: full discovery, removals, incomplete-list plausibility guard, 64 MiB cap) | **No** (gated behind `SCHNEIDER_BULK_SYNC_APPROVED`; not sent to production pending written approval) |
| `GET /products` date-based delta (`date-of-reference`, `change-type=all`, no `product-reference`) | Yes (`Product-Catalog-V2-2.8.yaml` Set 1 + Postman `Get ProductsDelta`) | Yes (`55-schneider-listing`, `23-schneider-sync-scope-db`: 1-day overlap, NEW/UPDATE/DELETE handling, checkpoint advancement, retry of prior failures, streaming parser) | **Yes** (14 Dec 2026: narrow windows `2026-12-14`/`13` empty, `2026-12-12` 1 `UPDATE`, `2026-12-11` >1 MiB `UPDATE` burst aborted at cap; `change-type=new`/`delete` filtered server-side) |
| Paged listing (`nextPage`, `cursor`, `offset`, `total`, `limit`) | **No** (not documented in `Product-Catalog-V2-2.8.yaml`) | Yes (`55-schneider-listing`: refused as `INVALID_RESPONSE` rather than partially read) | **No** (undocumented; refused safely) |
| `GET /product-netprice/product-reference` (single-SKU NetPrice) | Yes (`Product-NetPrice_1_1.yaml` + Postman) | Yes (`27-supplier-foundation`, `39`–`41`, `12`, `21`–`23` DB tests) | **Yes** (11 Dec 2026: HTTP 200 AUD for `LC1D09M7` qty 1 & 20 and `TPRST025` qty 1 + explicit `price-date`) |

### Live readiness findings and hardening (14 December 2026)

Minimal read-only probes against production confirmed the following live API behaviours and drove corresponding hardening in `lib/suppliers/`:

- **Dual-trigger `401` on Product Catalog V2.** `Unauthorized access for the Supplier and Buyer.` is returned both for invalid/mismatched `customerid` (missing `_AU` suffix or numeric SAP account) **and** when every requested `product-reference` in a detail call is unknown or outside the buyer's scope (e.g. a single unknown SKU). Mixed valid + invalid batches return HTTP `200` with silent omission of out-of-scope references and unordered results (`batch_5` returned 3/5, `batch_10` returned 7/10 in non-request order). `SchneiderClient.getProducts` now disambiguates a `BUYER_UNAUTHORIZED` 401 with one bounded probe against a known-valid reference (configured via optional `SCHNEIDER_PROBE_REFERENCE` or learned from a prior successful detail response), returning `[]` only if the probe succeeds; `sync-job.ts` reconciles partial and unordered batches by exact `manufacturerPartNumber` map.
- **Large unpaginated delta bursts & streaming.** Narrow windows (`2026-12-14` and `2026-12-13` UTC) returned `products: []` (150 B); `2026-12-12` returned 1 `UPDATE` (`LV525510`, 237 B) using `{ identifiers: { gtin, productReference }, delta: "UPDATE" }`; `2026-12-11` with `change-type=all` exceeded 1 MiB (>12,000 `UPDATE` entries, >15 s) before aborting at the probe cap, while `change-type=new` and `delete` returned `0` items. This resolves the YAML contradiction (deltas do return `UPDATE` records and enforce `change-type` server-side). `SchneiderClient` now streams scope and delta responses through `parseListingStream` one product element at a time (64 MiB total cap, 64 KiB per-item cap) with immediate paging-key refusal.
- **Response headers & cache-freshness protection.** Zero rate-limit, quota, retry (`Retry-After`), or pagination headers appeared on `/token`, Catalog V2 (`200`/`401`/delta), or NetPrice V1 (`200`/`400`). Catalog V2 returns `Cache-Control: public, max-age=604800` on all responses including `401` and delta; NetPrice returns `Cache-Control: no-store, max-age=36000`. Listing requests now send `Cache-Control: no-cache`, inspect `Age` and `Date` headers, and `sync-job.ts` refuses to advance `checkpointAt` (`listIssue: 'STALE_CACHE'`) if a stale cached listing is detected.
- **Conservative delta `DELETE`.** Delta `DELETE` queues a `REMOVED` review explicitly noting buyer-scope removal (not confirmed global discontinuation) and never auto-retires or deletes catalogue rows.
- **Discontinued SKU & zero-price NetPrice.** `A9F74106` returned `statusCode: "others"`, `commercialStatus: "End of commerc. - Block"`, `expirationDate: "2014-03-10"`, and populated `substitutions` (`Direct Replacement` → `A9F44106`). On NetPrice V1, `A9F74106` returned HTTP `200` with `netPrice: 0`, omitted `listPrice`/`totalNetPrice`, and empty `warningMessages`/`errorMessages`. `parsePrice` and `checkPrices` now treat `netPrice <= 0` as `PRICE_UNAVAILABLE` without storing `$0` observations or retrying in `sync-job.ts`.
- **Explicit SAP customer account for NetPrice.** NetPrice actively validates `customer-id` against SAP customer IDs: omitting `customer-id` or passing the SAP account returned identical unit net prices (ratio 1.0) on `LC1D09M7` across qty 1, 10, and 100; passing the Catalog `customerid` or an invalid numeric ID returned HTTP `400` (`code: "Invalid_CustomerId"`). `SchneiderClient` rejects `netPriceAccount === buyerId` at config time, maps `400 Invalid_CustomerId` to `INVALID_CONFIG` for fast failure, and production reads `SCHNEIDER_NETPRICE_SAP_ACCOUNT` strictly from deployment environment variables (local non-production dev may fall back to the ignored `.env.netprice`).

### Unconfirmed with Schneider

Implemented from `Product-Catalog-V2-2.8.yaml`, `Product-NetPrice_1_1.yaml` and bounded production probes. Full-scope listing has not been sent to production.

- **Contractual retention & usage rights.** No existing onboarding document or spec covers durable storage of catalogue metadata, ETIM attributes, external asset URLs, normalized prices, or historical price logs.
- **Rate limits, quotas & batch caps.** No published RPS/spike-arrest, concurrency, daily quota, `Retry-After` guarantee on `429`, or maximum `product-reference` count / URL length per detail request.
- **Paging & truncation.** No paging is documented or observed in headers/bodies. Full-scope and large delta responses are read as one streamed response (64 MiB cap, 60 s); paging-like keys are refused, and a scope list missing at least 10 and >20% of catalogue Schneider products is treated as `INCOMPLETE`. Confirm whether Schneider applies any server-side truncation cap.
- **Delta boundaries, timezone & `DELETE` semantics.** Confirm inclusive/exclusive `date-of-reference` boundaries, timezone, delta retention window, and whether `DELETE` means buyer-scope removal or global obsolescence.
- **NetPrice commercial semantics (AU).** Confirm ex-GST vs inc-GST, default UOM and price basis when `netPriceUOM` is omitted (omitted on all 4 tested SKUs), numeric `netPriceUOM` encoding when present, multi-account/quantity-tier rules, MOQ vs order-increment multiples, and historical `price-date` validity.
- **Catalog `401` & lifecycle vocabulary.** Confirm whether `401` for out-of-scope single SKUs is expected behaviour and confirm the full AU `commercialStatus` text vocabulary mapped under `statusCode: "others"`.

### Behaviour

- Routine means a matched product's specifications, dimensions, ETIM, documents and relationships, and name or description text already following the manufacturer. Differing text, lifecycle changes, identity problems and price differences go to the review queue. Chadwick cost, labour, category, composites, automation rules and quotation lines are not written by a sync.
- Review items close when the catalogue shows they are settled (import, targeted preview, lifecycle review, text decision, cost approval or edit). They are checked when a sync starts and finishes and when the queue is read. An item settled this way, or dismissed, returns only if Schneider's evidence changes; rolling the settling change back does not reopen it.
- Job rows and work lists hold Q2C ids, counts and error codes.
- One job may be running or paused (database index). Progress is checkpointed after each batch. A server restart does not resume a job: it shows as interrupted and an administrator resumes it. A crash between a batch's writes and its checkpoint repeats that batch: metadata is not applied twice, and prices already recorded by that run are not requested again.
- HTTP 429 waits for `Retry-After`; other transient failures back off. Repeated failures pause the job. Buyer or access refusal stops it.
- History groups a run's batches. Rolling back a batch or run refuses anything edited since. Approved costs are rolled back separately.

### Limits

`lib/suppliers/schneider-limiter.ts` paces every Schneider request in the server process (sync, targeted checks, prices), separately per endpoint, and counts them in a shared daily allowance (UTC day, stored in the database). A sync may use 90% of it, leaving the rest for administrators. Scripts in `scripts/` do not use it. All values are Q2C's own local defaults. **None is a Schneider quota.**

| Setting | Default | Range |
| --- | --- | --- |
| References per detail request | 5 | 1–10 |
| Detail requests at once | 1 | 1–4 |
| Ms between detail requests | 250 | 0–30000 |
| Ms between price requests | 250 | 0–30000 |
| Ms between scope or delta queries (fixed) | 5000 | |
| Requests per day | 40000 | 50–200000 |

A first full run of about 28,000 products needs roughly 34,000 requests with prices.
