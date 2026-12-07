// tests/reconciliation.mjs
//
// Task 29d: pure module-level unit suite against api-server/reconciliation.js
// -- no live stack, no server process, no DUST, no wallet, no proof
// generation. Same category as tests/commit-queue.mjs (Task 29c): the real
// pure wrapper circuits (submitTaskCommitmentPure/memberAccessCommitmentPure/
// projectInfoCommitmentPure) run for real here (they're pure, local,
// zero-cost), but the "on-chain" ledger reconciliation reads against is a
// FAKE object shaped like the real decoded Ledger (configureReconciliation's
// whole reason for being dependency-injected -- see that module's own header
// comment), not a live devnet.
//
// reconciliation.js reads content-store.js via its module-level SINGLETON
// (the same functions server.js's route handlers use), not a directly-held
// store instance -- so, same as content-store.js's own header comment
// describes for its singleton/factory split, isolating one test case from
// the next here means pointing CONTENT_STORE_DB_PATH at ':memory:' and
// calling _resetSingletonForTests() between cases, not constructing a
// separate createContentStore() instance that reconciliation.js would never
// actually see.
process.env.CONTENT_STORE_DB_PATH = ':memory:';

import * as contentStore from '../api-server/content-store.js';
import * as reconciliation from '../api-server/reconciliation.js';

function makeChecker() {
    let passCount = 0, failCount = 0;
    const failures = [];
    function check(label, cond, extra = '') {
        if (cond) { passCount++; console.log(`  PASS  ${label}`); }
        else { failCount++; failures.push(label); console.log(`  FAIL  ${label}  ${extra}`); }
    }
    return { check, get passCount() { return passCount; }, get failCount() { return failCount; }, get failures() { return failures; } };
}

function bytesToHex(bytes) {
    return Buffer.from(bytes).toString('hex');
}

