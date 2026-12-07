// tests/mixed-load-test.mjs
//
// Task 7 ("Mixed read+write load test"): cost-model.md and Task 3's
// scale-test.mjs only ever measured pure sequential WRITES from one vendor
// wallet. Real deployments are mixed: a contractor's server writing
// submitTask while one or more managers'/auditors' OWN servers poll
// GET /api/tasks/:taskId concurrently. Task 6's read-model cache
// (api-server/read-model.js) is an in-memory Map scoped to a single
// server PROCESS, populated only by that same process's own successful
// submitTask calls -- so this test's central question is architectural,
// not probabilistic: does a read from a DIFFERENT party's server process
// ever see a cache hit, or does it always fall back to the paid
// getTaskStatus circuit path, even under concurrent load? And does
// hammering the chain with concurrent paid reads+writes change the
// per-op latency measured sequentially in Task 3?
//
// This is a manual/one-off measurement script, like cost-model.mjs /
// scale-test.mjs / measure-read-latency.mjs -- NOT wired into
// tests/run-all.mjs (spends real local DUST, takes several real minutes).
//
//   node tests/mixed-load-test.mjs
//   MIXED_TEST_N=12 MIXED_TEST_WRITE_PACING_MS=2000 MIXED_TEST_READ_PACING_MS=300 node tests/mixed-load-test.mjs
//
// Topology (mirrors tests/three-party.mjs's three-real-wallet pattern):
//   admin   -- deploys a fresh scratch contract, bootstraps itself, approves
//              vendor as a contractor. One-time setup, not part of the
//              measured mixed window.
//   vendor  -- the contractor. Writes N submitTask calls, sequentially
//              (per-signer nonce ordering requires this -- see
//              api-server/signing.js). ALSO doubles as the "manager reading
//              its own contractor's dashboard from the same server" case --
//              i.e. the SAME-PROCESS read path Task 6's cache targets.
//   auditor -- a second party's OWN server process, reconnected to the SAME
//              contract. Never writes anything in the main loop. Polls
//              GET /api/tasks/:taskId throughout the vendor's write window
//              -- the CROSS-PROCESS read path: a manager/auditor checking
//              status from their own machine, not the contractor's.
//
// GET /api/tasks/:taskId takes no signature (read-only, unauthenticated by
// design), so using the auditor's already-provisioned wallet/server here is
// just a convenient second process -- nothing about this test exercises
// auditor-only permissions.
//
// Cache-hit vs. paid-fallback is NOT inferred from latency thresholds --
// it's read directly off GET /api/debug/circuit-calls (Task 6 test
// instrumentation: counts real getTaskStatus circuit invocations per
// process). A read is a FALLBACK iff that process's getTaskStatus counter
// incremented across the read; otherwise it was a cache HIT.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { ensurePartiesReady } from '../wallets/ensure-funded.mjs';
import { ensureSeed } from '../wallets/parties.mjs';
import * as sig from '../api-server/signing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.tmp');

const ADMIN_PORT = Number(process.env.MIXED_TEST_ADMIN_PORT || 4301);
const VENDOR_PORT = Number(process.env.MIXED_TEST_VENDOR_PORT || 4302);
const AUDITOR_PORT = Number(process.env.MIXED_TEST_AUDITOR_PORT || 4303);

const N_WRITES = Number(process.env.MIXED_TEST_N || 12);
const WRITE_PACING_MS = Number(process.env.MIXED_TEST_WRITE_PACING_MS || 2000);
const READ_PACING_MS = Number(process.env.MIXED_TEST_READ_PACING_MS || 300);
const IDLE_BASELINE_MS = Number(process.env.MIXED_TEST_IDLE_MS || 60_000);
const RUN_TAG = process.env.MIXED_TEST_RUN_TAG || `${Date.now()}`;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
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
function sha256Tag(s) {
    return 'sha256-' + crypto.createHash('sha256').update(s).digest('hex').slice(0, 20);
}

