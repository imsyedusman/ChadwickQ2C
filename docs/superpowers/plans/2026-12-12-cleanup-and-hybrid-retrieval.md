# Cleanup and Hybrid Retrieval Feasibility Implementation Plan

> **For agentic workers:** executed natively in one session (superpowers:executing-plans). No commits: the request forbids staging, committing, pushing and history rewrites.

**Goal:** Close the outstanding cleanup, then measure whether optional pgvector-backed semantic retrieval improves catalogue discovery, without changing current behaviour.

**Architecture:** A framework-free `lib/retrieval/` module (provider interface, embedding text, change hash, rank fusion, capability check) that is inert unless explicitly enabled. Vector tables live in a separate `retrieval` schema created by an operator script, never by a Prisma migration.

**Spec:** the user's request of 2026-12-12; `docs/schneider/integration-notes.md`.

## Global Constraints

- Preserve all 427 passing tests; verify TypeScript, Prisma validation and the production build.
- Synthetic and permitted internal data only. No confidential supplier data to any embedding service.
- No change to the production PostgreSQL image, no whole-catalogue embedding, no production sync, no OpenUI.
- Exact SKU stays first and short-circuits before any embedding call; requested specifications filter strictly.
- ESLint fixes must not change emitted JavaScript, except where listed individually.

## Review Focus

- pgvector absent (every current deployment): search behaves exactly as today.
- Provider timeout or error: lexical results are returned, no error surfaces.
- Extension present but table empty or stale hashes: fall back, never mix models or dimensions.
- Semantically close but electrically wrong neighbour (160 A for 250 A, RCD for RCBO): never returned when the spec is stated.
- Price or cost text reaching the embedding builder: excluded.

## Tasks

1. **Exposure record** in `docs/schneider/integration-notes.md`: commits, what the file held, no rewrite, purge condition.
2. **ESLint**: type-only fixes; verify with a transpiled-output comparison against `HEAD`, then tsc and tests.
3. **`lib/retrieval/`** (tests in `tests/regression/51-retrieval-core.test.ts`):
   - `EmbeddingProvider { model: string; dimensions: number; embed(texts: string[], signal?: AbortSignal): Promise<{ vectors: number[][]; tokens: number }> }`
   - `embeddingText(product): string`, `embeddingHash(text, model, dimensions): string`
   - `fuseRankings(lexicalIds, semanticIds, options): string[]` (reciprocal rank fusion; exact ids pinned first)
   - `semanticAugment(...)`: returns the lexical list unchanged when disabled, unavailable, slow or failing.
4. **Vector store SQL** (`scripts/retrieval/vector-schema.sql`, `lib/retrieval/vector-store.ts`): integration tests run with and without pgvector; `prisma migrate diff` stays empty.
5. **Benchmark** (`scripts/benchmark-hybrid-retrieval.ts`): structured vs semantic vs hybrid on a synthetic labelled set; storage and latency at catalogue row count with random vectors.
6. **Report** `docs/retrieval/pgvector-feasibility.md`: environment, Windows and Coolify steps, design, results, recommendation, ChadGPT reuse.
7. **Verification**: regression, both integration images, tsc, prisma, build, lint counts, clean index, no containers or scratch files left.
