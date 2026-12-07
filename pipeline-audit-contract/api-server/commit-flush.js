// api-server/commit-flush.js
//
// Task 29c (PRIVACY-ARCHITECTURE.md Section 6): the orchestration layer
// that actually turns api-server/commit-queue.js's durable table into
// "writes get committed to chain, eventually, in batches." This is the
// ONLY module that: (1) applies the DUST-aware decision rule
// (api-server/dust-policy.js) using the real wallet balance as ground
// truth, (2) calls midnightClient.callCircuitsBatched() inside a debounce
// window so a genuine burst of concurrent writes coalesces into one
// transaction, (3) isolates a deterministically-failing item (bad
// signature, wrong role) from the rest of its batch by shrinking and
// retrying rather than letting one bad item sink everyone else's writes,
// and (4) handles the dust_grace_period hard-fail mode (a stale `ctime`)
// SEPARATELY from an ordinary insufficient-balance retry, per Section 6's
// explicit instruction not to treat the two the same way.
//
// server.js's three content-committing write handlers
// (submitTask/setMemberAccess/setProjectInfo) call `enqueueAndAwaitSettlement`
// instead of `midnightClient.callCircuit` directly -- everything else
// (bootstrapAdmin, onboardUser, addContractor, discloseTaskDetails, etc.)
// is OUT OF SCOPE for this task and keeps calling `midnightClient.
// callCircuit` unchanged: those circuits don't produce a content-store
// commitment (29a/29b's own scope), so there is nothing for THIS queue
// --named for "pending COMMITMENTS" in Section 6's own text -- to own for
// them. See NOTES.md "Task 29c" for this scoping decision spelled out.
//
// Async model, chosen deliberately to keep the existing regression suite's
// synchronous assumptions valid (every existing write test does
// `POST ... ; GET ...` back-to-back and expects the GET to already see the
// write) while still genuinely routing every write through the durable
// queue + batched flush: `enqueueAndAwaitSettlement` inserts a durable
// row, schedules a short debounced flush, and returns a Promise that
// resolves once THIS row settles. A flush that's currently mid-flight
// (real proof generation + chain submission, ~20-30s observed) does not
// block a concurrent enqueue from joining the batch -- it just means the
// new row waits for the NEXT flush pass, which runs immediately (no
// debounce) once the in-flight one finishes. Fired concurrently (e.g. via
// Promise.all with no await between POSTs), a burst of N enqueues lands in
// the table before the debounce timer fires and is read out as ONE
// getPendingBatch() call -- that's the whole mechanism "N writes settle as
// fewer transactions than N" is built on.
//
// What this explicitly does NOT do (Section 6 point 5: "tune by testing,
// not armchair estimation" -- not over-designed up front): no persistent
// cross-process flush scheduling (this is a per-server-process, in-memory
// debounce/mutex, same scoping content-store.js's own "per-process store"
// caveat already documents for its own singleton), and a genuine
// balance-insufficient RETRY leaves the caller's HTTP request pending
// until a LATER flush succeeds -- acceptable on this abundantly-DUST-funded
// devnet (see NOTES.md's real measured numbers), flagged as a real gap for
// any deployment where DUST scarcity is expected regularly.

import * as commitQueue from './commit-queue.js';
import { decideDustAction } from './dust-policy.js';

const BURST_DEBOUNCE_MS = Number(process.env.COMMIT_FLUSH_DEBOUNCE_MS || 150);
const MAX_BATCH_SIZE = Number(process.env.COMMIT_FLUSH_MAX_BATCH || 50);

// Confirmed 2026-11-29 (NOTES.md "Task 29c", live-measured in THIS
// environment): a batched flush is still exactly ONE on-chain
// transaction regardless of how many circuit calls it carries (Task 20),
// so the required fee to check the DUST decision rule against is the
// flat per-TRANSACTION cost, not N times a per-circuit-call cost.
// Overridable via env for anyone re-measuring on a different network --
// see cost-model.md's own `additionalFeeOverhead` finding for why this
// number is expected to land close to 0.3 DUST on any client using this
// codebase's hardcoded fee-overhead constant, and why it may differ
// elsewhere.
const ESTIMATED_FLUSH_FEE_SPECKS = BigInt(process.env.COMMIT_FLUSH_ESTIMATED_FEE_SPECKS || '300000000000000');

