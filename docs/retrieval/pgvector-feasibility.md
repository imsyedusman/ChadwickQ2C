# pgvector and hybrid retrieval: feasibility (2026-12-12)

## Recommendation

Proceed to a pilot, not to production. Hybrid retrieval improved natural-language discovery on synthetic data while keeping exact part numbers and stated specifications strict. Two things block real use: there is no written permission to send Schneider content to an external embedding service (about 99% of the catalogue), and accuracy has only been measured on a synthetic set written by the same author as the code.

The semantic layer is not wired into any route. The existing keyword search was changed on 2026-12-13 to enforce explicit requirements (see below); the measurements in the Benchmark section predate that change.

## Environment found

| Item | Finding |
|---|---|
| Local server | PostgreSQL 18.4, native Windows service `postgresql-x64-18`, port 5432 |
| pgvector locally | Not available (`pg_available_extensions` has no `vector`) |
| `pg_trgm`, `unaccent` | Available, not installed |
| Application role | `q2c-user`: not a superuser, has CREATEDB |
| C++ build tools | None found (no Visual Studio Installer). Server headers are present |
| Prisma | 5.22. No native vector type; raw SQL is required |
| Catalogue | 28,280 rows (28,096 Schneider), descriptions average 30 characters, only the primary key and `(partNumber, brand)` indexes, 0 linked manufacturer records in the local database |
| Coolify | Not accessible from here; see the checks below |
| Test image | `pgvector/pgvector` PostgreSQL 18.7, pgvector 1.0.0 |

### Existing retrieval

Deterministic query parsing (with optional LLM interpretation), then `ILIKE` retrieval of up to 300 rows and in-memory scoring. A wrong specification lowers a row's score but does not remove it, unless reviewed manufacturer data contradicts it. On the synthetic set the right product always ranked first, but 33 of the 45 rows returned for specification queries did not match the request.

### Changes on 2026-12-13

**Requirements in the existing search.** `lib/product-constraints.ts` is now used by both the production ranking and the hybrid layer. It separates RCD from RCBO, removes products that state a different device, rating, pole count, breaking capacity, sensitivity or trip technology (exact part numbers are still returned, flagged), ranks products that are silent after full matches, and labels each requirement `verified`, `pending-review`, `inferred`, `missing`, `contradictory` or `conflicting`.

Synthetic benchmark, 69 products and 12 queries (`scripts/benchmark-constraints.ts`, no embeddings):

| Ranking | Precision@10 | Recall@10 | MRR | Constraint violations | Exact part number first |
|---|---|---|---|---|---|
| Before | 19/118 | 19/23 | 0.89 | 188/211 | 69/69 |
| Now | 23/28 | 23/23 | 1.00 | 5/28 | 69/69 |
| Similarity stand-in alone | 22/120 | 22/23 | 0.73 | 337/360 | 1/69 |
| Hybrid (now + stand-in) | 23/28 | 23/23 | 1.00 | 5/28 | 69/69 |

The stand-in ranks by shared words and ignores requirements. The 5 remaining violations are products that do not state the value or device asked for; they are listed after full matches.

**Schema drift, resolved.** `AiKnowledgeDoc`, `AiSettings` and `AiUsageLog` were created by hand-written migrations and only used through raw SQL, so `schema.prisma` never declared them. They are now declared, along with three `updatedAt` defaults. No migration was added or edited, so deploying changes nothing in the database. `tests/integration/18-schema-drift-db.test.ts` fails if drift returns.

## Installation

The extension is **not** a Prisma migration. `CREATE EXTENSION vector` needs a superuser (verified: a plain role gets "permission denied"), and a migration that fails on a server without pgvector would stop deployments (see the P3009 restart loop in `doc/runbook.md`). `schema.prisma` is unchanged.

### Local Windows with pgAdmin

1. Install the Visual Studio Build Tools with the **Desktop development with C++** workload.
2. Open **x64 Native Tools Command Prompt** as administrator:

       set "PGROOT=C:\Program Files\PostgreSQL\18"
       cd %TEMP%
       git clone --branch v1.0.0 https://github.com/pgvector/pgvector.git
       cd pgvector
       nmake /F Makefile.win
       nmake /F Makefile.win install

