// tests/scale-test.mjs
//
// Task 3 ("Scale pressure-test"): drives ~100 sequential signed submitTask
// calls from ONE vendor wallet against the ALREADY-DEPLOYED, already-seeded
// contract (../deployed-address.json) -- the way a real operator actually
// uses this system (one long-lived wallet submitting one task after
// another against its one contract), not a fresh contract per op. This is
// a manual/one-off measurement run (spends real local DUST, takes real
// minutes), like tests/cost-model.mjs -- deliberately NOT wired into
// tests/run-all.mjs.
//
//   node tests/scale-test.mjs
//   SCALE_TEST_N=100 SCALE_TEST_PACING_MS=2000 node tests/scale-test.mjs
//
// Pre-funding strategy for the ~5-minute DUST-registration race (per the
// task brief -- "throttle or pre-fund so the run doesn't starve mid-way"):
// this run PRE-FUNDS, it does not throttle. Before the timed loop starts,
// it calls ensurePartiesReady(['vendor']) (wallets/ensure-funded.mjs,
// already proven in Task 4's cold-start work) -- a fast no-op in the
// common warm-chain case (vendor was already NIGHT-funded and
// DUST-registered by Task 1/fund-wallets.mjs), but if the podman stack was
// ever reset cold it funds + registers + waits for accrual ONCE, up front,
// before any of the 100 timed submits. Once DUST is flowing, the timed
// loop itself never rate-limits waiting for it again -- the PACING_MS
// delay between ops models realistic operator cadence (not a hot loop),
// not an accrual wait.
//
// Does NOT reconnect the vendor's server against the real
// deployed-address.json directly (that file's `stop()` path would unlink
// it on teardown via spawnFreshServer's cleanup). Instead it copies the
// real file's contents into a scratch address file first -- same contract
// ADDRESS, so the vendor server reconnects to the exact same live
// contract, but teardown only ever deletes the scratch copy.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { ensurePartiesReady } from '../wallets/ensure-funded.mjs';
import { loadParty } from '../wallets/parties.mjs';
import * as sig from '../api-server/signing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const REAL_ADDRESS_FILE = path.join(ROOT, 'deployed-address.json');
const TMP_DIR = path.join(__dirname, '.tmp');

const PORT = Number(process.env.SCALE_TEST_PORT || 4201);
const N = Number(process.env.SCALE_TEST_N || 100);
// "Realistic spacing": a real vendor crew files one maintenance report at
// a time, not in a hot loop -- this is the gap BETWEEN submits, on top of
// whatever the submit itself (proof gen + chain settle) takes.
const PACING_MS = Number(process.env.SCALE_TEST_PACING_MS || 2000);
const IDLE_BASELINE_MS = Number(process.env.SCALE_TEST_IDLE_MS || 60_000);
const SUCCESS_THRESHOLD = 0.95;
const RUN_TAG = process.env.SCALE_TEST_RUN_TAG || `${Date.now()}`;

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
    return { status: res.status, body: json, elapsedMs: Date.now() - t0 };
}

async function get(base, p) {
    const res = await fetch(`${base}${p}`);
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* keep {} */ }
    return { status: res.status, body: json };
}

async function readBalance(base) {
    const r = await get(base, '/api/wallet/balance');
    if (r.status !== 200 || !r.body.dust) {
        throw new Error(`/api/wallet/balance on ${base} failed: ${JSON.stringify(r.body)}`);
    }
    return { dust: BigInt(r.body.dust), night: BigInt(r.body.night), observedAt: r.body.observedAt };
}

function percentile(sortedAsc, p) {
    if (sortedAsc.length === 0) return null;
    const idx = Math.min(sortedAsc.length - 1, Math.ceil((p / 100) * sortedAsc.length) - 1);
    return sortedAsc[Math.max(0, idx)];
}

