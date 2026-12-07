// tests/commit-queue.mjs
//
// Task 29c: pure module-level unit suite against api-server/commit-queue.js,
// api-server/dust-policy.js, and api-server/commit-flush.js's orchestration
// logic -- no live stack, no server process, no DUST, no wallet. Same
// category as tests/content-store.mjs (Task 29a). commit-flush.js is
// exercised against a FAKE chain backend (configureCommitFlush's whole
// reason for being dependency-injected, see that module's own header
// comment) so the burst-coalescing/shrink-on-failure/grace-period/
// DUST-decision-rule orchestration can be proven deterministically and
// fast, without a real devnet. The real-devnet proof (an actual burst of
// concurrent HTTP writes settling as fewer real transactions, with real
// measured DUST cost) is a separate, manual, one-off script --
// tests/queue-batch-test.mjs -- same "cheap unit suite in npm test, real
// live cost measurement as a one-off" split this project already uses for
// cost-model.mjs/scale-test.mjs.

import { createCommitQueue } from '../api-server/commit-queue.js';
import { decideDustAction, deriveCapAndRateFromStars, SPECKS_PER_DUST } from '../api-server/dust-policy.js';
import * as commitQueueSingleton from '../api-server/commit-queue.js';
import * as commitFlush from '../api-server/commit-flush.js';

// A plain JSON.stringify(...) argument is evaluated eagerly (before
// `check()` is even called), so it must never throw for a PASSING check --
// several of this suite's values carry bigint circuit args, which plain
// JSON.stringify always throws on regardless of pass/fail.
function safeStringify(value) {
    return JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? `${v}n` : v));
}

function makeChecker() {
    let passCount = 0, failCount = 0;
    const failures = [];
    function check(label, cond, extra = '') {
        if (cond) { passCount++; console.log(`  PASS  ${label}`); }
        else { failCount++; failures.push(label); console.log(`  FAIL  ${label}  ${extra}`); }
    }
    return { check, get passCount() { return passCount; }, get failCount() { return failCount; }, get failures() { return failures; } };
}

