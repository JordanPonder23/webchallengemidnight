// tests/shared-cache.mjs
//
// Task 9: read-model v1 -- shared, write-invalidated cache layer
// (api-server/shared-cache.js) fronting every read, for every user, across
// ALL api-server processes. Two suites:
//
//   runSharedCacheModuleSuite() -- fast, pure module-level test against the
//     shared-cache.js module directly (real Redis, no Midnight stack, no
//     DUST, no server process). Covers the cache-aside mechanics precisely:
//     hit/miss, invalidate-forces-reload, TTL-expiry-alone-forces-reload
//     (with a deliberately short TTL -- this is the "testable with a short
//     TTL in test config" case from the task brief), and "null results are
//     never cached."
//
//   runSharedCacheLiveSuite() -- the expensive half: spawns real
//     admin/vendor/auditor api-server processes (reusing the exact
//     three-wallet pattern tests/three-party.mjs already established)
//     against a live local Midnight stack, and proves the ACTUAL new
//     behavior end-to-end: a second reader on a DIFFERENT process gets a
//     shared-cache hit after a first reader populates it (asserted via
//     call-count instrumentation -- GET /api/debug/circuit-calls -- not by
//     trusting that the response merely looks right), and a write
//     (discloseTaskDetails) correctly evicts that entry so the next read
//     genuinely re-fetches instead of silently staying stale.
//
//     Sections 11-12 (Task 30): the same cross-process assertion style,
//     now for the PENDING_SETTLEMENT overlay -- a different process
//     (auditor) sees a vendor-submitted task's optimistic preview WHILE
//     the real ~20-30s settlement is still in flight, then converges to
//     the real settled record once it lands (section 11); a write the
//     fast off-chain pre-check predicts will fail (never-approved caller)
//     never produces a pending preview anywhere, and leaves nothing to
//     roll back (section 12).
//
// Why TWO suites instead of one live one: there is no on-chain circuit in
// this contract that changes an EXISTING taskId's public record after
// submitTask (submitTask is the only taskRecords.insert, and a duplicate
// submit is cleanly rejected, not applied -- see contract/src/
// pipeline2.compact) -- so there's no real on-chain "second write that
// changes the data" to drive an end-to-end staleness check against. The
// module suite tests invalidate()/TTL exactly where they belong (as
// mechanisms, independent of any particular entity), while the live suite
// tests the one thing that DOES need a live chain: that server.js's actual
// read/write handlers are wired to those mechanisms correctly.
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { ensureSeed } from '../wallets/parties.mjs';
import { ensurePartiesReady } from '../wallets/ensure-funded.mjs';
import * as sig from '../api-server/signing.js';
import * as sharedCache from '../api-server/shared-cache.js';

const LIVE_ADMIN_PORT = Number(process.env.SHARED_CACHE_ADMIN_PORT || 4101);
const LIVE_VENDOR_PORT = Number(process.env.SHARED_CACHE_VENDOR_PORT || 4102);
const LIVE_AUDITOR_PORT = Number(process.env.SHARED_CACHE_AUDITOR_PORT || 4103);

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