async function post(base, p, body) {
    const t0 = Date.now();
    const res = await fetch(`${base}${p}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* keep {} */ }
    return { status: res.status, body: json, rawText: text, elapsedMs: Date.now() - t0 };
}

async function get(base, p) {
    const t0 = Date.now();
    const res = await fetch(`${base}${p}`);
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* keep {} */ }
    return { status: res.status, body: json, rawText: text, elapsedMs: Date.now() - t0 };
}

async function circuitCallCounts(base) {
    const r = await get(base, '/api/debug/circuit-calls');
    return r.body.circuitCalls || {};
}

async function readBalance(base) {
    const r = await get(base, '/api/wallet/balance');
    if (r.status !== 200 || !r.body.dust) {
        throw new Error(`/api/wallet/balance on ${base} failed: ${JSON.stringify(r.body)}`);
    }
    return { dust: BigInt(r.body.dust), night: BigInt(r.body.night) };
}

// Classifies one GET /api/tasks/:taskId call as a cache HIT or a paid
// FALLBACK by diffing this server's own getTaskStatus circuit-call counter
// immediately before/after -- not by guessing from latency.
//
// Retries a transient non-200/404 response up to 3 attempts (same
// transient-failure-tolerance convention tests/three-party.mjs's post()
// and tests/scale-test.mjs's submit loop already use for writes) -- under
// genuinely concurrent read+write load against the local node/indexer, a
// paid getTaskStatus fallback can occasionally come back a bare 500
// instead of settling (observed once in this task's own smoke-testing,
// not reproduced on a repeat run -- see NOTES.md). `attempts` is recorded
// either way: a transient-failure-then-recover is real "concurrent load"
// data, not noise to hide.
async function classifiedRead(base, taskId, label) {
    const before = await circuitCallCounts(base);
    let r, attempt = 0;
    const totalElapsedStart = Date.now();
    while (true) {
        attempt++;
        r = await get(base, `/api/tasks/${taskId}`);
        if (r.status === 200 || r.status === 404 || attempt >= 3) break;
        console.log(`    [retry] ${label} ${taskId} attempt ${attempt} failed (HTTP ${r.status}): ${r.rawText} -- retrying in 3s`);
        await sleep(3000);
    }
    const after = await circuitCallCounts(base);
    const fellBack = (after.getTaskStatus || 0) > (before.getTaskStatus || 0);
    const totalElapsedMs = Date.now() - totalElapsedStart;
    return {
        label, taskId, status: r.status, elapsedMs: r.elapsedMs, totalElapsedMs, attempts: attempt,
        fellBack, ok: r.status === 200, error: r.status === 200 ? '' : (r.body?.error || r.rawText),
    };
}

function percentile(sortedAsc, p) {
    if (sortedAsc.length === 0) return null;
    const idx = Math.min(sortedAsc.length - 1, Math.ceil((p / 100) * sortedAsc.length) - 1);
    return sortedAsc[Math.max(0, idx)];
}

function stats(values) {
    const sorted = [...values].sort((a, c) => a - c);
    const mean = sorted.length ? sorted.reduce((a, c) => a + c, 0) / sorted.length : null;
    return {
        n: sorted.length,
        mean,
        p95: percentile(sorted, 95),
        min: sorted[0] ?? null,
        max: sorted[sorted.length - 1] ?? null,
    };
}

async function main() {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    console.log(`== Task 7: Mixed read+write load test (run tag: ${RUN_TAG}) ==`);
    console.log(`writes: ${N_WRITES} (vendor, ${WRITE_PACING_MS}ms pacing)  read-poll pacing: ${READ_PACING_MS}ms`);

    const adminSeed = ensureSeed('admin');
    const vendorSeed = ensureSeed('vendor');
    const auditorSeed = ensureSeed('auditor');
    const adminIdentity = sig.deriveKeypairFromSeed(adminSeed);
    const vendorIdentity = sig.deriveKeypairFromSeed(vendorSeed);

    console.log('\n-- Pre-fund check (admin/vendor/auditor; no-op if already funded+registered) --');
    await ensurePartiesReady(['admin', 'vendor', 'auditor'], { dustTimeoutMs: 5 * 60_000, nightTimeoutMs: 2 * 60_000 });

    const sharedAddressFile = path.join(TMP_DIR, `deployed-address.mixed-test-${process.pid}-${RUN_TAG}.json`);

    let adminServer, vendorServer, auditorServer;
    const writeOps = [];
    const sameProcessReads = [];
    const crossProcessReads = [];
    const raceReads = [];

    try {
        console.log('\n-- Setup: admin deploys fresh scratch contract, bootstraps, approves vendor --');
        adminServer = await spawnFreshServer({
            port: ADMIN_PORT, walletSeed: adminSeed,
            dbName: `midnight-level-db-admin-mixed-${process.pid}`,
            addressFile: sharedAddressFile, redeploy: true,
        });
        console.log(`  admin server up: ${adminServer.baseUrl}`);

        let nonceCounter = BigInt(Date.now());
        const nextNonce = () => (nonceCounter += 1n);

        const deployR = await post(adminServer.baseUrl, '/api/deploy', {});
        if (deployR.status !== 200) throw new Error(`deploy failed: ${deployR.rawText}`);
        console.log(`  deploy -> 200, address=${deployR.body.address} (${deployR.elapsedMs}ms)`);

        {
            const s = sig.signBootstrap(adminIdentity, nextNonce());
            const r = await post(adminServer.baseUrl, '/api/admin/bootstrap', sigFields(s));
            if (r.status !== 200) throw new Error(`bootstrap failed: ${r.rawText}`);
            console.log(`  bootstrapAdmin -> 200 (${r.elapsedMs}ms)`);
        }
        {
            const s = sig.signAddContractor(adminIdentity, nextNonce(), vendorIdentity.pkX, vendorIdentity.pkY);
            const r = await post(adminServer.baseUrl, '/api/contractors', {
                ...sigFields(s), vendorPubKeyX: b(vendorIdentity.pkX), vendorPubKeyY: b(vendorIdentity.pkY),
            });
            if (r.status !== 200) throw new Error(`addContractor failed: ${r.rawText}`);
            console.log(`  addContractor(vendor) -> 200 (${r.elapsedMs}ms)`);
        }

        console.log('\n-- Spawning vendor + auditor servers, both reconnecting to the same contract --');
        vendorServer = await spawnFreshServer({
            port: VENDOR_PORT, walletSeed: vendorSeed,
            dbName: `midnight-level-db-vendor-mixed-${process.pid}`,
            addressFile: sharedAddressFile, redeploy: false,
        });
        console.log(`  vendor server up: ${vendorServer.baseUrl}`);
        auditorServer = await spawnFreshServer({
            port: AUDITOR_PORT, walletSeed: auditorSeed,
            dbName: `midnight-level-db-auditor-mixed-${process.pid}`,
            addressFile: sharedAddressFile, redeploy: false,
        });
        console.log(`  auditor server up: ${auditorServer.baseUrl}`);

        const vendorStartBalance = await readBalance(vendorServer.baseUrl);
        const auditorStartBalance = await readBalance(auditorServer.baseUrl);
        const measuredWindowStartMs = Date.now();
        console.log(`  vendor start balance: dust=${vendorStartBalance.dust}`);
        console.log(`  auditor start balance: dust=${auditorStartBalance.dust}`);

        async function submitVendorTask(i, tag) {
            const taskId = `MIXED-${RUN_TAG}-${tag}-${String(i).padStart(4, '0')}`;
            const segmentId = 'PL-MIXED-LoadTest';
            const timestamp = BigInt(Math.floor(Date.now() / 1000));
            const status = 0; // PENDING
            const reportHash = sha256Tag(`${taskId}|mixed-load-test`);
            const measurements = `Mixed load-test submission ${tag}#${i}, run ${RUN_TAG}.`;
            const s = sig.signSubmitTask(vendorIdentity, nextNonce(), {
                taskId: pad32(taskId), segmentId: pad32(segmentId), timestamp, status,
                reportHash: pad32(reportHash), measurements,
            });
            const r = await post(vendorServer.baseUrl, '/api/tasks', {
                ...sigFields(s), taskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING',
                reportHash, detailedMeasurements: measurements,
            });
            return { taskId, r };
        }

        // -----------------------------------------------------------------
        // Step 1: the literal race -- fire a write and, WITHOUT waiting for
        // it to finish, immediately fire a same-process read and a
        // cross-process read for that exact taskId. This is the sharpest
        // version of "does a read ever fall back under concurrent load":
        // the write hasn't even been acknowledged yet when the reads land.
        // -----------------------------------------------------------------
        console.log('\n-- Step 1: race test -- read both servers for a taskId mid-write, before the write ack lands --');
        {
            const writePromise = submitVendorTask(0, 'RACE');
            // Give the write a moment to actually be in flight (not finished
            // -- proof generation alone takes multiple seconds) before
            // firing the concurrent reads, so this is a genuine race, not an
            // accidental sequential read-after-write.
            await sleep(500);
            const raceTaskId = `MIXED-${RUN_TAG}-RACE-0000`;
            const [sameRead, crossRead] = await Promise.all([
                classifiedRead(vendorServer.baseUrl, raceTaskId, 'race-same-process'),
                classifiedRead(auditorServer.baseUrl, raceTaskId, 'race-cross-process'),
            ]);
            const { r: writeResult } = await writePromise;
            console.log(`  write (in flight during reads) -> ${writeResult.status} (ok=${writeResult.body?.result?.private?.result === true})`);
            console.log(`  same-process read during write -> HTTP ${sameRead.status} fellBack=${sameRead.fellBack} (${sameRead.elapsedMs}ms)`);
            console.log(`  cross-process read during write -> HTTP ${crossRead.status} fellBack=${crossRead.fellBack} (${crossRead.elapsedMs}ms)`);
            raceReads.push(sameRead, crossRead);
        }

        // -----------------------------------------------------------------
        // Step 2: the main mixed window -- N sequential vendor writes, with
        // TWO concurrent read-polling loops running for the entire
        // duration: one hitting the vendor's OWN server (same-process --
        // what Task 6's cache targets), one hitting the auditor's
        // independent server (cross-process -- what Task 6's cache does
        // NOT share across). Both loops only ever poll taskIds that have
        // ALREADY been confirmed written (round-robin), modeling a
        // dashboard re-checking status of known records while new ones
        // keep arriving -- not guessing at not-yet-written ones (that's
        // the already-documented "unknown taskId" 404 case from Task 6's
        // measure-read-latency.mjs).
        // -----------------------------------------------------------------
        console.log(`\n-- Step 2: mixed window -- ${N_WRITES} vendor writes concurrent with same-process + cross-process read polling --`);

        const confirmedTaskIds = [];
        let writingDone = false;

        async function writeLoop() {
            for (let i = 1; i <= N_WRITES; i++) {
                const opStart = Date.now();
                const { taskId, r } = await submitVendorTask(i, 'MAIN');
                const elapsedMs = Date.now() - opStart;
                const ok = r.status === 200 && r.body?.result?.private?.result === true;
                writeOps.push({ i, taskId, httpStatus: r.status, elapsedMs, ok });
                console.log(`  [write ${i}/${N_WRITES}] ${taskId} HTTP ${r.status} ${elapsedMs}ms ${ok ? 'OK' : 'FAIL'}`);
                if (ok) confirmedTaskIds.push(taskId);
                if (i < N_WRITES) await sleep(WRITE_PACING_MS);
            }
            writingDone = true;
        }

        async function readPollLoop(base, label, sink) {
            // Wait for the first confirmed write before polling anything.
            while (!writingDone && confirmedTaskIds.length === 0) await sleep(50);
            let idx = 0;
            while (!writingDone || idx < confirmedTaskIds.length) {
                if (confirmedTaskIds.length === 0) { await sleep(50); continue; }
                const taskId = confirmedTaskIds[idx % confirmedTaskIds.length];
                idx++;
                const result = await classifiedRead(base, taskId, label);
                sink.push(result);
                console.log(`  [read:${label}] ${taskId} HTTP ${result.status} fellBack=${result.fellBack} ${result.elapsedMs}ms`);
                if (!writingDone) await sleep(READ_PACING_MS);
            }
        }

        await Promise.all([
            writeLoop(),
            readPollLoop(vendorServer.baseUrl, 'same-process', sameProcessReads),
            readPollLoop(auditorServer.baseUrl, 'cross-process', crossProcessReads),
        ]);

        // A couple of tail reads after the write loop settles, same pattern
        // as Task 6's measure-read-latency.mjs "repeat read" checks.
        console.log('\n-- Tail reads (write loop finished, both servers idle otherwise) --');
        const lastTaskId = confirmedTaskIds[confirmedTaskIds.length - 1];
        if (lastTaskId) {
            const tailSame = await classifiedRead(vendorServer.baseUrl, lastTaskId, 'same-process-tail');
            const tailCross = await classifiedRead(auditorServer.baseUrl, lastTaskId, 'cross-process-tail');
            sameProcessReads.push(tailSame);
            crossProcessReads.push(tailCross);
            console.log(`  [tail same-process] ${lastTaskId} fellBack=${tailSame.fellBack} ${tailSame.elapsedMs}ms`);
            console.log(`  [tail cross-process] ${lastTaskId} fellBack=${tailCross.fellBack} ${tailCross.elapsedMs}ms`);
        }

        const vendorEndBalance = await readBalance(vendorServer.baseUrl);
        const auditorEndBalance = await readBalance(auditorServer.baseUrl);
        const measuredWindowMs = Date.now() - measuredWindowStartMs;
        console.log(`\nvendor end balance: dust=${vendorEndBalance.dust}`);
        console.log(`auditor end balance: dust=${auditorEndBalance.dust}`);
        console.log(`measured window (race test + main mixed window + tail reads): ${measuredWindowMs}ms`);

        // -----------------------------------------------------------------
        // Step 3: idle accrual baselines, one per wallet (vendor pays for
        // writes + any same-process fallback; auditor pays ONLY for its
        // cross-process fallback reads) -- same accrual-trap correction
        // methodology as cost-model.mjs/scale-test.mjs, applied per-wallet
        // since the two wallets have independent NIGHT holdings and
        // therefore independent accrual rates (even though they happened
        // to be identical in Task 3's run).
        // -----------------------------------------------------------------
        console.log(`\n-- Idle accrual baselines (${IDLE_BASELINE_MS}ms each, sequential, no tx in flight) --`);
        const vendorIdleStart = await readBalance(vendorServer.baseUrl);
        await sleep(IDLE_BASELINE_MS);
        const vendorIdleEnd = await readBalance(vendorServer.baseUrl);
        const vendorIdleRatePerMs = Number(vendorIdleEnd.dust - vendorIdleStart.dust) / IDLE_BASELINE_MS;
        console.log(`  vendor idle: +${vendorIdleEnd.dust - vendorIdleStart.dust} over ${IDLE_BASELINE_MS}ms => ${vendorIdleRatePerMs.toFixed(2)} raw/ms`);

        const auditorIdleStart = await readBalance(auditorServer.baseUrl);
        await sleep(IDLE_BASELINE_MS);
        const auditorIdleEnd = await readBalance(auditorServer.baseUrl);
        const auditorIdleRatePerMs = Number(auditorIdleEnd.dust - auditorIdleStart.dust) / IDLE_BASELINE_MS;
        console.log(`  auditor idle: +${auditorIdleEnd.dust - auditorIdleStart.dust} over ${IDLE_BASELINE_MS}ms => ${auditorIdleRatePerMs.toFixed(2)} raw/ms`);

        // -----------------------------------------------------------------
        // Summary
        // -----------------------------------------------------------------
        const okWrites = writeOps.filter((o) => o.ok);
        const writeLatencyStats = stats(okWrites.map((o) => o.elapsedMs));

        const sameHits = sameProcessReads.filter((r) => !r.fellBack && r.ok);
        const sameFallbacks = sameProcessReads.filter((r) => r.fellBack);
        const crossHits = crossProcessReads.filter((r) => !r.fellBack && r.ok);
        const crossFallbacks = crossProcessReads.filter((r) => r.fellBack);

        const sameHitLatency = stats(sameHits.map((r) => r.elapsedMs));
        const crossFallbackLatency = stats(crossFallbacks.map((r) => r.elapsedMs));

        // Accrual-corrected DUST actually spent, same methodology as
        // cost-model.mjs/scale-test.mjs: fee = (idle rate x measured
        // window) - raw delta. The window here is the FULL vendor/auditor
        // instrumented window (race test + main mixed window + tail
        // reads), not per-op -- vendor's raw delta over that window
        // reflects exactly 13 real submitTask calls (1 race + 12 main;
        // same-process cache-hit reads never touch the chain, so they
        // contribute zero cost to this window by construction), and
        // auditor's raw delta over the identical window reflects exactly
        // its crossProcessReads.length paid getTaskStatus fallbacks (it
        // never writes anything else).
        const vendorRawDelta = vendorEndBalance.dust - vendorStartBalance.dust;
        const auditorRawDelta = auditorEndBalance.dust - auditorStartBalance.dust;
        const vendorExpectedIdleAccrual = BigInt(Math.round(vendorIdleRatePerMs * measuredWindowMs));
        const auditorExpectedIdleAccrual = BigInt(Math.round(auditorIdleRatePerMs * measuredWindowMs));
        const vendorCorrectedConsumedTotal = vendorExpectedIdleAccrual - vendorRawDelta;
        const auditorCorrectedConsumedTotal = auditorExpectedIdleAccrual - auditorRawDelta;
        const vendorWriteCount = 1 /* race */ + okWrites.length;
        const vendorCorrectedPerWrite = vendorWriteCount ? vendorCorrectedConsumedTotal / BigInt(vendorWriteCount) : null;
        const auditorCorrectedPerFallbackRead = crossFallbacks.length ? auditorCorrectedConsumedTotal / BigInt(crossFallbacks.length) : null;

        const summary = {
            runTag: RUN_TAG,
            nWrites: N_WRITES,
            writePacingMs: WRITE_PACING_MS,
            readPacingMs: READ_PACING_MS,
            measuredWindowMs,
            race: raceReads.map((r) => ({ label: r.label, fellBack: r.fellBack, elapsedMs: r.elapsedMs, status: r.status })),
            writes: {
                attempted: writeOps.length,
                succeeded: okWrites.length,
                successRate: okWrites.length / writeOps.length,
                latencyMs: writeLatencyStats,
            },
            sameProcessReads: {
                total: sameProcessReads.length,
                hits: sameHits.length,
                fallbacks: sameFallbacks.length,
                hitRate: sameProcessReads.length ? sameHits.length / sameProcessReads.length : null,
                hitLatencyMs: sameHitLatency,
            },
            crossProcessReads: {
                total: crossProcessReads.length,
                hits: crossHits.length,
                fallbacks: crossFallbacks.length,
                fallbackRate: crossProcessReads.length ? crossFallbacks.length / crossProcessReads.length : null,
                fallbackLatencyMs: crossFallbackLatency,
            },
            dust: {
                vendorRawDelta: vendorRawDelta.toString(),
                auditorRawDelta: auditorRawDelta.toString(),
                vendorIdleRatePerMs,
                auditorIdleRatePerMs,
                vendorCorrectedConsumedTotal: vendorCorrectedConsumedTotal.toString(),
                auditorCorrectedConsumedTotal: auditorCorrectedConsumedTotal.toString(),
                vendorWriteCount,
                vendorCorrectedPerWrite: vendorCorrectedPerWrite !== null ? vendorCorrectedPerWrite.toString() : null,
                auditorFallbackReadCount: crossFallbacks.length,
                auditorCorrectedPerFallbackRead: auditorCorrectedPerFallbackRead !== null ? auditorCorrectedPerFallbackRead.toString() : null,
            },
        };

        console.log('\n== SUMMARY ==');
        console.log(JSON.stringify(summary, null, 2));

        const outJson = path.join(TMP_DIR, `mixed-load-test-results-${RUN_TAG}.json`);
        fs.writeFileSync(outJson, JSON.stringify({
            summary, writeOps, sameProcessReads, crossProcessReads, raceReads,
        }, null, 2));
        console.log(`\nRaw results written to:\n  ${outJson}`);

        const crossAlwaysFallsBack = crossProcessReads.length > 0 && crossFallbacks.length === crossProcessReads.length;
        const sameNeverFallsBackAfterConfirm = sameHits.length === sameProcessReads.length;
        console.log(`\nPASS CONDITIONS:`);
        console.log(`  writes succeeded >= 95%: ${(okWrites.length / writeOps.length) >= 0.95}`);
        console.log(`  every cross-process read fell back to the paid path: ${crossAlwaysFallsBack}`);
        console.log(`  every same-process read (post-confirm) was a cache hit: ${sameNeverFallsBackAfterConfirm}`);

        if ((okWrites.length / writeOps.length) < 0.95 || !crossAlwaysFallsBack) {
            process.exitCode = 1;
        }
    } finally {
        console.log('\n-- Tearing down servers --');
        if (vendorServer) await vendorServer.stop();
        if (auditorServer) await auditorServer.stop();
        if (adminServer) await adminServer.stop();
    }
}

main().catch((e) => {
    console.error('MIXED LOAD TEST FAILED:', e);
    process.exit(1);
});