3. In pgAdmin, connect **as `postgres`** to the Q2C database, open the Query Tool and run `scripts/retrieval/vector-schema.sql`.
4. Run the two `GRANT` statements at the foot of that file for `q2c-user`.

Not performed on this machine; the steps follow the pgvector README.

### Coolify

Unknown from here: the running image, its collation provider and the volume layout. Run these first:

    select version();
    select datname, datlocprovider, datcollate from pg_database where datname = current_database();
    select name, default_version, installed_version from pg_available_extensions where name = 'vector';
    select extnamespace::regnamespace from pg_extension where extname = 'vector';

If the last query returns a row for a schema other than `retrieval`, the schema script will not move the extension and `retrieval.vector(512)` fails. Move it first (`ALTER EXTENSION vector SET SCHEMA retrieval`) after checking nothing else uses it.

- Coolify's documentation lists a PGVector image option for PostgreSQL resources.
- Do **not** swap an Alpine image (`postgres:18-alpine`, musl) for the Debian-based pgvector image (glibc) on the same data volume. Text index ordering can differ and silently corrupt lookups, including `(partNumber, brand)`.
- Safer path: create a second database resource from the pgvector image, restore a `pg_dump` into it, verify, then repoint `DATABASE_URL`. Keep the old resource until verified.
- Pin the image by digest. The one tested here is `pgvector/pgvector@sha256:63e9cea029fb69c2afb405eadc3e39e40d0619028d7745d203c04fd3352d3f2d` (the multi-architecture index, amd64 and arm64; only amd64 was run here).
- Then run the schema script as the superuser and grant the application role.

The production image was not changed.

## Design

| Piece | File | Role |
|---|---|---|
| Embedding text and change hash | `lib/retrieval/embedding-content.ts` | Allow-list of descriptive fields; price, cost, labour and notes cannot be included. SHA-256 over template version, model, dimensions and text |
| Providers | `lib/retrieval/providers.ts` | OpenAI, or a local Ollama model |
| Spec filter | `lib/retrieval/spec-filter.ts` | `match`, `conflict` or `unstated` per requested specification |
| Fusion | `lib/retrieval/fusion.ts` | Reciprocal rank fusion |
| Orchestration | `lib/retrieval/hybrid.ts` | Fallback and exact-part rules |
| Storage | `lib/retrieval/vector-store.ts`, `scripts/retrieval/vector-schema.sql` | Separate `retrieval` schema, `vector(512)`, HNSW cosine |

Rules:

- No semantic source: the lexical array is returned as is.
- Store missing or empty: same, and nothing is sent to the provider.
- Provider error or timeout (1.5 s default): same.
- A part number in the query that is among the results: no embedding call.
- Lexical rows that state a conflicting value are removed. Rows found only by similarity must state every requested value.
- Vectors whose catalogue row is gone are excluded by a join.

**Change detection.** `store.sync(products, { maxProducts })` embeds only rows whose hash changed. `maxProducts` is mandatory, so a whole catalogue cannot be embedded by accident. Run it after catalogue imports and price-independent metadata updates; price changes do not alter the hash.

**To wire it in later:** behind a default-off flag, after `retrieveCatalogProductsFromDb` in the intelligent-search route, passing `pgVectorStore(prisma, provider).semanticSource()`. Show the user which results came from similarity.

**Required before wiring:** rows found only by similarity are raw `CatalogItem` rows, including `unitPrice`. They have no lifecycle warning, manufacturer evidence, composite or MCCB pairing data, or match reasons. Pass them through the same enrichment and price-permission path as lexical results before any user or prompt sees them.

**ChadGPT reuse.** `lib/retrieval` imports no web framework. Storage is keyed by catalogue id and model, holds no prices, and can be queried by any service with `SELECT` on the schema. Permission checks stay with the calling service.

## Benchmark

