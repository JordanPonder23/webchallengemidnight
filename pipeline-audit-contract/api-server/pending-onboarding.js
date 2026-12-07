// api-server/pending-onboarding.js
//
// Task 12 (HR role, two-step pending onboarding): a convenience index of
// outstanding `pendingOnboarding` chain entries, so the admin GUI's
// "Pending approvals" list has something to read -- the same root-cause gap
// Task 6's read-model.js exists for (BACKLOG.md's standing "known trap":
// the compiled ledger() decoder unconditionally `return {}`, so there is no
// cheap/bulk on-chain read path for ANY map in this contract, this one
// included). The chain's own `pendingOnboarding` map (contract/src/
// pipeline2.compact) is the actual source of truth -- approvePendingOnboard
// re-reads it on-chain itself and does not trust this index at all. This
// module only makes "what's currently pending" visible to a human without
// a per-entry paid lookup, exactly like read-model.js does for tasks.
//
// Same caveats as read-model.js, not re-litigated per entry below:
//   - In-memory only, per-process, lost on restart.
//   - NOT shared across processes (unlike Task 9's shared-cache.js, which
//     only ever fronted the task read path -- extending it to this would be
//     a bigger lift than this task's scope; flagged in NOTES.md as a
//     follow-on, not silently done).
//   - A keyId's entry here can go stale relative to the chain in exactly one
//     direction: an admin could approve/reject off-system (another server
//     process's propose/approve calls) and this process would never know.
//     The *consequence* of staleness is bounded, though -- the real
//     approvePendingOnboard circuit re-checks `pendingOnboarding.member()`
//     on-chain before writing anything, so a stale "still pending" entry
//     shown here just means an approve attempt would 404 ("No pending
//     onboarding request for this keyId"), not that anything wrong gets
//     approved.

const store = new Map(); // targetKeyId (hex string) -> pending-entry object

export function recordPropose(targetKeyId, entry) {
    store.set(targetKeyId, entry);
}

export function removePending(targetKeyId) {
    store.delete(targetKeyId);
}

export function listPending() {
    return Array.from(store.entries()).map(([targetKeyId, entry]) => ({ targetKeyId, ...entry }));
}

export function _clear() {
    store.clear();
}

export function _size() {
    return store.size;
}