// ===========================================================================
// Module-level suite
// ===========================================================================
export async function runSharedCacheModuleSuite() {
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

    // Namespaced per-process-per-run so a concurrent worktree's own
    // overnight run hitting the SAME shared Redis instance (there is no
    // per-worktree isolation for it, unlike the per-worktree LevelDB dirs/
    // ports -- see NOTES.md) can never collide with these keys.
    const prefix = `selftest:${process.pid}:${Date.now()}`;

    console.log('== shared-cache unit: miss on a never-set key ==');
    {
        const v = await sharedCache.get(`${prefix}:never`);
        check('get() returns null for a never-set key', v === null);
    }
    console.log();

    console.log('== shared-cache unit: cacheAside loads once, then serves the shared hit on repeat ==');
    {
        const key = `${prefix}:aside`;
        let loadCount = 0;
        const load = async () => { loadCount += 1; return { n: loadCount, hello: 'world' }; };
        const r1 = await sharedCache.cacheAside(key, load, { ttlMs: 5000 });
        check('first call misses shared cache and loads', r1.source === 'loaded' && r1.value.n === 1, JSON.stringify(r1));
        const r2 = await sharedCache.cacheAside(key, load, { ttlMs: 5000 });
        check('second call hits the shared cache WITHOUT calling load again',
            r2.source === 'shared' && loadCount === 1, `source=${r2.source} loadCount=${loadCount}`);
        check('the shared hit returns the exact value that was cached',
            JSON.stringify(r2.value) === JSON.stringify(r1.value), JSON.stringify({ r1: r1.value, r2: r2.value }));
    }
    console.log();

    console.log('== shared-cache unit: invalidate() forces the next read to genuinely re-load ==');
    {
        const key = `${prefix}:invalidate`;
        let loadCount = 0;
        const load = async () => { loadCount += 1; return { n: loadCount }; };
        await sharedCache.cacheAside(key, load, { ttlMs: 60_000 });
        check('loaded exactly once before invalidation', loadCount === 1, String(loadCount));

        const stillCached = await sharedCache.cacheAside(key, load, { ttlMs: 60_000 });
        check('still a shared hit right before invalidation (long TTL, not yet expired)',
            stillCached.source === 'shared' && loadCount === 1, `source=${stillCached.source} loadCount=${loadCount}`);

        await sharedCache.invalidate(key);
        const afterInvalidate = await sharedCache.cacheAside(key, load, { ttlMs: 60_000 });
        check('invalidate() evicted the entry -- the next read genuinely re-fetched, not silently stale',
            afterInvalidate.source === 'loaded' && loadCount === 2,
            `source=${afterInvalidate.source} loadCount=${loadCount}`);
    }
    console.log();

    console.log('== shared-cache unit: TTL expiry ALONE (no write/invalidate) also forces a re-fetch ==');
    {
        // Deliberately short TTL -- the "testable with a short TTL in test
        // config" case from the task brief. 150ms is comfortably above
        // this test's own immediate-repeat check (sub-ms, local Redis) and
        // comfortably below the 400ms wait used to prove expiry.
        const key = `${prefix}:ttl`;
        const ttlMs = 150;
        let loadCount = 0;
        const load = async () => { loadCount += 1; return { n: loadCount }; };

        await sharedCache.cacheAside(key, load, { ttlMs });
        check('loaded once', loadCount === 1, String(loadCount));

        const immediate = await sharedCache.cacheAside(key, load, { ttlMs });
        check('immediate repeat still hits shared cache (TTL not yet elapsed)',
            immediate.source === 'shared' && loadCount === 1, `source=${immediate.source} loadCount=${loadCount}`);

        await sleep(ttlMs + 250); // well past the TTL, no invalidate() call anywhere in this test
        const afterExpiry = await sharedCache.cacheAside(key, load, { ttlMs });
        check('after the TTL elapses with NO write, cacheAside genuinely re-loads -- not silently stale',
            afterExpiry.source === 'loaded' && loadCount === 2, `source=${afterExpiry.source} loadCount=${loadCount}`);
    }
    console.log();

    console.log('== shared-cache unit: a null/undefined load result is never cached (no negative caching) ==');
    {
        const key = `${prefix}:nullish`;
        let loadCount = 0;
        const load = async () => { loadCount += 1; return null; };
        await sharedCache.cacheAside(key, load, { ttlMs: 60_000 });
        await sharedCache.cacheAside(key, load, { ttlMs: 60_000 });
        check('every call re-loads -- a null result was never written to the shared cache',
            loadCount === 2, `loadCount=${loadCount}`);
    }
    console.log();

    // -----------------------------------------------------------------
    // Task 22 point 1: writeThrough() -- the SET-not-evict counterpart to
    // invalidate(). A bare writeThrough with NO prior cacheAside call at
    // all must still make the very next cacheAside a shared hit, with
    // loadFn never once invoked -- this is the literal behavior the task
    // brief wants from a write handler that already knows its own result
    // and never wants the next reader to pay for a redundant re-load.
    // -----------------------------------------------------------------
    console.log('== shared-cache unit: writeThrough() populates the cache directly -- the next cacheAside is a shared hit, loadFn never runs ==');
    {
        const key = `${prefix}:writeThrough`;
        const knownGoodValue = { fromWriteHandler: true, n: 42 };
        await sharedCache.writeThrough(key, knownGoodValue, { ttlMs: 60_000 });

        let loadCount = 0;
        const load = async () => { loadCount += 1; return { fromWriteHandler: false, n: -1 }; };
        const r = await sharedCache.cacheAside(key, load, { ttlMs: 60_000 });
        check('writeThrough alone (no prior load) makes the next cacheAside a shared hit',
            r.source === 'shared' && loadCount === 0, `source=${r.source} loadCount=${loadCount}`);
        check('the shared hit returns EXACTLY the write-through value, not whatever loadFn would have returned',
            JSON.stringify(r.value) === JSON.stringify(knownGoodValue), JSON.stringify(r.value));
    }
    console.log();

    console.log('== shared-cache unit: writeThrough() overwrites an existing cached value in place (no eviction window) ==');
    {
        const key = `${prefix}:writeThroughOverwrite`;
        await sharedCache.set(key, { version: 1 }, 60_000);
        check('seeded with version 1', (await sharedCache.get(key))?.version === 1);

        await sharedCache.writeThrough(key, { version: 2 }, { ttlMs: 60_000 });
        const after = await sharedCache.get(key);
        check('writeThrough replaced the value directly -- no gap where the key was ever absent',
            after?.version === 2, JSON.stringify(after));
    }
    console.log();

    console.log('== shared-cache unit: getStats() tracks writeThroughs distinctly from a plain cacheAside set ==');
    {
        const key = `${prefix}:writeThroughStats`;
        const before = sharedCache.getStats();
        await sharedCache.writeThrough(key, { ok: true }, { ttlMs: 60_000 });
        const after = sharedCache.getStats();
        check('writeThroughs counter incremented by exactly 1',
            after.writeThroughs === before.writeThroughs + 1, `before=${before.writeThroughs} after=${after.writeThroughs}`);
        check('writeThrough also counts as a regular set (same underlying SET command)',
            after.sets === before.sets + 1, `before=${before.sets} after=${after.sets}`);
    }
    console.log();

    // -----------------------------------------------------------------
    // Task 30: the PENDING_SETTLEMENT overlay -- setPending()/clearPending()
    // and cacheAside()'s new pending-first read order. Pure module-level
    // mechanics, same reasoning as the rest of this suite: no live chain,
    // no server process, just the shared-cache.js <-> Redis contract.
    // -----------------------------------------------------------------
    console.log('== shared-cache unit: setPending() makes cacheAside() return the pending value, tagged PENDING_SETTLEMENT, with NO loadFn call ==');
    {
        const key = `${prefix}:pendingOnly`;
        const pendingValue = { optimistic: true, n: 1 };
        await sharedCache.setPending(key, pendingValue, 60_000);

        let loadCount = 0;
        const load = async () => { loadCount += 1; return { optimistic: false, n: -1 }; };
        const r = await sharedCache.cacheAside(key, load, { ttlMs: 60_000 });
        check('cacheAside reports source=pending', r.source === 'pending', r.source);
        check('cacheAside reports status=PENDING_SETTLEMENT', r.status === 'PENDING_SETTLEMENT', r.status);
        check('cacheAside returns exactly the pending value', JSON.stringify(r.value) === JSON.stringify(pendingValue), JSON.stringify(r.value));
        check('loadFn never ran -- the pending overlay short-circuited the real fallback chain', loadCount === 0, String(loadCount));
    }
    console.log();

    console.log('== shared-cache unit: a pending entry takes priority over an already-settled value at the SAME key ==');
    {
        const key = `${prefix}:pendingOverSettled`;
        await sharedCache.set(key, { settled: true, n: 'real' }, 60_000);
        await sharedCache.setPending(key, { settled: false, n: 'optimistic' }, 60_000);

        const r = await sharedCache.cacheAside(key, async () => { throw new Error('loadFn must not run'); }, { ttlMs: 60_000 });
        check('a second reader sees the PENDING preview, not the already-settled value underneath',
            r.status === 'PENDING_SETTLEMENT' && r.value.n === 'optimistic', JSON.stringify(r));
    }
    console.log();

    console.log('== shared-cache unit: clearPending() reverts a second reader to the real settled value underneath (the "rolled back" case) ==');
    {
        const key = `${prefix}:pendingRollback`;
        const realValue = { settled: true, n: 'real' };
        await sharedCache.set(key, realValue, 60_000);
        await sharedCache.setPending(key, { settled: false, n: 'optimistic' }, 60_000);

        await sharedCache.clearPending(key);
        const r = await sharedCache.cacheAside(key, async () => { throw new Error('loadFn must not run -- the settled value is still cached'); }, { ttlMs: 60_000 });
        check('after clearPending(), the pending entry is gone -- cacheAside falls straight through to the real, unchanged settled value',
            r.status === 'SETTLED' && r.source === 'shared' && JSON.stringify(r.value) === JSON.stringify(realValue), JSON.stringify(r));
    }
    console.log();

    console.log('== shared-cache unit: clearPending() on a key with NO settled value falls back to a genuine miss/re-load (nothing to converge TO) ==');
    {
        const key = `${prefix}:pendingNoSettled`;
        await sharedCache.setPending(key, { optimistic: true }, 60_000);
        await sharedCache.clearPending(key);

        let loadCount = 0;
        const load = async () => { loadCount += 1; return { fromRealLoad: true }; };
        const r = await sharedCache.cacheAside(key, load, { ttlMs: 60_000 });
        check('no pending, no settled value -- genuinely re-loads rather than inventing a result',
            r.source === 'loaded' && loadCount === 1, `source=${r.source} loadCount=${loadCount}`);
    }
    console.log();

    console.log('== shared-cache unit: a second, later setPending() call overwrites the first (last-enqueued-wins for what\'s DISPLAYED pending) ==');
    {
        const key = `${prefix}:pendingLastWins`;
        await sharedCache.setPending(key, { n: 'first' }, 60_000);
        await sharedCache.setPending(key, { n: 'second' }, 60_000);

        const r = await sharedCache.cacheAside(key, async () => ({ n: 'loaded' }), { ttlMs: 60_000 });
        check('the SECOND setPending() is what a reader sees -- no stale first-write preview left behind',
            r.value.n === 'second', JSON.stringify(r.value));
    }
    console.log();

    console.log('== shared-cache unit: getStats() tracks pendingWrites/pendingHits/pendingClears distinctly ==');
    {
        const key = `${prefix}:pendingStats`;
        const before = sharedCache.getStats();
        await sharedCache.setPending(key, { n: 1 }, 60_000);
        await sharedCache.cacheAside(key, async () => ({ n: -1 }), { ttlMs: 60_000 }); // a pending hit
        await sharedCache.clearPending(key);
        const after = sharedCache.getStats();
        check('pendingWrites incremented by exactly 1', after.pendingWrites === before.pendingWrites + 1,
            `before=${before.pendingWrites} after=${after.pendingWrites}`);
        check('pendingHits incremented by exactly 1', after.pendingHits === before.pendingHits + 1,
            `before=${before.pendingHits} after=${after.pendingHits}`);
        check('pendingClears incremented by exactly 1', after.pendingClears === before.pendingClears + 1,
            `before=${before.pendingClears} after=${after.pendingClears}`);
    }
    console.log();

    for (const suffix of [
        'never', 'aside', 'invalidate', 'ttl', 'nullish', 'writeThrough', 'writeThroughOverwrite', 'writeThroughStats',
        'pendingOnly', 'pendingOverSettled', 'pendingRollback', 'pendingNoSettled', 'pendingLastWins', 'pendingStats',
    ]) {
        await sharedCache.invalidate(`${prefix}:${suffix}`);
        await sharedCache.clearPending(`${prefix}:${suffix}`);
    }

    return { passCount, failCount, failures };
}