72 synthetic products under a fictional brand, 16 natural-language and 10 specification queries, 12 synthetic documents. Reproduce with:

    Q2C_TEST_DB_IMAGE=docker.io/pgvector/pgvector:pg18 node scripts/run-integration.js --script=scripts/benchmark-hybrid-retrieval.ts

Indicative only. The set is not held out: the residual-current and part-number rules were fixed after this set exposed them. Before the fix, hybrid had 1 violation and answered 12 of 22 part numbers first.

| Retrieval | NL recall@5 | NL MRR | Spec recall@5 | Spec MRR | Spec violations | p50 ms |
|---|---|---|---|---|---|---|
| Structured (current) | 0.19 | 0.19 | 1.00 | 1.00 | 33 of 45 | 12 |
| Semantic only, 3-small 512 | 0.81 | 0.73 | 0.90 | 0.70 | 39 of 50 | 144 |
| Hybrid, 3-small 256 | 0.75 | 0.67 | 1.00 | 1.00 | 0 of 12 | 214 |
| Hybrid, 3-small 512 | 0.81 | 0.68 | 1.00 | 1.00 | 0 of 12 | 166 |
| Hybrid, 3-small 1536 | 0.88 | 0.76 | 1.00 | 1.00 | 0 of 12 | 212 |
| Hybrid, nomic-embed-text 768 (local) | 0.81 | 0.73 | 1.00 | 1.00 | 0 of 12 | 54 |

- Exact part numbers, bare and in a sentence: 22 of 22 first, 0 embedding calls.
- Hybrid ranks natural-language results slightly below semantic only: weak keyword matches compete in the fusion. Tune on real queries, not on this set.
- LLM query interpretation, which production can use, was not part of the structured leg.

### Technical documentation

Finding the right document from a paraphrased question: keyword matching 7 of 10 first, every embedding model 10 of 10. This used synthetic summaries. Q2C stores document **links**, not document text, so real documentation search needs permission to extract and retain Schneider text.

### Storage and latency at 28,280 rows

Random vectors, one client, container on this machine.

| Dims | Table MB | HNSW MB | Build s | Exact p50 ms | HNSW p50 ms | HNSW with 5% filter p50 ms |
|---|---|---|---|---|---|---|
| 256 | 33 | 39 | 6 | 26 | 3 | 12 |
| 512 | 80 | 77 | 33 | 72 | 5 | 14 |
| 1536 | 236 | 232 | 170 | 183 | 10 | 42 |

Filtered HNSW queries returned all 10 rows. HNSW recall@10 against exact search was 0.20, 0.13 and 0.09: random vectors are the worst case and say nothing about real recall. Measure it on real embeddings before relying on the index.

### Tokens and cost

- `text-embedding-3-small`: about 0.39 tokens per character; queries about 8 tokens.
- The real catalogue has 2.86 million characters of embeddable text (aggregate count only), so about 1.1 million tokens: about US$0.02 for one full pass at US$0.02 per million. 1,000 queries: under US$0.001.
- Local `nomic-embed-text` (274 MB, removed from this machine on 2026-12-13): about 80 ms per row when warm, so roughly 40 minutes for a full pass on this machine. First call after loading took several seconds, which exceeds the 1.5 s timeout and falls back.

Cost is negligible. Permission is the constraint.

## Choices

- **Dimensions: 512.** A third of the storage and a fifth of the build time of 1536; 0.07 lower natural-language recall on this set. Confirm on real queries.
- **Index: HNSW, cosine, default parameters.** Exact search (about 70 ms at 512) is a workable fallback at this size.
- **A local model** keeps supplier content in-house. Using one needs the column changed to `vector(768)` and the `search_query:` / `search_document:` prefixes added to the provider.

## Before a pilot

1. Written Schneider answer on embedding their content, or commit to a local model. Embeddings are derived copies of the text.
2. A held-out set of real estimator queries with agreed correct answers.
3. The Coolify checks above, and a tested dump and restore.
4. Review of the requirement rules against real estimator queries, in particular which unlabelled products should stay.