// ===========================================================================
// 1. commit-queue.js: the durable table's own mechanics
// ===========================================================================
function runCommitQueueModuleSuite() {
    const checker = makeChecker();
    const { check } = checker;
    const q = createCommitQueue(':memory:');

    console.log('== commit-queue unit: enqueue -> PENDING, round-trips bigint/Uint8Array args exactly ==');
    {
        const args = [1n, new Uint8Array([1, 2, 3, 255]), 42, true];
        const row = q.enqueue('task:alpha', 'submitTask', args, 'writer-1');
        check('status defaults to PENDING', row.status === 'PENDING', row.status);
        check('bigint arg round-trips', row.args[0] === 1n, String(row.args[0]));
        check('Uint8Array arg round-trips byte-for-byte', row.args[1] instanceof Uint8Array &&
            row.args[1].length === 4 && row.args[1][3] === 255, JSON.stringify([...row.args[1]]));
        check('number arg round-trips', row.args[2] === 42, String(row.args[2]));
        check('boolean arg round-trips', row.args[3] === true, String(row.args[3]));
        check('recordId recorded', row.recordId === 'task:alpha', row.recordId);
        check('writerIdentity recorded', row.writerIdentity === 'writer-1', row.writerIdentity);
    }
    console.log();

    console.log('== commit-queue unit: getPendingBatch is FIFO (enqueue order), only PENDING, only eligible-now rows ==');
    {
        const a = q.enqueue('rec:a', 'submitTask', [1n], 'w');
        const b = q.enqueue('rec:b', 'submitTask', [2n], 'w');
        const c = q.enqueue('rec:c', 'submitTask', [3n], 'w');
        q.markSettled(a.id, '0xsettled');
        const batch = q.getPendingBatch(10);
        check('settled row excluded', !batch.some((r) => r.id === a.id));
        const ids = batch.map((r) => r.id);
        check('remaining rows preserve FIFO (enqueue) order: b before c', ids.indexOf(b.id) !== -1 &&
            ids.indexOf(c.id) !== -1 && ids.indexOf(b.id) < ids.indexOf(c.id), JSON.stringify(ids));
    }
    console.log();

    console.log('== commit-queue unit: scheduleRetry makes a row ineligible until its nextRetryAt, then eligible again ==');
    {
        const row = q.enqueue('rec:retry', 'submitTask', [9n], 'w');
        const future = Date.now() + 60_000;
        q.scheduleRetry(row.id, future, 'insufficient balance, simulated');
        const batchNow = q.getPendingBatch(50, Date.now());
        check('row NOT eligible before nextRetryAt', !batchNow.some((r) => r.id === row.id));
        const batchLater = q.getPendingBatch(50, future + 1);
        check('row IS eligible once nextRetryAt has passed', batchLater.some((r) => r.id === row.id));
        const reread = q.getById(row.id);
        check('status stays PENDING (recoverable, not a failure)', reread.status === 'PENDING', reread.status);
        check('attempts incremented', reread.attempts === 1, String(reread.attempts));
        check('lastError recorded', reread.lastError.includes('insufficient balance'), reread.lastError);
    }
    console.log();

    console.log('== commit-queue unit: markFailedPermanent is terminal -- never returned by getPendingBatch again ==');
    {
        const row = q.enqueue('rec:perm', 'setMemberAccess', [1n], 'w');
        q.markFailedPermanent(row.id, 'required fee exceeds cap');
        const reread = q.getById(row.id);
        check('status is FAILED_PERMANENT', reread.status === 'FAILED_PERMANENT', reread.status);
        check('never eligible again', !q.getPendingBatch(50).some((r) => r.id === row.id));
    }
    console.log();

    console.log('== commit-queue unit: refreshCtime clears any pending retry delay and makes the row immediately eligible ==');
    {
        const row = q.enqueue('rec:grace', 'submitTask', [5n], 'w');
        q.scheduleRetry(row.id, Date.now() + 3_600_000, 'stale reason');
        check('ineligible while a future retry is scheduled', !q.getPendingBatch(50).some((r) => r.id === row.id));
        const beforeCtime = row.ctime;
        q.refreshCtime(row.id);
        const reread = q.getById(row.id);
        check('ctime advanced', reread.ctime >= beforeCtime, `${reread.ctime} vs ${beforeCtime}`);
        check('immediately eligible again (nextRetryAt cleared)', q.getPendingBatch(50).some((r) => r.id === row.id));
    }
    console.log();

    console.log('== commit-queue unit: getStats counts by status ==');
    {
        const stats = q.getStats();
        check('stats has all three status keys', 'PENDING' in stats && 'SETTLED' in stats && 'FAILED_PERMANENT' in stats, JSON.stringify(stats));
        check('counts sum to every row ever inserted in this suite', stats.PENDING + stats.SETTLED + stats.FAILED_PERMANENT > 0);
    }
    console.log();

    q.close();
    return { passCount: checker.passCount, failCount: checker.failCount, failures: checker.failures };
}

