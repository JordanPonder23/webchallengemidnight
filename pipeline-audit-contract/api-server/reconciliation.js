// api-server/reconciliation.js
//
// Task 29d (PRIVACY-ARCHITECTURE.md Section 7): the reconciliation job --
// periodically recomputes persistentCommit(value, salt) for every record's
// latest SETTLED content-store version and compares it against the real
// on-chain commitment for that record. Detection only, per Section 7's
// explicit instruction: on a confirmed mismatch, surface it loudly and stop
// -- recovery (restore from backup / ask the submitter to resupply / accept
// permanent degradation of that one record) is an explicit business
// decision, never picked automatically by this code.
//
// Section 7 suggested this "likely extends Task 19's existing cache-tagging/
// dependency machinery." On inspection (api-server/derived-cache.js,
// api-server/reverse-index.js) that machinery is write-TRIGGERED
// invalidation/cascade -- it runs in reaction to a write, and has nothing
// that runs on an independent schedule to "extend." A reconciliation sweep
// that must run periodically regardless of whether anything was just
// written is a different shape of job, so this is a small, standalone
// interval-based scheduler instead. Flagging this explicitly per this
// worktree's standing "say so, don't silently pick a side" rule -- see
// NOTES.md for the full writeup.
//
// Task 29f (PRIVACY-ARCHITECTURE.md Section 7's 2026-12-02 amendment):
// the CURRENT version of a recordId is still checked exactly as 29d shipped
// it -- taskCommitments/memberCommitments/projectInfoCommitment (Section 3's
// ledger shape) are plain Maps/a field that get OVERWRITTEN on every write,
// so the chain's live slot is only ever comparable to the CURRENT version.
// Every OTHER (non-current) SETTLED version is now ALSO checked, but
// against ITS OWN settlement transaction (fetched from the indexer by
// `settlementTxRef`, decoded into the ledger state as it stood immediately
// after that specific call) rather than the live slot, which may have been
// overwritten by any number of later writes since. See
// midnight-client.js's `getLedgerStateAtTx` for the confirmed indexer
// query shape and docs/midnight-context/03-api-changelog.md for the
// write-up. A row still at PENDING_SETTLEMENT (current or historical) has
// no on-chain commitment to compare against yet -- that is 29c's
// in-flight-write concern, not a mismatch this job reports. A SETTLED
// historical version whose settlement transaction can no longer be found
// on the indexer is reported as UNCHECKABLE, distinctly from both a pass
// and a mismatch -- never silently counted as either.

import * as contentStore from './content-store.js';
import { contentHash, ACCESS_LEVEL } from './signing.js';

const CONTRACT_INDEX = new URL('../contract/src/pipeline2-out/contract/index.js', import.meta.url);
const { pureCircuits } = await import(CONTRACT_INDEX);

// Injected by configureReconciliation() (server.js, at startup) -- kept as
// an injection point rather than a direct `import { midnightClient }`, the
// SAME reasoning commit-flush.js's own configureCommitFlush() documents:
// tests/reconciliation.mjs can then exercise this module's own detection
// logic (mismatch/no-mismatch, pending-skip, the "stop, don't auto-recover"
// contract) against a FAKE ledger snapshot -- no live stack, no DUST, no
// wallet, no proof generation.
//
// Task 29f: `getLedgerStateAtTx(settlementTxRef)` is the new second
// dependency -- resolves to a decoded Ledger snapshot (same shape
// getLedgerState() resolves to) as of ONE specific settled transaction, or
// `null` if the indexer has nothing for that reference anymore. Optional
// at the destructuring level (every pre-29f test case has only
// single-version records and never needs it) -- runReconciliationPass()
// itself enforces that it's present whenever a recordId actually HAS a
// non-current SETTLED version to check, failing loudly as a configuration
// error rather than silently treating every historical version as
// uncheckable.
let chain = null;
export function configureReconciliation({ getLedgerState, getLedgerStateAtTx }) {
    chain = { getLedgerState, getLedgerStateAtTx };
}

