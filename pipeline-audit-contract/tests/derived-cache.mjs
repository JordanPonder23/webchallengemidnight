// tests/derived-cache.mjs
//
// Task 19: cache-tagging / dependency mapping for derived (aggregate)
// views. Two suites, same split rationale as tests/shared-cache.mjs:
//
//   runDerivedCacheModuleSuite() -- fast, pure module-level test against
//     api-server/derived-cache.js and api-server/reverse-index.js
//     directly (real Redis, no Midnight stack, no server process, no
//     DUST). Covers the mechanics precisely: tag-on-write, evict-on-
//     invalidate, shared-hit-skips-reload, the "membership key itself
//     must be tracked" subtlety, and the generic reverse-pointer index's
//     indexEntity/cascadeInvalidate.
//
//   runDerivedCacheLiveSuite() -- the expensive half: spawns real
//     admin/vendor/reader api-server processes against a live local
//     Midnight stack and proves server.js's actual
//     GET /api/segments/:segmentId/tasks + /api/identity-status wiring
//     works end-to-end -- including the strongest version of the claim:
//     a cross-process reader with NO local read-model entry, after a
//     lifecycle cascade (contractor deactivated) invalidates a derived
//     view it had previously gotten a free shared-cache hit on, falls
//     all the way back to a real paid getTaskStatus circuit call per
//     task -- proven via /api/debug/circuit-calls counts, not by
//     trusting the response shape.
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { ensureSeed } from '../wallets/parties.mjs';
import { ensurePartiesReady } from '../wallets/ensure-funded.mjs';
import * as sig from '../api-server/signing.js';
import * as sharedCache from '../api-server/shared-cache.js';
import * as derivedCache from '../api-server/derived-cache.js';
import * as reverseIndex from '../api-server/reverse-index.js';

const LIVE_ADMIN_PORT = Number(process.env.DERIVED_CACHE_ADMIN_PORT || 4111);
const LIVE_VENDOR_PORT = Number(process.env.DERIVED_CACHE_VENDOR_PORT || 4112);
const LIVE_READER_PORT = Number(process.env.DERIVED_CACHE_READER_PORT || 4113);

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