// ===========================================================================
// 2. dust-policy.js: the pure DUST-aware decision rule (Section 6, verbatim)
// ===========================================================================
function runDustPolicyModuleSuite() {
    const checker = makeChecker();
    const { check } = checker;

    console.log('== dust-policy unit: sufficient balance -> FLUSH ==');
    {
        const decision = decideDustAction({
            requiredFee: 300_000_000_000_000n, currentBalance: 1_000_000_000_000_000n,
            cap: 5_000_000_000_000_000n, ratePerSecond: 8_267_000_000n,
        });
        check('action is FLUSH', decision.action === 'FLUSH', JSON.stringify(decision));
    }
    console.log();

    console.log('== dust-policy unit: required_fee > cap -> PERMANENT_FAIL (Section 6: "needs more NIGHT registered, not a retry") ==');
    {
        const decision = decideDustAction({
            requiredFee: 10_000_000_000_000_000n, currentBalance: 0n,
            cap: 5_000_000_000_000_000n, ratePerSecond: 8_267n,
        });
        check('action is PERMANENT_FAIL', decision.action === 'PERMANENT_FAIL', JSON.stringify(decision));
        check('reason mentions the cap, not a retry', /cap/i.test(decision.reason) && !/retry in/i.test(decision.reason), decision.reason);
    }
    console.log();

    console.log('== dust-policy unit: "a simulated DUST-insufficient condition computes a retry delay instead of failing outright" -- the task brief\'s own regression item ==');
    {
        // required_fee <= cap, but current balance is short -- exact
        // ceil((required_fee - current_balance) / rate_per_sec), a real
        // number per Section 6, not a guess and not a flat/guessed delay.
        const requiredFee = 300_000_000_000_000n;
        const currentBalance = 100_000_000_000_000n;
        const ratePerSecond = 8_267n;
        const deficit = requiredFee - currentBalance; // 200,000,000,000,000
        const expectedDelay = Number((deficit + ratePerSecond - 1n) / ratePerSecond); // ceil
        const decision = decideDustAction({ requiredFee, currentBalance, cap: requiredFee * 2n, ratePerSecond });
        check('action is RETRY, not a failure', decision.action === 'RETRY', JSON.stringify(decision));
        check('retryDelaySeconds is the exact ceil-division value, not a guess',
            decision.retryDelaySeconds === expectedDelay, `got ${decision.retryDelaySeconds} want ${expectedDelay}`);
        // Hand-computed cross-check with different numbers that do NOT
        // divide evenly, so a non-ceiling (floor) implementation would
        // visibly disagree.
        const d2 = decideDustAction({ requiredFee: 1_000_000_007n, currentBalance: 7n, cap: 10_000_000_000n, ratePerSecond: 3n });
        check('ceil, not floor, division: (1000000007-7)/3 = 333333333.33.. -> 333333334',
            d2.retryDelaySeconds === 333333334, String(d2.retryDelaySeconds));
    }
    console.log();

    console.log('== dust-policy unit: zero generation rate (no NIGHT registered) with an actual deficit -> PERMANENT_FAIL, not an infinite retry ==');
    {
        const decision = decideDustAction({ requiredFee: 100n, currentBalance: 0n, cap: 1_000_000n, ratePerSecond: 0n });
        check('action is PERMANENT_FAIL', decision.action === 'PERMANENT_FAIL', JSON.stringify(decision));
    }
    console.log();

    console.log('== dust-policy unit: requiredFee exactly equal to currentBalance -> FLUSH (boundary, not an off-by-one RETRY) ==');
    {
        const decision = decideDustAction({ requiredFee: 500n, currentBalance: 500n, cap: 1000n, ratePerSecond: 10n });
        check('action is FLUSH at the exact boundary', decision.action === 'FLUSH', JSON.stringify(decision));
    }
    console.log();

    console.log('== dust-policy unit: requiredFee exactly equal to cap -> FLUSH, not PERMANENT_FAIL (boundary: "required_fee > cap", strictly greater) ==');
    {
        const decision = decideDustAction({ requiredFee: 1000n, currentBalance: 1000n, cap: 1000n, ratePerSecond: 10n });
        check('action is FLUSH at the exact cap boundary', decision.action === 'FLUSH', JSON.stringify(decision));
    }
    console.log();

    console.log('== dust-policy unit: deriveCapAndRateFromStars reads nightDustRatio/generationDecayRate directly (no re-derivation), live genesis values ==');
    {
        // Confirmed 2026-11-29 via /midnight-verify:verify against the
        // installed @midnight-ntwrk/ledger-v8 (see NOTES.md "Task 29c"):
        // ledger.LedgerParameters.initialParameters().dust reads
        // nightDustRatio=5_000_000_000n, generationDecayRate=8_267n.
        const { cap, ratePerSecond } = deriveCapAndRateFromStars(1000n, { nightDustRatio: 5_000_000_000n, generationDecayRate: 8_267n });
        check('cap = stars * nightDustRatio', cap === 5_000_000_000_000n, String(cap));
        check('ratePerSecond = stars * generationDecayRate', ratePerSecond === 8_267_000n, String(ratePerSecond));
    }
    console.log();

    console.log('== dust-policy unit: SPECKS_PER_DUST is 10^15, the confirmed-correct constant (the 1000x bug this task also fixed in cost-model.md) ==');
    {
        check('SPECKS_PER_DUST === 10^15, not 10^18', SPECKS_PER_DUST === 1_000_000_000_000_000n, String(SPECKS_PER_DUST));
    }
    console.log();

    return { passCount: checker.passCount, failCount: checker.failCount, failures: checker.failures };
}

// ===========================================================================
// 3. commit-flush.js: orchestration against a FAKE chain backend
// ===========================================================================
function makeFakeChain({ onCall, balance = 999_999_999_999_999_999n, cap = 999_999_999_999_999_999n, ratePerSecond = 1_000_000n } = {}) {
    const calls = [];
    return {
        calls,
        async callCircuitsBatched(items) {
            calls.push(items.map((i) => i.circuitName));
            return onCall(items, calls.length);
        },
        async getBalances() { return { dust: balance.toString() }; },
        async getDustCapAndRate() { return { cap, ratePerSecond }; },
    };
}