// Injected by configureCommitFlush() (server.js, at startup) -- kept as an
// injection point rather than a direct `import midnightClient` so
// tests/commit-queue.mjs can exercise this module's orchestration logic
// (decision rule wiring, shrink-on-failure, grace-period detection) with a
// FAKE chain backend, no live stack, no DUST, no wallet.
let chain = null;
export function configureCommitFlush({ callCircuitsBatched, getBalances, getDustCapAndRate }) {
    chain = { callCircuitsBatched, getBalances, getDustCapAndRate };
}

// queueRowId -> {resolve, reject} for this process's own in-flight HTTP
// requests. A row flushed by some OTHER mechanism (e.g. a future
// cross-process flush worker, or this same row surviving a server
// restart) with no resolver waiting is a no-op here by design -- nothing
// in this map is the source of truth, api-server/commit-queue.js's table
// is.
const pendingResolvers = new Map();

let flushing = false;
let flushAgainRequested = false;
let debounceTimer = null;
let retryTimer = null;

function scheduleFlush(delayMs) {
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
        debounceTimer = null;
        flushOnce().catch((err) => console.error('commit-flush: flushOnce crashed:', err));
    }, delayMs);
}

// The dust_grace_period hard-fail: ledger-v8's own panic message (verified
// against the installed WASM binary's embedded strings, `ledger/src/
// dust.rs:779`): "dust is outside of its validity window (declared time: ...)".
// Deliberately NOT the same detection path as insufficient funds below --
// Section 6 is explicit these are two distinct failure modes needing
// different handling.
function isGracePeriodError(error) {
    return /outside of its validity window/i.test(error?.message || '');
}

// wallet-sdk-dust-wallet's typed InsufficientFundsError (`WalletError.d.ts`:
// `_tag: "Wallet.InsufficientFunds"`) -- a DEFENSIVE check for the rare
// case a real flush attempt hits insufficient DUST despite this module's
// own pre-flight decision-rule check (e.g. a balance that dropped between
// the check and the actual submit). The pre-flight check below is the
// primary mechanism; this is a backstop, not the main path.
function isInsufficientFundsError(error) {
    return error?._tag === 'Wallet.InsufficientFunds';
}

function resolveRow(id, value) {
    const resolver = pendingResolvers.get(id);
    if (resolver) {
        pendingResolvers.delete(id);
        resolver.resolve(value);
    }
}

function rejectRow(id, error) {
    const resolver = pendingResolvers.get(id);
    if (resolver) {
        pendingResolvers.delete(id);
        resolver.reject(error);
    }
}

// The shrink-on-failure loop: attempts `batch` as ONE withContractScopedTransaction.
// If it fails at a known index (a deterministic assert failure -- forged
// signature, wrong role -- see midnight-client.js's callCircuitsBatched
// doc comment on why every item before the failure is ALSO discarded,
// not just the bad one), isolates and permanently fails that one item,
// then retries the rest as a new, smaller batch. A dust_grace_period
// failure instead just refreshes the culprit's ctime and retries the
// SAME batch (its ctime will be fresh again on the next build attempt by
// construction -- every attempt here builds and proves a brand-new
// transaction, never reuses a previously-built one, so "refresh and
// resubmit" falls out of the normal retry path with no special-cased
// transaction object to mutate).
async function attemptBatch(batch) {
    if (batch.length === 0) return;

    const items = batch.map((row) => ({ circuitName: row.circuitName, args: row.args }));
    const outcome = await chain.callCircuitsBatched(items);

    if (outcome.success) {
        const txRef = outcome.finalized.public?.txId ?? outcome.finalized.public?.txHash ?? null;
        for (let i = 0; i < batch.length; i++) {
            const row = batch[i];
            commitQueue.markSettled(row.id, txRef);
            resolveRow(row.id, { result: outcome.perItemResults[i], settlementTxRef: txRef, row });
        }
        return;
    }

    const badRow = batch[outcome.failedIndex];
    if (isGracePeriodError(outcome.error)) {
        commitQueue.refreshCtime(badRow.id);
        await attemptBatch(batch); // same set, fresh ctime on the next build attempt
        return;
    }

    if (isInsufficientFundsError(outcome.error)) {
        // Defensive backstop (see isInsufficientFundsError's own comment)
        // -- re-run the real decision rule with a freshly-read balance
        // rather than assuming a fixed delay.
        const decision = await decideForFlush();
        if (decision.action === 'PERMANENT_FAIL') {
            for (const row of batch) {
                commitQueue.markFailedPermanent(row.id, decision.reason);
                rejectRow(row.id, new Error(`DUST permanent failure: ${decision.reason}`));
            }
        } else {
            const delaySeconds = decision.action === 'RETRY' ? decision.retryDelaySeconds : 30;
            const nextRetryAt = Date.now() + delaySeconds * 1000;
            for (const row of batch) {
                commitQueue.scheduleRetry(row.id, nextRetryAt, decision.reason || outcome.error.message);
            }
            scheduleRetryWake(delaySeconds * 1000);
        }
        return;
    }

    // A genuine deterministic failure -- isolate it (its own error message
    // is preserved verbatim so server.js's mapCircuitError keeps mapping
    // it to the exact same HTTP status an un-queued direct call would
    // have produced), then retry the rest of the batch without it.
    commitQueue.markFailedPermanent(badRow.id, outcome.error.message);
    rejectRow(badRow.id, outcome.error);
    const remaining = batch.filter((_, i) => i !== outcome.failedIndex);
    await attemptBatch(remaining);
}

