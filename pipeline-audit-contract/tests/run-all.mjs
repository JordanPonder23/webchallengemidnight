// tests/run-all.mjs
//
// Task 3 entry point: `npm test` (from tests/) or `node run-all.mjs` runs
// this. Orchestrates a cold start of the Midnight stack if needed, spawns a
// fresh, disposable api-server instance against a scratch contract, runs
// the full regression suite (tests/regression.mjs) against it, then tears
// the server down -- pass or fail. Exits non-zero on any failure so this
// is usable as a CI/backlog-task done-condition.

import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { ensureStackUp, assertStackIsDown, ensureRedisUp } from './lib/orchestrate.mjs';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { runRegressionSuite } from './regression.mjs';
import { runDebugLockdownSuite } from './debug-lockdown.mjs';
import { runThreePartySuite } from './three-party.mjs';
import { runSeedDemoSuite } from './seed-demo.mjs';
import { runReadModelSuite } from './read-model.mjs';
import { runContentStoreModuleSuite } from './content-store.mjs';
import { runCommitQueueSuite } from './commit-queue.mjs';
import { runReconciliationSuite } from './reconciliation.mjs';
import { runFastVerifySuite } from './fast-verify.mjs';
import { runSharedCacheModuleSuite, runSharedCacheLiveSuite } from './shared-cache.mjs';
import { runDerivedCacheModuleSuite, runDerivedCacheLiveSuite } from './derived-cache.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_PORT = Number(process.env.REGRESSION_TEST_PORT || 3099);

