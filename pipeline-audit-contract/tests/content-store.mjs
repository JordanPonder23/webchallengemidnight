// tests/content-store.mjs
//
// Task 29a: pure module-level unit test against api-server/content-store.js
// -- no live stack, no server process, no DUST, same "runs first since
// it's nearly free" category as tests/read-model.mjs. Uses an isolated
// ':memory:' sqlite instance per suite run (createContentStore(':memory:')),
// never the module-level singleton server.js's route handlers use, so this
// suite can never collide with -- or be polluted by -- any other process's
// data.
//
// What this proves, directly against BACKLOG.md Task 29a's own stated
// regression requirement ("prove append-only behavior: an update never
// destroys a prior version's row; each version's salt is unique"):
//   - appendVersion() creates a NEW row per call, never mutates a prior one
//     (checked by re-reading an OLD version by number after a NEWER one
//     was written, and confirming its value/salt are untouched).
//   - every version's salt is unique, even for the same recordId and the
//     same value written twice in a row.
//   - getCurrent() always reflects the LATEST version, computed as a
//     derived view (MAX(version)), not a separately-tracked pointer.
//   - getHistory() returns the complete, ordered version log.
//   - settlementState defaults to 'PENDING_SETTLEMENT' on every insert
//     (Section 6 point 2's placeholder -- 29c is what will ever flip it).
//   - distinct recordIds never share a version counter.

import { createContentStore } from '../api-server/content-store.js';

export async function runContentStoreModuleSuite() {
    let passCount = 0;
    let failCount = 0;
    const failures = [];

    function check(label, cond, extra = '') {
        if (cond) {
            passCount++;
            console.log(`  PASS  ${label}`);
        } else {
            failCount++;
            failures.push(label);
            console.log(`  FAIL  ${label}  ${extra}`);
        }
    }

    const store = createContentStore(':memory:');

    console.log('== content-store unit: a never-written recordId has no current/version/history ==');
    {
        check('getCurrent() is null for an unknown recordId', store.getCurrent('nope') === null);
        check('getVersion() is null for an unknown recordId', store.getVersion('nope', 1) === null);
        check('getHistory() is [] for an unknown recordId', Array.isArray(store.getHistory('nope')) && store.getHistory('nope').length === 0);
    }
    console.log();

    console.log('== content-store unit: first append creates version 1, settlementState defaults to PENDING_SETTLEMENT ==');
    {
        const v1 = store.appendVersion('task:alpha', { status: 'PENDING', n: 1 }, 'writer-aaa');
        check('first version number is 1', v1.version === 1, String(v1.version));
        check('value round-trips exactly', v1.value.status === 'PENDING' && v1.value.n === 1, JSON.stringify(v1.value));
        check('writerIdentity is recorded', v1.writerIdentity === 'writer-aaa', v1.writerIdentity);
        check('settlementState defaults to PENDING_SETTLEMENT (Section 6 point 2 placeholder)', v1.settlementState === 'PENDING_SETTLEMENT', v1.settlementState);
        check('settlementTxRef is null until 29c ever sets one', v1.settlementTxRef === null, String(v1.settlementTxRef));
        check('salt is a 64-char hex string (32 bytes)', typeof v1.salt === 'string' && /^[0-9a-f]{64}$/.test(v1.salt), v1.salt);
        check('getCurrent() returns exactly what appendVersion returned', JSON.stringify(store.getCurrent('task:alpha')) === JSON.stringify(v1));
    }
    console.log();

    console.log('== content-store unit: append-only -- a second write NEVER destroys/mutates version 1 ==');
    let v1Before, v2;
    {
        v1Before = store.getVersion('task:alpha', 1);
        v2 = store.appendVersion('task:alpha', { status: 'COMPLETED', n: 1 }, 'writer-aaa');
        check('second version number is 2 (not overwriting 1)', v2.version === 2, String(v2.version));
        check('getCurrent() now returns version 2', store.getCurrent('task:alpha').version === 2);

        const v1After = store.getVersion('task:alpha', 1);
        check('version 1 still exists after the second write', v1After !== null);
        check('version 1\'s value is byte-for-byte unchanged by the later write',
            JSON.stringify(v1After.value) === JSON.stringify(v1Before.value), JSON.stringify({ before: v1Before.value, after: v1After.value }));
        check('version 1\'s salt is byte-for-byte unchanged by the later write',
            v1After.salt === v1Before.salt, `before=${v1Before.salt} after=${v1After.salt}`);
        check('version 1\'s settlementState is byte-for-byte unchanged by the later write',
            v1After.settlementState === v1Before.settlementState);
    }
    console.log();

    console.log('== content-store unit: every version gets a FRESH, unique salt -- never reused, even for the identical value ==');
    {
        const same1 = store.appendVersion('task:beta', { x: 'identical' }, 'writer-bbb');
        const same2 = store.appendVersion('task:beta', { x: 'identical' }, 'writer-bbb');
        check('two writes of the IDENTICAL value still get DIFFERENT salts',
            same1.salt !== same2.salt, `v1=${same1.salt} v2=${same2.salt}`);
        check('two writes of the IDENTICAL value are still TWO distinct version rows',
            same1.version === 1 && same2.version === 2, `v1=${same1.version} v2=${same2.version}`);
    }
    console.log();

    console.log('== content-store unit: getHistory() returns the complete, ordered version log ==');
    {
        const history = store.getHistory('task:alpha');
        check('history has exactly 2 entries for task:alpha', history.length === 2, String(history.length));
        check('history is ordered oldest-first', history[0].version === 1 && history[1].version === 2,
            JSON.stringify(history.map((r) => r.version)));
        check('history entries carry distinct salts', history[0].salt !== history[1].salt);
    }
    console.log();

    console.log('== content-store unit: distinct recordIds never share a version counter ==');
    {
        const other = store.appendVersion('task:gamma', { fresh: true }, 'writer-ccc');
        check('a brand-new recordId starts at version 1 regardless of other recordIds\' version counts',
            other.version === 1, String(other.version));
        check('task:alpha (2 versions) is untouched by task:gamma\'s own append',
            store.getCurrent('task:alpha').version === 2);
    }
    console.log();

    console.log('== content-store unit: markSettled() transitions state + sets txRef for ONE version only ==');
    {
        store.markSettled('task:alpha', 1, '0xdeadbeef');
        const v1Settled = store.getVersion('task:alpha', 1);
        check('version 1 is now SETTLED', v1Settled.settlementState === 'SETTLED', v1Settled.settlementState);
        check('version 1 carries the settlement tx ref', v1Settled.settlementTxRef === '0xdeadbeef', String(v1Settled.settlementTxRef));

        const v2Untouched = store.getVersion('task:alpha', 2);
        check('version 2 is untouched -- still PENDING_SETTLEMENT', v2Untouched.settlementState === 'PENDING_SETTLEMENT', v2Untouched.settlementState);
        check('version 2 has no settlement tx ref', v2Untouched.settlementTxRef === null);
    }
    console.log();

    store.close();

    return { passCount, failCount, failures };
}

// Allow `node tests/content-store.mjs` directly, same convenience every
// other *.mjs suite in this directory already supports.
if (import.meta.url === `file://${process.argv[1]}`) {
    runContentStoreModuleSuite().then(({ passCount, failCount, failures }) => {
        console.log(`\n${passCount} passed, ${failCount} failed (content-store.mjs)`);
        if (failCount > 0) {
            console.log('Failed checks:');
            for (const f of failures) console.log(`  - ${f}`);
        }
        process.exit(failCount > 0 ? 1 : 0);
    });
}