async function decideForFlush() {
    const [balancesRaw, capAndRate] = await Promise.all([chain.getBalances(), chain.getDustCapAndRate()]);
    return decideDustAction({
        requiredFee: ESTIMATED_FLUSH_FEE_SPECKS,
        currentBalance: BigInt(balancesRaw.dust),
        cap: capAndRate.cap,
        ratePerSecond: capAndRate.ratePerSecond,
    });
}

function scheduleRetryWake(delayMs) {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
        retryTimer = null;
        scheduleFlush(0);
    }, delayMs);
}

async function flushOnce() {
    if (flushing) {
        flushAgainRequested = true;
        return;
    }
    flushing = true;
    flushAgainRequested = false;
    try {
        const batch = commitQueue.getPendingBatch(MAX_BATCH_SIZE);
        if (batch.length === 0) return;

        const decision = await decideForFlush();
        if (decision.action === 'PERMANENT_FAIL') {
            for (const row of batch) {
                commitQueue.markFailedPermanent(row.id, decision.reason);
                rejectRow(row.id, new Error(`DUST permanent failure: ${decision.reason}`));
            }
            return;
        }
        if (decision.action === 'RETRY') {
            const nextRetryAt = Date.now() + decision.retryDelaySeconds * 1000;
            for (const row of batch) {
                commitQueue.scheduleRetry(row.id, nextRetryAt, decision.reason);
            }
            scheduleRetryWake(decision.retryDelaySeconds * 1000);
            return;
        }

        await attemptBatch(batch);
    } finally {
        flushing = false;
        if (flushAgainRequested || commitQueue.getPendingBatch(1).length > 0) {
            scheduleFlush(0);
        }
    }
}

// server.js's three content-committing write handlers call this INSTEAD of
// midnightClient.callCircuit(circuitName, ...args). Returns
// { result, settlementTxRef } once this specific row settles (same
// `{private, public}`-shaped `result` a direct callCircuit() call would
// have returned -- @midnight-ntwrk/midnight-js-contracts' CallResult type
// is structurally identical whether or not the call went through a
// txCtx-scoped batch, confirmed from tx-interfaces.d.ts/call.d.ts), or
// rejects with the SAME error message a direct call would have thrown
// (mapCircuitError keeps working unmodified) for a deterministic failure,
// or a `DUST permanent failure: ...`-prefixed error for Section 6's
// PERMANENT_FAIL case.
export function enqueueAndAwaitSettlement({ recordId, circuitName, args, writerIdentity }) {
    if (!chain) {
        throw new Error('commit-flush: configureCommitFlush() must be called before enqueueAndAwaitSettlement()');
    }
    const row = commitQueue.enqueue(recordId, circuitName, args, writerIdentity);
    const promise = new Promise((resolve, reject) => {
        pendingResolvers.set(row.id, { resolve, reject });
    });
    scheduleFlush(BURST_DEBOUNCE_MS);
    return promise;
}

// Debug/test surface -- api-server/server.js exposes this via
// GET /api/debug/commit-queue.
export function getQueueStats() {
    return commitQueue.getStats();
}

// Test-only: lets tests/commit-queue.mjs drive flushOnce() directly and
// deterministically, rather than racing the real debounce timer.
export async function _flushNowForTests() {
    if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
    }
    await flushOnce();
}

export function _resetForTests() {
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    flushing = false;
    flushAgainRequested = false;
    pendingResolvers.clear();
    chain = null;
}
