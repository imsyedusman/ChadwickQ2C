# Unified Schneider "Sync now"

## Intent

One manually started, server-side job that refreshes the Schneider catalogue, discovers new and removed products, and surfaces only real exceptions. Nothing is scheduled.

## Approaches

| Approach | Trade-off | |
|---|---|---|
| Persisted job with an in-process worker, reusing preview, apply and pricing code | Survives navigation. A server restart needs a manual Resume. | Chosen |
| Separate worker process or queue service | Survives restarts unaided. New deployment unit and dependency. | Rejected |
| Browser-driven batches | Stops when the tab closes. | Rejected |

## Shape

- Phase 1 asks Schneider what exists (full) or what changed (incremental) and writes a work list. Phase 2 processes it with a keyset cursor. Each phase commits before the next starts.
- Discovery and removal only raise review items.
- One client, pacer and daily allowance for every caller.
- Review items are reconciled from catalogue state, so other workflows need not know about the queue.

Behaviour, gates, limits and what Schneider has not confirmed are in `docs/schneider/integration-notes.md`.

## Not in scope

Scheduling, OpenUI, pgvector, creating catalogue products from discovery.
