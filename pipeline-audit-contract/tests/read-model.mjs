// tests/read-model.mjs
//
// Task 6: unit test against api-server/read-model.js directly -- no live
// Midnight stack, no server process, no DUST. This is the cheap half of
// the "cache miss still falls back correctly" requirement: it proves the
// module itself correctly reports a miss (undefined/false) before a write
// and a hit (the exact stored object) after one. The expensive half --
// proving the API layer's fallback path actually re-runs the paid
// getTaskStatus circuit on a miss -- is asserted as a LIVE call-count check
// in tests/regression.mjs ("8c. Read-model cache miss ... -> falls back,
// still 404"), since that 404 case is also required as an "existing
// behavior unchanged" regression test anyway, so it costs nothing extra to
// make it a real live assertion instead of a second mock.

import * as readModel from '../api-server/read-model.js';

export async function runReadModelSuite() {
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

    readModel._clear();

    console.log('== read-model unit: cache miss before any write ==');
    check('has() false for a never-written taskId', readModel.has('nope') === false);
    check('get() returns undefined for a never-written taskId', readModel.get('nope') === undefined);
    console.log();

    console.log('== read-model unit: recordSubmit then get/has (cache hit) ==');
    const record = { taskId: 't1', segmentId: 's1', contractorId: 'deadbeef', timestamp: '123', status: 'PENDING' };
    readModel.recordSubmit('t1', record);
    check('has() true immediately after recordSubmit', readModel.has('t1') === true);
    check('get() returns the exact record written (no decoding/mutation)',
        JSON.stringify(readModel.get('t1')) === JSON.stringify(record), JSON.stringify(readModel.get('t1')));
    console.log();

    console.log('== read-model unit: a write for one taskId does not create a hit for another ==');
    check('unrelated taskId still misses after a different taskId was written', readModel.has('t2') === false);
    console.log();

    console.log('== read-model unit: overwriting the same taskId replaces, not merges ==');
    readModel.recordSubmit('t1', { ...record, status: 'COMPLETED' });
    check('re-recordSubmit on the same taskId updates the cached value',
        readModel.get('t1').status === 'COMPLETED', JSON.stringify(readModel.get('t1')));
    console.log();

    readModel._clear();
    check('_clear() empties the store', readModel._size() === 0, String(readModel._size()));

    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    runReadModelSuite().then(({ passCount, failCount, failures }) => {
        console.log(`\n${passCount} passed, ${failCount} failed (read-model.mjs)`);
        if (failCount > 0) {
            console.log('Failed checks:');
            for (const f of failures) console.log(`  - ${f}`);
        }
        process.exit(failCount > 0 ? 1 : 0);
    });
}
