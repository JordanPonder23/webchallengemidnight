// api-server/read-model.js
//
// Task 6: read-model cache -- stop paying a full transaction for every read.
//
// Why this exists: GET /api/tasks/:taskId has no cheap on-chain read path.
// contract/src/pipeline2-out/contract/index.js's generated ledger() decoder
// unconditionally `return {}` (a compactc 0.31.0 codegen defect -- see
// BACKLOG.md's "known trap" and NOTES.md), so midnightClient.getPublicState()
// is dead code and the only way server.js's GET handler has ever been able
// to answer a read is calling the getTaskStatus circuit -- a full signed
// transaction (~20-30s, real proof generation) for what is conceptually a
// free lookup.
//
// This module is the v0 workaround, NOT the root-cause fix: a plain
// in-memory Map, written to synchronously the instant this server's own
// process completes a successful submitTask. The server already has every
// PublicTaskRecord field right there in the request it just handled (plus
// the derived contractorId) -- no new chain call needed to know it.
//
// Task 9 adds a SHARED cache layer (api-server/shared-cache.js) in front of
// this one: server.js's GET handler checks shared-cache.js first (a hit
// there serves ANY process, not just this one), and only falls through to
// this module -- then the paid circuit call -- on a shared-cache miss. This
// module's own in-memory-Map/per-process/submitTask-only scope and caveats
// below are UNCHANGED by that; it's still exactly what Task 6 built, just no
// longer the only thing standing between a read and a paid transaction.
//
// Caveats (do not oversell this):
//   - In-memory only. Lost on every restart. A cold-started server with no
//     write history has an empty cache and must fall back to the paid path
//     for every taskId until it personally sees that task's submitTask.
//   - NOT shared across processes. The admin/vendor/auditor servers in
//     tests/three-party.mjs (and any real multi-server deployment) each run
//     this module as a separate singleton -- a task submitted via the
//     vendor's server is invisible to the admin's or auditor's cache. A real
//     fix needs either persistence (disk/Redis) shared across processes, or
//     the ledger() decoder fix (see BACKLOG.md Task 10 note on why that's a
//     separate, carefully-isolated initiative).
//   - Deliberately does NOT cache anything from discloseTaskDetails. That
//     circuit returns PrivateTaskDetails (reportHash/measurements), which is
//     gated behind an AUDITOR-only signature check for a reason -- caching
//     it here would mean the public, unauthenticated GET /api/tasks/:taskId
//     could start serving audited-only private data straight out of this
//     cache the moment any auditor disclosed it once. The task's public
//     shape (taskId/segmentId/contractorId/timestamp/status) is never
//     learned from a disclose call anyway, so there's nothing safe to add
//     to this cache from that path -- see server.js's disclose handler for
//     the same note at the call site.

const store = new Map(); // taskId (string) -> PublicTaskRecord-shaped response object

// `record` is already in the exact shape GET /api/tasks/:taskId returns to
// callers (taskId, segmentId, contractorId, timestamp, status as strings) --
// no decoding needed on a cache hit.
export function recordSubmit(taskId, record) {
    store.set(taskId, record);
}

export function get(taskId) {
    return store.get(taskId);
}

export function has(taskId) {
    return store.has(taskId);
}

// Test-only helpers (tests/read-model.mjs exercises the module directly for
// the cache-miss case, without spending a live DUST-costing transaction).
export function _clear() {
    store.clear();
}

export function _size() {
    return store.size;
}