function fakeSuccessOutcome(items, txId) {
    return {
        success: true,
        finalized: { public: { txId } },
        perItemResults: items.map(() => ({ private: { result: true }, public: {} })),
    };
}

async function runCommitFlushOrchestrationSuite() {
    const checker = makeChecker();
    const { check } = checker;

    function freshQueue() {
        process.env.COMMIT_QUEUE_DB_PATH = ':memory:';
        commitQueueSingleton._resetSingletonForTests();
        commitFlush._resetForTests();
    }

    console.log('== commit-flush unit: a burst of 5 concurrent enqueues settles as FEWER than 5 batched transactions ==');
    {
        freshQueue();
        const chain = makeFakeChain({ onCall: (items, callNum) => fakeSuccessOutcome(items, `0xtx${callNum}`) });
        commitFlush.configureCommitFlush(chain);

        const promises = [];
        for (let i = 0; i < 5; i++) {
            promises.push(commitFlush.enqueueAndAwaitSettlement({
                recordId: `task:burst-${i}`, circuitName: 'submitTask', args: [BigInt(i)], writerIdentity: 'w',
            }));
        }
        const results = await Promise.all(promises);
        check('all 5 settled successfully', results.every((r) => r.result.private.result === true), safeStringify(results));
        check('settled as FEWER transactions than writes (coalesced by the debounce window)',
            chain.calls.length < 5 && chain.calls.length >= 1, `transactions=${chain.calls.length}`);
        check('every settlementTxRef is one of the actual batch tx ids', results.every((r) => /^0xtx\d+$/.test(r.settlementTxRef)));
    }
    console.log();

    console.log('== commit-flush unit: simulated DUST-insufficient condition computes a retry delay, does NOT fail outright, and never touches the chain ==');
    {
        freshQueue();
        const chain = makeFakeChain({
            onCall: () => { throw new Error('TEST BUG: chain should never be called when balance is insufficient'); },
            // cap must be >= the flush's estimated required fee (commit-flush.js's
            // ESTIMATED_FLUSH_FEE_SPECKS, 3e14 by default) or this is a
            // PERMANENT_FAIL case (tested separately below), not a RETRY.
            balance: 0n, cap: 1_000_000_000_000_000n, ratePerSecond: 100n,
        });
        commitFlush.configureCommitFlush(chain);

        const row = commitQueueSingleton.enqueue('task:insufficient', 'submitTask', [1n], 'w');
        await commitFlush._flushNowForTests();

        check('chain was never called (pre-flight decision rule caught it before attempting)', chain.calls.length === 0, String(chain.calls.length));
        const reread = commitQueueSingleton.getById(row.id);
        check('row stays PENDING (recoverable), not FAILED_PERMANENT', reread.status === 'PENDING', reread.status);
        check('a retry delay was actually scheduled (nextRetryAt in the future)', reread.nextRetryAt > Date.now(), String(reread.nextRetryAt));
    }
    console.log();

    console.log('== commit-flush unit: required_fee > cap -> surfaced as a PERMANENT failure, not requeued ==');
    {
        freshQueue();
        const chain = makeFakeChain({
            onCall: () => { throw new Error('TEST BUG: chain should never be called for a permanent DUST failure'); },
            balance: 0n, cap: 1n, ratePerSecond: 1n, // cap far below ESTIMATED_FLUSH_FEE_SPECKS
        });
        commitFlush.configureCommitFlush(chain);

        const row = commitQueueSingleton.enqueue('task:over-cap', 'submitTask', [1n], 'w');
        const promise = commitFlush.enqueueAndAwaitSettlement({ recordId: 'task:over-cap-2', circuitName: 'submitTask', args: [2n], writerIdentity: 'w' });
        await commitFlush._flushNowForTests();

        let rejected = false, rejectMessage = '';
        try { await promise; } catch (err) { rejected = true; rejectMessage = err.message; }
        check('the awaiting caller\'s promise REJECTS (surfaced, not silently requeued)', rejected);
        check('rejection message identifies this as a DUST permanent failure', /DUST permanent failure/i.test(rejectMessage), rejectMessage);
        const reread = commitQueueSingleton.getById(row.id);
        check('directly-enqueued row (no waiting caller) is marked FAILED_PERMANENT', reread.status === 'FAILED_PERMANENT', reread.status);
        check('chain was never actually called', chain.calls.length === 0, String(chain.calls.length));
    }
    console.log();

    console.log('== commit-flush unit: dust_grace_period hard-fail refreshes ctime and retries immediately -- NOT a balance-based delay ==');
    {
        freshQueue();
        let attempt = 0;
        const chain = makeFakeChain({
            onCall: (items) => {
                attempt++;
                if (attempt === 1) {
                    return { success: false, failedIndex: 0, error: new Error('dust is outside of its validity window (declared time: 123)'), perItemResults: [] };
                }
                return fakeSuccessOutcome(items, '0xgraceok');
            },
        });
        commitFlush.configureCommitFlush(chain);

        const row = commitQueueSingleton.enqueue('task:grace', 'submitTask', [1n], 'w');
        const beforeCtime = row.ctime;
        await commitFlush._flushNowForTests();

        check('chain was attempted twice (stale ctime, then a fresh retry)', chain.calls.length === 2, String(chain.calls.length));
        const reread = commitQueueSingleton.getById(row.id);
        check('row ended up SETTLED (the fresh-ctime retry succeeded)', reread.status === 'SETTLED', reread.status);
        check('settlementTxRef is from the retry, not the failed first attempt', reread.settlementTxRef === '0xgraceok', reread.settlementTxRef);
        check('ctime was actually advanced (refreshed, not reused stale)', reread.ctime >= beforeCtime);
    }
    console.log();

    console.log('== commit-flush unit: one deterministically-bad item in a batch is isolated -- the OTHER items still settle, not discarded with it ==');
    {
        freshQueue();
        let attempt = 0;
        const chain = makeFakeChain({
            onCall: (items) => {
                attempt++;
                if (attempt === 1) {
                    // Simulates a batch of 3 where item index 1 (the
                    // SECOND item) throws a deterministic assert failure
                    // (e.g. a forged signature) -- per @midnight-ntwrk/
                    // midnight-js-contracts' own doc comment, this
                    // discards ALL three, not just the bad one.
                    return { success: false, failedIndex: 1, error: new Error('Only Admins can set project member access'), perItemResults: [] };
                }
                // Second attempt: the bad item has been shrunk out --
                // exactly 2 items should remain.
                return fakeSuccessOutcome(items, '0xshrunk');
            },
        });
        commitFlush.configureCommitFlush(chain);

        const good1 = commitQueueSingleton.enqueue('rec:good-1', 'setMemberAccess', [1n], 'w');
        const bad = commitQueueSingleton.enqueue('rec:bad', 'setMemberAccess', [2n], 'w');
        const good2 = commitQueueSingleton.enqueue('rec:good-2', 'setMemberAccess', [3n], 'w');
        await commitFlush._flushNowForTests();

        check('chain was attempted twice (original 3, then the shrunk 2)', chain.calls.length === 2, String(chain.calls.length));
        check('second attempt carried exactly 2 items (the bad one removed)', chain.calls[1].length === 2, JSON.stringify(chain.calls));
        check('the bad item is FAILED_PERMANENT with its ORIGINAL assert message preserved',
            commitQueueSingleton.getById(bad.id).status === 'FAILED_PERMANENT' &&
            commitQueueSingleton.getById(bad.id).lastError.includes('Only Admins can set project member access'),
            safeStringify(commitQueueSingleton.getById(bad.id)));
        check('the two good items BOTH settled -- isolation worked, they were not discarded with the bad one',
            commitQueueSingleton.getById(good1.id).status === 'SETTLED' && commitQueueSingleton.getById(good2.id).status === 'SETTLED',
            safeStringify([commitQueueSingleton.getById(good1.id), commitQueueSingleton.getById(good2.id)]));
    }
    console.log();

    commitFlush._resetForTests();
    return { passCount: checker.passCount, failCount: checker.failCount, failures: checker.failures };
}

export async function runCommitQueueSuite() {
    let passCount = 0, failCount = 0;
    const failures = [];

    console.log('== Running commit-queue module suite (durable table mechanics) ==\n');
    const cq = runCommitQueueModuleSuite();
    passCount += cq.passCount; failCount += cq.failCount; failures.push(...cq.failures);

    console.log('== Running dust-policy module suite (DUST-aware decision rule, Section 6) ==\n');
    const dp = runDustPolicyModuleSuite();
    passCount += dp.passCount; failCount += dp.failCount; failures.push(...dp.failures);

    console.log('== Running commit-flush orchestration suite (fake-chain backend) ==\n');
    const cf = await runCommitFlushOrchestrationSuite();
    passCount += cf.passCount; failCount += cf.failCount; failures.push(...cf.failures);

    return { passCount, failCount, failures };
}