// Task 2's two suites (golden-vectors.mjs, task2-e2e.mjs) each call
// node:module's register() to install a global, process-wide module
// resolution hook with no "unregister" API (see task2-import-map-loader.mjs).
// Run each as its own disposable child `node` process rather than importing
// them into this process, so that hook can never leak into
// regression.mjs/three-party.mjs's run above. Each script prints its own
// "N passed, M failed" line and exits non-zero on failure; parse stdout for
// the summary so run-all.mjs's own final tally stays accurate.
function runAsChildProcess(scriptName) {
    return new Promise((resolve) => {
        const proc = spawn('node', [scriptName], { cwd: __dirname, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        proc.stdout.on('data', (c) => { const s = c.toString(); stdout += s; process.stdout.write(s); });
        proc.stderr.on('data', (c) => process.stderr.write(c));
        proc.on('exit', (code) => {
            const m = stdout.match(/(\d+) passed, (\d+) failed/);
            resolve({
                passCount: m ? Number(m[1]) : 0,
                failCount: code === 0 ? (m ? Number(m[2]) : 0) : Math.max(1, m ? Number(m[2]) : 1),
                failures: code === 0 ? [] : [`${scriptName} exited with code ${code}`],
            });
        });
    });
}

async function main() {
    // Task 6: pure unit test against api-server/read-model.js -- no live
    // stack, no server process, runs first since it's nearly free.
    console.log('== Running read-model suite (cache module unit test) ==\n');
    const rmResult = await runReadModelSuite();
    console.log(`\n${rmResult.passCount} passed, ${rmResult.failCount} failed (read-model.mjs)`);
    if (rmResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of rmResult.failures) console.log(`  - ${f}`);
    }

    // Task 29a: pure unit test against api-server/content-store.js -- an
    // isolated ':memory:' sqlite instance, no live stack, no server
    // process, grouped with read-model's own cheap unit suite above for
    // the same reason.
    console.log('== Running content-store suite (append-only/salt-uniqueness module unit test) ==\n');
    const csResult = await runContentStoreModuleSuite();
    console.log(`\n${csResult.passCount} passed, ${csResult.failCount} failed (content-store.mjs)`);
    if (csResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of csResult.failures) console.log(`  - ${f}`);
    }

    // Task 29c: pure module/orchestration unit suite against
    // api-server/commit-queue.js, api-server/dust-policy.js, and
    // api-server/commit-flush.js (against a fake chain backend) -- no
    // live stack, no server process, no DUST, grouped with content-store's
    // own cheap suite for the same reason.
    console.log('== Running commit-queue suite (durable queue + DUST decision rule + batched-flush orchestration unit test) ==\n');
    const cqResult = await runCommitQueueSuite();
    console.log(`\n${cqResult.passCount} passed, ${cqResult.failCount} failed (commit-queue.mjs)`);
    if (cqResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of cqResult.failures) console.log(`  - ${f}`);
    }

    // Task 29d: pure module-level unit suite against
    // api-server/reconciliation.js (fake ledger snapshot, real pure
    // wrapper circuits, no live stack) -- grouped with content-store's/
    // commit-queue's own cheap suites for the same reason.
    console.log('== Running reconciliation suite (mismatch detection, fake-ledger backend) ==\n');
    const rcResult = await runReconciliationSuite();
    console.log(`\n${rcResult.passCount} passed, ${rcResult.failCount} failed (reconciliation.mjs)`);
    if (rcResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of rcResult.failures) console.log(`  - ${f}`);
    }

    // Task 30: pure module-level unit suite against api-server/fast-verify.js
    // (real Schnorr-over-Jubjub crypto, fake ledger snapshot, no live
    // stack) -- grouped with content-store's/commit-queue's/
    // reconciliation's own cheap suites for the same reason.
    console.log('== Running fast-verify suite (off-chain signature+role pre-check unit test) ==\n');
    const fvResult = await runFastVerifySuite();
    console.log(`\n${fvResult.passCount} passed, ${fvResult.failCount} failed (fast-verify.mjs)`);
    if (fvResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of fvResult.failures) console.log(`  - ${f}`);
    }

    // Task 4: set ASSERT_COLD_START=1 to make this run PROVE the stack was
    // genuinely down before ensureStackUp's compose-up fallback touched it
    // -- otherwise "the cold-start path works" is unverifiable (the common
    // case is the stack already being warm, in which case the fallback is
    // never actually exercised). See lib/orchestrate.mjs's
    // assertStackIsDown().
    if (process.env.ASSERT_COLD_START === '1') {
        console.log('== Pre-flight (ASSERT_COLD_START=1): verifying the stack is genuinely down ==');
        await assertStackIsDown();
    }

    await ensureStackUp();
    // Task 9: the shared cache layer's backing store -- see
    // lib/orchestrate.mjs's ensureRedisUp() for the same cold-start
    // philosophy applied to it.
    await ensureRedisUp();

    // Task 9: pure module-level test against api-server/shared-cache.js --
    // real Redis, no Midnight stack, no server process, no DUST. Runs right
    // after read-model's own cheap unit suite for the same reason.
    console.log('== Running shared-cache module suite (cache-aside mechanics unit test) ==\n');
    const scModResult = await runSharedCacheModuleSuite();
    console.log(`\n${scModResult.passCount} passed, ${scModResult.failCount} failed (shared-cache.mjs module suite)`);
    if (scModResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of scModResult.failures) console.log(`  - ${f}`);
    }

    // Task 19: pure module-level test against api-server/derived-cache.js
    // and api-server/reverse-index.js -- real Redis, no Midnight stack, no
    // server process, no DUST. Grouped with shared-cache's own module
    // suite for the same "cheap, run it early" reason.
    console.log('== Running derived-cache module suite (cache-tagging + reverse-index mechanics unit test) ==\n');
    const dcModResult = await runDerivedCacheModuleSuite();
    console.log(`\n${dcModResult.passCount} passed, ${dcModResult.failCount} failed (derived-cache.mjs module suite)`);
    if (dcModResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of dcModResult.failures) console.log(`  - ${f}`);
    }

    console.log(`== Starting a fresh, disposable api-server on port ${TEST_PORT} ==`);
    const server = await spawnFreshServer({ port: TEST_PORT });
    console.log(`   Up. Base URL: ${server.baseUrl}\n`);

    let result;
    try {
        result = await runRegressionSuite(server.baseUrl);
    } catch (err) {
        console.error('\nRegression suite crashed:', err);
        const { stdout, stderr } = server.getLogs();
        console.error('--- api-server stdout (tail) ---\n' + stdout.slice(-4000));
        console.error('--- api-server stderr (tail) ---\n' + stderr.slice(-4000));
        await server.stop();
        process.exit(1);
    }

    await server.stop();

    const { passCount, failCount, failures } = result;
    console.log(`\n${passCount} passed, ${failCount} failed (regression.mjs)`);
    if (failCount > 0) {
        console.log('Failed checks:');
        for (const f of failures) console.log(`  - ${f}`);
    }

    // Debug endpoint lockdown (fork summary §6.2): proves /api/debug/*
    // (including the tamper primitive regression.mjs above just exercised
    // with DEBUG_MODE=1) 404s with DEBUG_MODE unset, and is reachable again
    // with it set. Spawns its own two disposable servers; see
    // tests/debug-lockdown.mjs.
    console.log(`\n== Running debug-lockdown suite (/api/debug/* gated behind DEBUG_MODE) ==\n`);
    let dlResult;
    try {
        dlResult = await runDebugLockdownSuite();
    } catch (err) {
        console.error('\nDebug-lockdown suite crashed:', err);
        process.exit(1);
    }
    console.log(`\n${dlResult.passCount} passed, ${dlResult.failCount} failed (debug-lockdown.mjs)`);
    if (dlResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of dlResult.failures) console.log(`  - ${f}`);
    }

    // Task 1: "three-party reality" -- genuinely distinct admin/vendor/
    // auditor WALLETS (own process, own WALLET_SEED), not just distinct
    // Schnorr keys under one shared wallet. Spawns/tears down its own three
    // servers; see tests/three-party.mjs.
    console.log(`\n== Running three-party suite (distinct admin/vendor/auditor wallets) ==\n`);
    let tpResult;
    try {
        tpResult = await runThreePartySuite();
    } catch (err) {
        console.error('\nThree-party suite crashed:', err);
        process.exit(1);
    }
    console.log(`\n${tpResult.passCount} passed, ${tpResult.failCount} failed (three-party.mjs)`);
    if (tpResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of tpResult.failures) console.log(`  - ${f}`);
    }

    // Task 9: live, multi-process proof that the shared cache actually
    // works end-to-end -- a second reader on a DIFFERENT api-server process
    // gets a shared-cache hit (zero new getTaskStatus calls) after a first
    // reader populates it, and a write (discloseTaskDetails) evicts that
    // entry so the next read genuinely re-fetches. Grouped here with
    // three-party.mjs since both are multi-process live suites reusing the
    // same admin/vendor/auditor wallet setup. See tests/shared-cache.mjs.
    console.log(`\n== Running shared-cache live suite (cross-process shared-cache hit + write-eviction) ==\n`);
    let scLiveResult;
    try {
        scLiveResult = await runSharedCacheLiveSuite();
    } catch (err) {
        console.error('\nShared-cache live suite crashed:', err);
        process.exit(1);
    }
    console.log(`\n${scLiveResult.passCount} passed, ${scLiveResult.failCount} failed (shared-cache.mjs live suite)`);
    if (scLiveResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of scLiveResult.failures) console.log(`  - ${f}`);
    }

    // Task 19: live, multi-process proof that derived-view cache-tagging
    // actually works end-to-end -- a cross-process reader with no local
    // read-model entry gets a FREE shared hit on a derived segment-tasks
    // view another process assembled, then a lifecycle cascade
    // (/api/identity-status deactivating the contractor who submitted
    // every task in that segment) forces that reader's next read all the
    // way back to real paid getTaskStatus calls. Grouped here with
    // shared-cache's own live suite for the same reasons. See
    // tests/derived-cache.mjs.
    console.log(`\n== Running derived-cache live suite (cross-process derived-view hit + lifecycle-cascade eviction) ==\n`);
    let dcLiveResult;
    try {
        dcLiveResult = await runDerivedCacheLiveSuite();
    } catch (err) {
        console.error('\nDerived-cache live suite crashed:', err);
        process.exit(1);
    }
    console.log(`\n${dcLiveResult.passCount} passed, ${dcLiveResult.failCount} failed (derived-cache.mjs live suite)`);
    if (dcLiveResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of dcLiveResult.failures) console.log(`  - ${f}`);
    }

    // Task 2: "Kill the GUI's server-side signing compromise" -- golden
    // vectors (browser signing math vs api-server/signing.js, bit-exact)
    // and a full end-to-end browser-signed disclose with a server-log
    // key-material check. Each runs as its own child process -- see the
    // comment on runAsChildProcess() above for why.
    // Task 2: "Demo-data seeding script" -- spawns its own fresh scratch
    // server/contract/manifest (never touches a real demo world), proves
    // seed-demo.mjs's three done-criteria: >=10 tasks/>=3 statuses on a
    // fresh seed, zero duplicate inserts on a re-run, and a believable
    // disclosed private report. ~35 real circuit calls (bootstrap + 2
    // onboards + 3 addContractor + 11 submitTask, run TWICE for the
    // idempotency check, + 1 disclose) at ~15-20s/call observed -- this is
    // the single longest suite here, budget ~10-12 minutes for it alone.
    console.log(`\n== Running seed-demo suite (demo-data seeding script) ==\n`);
    let sdResult;
    try {
        sdResult = await runSeedDemoSuite();
    } catch (err) {
        console.error('\nSeed-demo suite crashed:', err);
        process.exit(1);
    }
    console.log(`\n${sdResult.passCount} passed, ${sdResult.failCount} failed (seed-demo.mjs)`);
    if (sdResult.failCount > 0) {
        console.log('Failed checks:');
        for (const f of sdResult.failures) console.log(`  - ${f}`);
    }

    console.log(`\n== Running golden-vectors suite (browser signing path vs signing.js) ==\n`);
    const gvResult = await runAsChildProcess('golden-vectors.mjs');
    console.log(`\n${gvResult.passCount} passed, ${gvResult.failCount} failed (golden-vectors.mjs)`);

    console.log(`\n== Running Task 2 end-to-end suite (browser-signed disclose, zero server key material) ==\n`);
    const t2Result = await runAsChildProcess('task2-e2e.mjs');
    console.log(`\n${t2Result.passCount} passed, ${t2Result.failCount} failed (task2-e2e.mjs)`);

    // Task 31: same disposable-child-process reasoning as task2-e2e.mjs
    // above (register()'s loader hook has no "unregister" API) -- proves
    // vendor-console's real submitTask form (browser-signing path, Task
    // 30's PENDING overlay, both documented rollback cases) against a
    // live disposable api-server + chain, not just a code-reading argument
    // that it should work. See NOTES.md ("Task 31") for the full writeup.
    console.log(`\n== Running Task 31 end-to-end suite (vendor-console optimistic submitTask, Task 30 overlay) ==\n`);
    const t31Result = await runAsChildProcess('task31-vendor-console-e2e.mjs');
    console.log(`\n${t31Result.passCount} passed, ${t31Result.failCount} failed (task31-vendor-console-e2e.mjs)`);

    const totalPass = rmResult.passCount + csResult.passCount + cqResult.passCount + rcResult.passCount + fvResult.passCount + scModResult.passCount + dcModResult.passCount + passCount + dlResult.passCount + tpResult.passCount +
        scLiveResult.passCount + dcLiveResult.passCount + sdResult.passCount + gvResult.passCount + t2Result.passCount + t31Result.passCount;
    const totalFail = rmResult.failCount + csResult.failCount + cqResult.failCount + rcResult.failCount + fvResult.failCount + scModResult.failCount + dcModResult.failCount + failCount + dlResult.failCount + tpResult.failCount +
        scLiveResult.failCount + dcLiveResult.failCount + sdResult.failCount + gvResult.failCount + t2Result.failCount + t31Result.failCount;
    console.log(`\n== TOTAL: ${totalPass} passed, ${totalFail} failed ==`);
    process.exit(totalFail > 0 ? 1 : 0);
}

main().catch((err) => {
    console.error('Fatal error running regression suite:', err);
    process.exit(1);
});