// ===========================================================================
// Module-level suite
// ===========================================================================
export async function runDerivedCacheModuleSuite() {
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

    // Same per-process-per-run namespacing rationale as shared-cache.mjs's
    // module suite -- there is no per-worktree isolation on the shared
    // Redis instance.
    const prefix = `selftest:dc:${process.pid}:${Date.now()}`;

    console.log('== derived-cache unit: first read loads and tags every tracked dependency ==');
    let dependsOnResult;
    {
        const derivedKey = `${prefix}:derived1`;
        let loadCount = 0;
        const load = async (track) => {
            loadCount += 1;
            track(`${prefix}:leaf:a`);
            track(`${prefix}:leaf:b`);
            return { n: loadCount, members: ['a', 'b'] };
        };
        const r1 = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('first call misses and loads', r1.source === 'loaded' && r1.value.n === 1, JSON.stringify(r1));
        check('dependsOn reports both tracked leaves',
            r1.dependsOn.length === 2 && r1.dependsOn.includes(`${prefix}:leaf:a`) && r1.dependsOn.includes(`${prefix}:leaf:b`),
            JSON.stringify(r1.dependsOn));
        dependsOnResult = r1.dependsOn;

        const r2 = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('second call hits the shared cache WITHOUT calling load again',
            r2.source === 'shared' && loadCount === 1, `source=${r2.source} loadCount=${loadCount}`);
    }
    console.log();

    console.log('== derived-cache unit: a write to ANY tracked dependency evicts the derived result ==');
    {
        const derivedKey = `${prefix}:derived2`;
        let loadCount = 0;
        const load = async (track) => {
            loadCount += 1;
            track(`${prefix}:leaf:x`);
            track(`${prefix}:leaf:y`);
            return { n: loadCount };
        };
        await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('loaded once before invalidation', loadCount === 1, String(loadCount));

        // Invalidate only ONE of the two tracked leaves -- the derived
        // result should still be evicted (it depended on BOTH, so a write
        // to either one makes it stale), not just when every dependency
        // changes.
        const evicted = await derivedCache.invalidateDerivedDependents(`${prefix}:leaf:x`);
        check('invalidateDerivedDependents reports the derived key it evicted',
            evicted.includes(derivedKey), JSON.stringify(evicted));

        // Task 22 point 3: invalidateDerivedDependents now ALSO kicks off a
        // fire-and-forget background refresh for any derivedKey it just
        // evicted (this test's own cacheAsideDerived call above registered
        // `load` as that refresh's loader) -- so the very next
        // cacheAsideDerived call below may land EITHER as a genuine miss
        // this call itself loads ('loaded') OR as a hit on a value the
        // background refresh already finished writing back ('shared') OR
        // as a join onto that refresh while it's still in flight (also
        // reported as 'loaded' -- see cacheAsideDerived's own comment).
        // All three are correct outcomes of this task's new behavior; the
        // only thing that would be WRONG is loadCount staying at 1 (a
        // stale value silently surviving the invalidation) or climbing
        // above 2 (a redundant extra recompute slipping past the de-dup
        // guard).
        const after = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('a write to ONE tracked dependency was enough to force a genuine re-load (via this read\'s own miss, ' +
            'or Task 22\'s background refresh winning the race first) -- the value is fresh, never stale, and never recomputed twice',
            (after.source === 'loaded' || after.source === 'shared') && after.value?.n === 2 && loadCount === 2,
            `source=${after.source} loadCount=${loadCount} value=${JSON.stringify(after.value)}`);
    }
    console.log();

    console.log('== derived-cache unit: invalidateAndCascade evicts both the key itself AND its derived dependents ==');
    {
        const underlyingKey = `${prefix}:underlying1`;
        const derivedKey = `${prefix}:derived3`;
        await sharedCache.set(underlyingKey, { raw: true }, 60_000);
        let loadCount = 0;
        const load = async (track) => {
            loadCount += 1;
            track(underlyingKey);
            return { n: loadCount };
        };
        await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('derived result loaded once', loadCount === 1, String(loadCount));

        await derivedCache.invalidateAndCascade(underlyingKey);
        check('the underlying key itself was evicted', (await sharedCache.get(underlyingKey)) === null);

        // Same Task 22 point 3 nuance as the test above -- see its comment.
        const after = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('the derived result that depended on it was ALSO evicted (not just the underlying key), then genuinely ' +
            'refreshed (via this read or Task 22\'s background refresh) -- fresh value, never stale, never double-loaded',
            (after.source === 'loaded' || after.source === 'shared') && after.value?.n === 2 && loadCount === 2,
            `source=${after.source} loadCount=${loadCount} value=${JSON.stringify(after.value)}`);
    }
    console.log();

    console.log('== derived-cache unit: a null/undefined derived result is never cached or tagged (no negative caching) ==');
    {
        const derivedKey = `${prefix}:derivedNullish`;
        let loadCount = 0;
        const load = async (track) => { loadCount += 1; track(`${prefix}:leaf:z`); return null; };
        await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('every call re-loads -- a null derived result was never written to the shared cache',
            loadCount === 2, `loadCount=${loadCount}`);
        const taggedAfterNull = await derivedCache.invalidateDerivedDependents(`${prefix}:leaf:z`);
        check('nothing was tagged against a dependency tracked during a null-result load',
            taggedAfterNull.length === 0, JSON.stringify(taggedAfterNull));
    }
    console.log();

    // -----------------------------------------------------------------
    // Task 22 point 3: background refresh on invalidation. Point 1's
    // write-through has no equivalent for a derived/aggregate view (no
    // single "new value" a write handler could hand over) -- instead,
    // invalidateDerivedDependents re-runs the SAME loadFn it was given the
    // last time this derivedKey was genuinely computed, fire-and-forget,
    // right after evicting. These two blocks test that mechanism directly
    // against derived-cache.js, without any server/HTTP layer involved.
    // -----------------------------------------------------------------
    console.log("== derived-cache unit: invalidateDerivedDependents kicks off a fire-and-forget BACKGROUND REFRESH -- the cache re-warms itself with NO reader involved ==");
    {
        const derivedKey = `${prefix}:derivedRefresh`;
        const leafKey = `${prefix}:leaf:refresh`;
        let loadCount = 0;
        const load = async (track) => {
            loadCount += 1;
            track(leafKey);
            return { n: loadCount };
        };
        await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('loaded once -- this call also registered `load` as derivedKey\'s loader for future background refreshes',
            loadCount === 1, String(loadCount));

        await derivedCache.invalidateDerivedDependents(leafKey);
        // The background refresh is fire-and-forget -- invalidateDerivedDependents
        // above already returned without waiting for it. Give it a short
        // moment to actually finish (local Redis + a synchronous in-process
        // loadFn -- fast, but genuinely async).
        await sleep(400);

        check('loadFn ran a SECOND time with NO cacheAsideDerived call in between -- the background refresh triggered it, not a reader',
            loadCount === 2, `loadCount=${loadCount}`);
        const reloaded = await sharedCache.get(derivedKey);
        check('the shared cache is already warm again BEFORE any reader ever asked for it',
            reloaded?.n === 2, JSON.stringify(reloaded));

        const afterRead = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('a reader arriving after the background refresh gets a shared hit, not a third load',
            afterRead.source === 'shared' && loadCount === 2, `source=${afterRead.source} loadCount=${loadCount}`);
    }
    console.log();

    console.log('== derived-cache unit: a BURST of invalidations within the de-dup window triggers only ONE background refresh, never a pile of concurrent recomputes ==');
    {
        const derivedKey = `${prefix}:derivedRefreshBurst`;
        const leafKey = `${prefix}:leaf:refreshBurst`;
        let loadCount = 0;
        let concurrentInFlight = 0;
        let maxConcurrent = 0;
        const load = async (track) => {
            concurrentInFlight += 1;
            maxConcurrent = Math.max(maxConcurrent, concurrentInFlight);
            loadCount += 1;
            track(leafKey);
            // Long enough that a burst of invalidations below genuinely
            // lands WHILE this refresh is still running -- the whole point
            // of this test is proving the de-dup guard, not just that two
            // refreshes fired far enough apart to never overlap.
            await sleep(150);
            concurrentInFlight -= 1;
            return { n: loadCount };
        };
        await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('loaded once', loadCount === 1, String(loadCount));

        // Three invalidations fired back-to-back, well inside the 150ms
        // the refresh's own loadFn takes to run.
        await Promise.all([
            derivedCache.invalidateDerivedDependents(leafKey),
            derivedCache.invalidateDerivedDependents(leafKey),
            derivedCache.invalidateDerivedDependents(leafKey),
        ]);
        await sleep(400);

        check('the de-dup guard meant loadFn was never running more than once at a time',
            maxConcurrent === 1, `maxConcurrent=${maxConcurrent}`);
        check('exactly ONE background refresh ran for the whole burst, not three',
            loadCount === 2, `loadCount=${loadCount}`);
    }
    console.log();

    console.log('== derived-cache unit: a process that never computed derivedKey itself has nothing to refresh with -- degrades to plain eviction, not a crash ==');
    {
        // Simulates the cross-process limitation this mechanism accepts
        // (see derived-cache.js's module comment on `loaders`): a process
        // that only ever INVALIDATES a key -- never itself ran
        // cacheAsideDerived for it -- has no registered loadFn to refresh
        // with. invalidateDerivedDependents must still behave correctly
        // (plain eviction, same as before this task), not throw.
        const derivedKey = `${prefix}:derivedNeverComputedHere`;
        const leafKey = `${prefix}:leaf:neverComputedHere`;
        await sharedCache.set(derivedKey, { stale: true }, 60_000);
        await sharedCache.sAdd(`tag:${leafKey}`, derivedKey);

        const evicted = await derivedCache.invalidateDerivedDependents(leafKey);
        check('invalidateDerivedDependents still reports the eviction', evicted.includes(derivedKey), JSON.stringify(evicted));
        await sleep(100);
        check('no background refresh could run (no registered loader) -- the key stays evicted, not silently repopulated',
            (await sharedCache.get(derivedKey)) === null);
    }
    console.log();

    console.log('== reverse-index unit: indexEntity records the REVERSE pointer direction ==');
    {
        const taskA = `${prefix}-task-A`;
        const taskB = `${prefix}-task-B`;
        const contractorC = `${prefix}-contractor-C`;
        const segmentS = `${prefix}-segment-S`;
        await reverseIndex.indexEntity('task', taskA, { contractorId: contractorC, segmentId: segmentS });
        await reverseIndex.indexEntity('task', taskB, { contractorId: contractorC, segmentId: segmentS });

        const segMembers = await reverseIndex.membersOf('segment', segmentS);
        check('segment index lists both tasks', segMembers.length === 2 &&
            segMembers.includes(`task:${taskA}`) && segMembers.includes(`task:${taskB}`), JSON.stringify(segMembers));

        const contractorMembers = await reverseIndex.membersOf('contractor', contractorC);
        check('contractor index ALSO lists both tasks (one task -> many pointer fields, each indexed independently)',
            contractorMembers.length === 2, JSON.stringify(contractorMembers));

        console.log();
        console.log('== reverse-index unit: a NEW member joining a tracked collection invalidates a derived view built before it existed ==');
        const derivedKey = `${prefix}:segmentView`;
        let loadCount = 0;
        // Mirrors server.js's real segment-tasks endpoint: tracks the
        // membership-index key AND every individual member's own cache key
        // (member ids are already "task:<id>", the exact same string
        // server.js's taskCacheKey() produces) -- NOT just the membership
        // key alone. Tracking only the membership key (an earlier version
        // of this test did that) would under-track real dependencies: the
        // cascadeInvalidate assertion below specifically needs task A's
        // OWN key to be a tracked dependency of this derived view, the
        // same way reading task A's record would track it in server.js.
        const load = async (track) => {
            loadCount += 1;
            track(reverseIndex.indexKey('segment', segmentS));
            const members = await reverseIndex.membersOf('segment', segmentS);
            for (const m of members) track(m);
            return members;
        };
        const before = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('view built with 2 existing members', before.value.length === 2, JSON.stringify(before.value));
        const cachedAgain = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('view is a shared hit before any new member joins', cachedAgain.source === 'shared' && loadCount === 1);

        // A THIRD task joins the same segment -- indexEntity's own
        // membership-key cascade (not a leaf-record change) must be what
        // invalidates the already-cached view. Task 22 point 3: this
        // cascade now ALSO kicks off a fire-and-forget background refresh
        // (a loader is registered for derivedKey from the cacheAsideDerived
        // calls above) -- depending on exactly how far that refresh gets
        // before the next line runs, this read may land as a genuine miss
        // it loads itself ('loaded'), a join onto the still-in-flight
        // refresh (also 'loaded'), or a hit on a refresh that already
        // finished ('shared'). All three are correct; only a stale
        // 2-member result or more than one extra load would be wrong.
        const taskC = `${prefix}-task-C`;
        await reverseIndex.indexEntity('task', taskC, { contractorId: contractorC, segmentId: segmentS });
        const after = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('a brand-new member joining the segment forced the view to re-derive (NOT a stale 2-member result)',
            (after.source === 'loaded' || after.source === 'shared') && after.value.length === 3 && loadCount === 2,
            `source=${after.source} count=${after.value.length} loadCount=${loadCount}`);

        console.log();
        console.log('== reverse-index unit: cascadeInvalidate evicts every record pointing at a changed target, transitively ==');
        // Re-populate the derived view's cache + tags (the invalidation
        // above already cleared it).
        await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        // Seed task A's own single-entity cache entry, as server.js's
        // taskCacheKey would.
        const taskACacheKey = `task:${taskA}`;
        await sharedCache.set(taskACacheKey, { taskId: taskA }, 60_000);

        function toCacheKey(memberId) {
            const sep = memberId.indexOf(':');
            const type = memberId.slice(0, sep);
            const id = memberId.slice(sep + 1);
            return type === 'task' ? `task:${id}` : null;
        }
        const loadCountBeforeCascade = loadCount;
        const cascaded = await reverseIndex.cascadeInvalidate('contractor', contractorC, toCacheKey);
        check('cascadeInvalidate reports all 3 pointing tasks', cascaded.length === 3, JSON.stringify(cascaded));
        check("task A's own single-entity cache entry was evicted by the cascade",
            (await sharedCache.get(taskACacheKey)) === null);

        // Task 22 point 3: cascadeInvalidate's eviction of the derived view
        // (via invalidateAndCascade -> invalidateDerivedDependents) now
        // also kicks off a fire-and-forget background refresh -- same
        // nuance as the two tests above: this read may land as its own
        // genuine load ('loaded'), a join onto a still-in-flight refresh
        // (also 'loaded'), or a hit on an already-finished refresh
        // ('shared'). Either way loadCount must advance by EXACTLY one --
        // a genuine re-derive happened, and only once, never a stale
        // leftover and never a duplicate.
        const afterCascade = await derivedCache.cacheAsideDerived(derivedKey, load, { ttlMs: 60_000 });
        check('the segment derived view -- which transitively depended on task A via tag:task:A -- was ALSO evicted by ' +
            'the cascade, then genuinely re-derived (via this read or Task 22\'s background refresh)',
            (afterCascade.source === 'loaded' || afterCascade.source === 'shared') && loadCount === loadCountBeforeCascade + 1,
            `source=${afterCascade.source} loadCount=${loadCount} before=${loadCountBeforeCascade}`);
    }
    console.log();

    // Best-effort cleanup (these are throwaway keys under a unique prefix
    // for this process/run -- a failed cleanup here is harmless, just a
    // few stray keys left for Redis's own memory policy / a future flushall).
    for (const key of dependsOnResult) await sharedCache.invalidate(key);

    return { passCount, failCount, failures };
}