function stringToBytes32(str) {
    const buf = Buffer.from(str, 'utf8');
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

// A fake decoded Ledger, shaped exactly like the real one's three exported
// fields reconciliation.js reads (taskCommitments/memberCommitments are
// Maps with .member(key)/.lookup(key); projectInfoCommitment is a plain
// Bytes<32>) -- built from plain JS objects keyed by hex (Uint8Array keys
// don't have reference equality, so a real Map can't be keyed on them
// directly; this mirrors how the real ledger ADT's own key-equality works
// without needing the real ledger-v8 WASM bindings in a module-level unit
// test).
function fakeLedger({ taskCommitments = {}, memberCommitments = {}, projectInfoCommitment } = {}) {
    function mapOf(obj) {
        return {
            member: (key) => bytesToHex(key) in obj,
            lookup: (key) => obj[bytesToHex(key)],
        };
    }
    return {
        taskCommitments: mapOf(taskCommitments),
        memberCommitments: mapOf(memberCommitments),
        projectInfoCommitment: projectInfoCommitment ?? new Uint8Array(32),
    };
}

function taskValue(overrides = {}) {
    return {
        taskId: 'task-1', segmentId: 'seg-1', contractorId: 'ab'.repeat(32),
        timestamp: '1700000000', status: 'PENDING', reportHash: 'report-hash-1', measurements: 'all nominal',
        ...overrides,
    };
}

export async function runReconciliationSuite() {
    const checker = makeChecker();
    const { check } = checker;
    const { recomputeCommitment, recordKindOf } = reconciliation._internals;

    console.log('== reconciliation unit: recordKindOf classifies the three recordId namespaces ==');
    {
        check('project:info -> projectInfo', recordKindOf('project:info') === 'projectInfo');
        check('members:<hex> -> member', recordKindOf('members:' + 'cd'.repeat(32)) === 'member');
        check('task:<id> -> task', recordKindOf('task:abc') === 'task');
        let threw = false;
        try { recordKindOf('nonsense:xyz'); } catch { threw = true; }
        check('unrecognized namespace throws rather than silently misclassifying', threw);
    }
    console.log();

    console.log('== reconciliation unit: an untampered SETTLED task record passes clean ==');
    {
        contentStore._resetSingletonForTests();
        const value = taskValue({ taskId: 'task-alpha' });
        const recordId = `task:${value.taskId}`; // server.js's taskContentRecordId() convention
        const v1 = contentStore.appendVersion(recordId, value, 'contractor-1');
        contentStore.markSettled(recordId, v1.version, '0xtxref');

        const correctCommitment = recomputeCommitment(recordId, value, v1.salt);
        const taskKeyHex = bytesToHex(stringToBytes32(value.taskId));
        const ledger = fakeLedger({ taskCommitments: { [taskKeyHex]: Buffer.from(correctCommitment, 'hex') } });

        reconciliation.configureReconciliation({ getLedgerState: async () => ledger });
        const result = await reconciliation.runReconciliationPass();
        check('exactly one record checked', result.checked === 1, JSON.stringify(result));
        check('zero mismatches', result.mismatches.length === 0, JSON.stringify(result.mismatches));
        check('zero pending-settlement skips', result.skippedPending === 0, String(result.skippedPending));
    }
    console.log();

    console.log('== reconciliation unit: a content-store value tampered AFTER settlement is detected as a mismatch ==');
    {
        contentStore._resetSingletonForTests();
        const originalValue = taskValue({ taskId: 'task-beta' });
        const recordId = `task:${originalValue.taskId}`; // server.js's taskContentRecordId() convention
        const v1 = contentStore.appendVersion(recordId, originalValue, 'contractor-1');
        contentStore.markSettled(recordId, v1.version, '0xtxref');

        // The chain's commitment reflects the ORIGINAL value -- this is
        // what a real on-chain commitment would be, frozen at write time.
        const correctCommitment = recomputeCommitment(recordId, originalValue, v1.salt);
        const taskKeyHex = bytesToHex(stringToBytes32(originalValue.taskId));
        const ledger = fakeLedger({ taskCommitments: { [taskKeyHex]: Buffer.from(correctCommitment, 'hex') } });

        // Simulate store-side tampering/corruption: overwrite the already-
        // settled row's value in place -- something NONE of this
        // codebase's own append-only API can do (appendVersion always
        // inserts a new row). tamperLatestForTests exists purely for this:
        // the exact failure mode Section 7 exists to catch.
        contentStore.tamperLatestForTests(recordId, { ...originalValue, status: 'COMPLETED' });

        reconciliation.configureReconciliation({ getLedgerState: async () => ledger });
        const result = await reconciliation.runReconciliationPass();
        check('exactly one record checked', result.checked === 1, JSON.stringify(result));
        check('exactly one mismatch detected', result.mismatches.length === 1, JSON.stringify(result.mismatches));
        check('the mismatch names the tampered recordId', result.mismatches[0]?.recordId === recordId, JSON.stringify(result.mismatches));
        check('the mismatch records BOTH the on-chain and recomputed commitments (for a human to compare)',
            typeof result.mismatches[0]?.onChainCommitment === 'string' && typeof result.mismatches[0]?.recomputedCommitment === 'string' &&
            result.mismatches[0].onChainCommitment !== result.mismatches[0].recomputedCommitment,
            JSON.stringify(result.mismatches[0]));

        // Section 7: detection only -- a mismatch must never be "fixed" by
        // this job. Confirm the store's tampered row is untouched and no
        // second pass silently clears/forgets the mismatch.
        const stillTampered = contentStore.getCurrent(recordId);
        check('reconciliation never mutates the content store itself (detection only, no auto-recovery)',
            stillTampered.value.status === 'COMPLETED', JSON.stringify(stillTampered.value));
        const secondPass = await reconciliation.runReconciliationPass();
        check('an unresolved mismatch is detected again on the NEXT pass, not silently dropped',
            secondPass.mismatches.length === 1, JSON.stringify(secondPass.mismatches));
    }
    console.log();

    console.log('== reconciliation unit: a PENDING_SETTLEMENT record is skipped, not falsely flagged as a mismatch ==');
    {
        contentStore._resetSingletonForTests();
        const recordId = 'task:task-gamma';
        contentStore.appendVersion(recordId, taskValue({ taskId: 'task-gamma' }), 'contractor-1');
        // Deliberately never call markSettled -- this row stays at 29a's
        // PENDING_SETTLEMENT default. No chain-side commitment exists for
        // it yet (29c's queue hasn't flushed it), so there is nothing valid
        // to compare against -- this must not be reported as a mismatch.
        const ledger = fakeLedger({});
        reconciliation.configureReconciliation({ getLedgerState: async () => ledger });
        const result = await reconciliation.runReconciliationPass();
        check('zero records checked (nothing settled yet)', result.checked === 0, JSON.stringify(result));
        check('one pending-settlement skip recorded', result.skippedPending === 1, String(result.skippedPending));
        check('zero mismatches (a pending write is not a failure)', result.mismatches.length === 0, JSON.stringify(result.mismatches));
    }
    console.log();

    console.log('== reconciliation unit: an empty content store (fresh server, no writes yet) produces a clean no-op pass ==');
    {
        contentStore._resetSingletonForTests();
        let getLedgerStateCalled = false;
        reconciliation.configureReconciliation({ getLedgerState: async () => { getLedgerStateCalled = true; return fakeLedger({}); } });
        const result = await reconciliation.runReconciliationPass();
        check('zero total records', result.totalRecords === 0, String(result.totalRecords));
        check('zero checked, zero mismatches, zero skipped', result.checked === 0 && result.mismatches.length === 0 && result.skippedPending === 0);
        check('getLedgerState is never called when there is nothing to check (no needless live read)', getLedgerStateCalled === false);
    }
    console.log();

    console.log('== reconciliation unit: member/projectInfo record kinds also reconcile correctly (not just task) ==');
    {
        contentStore._resetSingletonForTests();
        function hexToBytes(hex) { return new Uint8Array(Buffer.from(hex, 'hex')); }

        const memberRecordId = 'members:' + 'ab'.repeat(32);
        const memberValue = { level: 'VIEWER' };
        const mv = contentStore.appendVersion(memberRecordId, memberValue, 'admin-1');
        contentStore.markSettled(memberRecordId, mv.version, '0xtxref');
        const memberCommitment = recomputeCommitment(memberRecordId, memberValue, mv.salt);

        const projectValue = { name: 'Valley Crossing Pipeline', description: 'desc', scope: 'scope' };
        const pv = contentStore.appendVersion('project:info', projectValue, 'admin-1');
        contentStore.markSettled('project:info', pv.version, '0xtxref');
        const projectCommitment = recomputeCommitment('project:info', projectValue, pv.salt);

        const ledger = fakeLedger({
            memberCommitments: { ['ab'.repeat(32)]: Buffer.from(memberCommitment, 'hex') },
            projectInfoCommitment: hexToBytes(projectCommitment),
        });
        reconciliation.configureReconciliation({ getLedgerState: async () => ledger });
        const result = await reconciliation.runReconciliationPass();
        check('both member and project:info records checked, zero mismatches',
            result.checked === 2 && result.mismatches.length === 0, JSON.stringify(result));
    }
    console.log();

    // -----------------------------------------------------------------
    // Task 29f: full-history reconciliation. A record with TWO settled
    // versions -- the live ledger slot only ever reflects the LATEST
    // (v2), so v1 has to be checked against ITS OWN settlement
    // transaction, fetched here from a fake per-tx map rather than the
    // single `getLedgerState()` snapshot the current-version path uses.
    // -----------------------------------------------------------------
    console.log('== reconciliation unit (29f): a multi-version record with NO getLedgerStateAtTx configured fails loudly (configuration error), not silently skipped or falsely passed ==');
    {
        contentStore._resetSingletonForTests();
        const value1 = taskValue({ taskId: 'task-config-gap', status: 'PENDING' });
        const value2 = taskValue({ taskId: 'task-config-gap', status: 'COMPLETED' });
        const recordId = 'task:task-config-gap';

        const v1 = contentStore.appendVersion(recordId, value1, 'contractor-1');
        contentStore.markSettled(recordId, v1.version, 'tx-config-gap-v1');
        const v2 = contentStore.appendVersion(recordId, value2, 'contractor-1');
        contentStore.markSettled(recordId, v2.version, 'tx-config-gap-v2');

        const commitment2 = recomputeCommitment(recordId, value2, v2.salt);
        const taskKeyHex = bytesToHex(stringToBytes32(value1.taskId));
        const liveLedger = fakeLedger({ taskCommitments: { [taskKeyHex]: Buffer.from(commitment2, 'hex') } });

        // Deliberately configured WITHOUT getLedgerStateAtTx -- this
        // recordId has a non-current SETTLED version (v1) that needs it.
        reconciliation.configureReconciliation({ getLedgerState: async () => liveLedger });
        let threw = null;
        try { await reconciliation.runReconciliationPass(); } catch (e) { threw = e; }
        check('missing getLedgerStateAtTx surfaces as a thrown configuration error, not a silent skip or false clean pass',
            threw !== null && /getLedgerStateAtTx/.test(threw.message), String(threw?.message));
    }
    console.log();

    console.log('== reconciliation unit (29f): an untampered multi-version record -- current checks the live slot, historical checks its own tx, both clean ==');
    {
        contentStore._resetSingletonForTests();
        const value1 = taskValue({ taskId: 'task-delta', status: 'PENDING' });
        const value2 = taskValue({ taskId: 'task-delta', status: 'COMPLETED' });
        const recordId = 'task:task-delta';

        const v1 = contentStore.appendVersion(recordId, value1, 'contractor-1');
        contentStore.markSettled(recordId, v1.version, 'tx-delta-v1');
        const v2 = contentStore.appendVersion(recordId, value2, 'contractor-1');
        contentStore.markSettled(recordId, v2.version, 'tx-delta-v2');

        const commitment1 = recomputeCommitment(recordId, value1, v1.salt);
        const commitment2 = recomputeCommitment(recordId, value2, v2.salt);
        const taskKeyHex = bytesToHex(stringToBytes32(value1.taskId));

        // The LIVE slot only ever reflects the latest write (v2) -- same
        // ledger shape 29d's own fakeLedger already models.
        const liveLedger = fakeLedger({ taskCommitments: { [taskKeyHex]: Buffer.from(commitment2, 'hex') } });
        // v1's OWN settlement transaction, independently, still shows v1's
        // commitment -- it was never retroactively rewritten just because
        // v2 came along later.
        const historicalLedgerByTx = {
            'tx-delta-v1': fakeLedger({ taskCommitments: { [taskKeyHex]: Buffer.from(commitment1, 'hex') } }),
        };

        reconciliation.configureReconciliation({
            getLedgerState: async () => liveLedger,
            getLedgerStateAtTx: async (txRef) => historicalLedgerByTx[txRef] ?? null,
        });
        const result = await reconciliation.runReconciliationPass();
        check('exactly one CURRENT check (v2, against the live slot)', result.checked === 1, JSON.stringify(result));
        check('exactly one HISTORICAL check (v1, against its own tx)', result.checkedHistorical === 1, JSON.stringify(result));
        check('zero mismatches -- neither version was tampered', result.mismatches.length === 0, JSON.stringify(result.mismatches));
        check('zero uncheckable', result.skippedUncheckable === 0, String(result.skippedUncheckable));
    }
    console.log();

    console.log('== reconciliation unit (29f): a HISTORICAL (non-current) version tampered after settlement is caught and named by version -- the 29d baseline (current-only) pass could not have seen this at all ==');
    {
        contentStore._resetSingletonForTests();
        const originalValue1 = taskValue({ taskId: 'task-epsilon', status: 'PENDING' });
        const value2 = taskValue({ taskId: 'task-epsilon', status: 'COMPLETED' });
        const recordId = 'task:task-epsilon';

        const v1 = contentStore.appendVersion(recordId, originalValue1, 'contractor-1');
        contentStore.markSettled(recordId, v1.version, 'tx-epsilon-v1');
        const v2 = contentStore.appendVersion(recordId, value2, 'contractor-1');
        contentStore.markSettled(recordId, v2.version, 'tx-epsilon-v2');

        // The chain's historical record of v1's OWN transaction reflects
        // the ORIGINAL value -- frozen at settlement time, same as any
        // real on-chain commitment would be.
        const correctCommitment1 = recomputeCommitment(recordId, originalValue1, v1.salt);
        const commitment2 = recomputeCommitment(recordId, value2, v2.salt);
        const taskKeyHex = bytesToHex(stringToBytes32(originalValue1.taskId));

        const liveLedger = fakeLedger({ taskCommitments: { [taskKeyHex]: Buffer.from(commitment2, 'hex') } });
        const historicalLedgerByTx = {
            'tx-epsilon-v1': fakeLedger({ taskCommitments: { [taskKeyHex]: Buffer.from(correctCommitment1, 'hex') } }),
        };

        // Simulate at-rest tampering of the HISTORICAL (non-current)
        // version, specifically -- version 1, NOT the latest. This is
        // something NONE of this codebase's normal write paths can do,
        // and something 29d's own tamperLatestForTests couldn't even
        // target (it only ever touches the newest row) -- the whole
        // reason tamperVersionForTests exists.
        contentStore.tamperVersionForTests(recordId, v1.version, { ...originalValue1, status: 'FAILED' });

        reconciliation.configureReconciliation({
            getLedgerState: async () => liveLedger,
            getLedgerStateAtTx: async (txRef) => historicalLedgerByTx[txRef] ?? null,
        });
        const result = await reconciliation.runReconciliationPass();
        check('one current check (v2, clean) + one historical check (v1, tampered)',
            result.checked === 1 && result.checkedHistorical === 1, JSON.stringify(result));
        check('exactly one mismatch detected', result.mismatches.length === 1, JSON.stringify(result.mismatches));
        check('the mismatch names the EXACT version that diverges (v1, not v2)',
            result.mismatches[0]?.version === v1.version, JSON.stringify(result.mismatches));
        check('the mismatch is flagged as historical (isCurrent: false)',
            result.mismatches[0]?.isCurrent === false, JSON.stringify(result.mismatches));

        // Prove the 29d BASELINE (getCurrent()-only) shape would have
        // missed this entirely, mechanically rather than just asserting
        // it in a comment: recompute the CURRENT version's own commitment
        // and confirm it matches the live ledger slot cleanly -- exactly
        // the computation 29d's original runReconciliationPass() body
        // performed (recomputeCommitment(recordId, current.value,
        // current.salt) vs onChainCommitment(recordId, ledgerState)), and
        // exactly what 29d's own regression-suite assertions ONLY ever
        // checked. v1's tampering is invisible to it by construction --
        // v1 was never consulted at all.
        const current = contentStore.getCurrent(recordId);
        const baselineRecomputed = reconciliation._internals.recomputeCommitment(recordId, current.value, current.salt);
        const baselineOnChain = reconciliation._internals.onChainCommitment(recordId, liveLedger);
        check('the 29d baseline computation (current-only) sees ZERO mismatch here -- it never looks at v1 at all',
            baselineRecomputed === baselineOnChain,
            JSON.stringify({ baselineRecomputed, baselineOnChain, note: 'this is exactly why 29f had to walk full history' }));

        // Section 7: detection only here too -- a historical mismatch
        // never gets "fixed", and a second pass reports it again.
        const secondPass = await reconciliation.runReconciliationPass();
        check('an unresolved historical mismatch is detected again on the NEXT pass, not silently dropped',
            secondPass.mismatches.length === 1 && secondPass.mismatches[0]?.version === v1.version, JSON.stringify(secondPass.mismatches));
    }
    console.log();

    console.log('== reconciliation unit (29f): a historical SETTLED version whose settlement tx the indexer no longer has is UNCHECKABLE -- never silently passed, never falsely flagged ==');
    {
        contentStore._resetSingletonForTests();
        const value1 = taskValue({ taskId: 'task-zeta', status: 'PENDING' });
        const value2 = taskValue({ taskId: 'task-zeta', status: 'COMPLETED' });
        const recordId = 'task:task-zeta';

        const v1 = contentStore.appendVersion(recordId, value1, 'contractor-1');
        contentStore.markSettled(recordId, v1.version, 'tx-zeta-v1-gone');
        const v2 = contentStore.appendVersion(recordId, value2, 'contractor-1');
        contentStore.markSettled(recordId, v2.version, 'tx-zeta-v2');

        const commitment2 = recomputeCommitment(recordId, value2, v2.salt);
        const taskKeyHex = bytesToHex(stringToBytes32(value1.taskId));
        const liveLedger = fakeLedger({ taskCommitments: { [taskKeyHex]: Buffer.from(commitment2, 'hex') } });

        reconciliation.configureReconciliation({
            getLedgerState: async () => liveLedger,
            // The indexer genuinely has nothing for this tx ref anymore --
            // getLedgerStateAtTx's own documented null-return case.
            getLedgerStateAtTx: async () => null,
        });
        const result = await reconciliation.runReconciliationPass();
        check('one current check (v2), zero historical checks (uncheckable, not checked)',
            result.checked === 1 && result.checkedHistorical === 0, JSON.stringify(result));
        check('exactly one uncheckable', result.skippedUncheckable === 1, String(result.skippedUncheckable));
        check('zero mismatches -- an uncheckable version is never falsely flagged as a mismatch',
            result.mismatches.length === 0, JSON.stringify(result.mismatches));
    }
    console.log();

    return { passCount: checker.passCount, failCount: checker.failCount, failures: checker.failures };
}