// Mirrors server.js's STATUS_LABEL / stringToBytes32 exactly -- same
// "small enough to duplicate rather than fight a module boundary" choice
// tests/regression.mjs's own local taskIdBytes()/STATUS_TO_ENUM already
// made for this exact pair of helpers.
const STATUS_TO_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };

function stringToBytes32(str) {
    const buf = Buffer.from(str, 'utf8');
    if (buf.length > 32) {
        throw new Error(`reconciliation: "${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
    }
    const result = new Uint8Array(32);
    result.set(buf);
    return result;
}

function hexToBytes(hex) {
    return new Uint8Array(Buffer.from(hex, 'hex'));
}

function bytesToHex(bytes) {
    return Buffer.from(bytes).toString('hex');
}

const PROJECT_INFO_RECORD_ID = 'project:info';

function recordKindOf(recordId) {
    if (recordId === PROJECT_INFO_RECORD_ID) return 'projectInfo';
    if (recordId.startsWith('members:')) return 'member';
    if (recordId.startsWith('task:')) return 'task';
    throw new Error(`reconciliation: unrecognized recordId namespace "${recordId}"`);
}

// Recomputes exactly what the chain's own commitment should be for this
// (recordId, value, salt) triple, via the SAME pure wrapper circuits 29b
// built for this (contract/src/pipeline2.compact's "PURE WRAPPERS FOR
// OFF-CHAIN COMMITMENT RECOMPUTATION" section) -- never a second,
// independently-derived hash implementation that could silently drift from
// what the chain actually computed.
function recomputeCommitment(recordId, value, saltHex) {
    const kind = recordKindOf(recordId);
    const randBytes = hexToBytes(saltHex);
    if (kind === 'task') {
        const measurementsHash = contentHash(value.measurements ?? '');
        const commitment = pureCircuits.submitTaskCommitmentPure(
            stringToBytes32(value.taskId),
            stringToBytes32(value.segmentId),
            hexToBytes(value.contractorId),
            BigInt(value.timestamp),
            STATUS_TO_ENUM[value.status],
            stringToBytes32(value.reportHash),
            measurementsHash,
            randBytes,
        );
        return bytesToHex(commitment);
    }
    if (kind === 'member') {
        const commitment = pureCircuits.memberAccessCommitmentPure(ACCESS_LEVEL[value.level], randBytes);
        return bytesToHex(commitment);
    }
    const nameHash = contentHash(value.name ?? '');
    const descriptionHash = contentHash(value.description ?? '');
    const scopeHash = contentHash(value.scope ?? '');
    const commitment = pureCircuits.projectInfoCommitmentPure(nameHash, descriptionHash, scopeHash, randBytes);
    return bytesToHex(commitment);
}

// The real on-chain commitment for this recordId, read from ONE already-
// fetched ledger snapshot -- a single free GraphQL read (Task 21's
// confirmed-zero-DUST export-ledger path) serves every record in a pass,
// instead of one redundant read per record.
function onChainCommitment(recordId, ledgerState) {
    const kind = recordKindOf(recordId);
    if (kind === 'task') {
        const key = stringToBytes32(recordId.slice('task:'.length));
        if (!ledgerState.taskCommitments.member(key)) return null;
        return bytesToHex(ledgerState.taskCommitments.lookup(key));
    }
    if (kind === 'member') {
        const key = hexToBytes(recordId.slice('members:'.length));
        if (!ledgerState.memberCommitments.member(key)) return null;
        return bytesToHex(ledgerState.memberCommitments.lookup(key));
    }
    return bytesToHex(ledgerState.projectInfoCommitment);
}

let lastResult = null;
const history = [];
const HISTORY_LIMIT = 50;

// One reconciliation pass over every recordId the content store has ever
// seen. Exported (not just reachable via the scheduler below) so the
// regression suite can trigger a deterministic pass on demand instead of
// waiting on a timer -- see GET/POST /api/debug/reconciliation in
// server.js.
//
// Task 29f: walks contentStore.getHistory(recordId) now, not just
// getCurrent(). The CURRENT version (the last entry in that
// ascending-by-version array) keeps 29d's exact live-ledger-slot
// comparison. Every OTHER SETTLED version is checked against ITS OWN
// settlementTxRef via chain.getLedgerStateAtTx() -- a separate
// indexer round-trip per historical version (unlike the single
// already-fetched `ledgerState` snapshot the current-version path reuses
// for every record), because each one is, by definition, a different
// point in chain history. Not batched/parallelized here -- this PoC's
// write volume doesn't warrant it yet; flagged in NOTES.md as a scaling
// concern for a real deployment with deep version histories.
export async function runReconciliationPass() {
    if (!chain) {
        throw new Error('reconciliation: configureReconciliation() must be called before runReconciliationPass()');
    }
    const startedAtMs = Date.now();
    const recordIds = contentStore.listRecordIds();
    const ledgerState = recordIds.length > 0 ? await chain.getLedgerState() : null;

    // A missing injection point is a CONFIGURATION error (server.js never
    // wired one up), categorically different from a legitimate per-
    // transaction lookup failure (indexer hiccup, or a genuinely stale
    // settlementTxRef) -- the latter is this task's own "uncheckable, and
    // why" case, handled per-version below. Checked upfront, before any
    // try/catch could fold a missing dependency into "uncheckable" by
    // mistake.
    if (typeof chain.getLedgerStateAtTx !== 'function' && recordIds.some((id) => contentStore.getHistory(id).length > 1)) {
        throw new Error(
            'reconciliation: a historical (non-current) SETTLED version needs chain.getLedgerStateAtTx(), ' +
            'but configureReconciliation() was never given one -- Task 29f requires it whenever any ' +
            'recordId has more than one SETTLED version.'
        );
    }

    // A batched flush (Task 20) can settle multiple content-store
    // versions -- for the same or different recordIds -- in ONE
    // transaction, so this memoizes getLedgerStateAtTx per settlementTxRef
    // within a single pass: a shared batch tx is fetched/decoded once, not
    // once per version it happens to cover.
    const ledgerStateAtTxCache = new Map();
    async function ledgerStateAtTx(settlementTxRef) {
        if (ledgerStateAtTxCache.has(settlementTxRef)) return ledgerStateAtTxCache.get(settlementTxRef);
        const result = await chain.getLedgerStateAtTx(settlementTxRef);
        ledgerStateAtTxCache.set(settlementTxRef, result);
        return result;
    }

    let checked = 0;
    let checkedHistorical = 0;
    let skippedPending = 0;
    let skippedUncheckable = 0;
    const mismatches = [];
    const uncheckable = [];

    function reportMismatch({ recordId, version, isCurrent, onChain, recomputed }) {
        mismatches.push({
            recordId,
            version,
            isCurrent,
            onChainCommitment: onChain,
            recomputedCommitment: recomputed,
            detectedAt: new Date().toISOString(),
        });
        // Section 7: surface and STOP -- no auto-recovery action of any
        // kind for this record/version. Loud and grep-able, and also kept
        // in `lastResult`/`history` below so a caller doesn't have to have
        // been tailing stdout at the exact moment this ran. Names the
        // EXACT version that diverges -- Task 29f's whole point, not an
        // incidental detail -- and whether it's the current version (29d's
        // original path) or a historical one (new).
        console.error(
            `🚨 RECONCILIATION MISMATCH: recordId=${recordId} version=${version} (${isCurrent ? 'current' : 'historical'}) ` +
            `on-chain=${onChain} recomputed=${recomputed} -- the content store's value+salt for this ` +
            `record/version no longer matches what was committed on-chain. This is a confirmed integrity ` +
            `failure; recovery is a business decision (Section 7), not automated here.`
        );
    }

    for (const recordId of recordIds) {
        const versions = contentStore.getHistory(recordId);
        if (versions.length === 0) continue;
        const currentVersionNumber = versions[versions.length - 1].version;

        for (const versionRow of versions) {
            const isCurrent = versionRow.version === currentVersionNumber;

            if (versionRow.settlementState !== 'SETTLED') {
                skippedPending++;
                continue;
            }

            const recomputed = recomputeCommitment(recordId, versionRow.value, versionRow.salt);

            if (isCurrent) {
                // 29d's original path, unchanged: compare against the
                // chain's CURRENT (live) commitment slot for this recordId.
                const expected = onChainCommitment(recordId, ledgerState);
                checked++;
                if (expected !== recomputed) {
                    reportMismatch({ recordId, version: versionRow.version, isCurrent: true, onChain: expected, recomputed });
                }
                continue;
            }

            // Non-current, SETTLED: the live slot may have been
            // overwritten by any number of later writes since this
            // version settled, so it is NOT a valid comparison target
            // (Section 7's 2026-12-02 amendment) -- check against this
            // version's OWN settlement transaction instead.
            function reportUncheckable(reason) {
                skippedUncheckable++;
                uncheckable.push({ recordId, version: versionRow.version, reason });
                console.error(
                    `⚠️  RECONCILIATION UNCHECKABLE: recordId=${recordId} version=${versionRow.version} -- ${reason}`
                );
            }

            if (!versionRow.settlementTxRef) {
                // Should be unreachable -- every row that reaches SETTLED
                // gets a real settlementTxRef in the same write that sets
                // settlementState (content-store.js's markSettled takes
                // both together) -- but fail loud and uncheckable rather
                // than silently skip or silently pass if it ever happens.
                reportUncheckable('SETTLED but has no settlementTxRef -- cannot verify this version at all.');
                continue;
            }

            let historicalLedgerState;
            try {
                historicalLedgerState = await ledgerStateAtTx(versionRow.settlementTxRef);
            } catch (err) {
                reportUncheckable(
                    `failed to fetch its settlement transaction (tx ref ${versionRow.settlementTxRef}) from ` +
                    `the indexer: ${err.message}`
                );
                continue;
            }
            if (!historicalLedgerState) {
                reportUncheckable(
                    `the indexer has no contract action for its settlement transaction (tx ref ` +
                    `${versionRow.settlementTxRef}) anymore. Cannot confirm or rule out tampering for this version.`
                );
                continue;
            }

            const expected = onChainCommitment(recordId, historicalLedgerState);
            checkedHistorical++;
            if (expected !== recomputed) {
                reportMismatch({ recordId, version: versionRow.version, isCurrent: false, onChain: expected, recomputed });
            }
        }
    }

    const result = {
        startedAt: new Date(startedAtMs).toISOString(),
        finishedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAtMs,
        totalRecords: recordIds.length,
        checked,
        checkedHistorical,
        skippedPending,
        skippedUncheckable,
        uncheckable,
        mismatches,
    };
    lastResult = result;
    history.push(result);
    if (history.length > HISTORY_LIMIT) history.shift();

    console.log(
        `🔁 Reconciliation pass: ${checked} current + ${checkedHistorical} historical checked, ` +
        `${mismatches.length} mismatch(es), ${skippedPending} pending-settlement skipped, ` +
        `${skippedUncheckable} uncheckable, ${result.durationMs}ms`
    );
    return result;
}