// ===========================================================================
// Live suite
// ===========================================================================
export async function runSharedCacheLiveSuite() {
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
    const auditorSeed = ensureSeed('auditor');
    const adminIdentity = sig.deriveKeypairFromSeed(adminSeed);
    const vendorIdentity = sig.deriveKeypairFromSeed(vendorSeed);
    const auditorIdentity = sig.deriveKeypairFromSeed(auditorSeed);
    const vendorKeyId = Buffer.from(sig.keyIdFor(vendorIdentity.pkX, vendorIdentity.pkY)).toString('hex');
    const auditorKeyId = Buffer.from(sig.keyIdFor(auditorIdentity.pkX, auditorIdentity.pkY)).toString('hex');

    await ensurePartiesReady(['admin', 'vendor', 'auditor']);

    // This suite's whole point is proving invalidation (not TTL) is what
    // evicts the shared-cache entry after the disclose call below -- real
    // circuit calls (bootstrap/onboard/addContractor/submitTask/disclose)
    // take ~20-30s each, so a generous TTL here is what makes that
    // distinction actually testable: if the default ~5s TTL were used, the
    // entry would have expired on its own well before disclose even
    // finishes, and the eviction assertion couldn't tell invalidate() apart
    // from the TTL backstop. The module suite above already covers TTL
    // expiry in isolation with a deliberately SHORT TTL -- this live suite
    // isolates invalidate() by using a deliberately LONG one instead.
    const prevTtlEnv = process.env.SHARED_CACHE_TTL_MS;
    process.env.SHARED_CACHE_TTL_MS = String(10 * 60_000);

    console.log('\n== Spawning admin/vendor/auditor api-server processes (shared-cache live suite) ==');
    const sharedAddressFile = (await import('path')).join(
        (await import('url')).fileURLToPath(new URL('.tmp', import.meta.url)),
        `deployed-address.shared-cache-${process.pid}-${Date.now()}.json`
    );
    (await import('fs')).mkdirSync((await import('path')).dirname(sharedAddressFile), { recursive: true });

    let adminServer, vendorServer, auditorServer;
    try {
        adminServer = await spawnFreshServer({
            port: LIVE_ADMIN_PORT,
            walletSeed: adminSeed,
            dbName: `midnight-level-db-admin-sharedcache-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: true,
        });
        console.log(`  admin server up: ${adminServer.baseUrl}`);

        const deployR = await post(adminServer.baseUrl, '/api/deploy', {});
        check('admin deploy -> 200', deployR.status === 200, deployR.rawText);

        vendorServer = await spawnFreshServer({
            port: LIVE_VENDOR_PORT,
            walletSeed: vendorSeed,
            dbName: `midnight-level-db-vendor-sharedcache-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: false,
        });
        console.log(`  vendor server up: ${vendorServer.baseUrl}`);

        auditorServer = await spawnFreshServer({
            port: LIVE_AUDITOR_PORT,
            walletSeed: auditorSeed,
            dbName: `midnight-level-db-auditor-sharedcache-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: false,
        });
        console.log(`  auditor server up: ${auditorServer.baseUrl}`);

        console.log('\n== 1. Admin bootstraps itself as ADMIN ==');
        {
            const nonce = nextNonce();
            const s = sig.signBootstrap(adminIdentity, nonce);
            const r = await post(adminServer.baseUrl, '/api/admin/bootstrap', sigFields(s));
            check('admin bootstrap -> 200', r.status === 200, r.rawText);
        }

        console.log('\n== 2. Admin onboards AUDITOR\'s pubkey as AUDITOR ==');
        {
            const nonce = nextNonce();
            const s = sig.signOnboard(adminIdentity, nonce, auditorIdentity.pkX, auditorIdentity.pkY, 1 /* AUDITOR */);
            const r = await post(adminServer.baseUrl, '/api/roles', {
                ...sigFields(s),
                newUserPubKeyX: b(auditorIdentity.pkX), newUserPubKeyY: b(auditorIdentity.pkY), role: 'AUDITOR',
            });
            check('admin onboards auditor -> 200', r.status === 200, r.rawText);
        }

        console.log('\n== 3. Admin approves VENDOR\'s pubkey as a contractor ==');
        {
            const nonce = nextNonce();
            const s = sig.signAddContractor(adminIdentity, nonce, vendorIdentity.pkX, vendorIdentity.pkY);
            const r = await post(adminServer.baseUrl, '/api/contractors', {
                ...sigFields(s),
                vendorPubKeyX: b(vendorIdentity.pkX), vendorPubKeyY: b(vendorIdentity.pkY),
            });
            check('admin approves vendor -> 200', r.status === 200, r.rawText);
        }

        const taskId = `shared-cache-task-${Date.now()}`;
        console.log(`\n== 4. VENDOR submits a task through its own server (taskId=${taskId}) ==`);
        {
            const nonce = nextNonce();
            const timestamp = 1950000100n;
            const status = 1; // COMPLETED
            const measurements = 'flow=10.1L/min;vibration=ok';
            const reportHash = 'sc-report-hash-1';
            const segmentId = 'sc-seg-1';
            const s = sig.signSubmitTask(vendorIdentity, nonce, {
                taskId: pad32(taskId), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
            });
            const r = await post(vendorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId, segmentId, timestamp: timestamp.toString(), status: 'COMPLETED', reportHash, detailedMeasurements: measurements,
            });
            check('vendor submit -> 200', r.status === 200, r.rawText);
            check('circuit accepted and stored the task (result:true)', r.body?.result?.private?.result === true, JSON.stringify(r.body));
        }

        console.log('\n== 5. VENDOR reads its own just-submitted task (process-cache hit, populates the SHARED cache) ==');
        {
            const before = await get(vendorServer.baseUrl, '/api/debug/circuit-calls');
            const r = await get(vendorServer.baseUrl, `/api/tasks/${taskId}`);
            check('vendor GET -> 200', r.status === 200, r.rawText);
            check('vendor GET returns the right contractorId', r.body?.contractorId === vendorKeyId, r.rawText);
            const after = await get(vendorServer.baseUrl, '/api/debug/circuit-calls');
            check('vendor\'s own getTaskStatus count unchanged (Task 6 process-cache hit, same as before Task 9)',
                (after.body?.circuitCalls?.getTaskStatus ?? 0) === (before.body?.circuitCalls?.getTaskStatus ?? 0));
        }

        console.log('\n== 6. CORE TASK 9 ASSERTION: AUDITOR (different process, never ran submitTask) reads the SAME task ==');
        {
            const before = await get(auditorServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

            const r = await get(auditorServer.baseUrl, `/api/tasks/${taskId}`);
            check('auditor (cross-process) GET -> 200', r.status === 200, r.rawText);
            check('auditor\'s GET returns the SAME real data vendor\'s server just wrote (contractorId)',
                r.body?.contractorId === vendorKeyId, `got ${r.body?.contractorId} want ${vendorKeyId}`);
            check('auditor\'s GET segmentId matches', r.body?.segmentId === 'sc-seg-1', JSON.stringify(r.body));
            check('auditor\'s GET status matches', r.body?.status === 'COMPLETED', JSON.stringify(r.body));

            const after = await get(auditorServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
            check('REGRESSION-REVERSING: before Task 9 this cross-process read ALWAYS fell back (Task 7 proved 15/15) -- ' +
                'now it hits the SHARED cache instead: auditor\'s own getTaskStatus count did NOT increase',
                getTaskStatusAfter === getTaskStatusBefore, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);
        }

        console.log('\n== 7. AUDITOR discloses the task (real write) -> must EVICT the shared-cache entry ==');
        {
            const nonce = nextNonce();
            const s = sig.signDisclose(auditorIdentity, nonce, pad32(taskId));
            const r = await post(auditorServer.baseUrl, `/api/tasks/${taskId}/disclose`, sigFields(s));
            check('auditor disclose -> 200', r.status === 200, r.rawText);
            check('disclosureLog cites the auditor\'s own verified keyId', r.body.verifiedSignerKeyId === auditorKeyId, r.rawText);
        }

        console.log('\n== 8. CORE TASK 9 ASSERTION: the next read on the SAME taskId genuinely re-fetches (not silently stale) ==');
        {
            const before = await get(auditorServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

            const r = await get(auditorServer.baseUrl, `/api/tasks/${taskId}`);
            check('post-disclose GET -> 200', r.status === 200, r.rawText);
            // Task 29b: this is the first read of this taskId on the
            // auditor process that genuinely falls all the way back to
            // the chain (shared-cache just got evicted above, and the
            // auditor's own per-process content store never had this
            // taskId's row in the first place -- it never submitted it).
            // Pre-29b, the chain fallback could still reconstruct the real
            // PublicTaskRecord; now the chain only has a commitment
            // (contract/src/pipeline2.compact's getTaskStatus comment), so
            // this genuinely-degraded read honestly reports that instead
            // of fabricating `contractorId`. This is the real, intentional
            // architecture consequence PRIVACY-ARCHITECTURE.md Section 1/10
            // describes -- not a regression to paper over.
            check('forced re-fetch cannot recover contractorId from the chain alone (no content-store row, no plaintext left on-chain)',
                r.body?.contractorId === null && r.body?.contentUnavailable === true, r.rawText);
            check('forced re-fetch still gets a real 32-byte-hex commitment',
                typeof r.body?.commitment === 'string' && /^[0-9a-f]{64}$/.test(r.body.commitment), r.rawText);

            const after = await get(auditorServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
            check('invalidate-on-write evicted the shared-cache entry: this read fell all the way back to a REAL ' +
                'getTaskStatus circuit call (TTL alone could not explain this -- TTL was set to 10 minutes for this run)',
                getTaskStatusAfter === getTaskStatusBefore + 1, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);
        }

        // Short prefix -- "sc-wt-" (6 bytes) + a 13-digit ms timestamp (13
        // bytes) = 19 bytes, comfortably under the 32-byte Bytes<32> limit
        // pad32/stringToBytes32 both hard-reject (see derived-cache.mjs's
        // own comment on this exact trap -- a longer prefix like
        // "shared-cache-task-writethrough-" overflowed it here first).
        const taskId2 = `sc-wt-${Date.now()}`;
        console.log(`\n== 9. CORE TASK 22 ASSERTION: VENDOR submits a SECOND task (taskId=${taskId2}); nobody -- not even vendor's own process -- reads it via GET first ==`);
        {
            const nonce = nextNonce();
            const timestamp = 1950000200n;
            const status = 0; // PENDING
            const measurements = 'flow=10.3L/min;vibration=ok';
            const reportHash = 'sc-report-hash-2';
            const segmentId = 'sc-seg-2';
            const s = sig.signSubmitTask(vendorIdentity, nonce, {
                taskId: pad32(taskId2), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
            });
            const r = await post(vendorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId: taskId2, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
            });
            check('vendor submit #2 -> 200', r.status === 200, r.rawText);
            check('circuit accepted and stored the second task (result:true)', r.body?.result?.private?.result === true, JSON.stringify(r.body));
        }

        console.log('\n== 10. CORE TASK 22 ASSERTION: AUDITOR (different process, never submitted OR read this taskId) reads it IMMEDIATELY -- a genuine FIRST ever read of this key, anywhere ==');
        {
            const before = await get(auditorServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

            const r = await get(auditorServer.baseUrl, `/api/tasks/${taskId2}`);
            check('auditor (cross-process) first-ever GET on taskId2 -> 200', r.status === 200, r.rawText);
            check('auditor\'s GET returns the correct contractorId despite never having seen this task before',
                r.body?.contractorId === vendorKeyId, `got ${r.body?.contractorId} want ${vendorKeyId}`);
            check('auditor\'s GET segmentId matches', r.body?.segmentId === 'sc-seg-2', JSON.stringify(r.body));
            check('auditor\'s GET status matches', r.body?.status === 'PENDING', JSON.stringify(r.body));

            const after = await get(auditorServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
            check('TASK 22 WRITE-THROUGH: zero new getTaskStatus calls -- BEFORE this task, this exact scenario ' +
                '(nobody reads via GET between the write and this cross-process read) would have fallen all the way ' +
                'back to a paid circuit call (same as step 8 above); submitTask\'s own write-through already placed ' +
                'the correct PublicTaskRecord in the shared cache before responding, so even the FIRST ever read of ' +
                'this key, anywhere, is a shared hit',
                getTaskStatusAfter === getTaskStatusBefore, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);
        }

        // -----------------------------------------------------------------
        // Task 30: the PENDING_SETTLEMENT overlay, end to end, across
        // processes -- the actual deliverable this task's own BACKLOG.md
        // entry asks for: "a minimal demonstration... proving a second
        // reader sees the pending state before real settlement and sees
        // it converge (or roll back) afterward." VENDOR fires the real
        // write WITHOUT awaiting it (the ~20-30s settlement window this
        // whole task exists to paper over); AUDITOR -- a genuinely
        // different process that has never submitted or read this taskId,
        // same role step 10 above already established -- polls it DURING
        // that window.
        // -----------------------------------------------------------------
        const taskId3 = `sc-pend-${Date.now()}`;
        console.log(`\n== 11. TASK 30 CORE ASSERTION: AUDITOR (different process) sees taskId3's PENDING preview WHILE vendor's real write is still in flight ==`);
        {
            const nonce = nextNonce();
            const timestamp = 1950000300n;
            const status = 0; // PENDING
            const measurements = 'flow=10.4L/min;vibration=ok';
            const reportHash = 'sc-report-hash-3';
            const segmentId = 'sc-seg-3';
            const s = sig.signSubmitTask(vendorIdentity, nonce, {
                taskId: pad32(taskId3), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
            });

            // Deliberately NOT awaited here -- this is the real
            // ~20-30s commit-flush.js/enqueueAndAwaitSettlement round trip.
            // Awaiting it immediately would leave no window to observe the
            // PENDING state in at all.
            const postPromise = post(vendorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId: taskId3, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
            });

            // Enough time for the fast off-chain pre-check (fast-verify.js)
            // and the setPending() write-through to have run (both are
            // local/in-memory + one Redis SET -- milliseconds), nowhere
            // near enough for a real ~20-30s settlement to have landed.
            await sleep(3000);

            const before = await get(auditorServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

            const during = await get(auditorServer.baseUrl, `/api/tasks/${taskId3}`);
            check('auditor (cross-process) GET while the write is still in flight -> 200', during.status === 200, during.rawText);
            check('auditor sees the optimistic preview explicitly tagged pending:true',
                during.body?.pending === true, JSON.stringify(during.body));
            check('the pending preview already carries the real submitted data (contractorId/segmentId/status), not a placeholder',
                during.body?.contractorId === vendorKeyId && during.body?.segmentId === segmentId && during.body?.status === 'PENDING',
                JSON.stringify(during.body));

            const after = await get(auditorServer.baseUrl, '/api/debug/circuit-calls');
            const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
            check('the pending preview was served from the shared-cache overlay, not a real paid getTaskStatus circuit call',
                getTaskStatusAfter === getTaskStatusBefore, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);

            const r = await postPromise; // now wait for the real settlement to actually finish
            check('the real write itself still succeeds exactly as it did before this task', r.status === 200 && r.body?.result?.private?.result === true, r.rawText);

            const settled = await get(auditorServer.baseUrl, `/api/tasks/${taskId3}`);
            check('once settlement lands, the SAME cross-process reader converges to the real settled record',
                settled.status === 200 && settled.body?.pending === false && settled.body?.contractorId === vendorKeyId &&
                settled.body?.segmentId === segmentId && settled.body?.status === 'PENDING',
                JSON.stringify(settled.body));
        }
        console.log();

        // -----------------------------------------------------------------
        // Task 30: the rollback half -- a write that's going to FAIL
        // (never-approved caller: submitTask returns a clean `false`, see
        // server.js's own comment at that call site) must never leave a
        // PENDING preview behind. The fast off-chain pre-check's role-gate
        // sub-check (approvedContractors.member) correctly predicts this
        // BEFORE the write joins the commit queue, so no PENDING entry is
        // ever written at all here -- the attacker identity used below has
        // never been onboarded or approved on this contract.
        // -----------------------------------------------------------------
        console.log('\n== 12. TASK 30 ROLLBACK ASSERTION: a write the fast check predicts will fail never shows a pending preview ==');
        {
            const attackerIdentity = sig.deriveKeypairFromSeed(`shared-cache-attacker-${process.pid}-${Date.now()}`);
            const taskId4 = `sc-pend-fail-${Date.now()}`;
            const nonce = nextNonce();
            const timestamp = 1950000400n;
            const measurements = 'flow=0;vibration=unknown';
            const reportHash = 'sc-report-hash-4';
            const segmentId = 'sc-seg-4';
            const s = sig.signSubmitTask(attackerIdentity, nonce, {
                taskId: pad32(taskId4), segmentId: pad32(segmentId), timestamp, status: 0, reportHash: pad32(reportHash), measurements,
            });

            const postPromise = post(vendorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId: taskId4, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
            });

            await sleep(3000); // same window as section 11 -- the real call is still in flight (or already clean-failed)
            const during = await get(auditorServer.baseUrl, `/api/tasks/${taskId4}`);
            check('a never-approved caller\'s write never produces a pending preview, anywhere -- 404, not a fabricated optimistic record',
                during.status === 404, JSON.stringify(during.body));

            const r = await postPromise;
            check('the real call itself still completes and cleanly returns false (never-approved caller) -- unchanged from before this task',
                r.status === 200 && r.body?.result?.private?.result === false, r.rawText);

            const after = await get(auditorServer.baseUrl, `/api/tasks/${taskId4}`);
            check('after the clean-false outcome, the task still does not exist -- no stray pending entry was ever left behind to roll back',
                after.status === 404, JSON.stringify(after.body));
        }
    } finally {
        if (prevTtlEnv === undefined) delete process.env.SHARED_CACHE_TTL_MS;
        else process.env.SHARED_CACHE_TTL_MS = prevTtlEnv;

        console.log('\n== Tearing down admin/vendor/auditor servers (shared-cache live suite) ==');
        if (auditorServer) await auditorServer.stop();
        if (vendorServer) await vendorServer.stop();
        if (adminServer) await adminServer.stop();
        try { (await import('fs')).unlinkSync(sharedAddressFile); } catch { /* already cleaned up by a server.stop() */ }
    }

    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    (async () => {
        const { ensureStackUp } = await import('./lib/orchestrate.mjs');
        const { ensureRedisUp } = await import('./lib/orchestrate.mjs');
        await ensureStackUp();
        await ensureRedisUp();
        const mod = await runSharedCacheModuleSuite();
        console.log(`\n${mod.passCount} passed, ${mod.failCount} failed (shared-cache.mjs module suite)`);
        const live = await runSharedCacheLiveSuite();
        console.log(`\n${live.passCount} passed, ${live.failCount} failed (shared-cache.mjs live suite)`);
        const passCount = mod.passCount + live.passCount;
        const failCount = mod.failCount + live.failCount;
        process.exit(failCount > 0 ? 1 : 0);
    })();
}