async function main() {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    console.log(`== Task 3: Scale pressure-test -- ${N} sequential signed submitTask calls, one vendor wallet ==`);
    console.log(`pacing: ${PACING_MS}ms between submits  (run tag: ${RUN_TAG})`);

    if (!fs.existsSync(REAL_ADDRESS_FILE)) {
        throw new Error(`${REAL_ADDRESS_FILE} not found -- deploy+seed a contract first (see NOTES.md).`);
    }
    const scratchAddressFile = path.join(TMP_DIR, `deployed-address.scale-test-${process.pid}-${Date.now()}.json`);
    fs.copyFileSync(REAL_ADDRESS_FILE, scratchAddressFile);
    const realRecord = JSON.parse(fs.readFileSync(REAL_ADDRESS_FILE, 'utf8'));
    console.log(`Reconnecting to the real, already-seeded contract at ${realRecord.address}`);
    console.log(`(scratch address-file copy for this run: ${scratchAddressFile} -- original left untouched)`);

    console.log('\n-- Pre-fund check (vendor only; no-op if already funded+registered) --');
    await ensurePartiesReady(['vendor'], { dustTimeoutMs: 5 * 60_000, nightTimeoutMs: 2 * 60_000 });

    const vendor = loadParty('vendor');
    console.log(`Vendor identity: keyId=${vendor.keyId}  address=${vendor.address}`);

    let server;
    const perOp = [];
    try {
        console.log(`\n-- Starting vendor-only api-server on :${PORT} (REDEPLOY=false, reconnect) --`);
        server = await spawnFreshServer({
            port: PORT,
            walletSeed: vendor.seedHex,
            dbName: `midnight-level-db-vendor-scale-${process.pid}`,
            addressFile: scratchAddressFile,
            redeploy: false,
        });
        console.log(`vendor server up: ${server.baseUrl}`);

        let nonceCounter = BigInt(Date.now());
        const nextNonce = () => (nonceCounter += 1n);

        const startBalance = await readBalance(server.baseUrl);
        console.log(`\nStart balance: dust=${startBalance.dust}  night=${startBalance.night}`);

        const runStart = Date.now();

        for (let i = 1; i <= N; i++) {
            const taskId = `SCALE-${RUN_TAG}-${String(i).padStart(4, '0')}`;
            const segmentId = 'PL-SCALE-PressureTest';
            const timestamp = BigInt(Math.floor(Date.now() / 1000));
            const status = 0; // PENDING -- these are synthetic load-test records, not real demo narrative
            const reportHash = sha256Tag(`${taskId}|scale-pressure-test`);
            const measurements = `Scale pressure-test submission #${i}/${N}, run ${RUN_TAG}.`;

            const nonce = nextNonce();
            const s = sig.signSubmitTask(vendor.identity, nonce, {
                taskId: pad32(taskId), segmentId: pad32(segmentId), timestamp, status,
                reportHash: pad32(reportHash), measurements,
            });

            let attempt = 0;
            let r;
            const opStart = Date.now();
            // Retry transient failures (not logic rejections) up to 3 attempts --
            // nonce is strictly increasing per attempt so a retry after a real
            // failure is never a false "replay" rejection.
            while (true) {
                attempt++;
                r = await post(server.baseUrl, '/api/tasks', {
                    ...sigFields(s),
                    taskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING',
                    reportHash, detailedMeasurements: measurements,
                });
                if (r.status === 200 || attempt >= 3) break;
                console.log(`  [retry] #${i} attempt ${attempt} failed (HTTP ${r.status}): ${JSON.stringify(r.body)} -- retrying in 3s`);
                await sleep(3000);
            }
            const elapsedMs = Date.now() - opStart;
            const ok = r.status === 200;
            const bal = await readBalance(server.baseUrl);

            perOp.push({
                i, taskId, httpStatus: r.status, elapsedMs, attempts: attempt, ok,
                error: ok ? '' : JSON.stringify(r.body),
                dust: bal.dust.toString(), night: bal.night.toString(), observedAt: new Date().toISOString(),
            });
            console.log(`  [${i}/${N}] ${taskId}  HTTP ${r.status}  ${elapsedMs}ms  attempts=${attempt}  dust=${bal.dust}  ${ok ? 'OK' : 'FAIL'}`);

            if (i < N) await sleep(PACING_MS);
        }

        const runEnd = Date.now();
        const endBalance = await readBalance(server.baseUrl);
        const totalWallMs = runEnd - runStart;
        console.log(`\nEnd balance: dust=${endBalance.dust}  night=${endBalance.night}`);
        console.log(`Total wall time for ${N} submits: ${totalWallMs}ms (${(totalWallMs / 1000).toFixed(1)}s)`);

        console.log(`\n-- Idle accrual baseline (${IDLE_BASELINE_MS}ms, no tx in flight, same vendor wallet) --`);
        const idleStart = await readBalance(server.baseUrl);
        await sleep(IDLE_BASELINE_MS);
        const idleEnd = await readBalance(server.baseUrl);
        const idleDeltaDust = idleEnd.dust - idleStart.dust;
        const idleRatePerMs = Number(idleDeltaDust) / IDLE_BASELINE_MS;
        console.log(`  idle: dust ${idleStart.dust} -> ${idleEnd.dust}  (+${idleDeltaDust} over ${IDLE_BASELINE_MS}ms => ${idleRatePerMs.toFixed(2)} raw/ms)`);

        const rawDeltaTotal = endBalance.dust - startBalance.dust;
        const expectedIdleAccrualOverRun = BigInt(Math.round(idleRatePerMs * totalWallMs));
        const correctedConsumedTotal = expectedIdleAccrualOverRun - rawDeltaTotal;

        const okOps = perOp.filter((o) => o.ok);
        const latencies = okOps.map((o) => o.elapsedMs).sort((a, b2) => a - b2);
        const mean = latencies.length ? latencies.reduce((a, c) => a + c, 0) / latencies.length : null;
        const p95 = percentile(latencies, 95);
        const successRate = perOp.filter((o) => o.ok).length / perOp.length;

        const summary = {
            runTag: RUN_TAG,
            n: N,
            pacingMs: PACING_MS,
            totalWallMs,
            successCount: okOps.length,
            failCount: perOp.length - okOps.length,
            successRate,
            meanLatencyMs: mean,
            p95LatencyMs: p95,
            minLatencyMs: latencies[0] ?? null,
            maxLatencyMs: latencies[latencies.length - 1] ?? null,
            dustStart: startBalance.dust.toString(),
            dustEnd: endBalance.dust.toString(),
            rawDeltaTotal: rawDeltaTotal.toString(),
            idleRatePerMs,
            idleBaselineMs: IDLE_BASELINE_MS,
            correctedConsumedTotal: correctedConsumedTotal.toString(),
            correctedConsumedPerOp: okOps.length ? (correctedConsumedTotal / BigInt(okOps.length)).toString() : null,
        };

        console.log('\n== SUMMARY ==');
        console.log(JSON.stringify(summary, null, 2));

        console.log('\n== Per-op CSV (chart-ready) ==');
        const csvHeader = 'op_index,task_id,http_status,elapsed_ms,attempts,ok,dust_balance,night_balance,observed_at';
        const csvRows = perOp.map((o) =>
            [o.i, o.taskId, o.httpStatus, o.elapsedMs, o.attempts, o.ok ? 1 : 0, o.dust, o.night, o.observedAt].join(',')
        );
        const csv = [csvHeader, ...csvRows].join('\n');
        console.log(csv);

        const outJson = path.join(TMP_DIR, `scale-test-results-${RUN_TAG}.json`);
        const outCsv = path.join(TMP_DIR, `scale-test-results-${RUN_TAG}.csv`);
        fs.writeFileSync(outJson, JSON.stringify({ summary, perOp }, null, 2));
        fs.writeFileSync(outCsv, csv);
        console.log(`\nRaw results written to:\n  ${outJson}\n  ${outCsv}`);

        if (successRate < SUCCESS_THRESHOLD) {
            console.error(`\nFAIL: success rate ${(successRate * 100).toFixed(1)}% is below the ${SUCCESS_THRESHOLD * 100}% threshold.`);
            process.exitCode = 1;
        } else {
            console.log(`\nPASS: success rate ${(successRate * 100).toFixed(1)}% >= ${SUCCESS_THRESHOLD * 100}% threshold.`);
        }
    } finally {
        console.log('\n-- Tearing down vendor server --');
        if (server) await server.stop();
        try { fs.unlinkSync(scratchAddressFile); } catch { /* spawnFreshServer.stop() already removes it */ }
    }
}

main().catch((e) => {
    console.error('SCALE PRESSURE-TEST FAILED:', e);
    process.exit(1);
});