let timer = null;

// Section 7: "has to actually run on a schedule... a commitment nobody
// ever checks is cryptographically sound and operationally meaningless."
// setInterval, not a one-shot -- server.js's start() calls this once at
// startup, right alongside commit-flush's own wiring. A single bad pass
// (e.g. a transient indexer hiccup) is logged and does NOT stop future
// ticks -- a reconciliation job that can permanently wedge itself on one
// bad read would defeat its own purpose.
export function startReconciliationScheduler(intervalMs = Number(process.env.RECONCILIATION_INTERVAL_MS) || 60_000) {
    if (timer) return timer;
    const tick = () => {
        runReconciliationPass().catch((err) => {
            console.error('Reconciliation pass crashed (will retry next tick):', err.message);
        });
    };
    tick();
    timer = setInterval(tick, intervalMs);
    return timer;
}

export function stopReconciliationScheduler() {
    if (timer) clearInterval(timer);
    timer = null;
}

export function getLastResult() {
    return lastResult;
}

export function getHistory() {
    return history;
}

// Test-only: lets a unit suite recompute a commitment / read the kind
// classifier directly without going through a full pass (mirrors the
// _resetSingletonForTests convention content-store.js/commit-queue.js
// already use for their own test-only escape hatches).
export const _internals = { recomputeCommitment, onChainCommitment, recordKindOf };