// ===========================================================================
// Live suite
// ===========================================================================
export async function runDerivedCacheLiveSuite() {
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

    function b(x) { return typeof x === 'bigint' ? x.toString() : x; }
    function sigFields(s) {
        return { pubKeyX: b(s.pubKeyX), pubKeyY: b(s.pubKeyY), sigRx: b(s.sigRx), sigRy: b(s.sigRy), sigS: b(s.sigS), nonce: b(s.nonce), rand: s.rand };
    }
    function pad32(str) {
        const buf = Buffer.from(str, 'utf8');
        if (buf.length > 32) throw new Error(`pad32: "${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
        const u = new Uint8Array(32);
        u.set(buf);
        return u;
    }

    async function post(base, path, body) {
        const MAX_ATTEMPTS = 3;
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            await sleep(1500);
            const res = await fetch(`${base}${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body, (k, v) => (typeof v === 'bigint' ? v.toString() : v)),
            });
            const text = await res.text();
            let json = {};
            try { json = JSON.parse(text); } catch { /* keep {} */ }
            if (res.status === 500 && attempt < MAX_ATTEMPTS) {
                console.log(`  ...retrying after a transient 500 on ${path} (attempt ${attempt}/${MAX_ATTEMPTS}): ${text}`);
                await sleep(4000 * attempt);
                continue;
            }
            return { status: res.status, body: json, rawText: text };
        }
    }

    async function get(base, path) {
        const res = await fetch(`${base}${path}`);
        const text = await res.text();
        let json = {};
        try { json = JSON.parse(text); } catch { /* keep {} */ }
        return { status: res.status, body: json, rawText: text };
    }

    let nonceCounter = BigInt(Date.now());
    function nextNonce() { nonceCounter += 1n; return nonceCounter; }

    const adminSeed = ensureSeed('admin');
    const vendorSeed = ensureSeed('vendor');
    // "reader" reuses the auditor wallet purely as a THIRD genuinely
    // distinct wallet/process -- it never calls discloseTaskDetails and
    // is never onboarded as AUDITOR; GET /api/segments/:segmentId/tasks
    // is public/unauthenticated, same as GET /api/tasks/:taskId.
    const readerSeed = ensureSeed('auditor');
    const adminIdentity = sig.deriveKeypairFromSeed(adminSeed);
    const vendorIdentity = sig.deriveKeypairFromSeed(vendorSeed);
    const vendorKeyId = Buffer.from(sig.keyIdFor(vendorIdentity.pkX, vendorIdentity.pkY)).toString('hex');

    await ensurePartiesReady(['admin', 'vendor', 'auditor']);

    // Long TTL -- same reasoning as shared-cache.mjs's live suite: this
    // suite's whole point is proving INVALIDATION (not TTL) is what
    // evicts entries, so the TTL needs to comfortably outlast every real
    // circuit call in this run.
    const prevTtlEnv = process.env.SHARED_CACHE_TTL_MS;
    process.env.SHARED_CACHE_TTL_MS = String(10 * 60_000);

    console.log('\n== Spawning admin/vendor/reader api-server processes (derived-cache live suite) ==');
    const sharedAddressFile = (await import('path')).join(
        (await import('url')).fileURLToPath(new URL('.tmp', import.meta.url)),
        `deployed-address.derived-cache-${process.pid}-${Date.now()}.json`
    );
    (await import('fs')).mkdirSync((await import('path')).dirname(sharedAddressFile), { recursive: true });

    let adminServer, vendorServer, readerServer;
    try {
        adminServer = await spawnFreshServer({
            port: LIVE_ADMIN_PORT,
            walletSeed: adminSeed,
            dbName: `midnight-level-db-admin-derivedcache-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: true,
        });
        console.log(`  admin server up: ${adminServer.baseUrl}`);

        const deployR = await post(adminServer.baseUrl, '/api/deploy', {});
        check('admin deploy -> 200', deployR.status === 200, deployR.rawText);

        vendorServer = await spawnFreshServer({
            port: LIVE_VENDOR_PORT,
            walletSeed: vendorSeed,
            dbName: `midnight-level-db-vendor-derivedcache-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: false,
        });
        console.log(`  vendor server up: ${vendorServer.baseUrl}`);

        readerServer = await spawnFreshServer({
            port: LIVE_READER_PORT,
            walletSeed: readerSeed,
            dbName: `midnight-level-db-reader-derivedcache-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: false,
        });
        console.log(`  reader server up: ${readerServer.baseUrl}`);

        console.log('\n== 1. Admin bootstraps itself as ADMIN ==');
        {
            const nonce = nextNonce();
            const s = sig.signBootstrap(adminIdentity, nonce);
            const r = await post(adminServer.baseUrl, '/api/admin/bootstrap', sigFields(s));
            check('admin bootstrap -> 200', r.status === 200, r.rawText);
        }

        console.log('\n== 2. Admin approves VENDOR\'s pubkey as a contractor ==');
        {
            const nonce = nextNonce();
            const s = sig.signAddContractor(adminIdentity, nonce, vendorIdentity.pkX, vendorIdentity.pkY);
            const r = await post(adminServer.baseUrl, '/api/contractors', {
                ...sigFields(s),
                vendorPubKeyX: b(vendorIdentity.pkX), vendorPubKeyY: b(vendorIdentity.pkY),
            });
            check('admin approves vendor -> 200', r.status === 200, r.rawText);
        }

        const segmentId = `dc-seg-${Date.now()}`;
        const taskIdA = `dc-task-a-${Date.now()}`;
        const taskIdB = `dc-task-b-${Date.now()}`;

        async function submitTask(taskId) {
            const nonce = nextNonce();
            const timestamp = 1950000200n;
            const status = 1; // COMPLETED
            const measurements = 'flow=9.9L/min;vibration=ok';
            // "rh-" (not "dc-report-") -- taskId itself is already 23
            // bytes ("dc-task-a-" + a 13-digit timestamp), and
            // stringToBytes32/pad32 both hard-reject anything over the
            // 32-byte Bytes<32> limit (a longer prefix overflowed this in
            // an earlier version of this test, caught by a real circuit
            // call throwing, not a silent truncation).
            const reportHash = `rh-${taskId}`;
            const s = sig.signSubmitTask(vendorIdentity, nonce, {
                taskId: pad32(taskId), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
            });
            return post(vendorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId, segmentId, timestamp: timestamp.toString(), status: 'COMPLETED', reportHash, detailedMeasurements: measurements,
            });
        }

        console.log(`\n== 3. VENDOR submits two tasks into the same segment (segmentId=${segmentId}) ==`);
        {
            const rA = await submitTask(taskIdA);
            check('submit task A -> 200, accepted', rA.status === 200 && rA.body?.result?.private?.result === true, rA.rawText);
            const rB = await submitTask(taskIdB);
            check('submit task B -> 200, accepted', rB.status === 200 && rB.body?.result?.private?.result === true, rB.rawText);
        }

        console.log('\n== 4. VENDOR reads the derived segment view (own process -- first read, assembles from 2 taskId reads) ==');
        {
            const r = await get(vendorServer.baseUrl, `/api/segments/${segmentId}/tasks`);
            check('vendor GET segment-tasks -> 200', r.status === 200, r.rawText);
            check('derived view lists both tasks', r.body?.tasks?.length === 2, r.rawText);
            check('first read on this derived key is a genuine load, not a shared hit',
                r.body?.cacheSource === 'loaded', r.rawText);
        }

        console.log('\n== 5. VENDOR reads it again -> SHARED hit on the derived key itself ==');
        {
            const r = await get(vendorServer.baseUrl, `/api/segments/${segmentId}/tasks`);
            check('second read is a shared-cache hit on the already-assembled derived view',
                r.body?.cacheSource === 'shared', r.rawText);
        }

        console.log('\n== 6. CORE TASK 19 ASSERTION: READER (different process, never submitted anything) gets a FREE cross-process hit on the derived view ==');
        {
            const before = await get(readerServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

            const r = await get(readerServer.baseUrl, `/api/segments/${segmentId}/tasks`);
            check('reader (cross-process) GET segment-tasks -> 200', r.status === 200, r.rawText);
            check('reader sees the SAME 2-task derived view vendor\'s process assembled',
                r.body?.tasks?.length === 2, r.rawText);
            check('reader\'s read was a SHARED hit -- it never had to assemble anything itself',
                r.body?.cacheSource === 'shared', r.rawText);

            const after = await get(readerServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
            check('reader never ran a single real getTaskStatus circuit call to get this derived view (pure shared-cache reuse, the whole point of this task)',
                getTaskStatusAfter === getTaskStatusBefore, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);
        }

        const taskIdC = `dc-task-c-${Date.now()}`;
        console.log(`\n== 7. TASK 22 POINT 3: VENDOR submits a THIRD task into the SAME segment (taskIdC=${taskIdC}) -- the write that triggers a BACKGROUND REFRESH ==`);
        {
            // At this point vendor's own process already has the derived
            // view's loadFn registered (step 4 above ran cacheAsideDerived
            // in THIS process) -- the new task's indexEntity() call below
            // runs in this same vendor process, so the background refresh
            // this write triggers has something to refresh WITH (see
            // derived-cache.js's module comment on the cross-process
            // limitation of its in-memory loader registry).
            const rC = await submitTask(taskIdC);
            check('submit task C -> 200, accepted', rC.status === 200 && rC.body?.result?.private?.result === true, rC.rawText);
        }

        console.log('\n== 8. CORE TASK 22 ASSERTION: after a SHORT artificial delay (no reader involved yet), the derived view is ALREADY warm with all 3 tasks ==');
        {
            // Give the fire-and-forget background refresh (kicked off
            // inside the vendor process's own submitTask handler, via
            // reverseIndex.indexEntity -> invalidateDerivedDependents) a
            // short moment to finish. By the time submitTask's own HTTP
            // response above returned, the real (slow, paid) circuit call
            // had already completed -- the refresh itself only needs a
            // handful of Redis round trips (every leaf task record is
            // already warm, via point 1's write-through on each
            // submitTask), so this should be comfortably done well before
            // 1.5s.
            await sleep(1500);

            const before = await get(readerServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

            // READER -- a different process than the one that triggered the
            // refresh -- is the one asking. Proves the refresh landed in
            // the SHARED cache (Redis), not just vendor's own process.
            const r = await get(readerServer.baseUrl, `/api/segments/${segmentId}/tasks`);
            check('reader GET after the delay -> 200', r.status === 200, r.rawText);
            check('STALENESS CHECK: the view already reflects the newly-submitted 3rd task, not the stale 2-task view from before the write',
                r.body?.tasks?.length === 3, r.rawText);
            check('TASK 22 BACKGROUND REFRESH: cacheSource is "shared" -- this read did NOT do the loading itself, ' +
                'the cache was already pre-warmed by the time it asked (if background refresh were not wired up, this ' +
                'would be "loaded" instead, same as step 4\'s very first read)',
                r.body?.cacheSource === 'shared', r.rawText);

            const after = await get(readerServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
            check('reader paid ZERO getTaskStatus calls for this read -- confirms it was a genuine shared hit, not a ' +
                'load this request happened to do quickly',
                getTaskStatusAfter === getTaskStatusBefore, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);
        }

        console.log('\n== 9. ADMIN deactivates the vendor contractor (lifecycle cascade, relationship type #4) ==');
        {
            const nonce = nextNonce();
            const s = sig.signSetIdentityStatus(adminIdentity, nonce, Buffer.from(vendorKeyId, 'hex'), false);
            const r = await post(adminServer.baseUrl, '/api/identity-status', {
                ...sigFields(s), targetKeyId: vendorKeyId, active: false,
            });
            check('admin deactivates vendor -> 200', r.status === 200, r.rawText);
        }

        console.log('\n== 10. CORE TASK 19 ASSERTION: the cascade evicted the derived view -- READER\'s next read falls ALL THE WAY BACK to real paid circuit calls ==');
        {
            // The deactivation above runs in the ADMIN process, which never
            // itself called cacheAsideDerived for this segment's view --
            // so (per derived-cache.js's documented cross-process
            // limitation) admin's own invalidateDerivedDependents call has
            // no registered loader to background-refresh WITH, and the
            // eviction here stays a plain eviction. This is deliberately
            // the SAME real-paid-calls assertion Task 19 already proved,
            // now also confirming background refresh does NOT mask a
            // genuine lifecycle-cascade invalidation when no process has a
            // loader registered for it.
            const before = await get(readerServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

            const r = await get(readerServer.baseUrl, `/api/segments/${segmentId}/tasks`);
            check('post-cascade reader GET -> 200', r.status === 200, r.rawText);
            check('data is still correct after the forced re-fetch', r.body?.tasks?.length === 3, r.rawText);
            check('the re-fetched derived view is a genuine load, not a stale shared hit',
                r.body?.cacheSource === 'loaded', r.rawText);

            const after = await get(readerServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
            check('reader (no local read-model entry for any of the 3 tasks) had to pay for ALL THREE real getTaskStatus calls -- ' +
                'proof the identityStatus lifecycle cascade genuinely invalidated the derived view, not just TTL (10 min TTL set for this run)',
                getTaskStatusAfter === getTaskStatusBefore + 3, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);
        }
    } finally {
        if (prevTtlEnv === undefined) delete process.env.SHARED_CACHE_TTL_MS;
        else process.env.SHARED_CACHE_TTL_MS = prevTtlEnv;

        console.log('\n== Tearing down admin/vendor/reader servers (derived-cache live suite) ==');
        if (readerServer) await readerServer.stop();
        if (vendorServer) await vendorServer.stop();
        if (adminServer) await adminServer.stop();
        try { (await import('fs')).unlinkSync(sharedAddressFile); } catch { /* already cleaned up by a server.stop() */ }
    }

    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    (async () => {
        const { ensureStackUp, ensureRedisUp } = await import('./lib/orchestrate.mjs');
        await ensureStackUp();
        await ensureRedisUp();
        const mod = await runDerivedCacheModuleSuite();
        console.log(`\n${mod.passCount} passed, ${mod.failCount} failed (derived-cache.mjs module suite)`);
        const live = await runDerivedCacheLiveSuite();
        console.log(`\n${live.passCount} passed, ${live.failCount} failed (derived-cache.mjs live suite)`);
        const passCount = mod.passCount + live.passCount;
        const failCount = mod.failCount + live.failCount;
        process.exit(failCount > 0 ? 1 : 0);
    })();
}
