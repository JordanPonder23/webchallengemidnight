// tests/measure-shared-cache-latency.mjs
//
// Task 9 ("shared, write-invalidated cache layer"): one-off measurement
// script, same category as measure-read-latency.mjs/cost-model.mjs --
// spends a few real paid circuit calls, NOT wired into run-all.mjs.
// Produces the "shared-cache hit, cross-process" latency number cited in
// cost-model.md's "Reads" section.
//
// Setup: server A (wallet "a") deploys, bootstraps itself admin, approves
// itself a contractor, submits a task, then reads it once (process-cache
// hit on A, which populates the SHARED cache). Server B (a SEPARATE
// process, SEPARATE wallet, reconnected to the SAME contract, with NO
// process-cache entry for this taskId) then reads the same taskId twice --
// this is the number Task 7 measured as "15/15 fell back to the paid path,
// 100% of the time" before this task existed. After this task, B's read
// should be a shared-cache hit instead.
//
//   node tests/measure-shared-cache-latency.mjs

import { spawnFreshServer } from './lib/spawn-server.mjs';
import * as sig from '../api-server/signing.js';
import { ensureSeed } from '../wallets/parties.mjs';
import { ensurePartiesReady } from '../wallets/ensure-funded.mjs';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const PORT_A = Number(process.env.MEASURE_SHARED_CACHE_PORT_A || 4301);
const PORT_B = Number(process.env.MEASURE_SHARED_CACHE_PORT_B || 4302);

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

async function post(base, p, body) {
    const t0 = Date.now();
    const res = await fetch(`${base}${p}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body, (k, v) => (typeof v === 'bigint' ? v.toString() : v)),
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

async function main() {
    const addressFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp',
        `deployed-address.measure-shared-cache-${process.pid}-${Date.now()}.json`);
    fs.mkdirSync(path.dirname(addressFile), { recursive: true });

    // B reuses the long-lived, already-funded "auditor" wallet
    // (wallets/parties.mjs) so it's a genuinely distinct on-chain wallet
    // from A's default shared dev seed -- a real second process, not just a
    // second port. B never pays for anything in this script (every read
    // should be a shared-cache hit), so this isn't strictly required for
    // DUST reasons, only for "this is honestly two different wallets."
    await ensurePartiesReady(['auditor']);
    const walletSeedB = ensureSeed('auditor');

    console.log(`== Spawning server A (deploys + writes, default dev wallet) on port ${PORT_A} ==`);
    const serverA = await spawnFreshServer({
        port: PORT_A, addressFile, redeploy: true,
        dbName: `midnight-level-db-measure-sc-a-${process.pid}`,
    });
    console.log(`   Up. Base URL: ${serverA.baseUrl}\n`);

    const identityA = sig.deriveKeypairFromSeed(`measure-shared-cache-a-${Date.now()}`);
    const taskId = `measure-sc-task-${Date.now()}`;
    let nonceCounter = BigInt(Date.now());
    const nextNonce = () => (nonceCounter += 1n);

    let serverB;
    try {
        console.log('== One-time setup on A: deploy, bootstrapAdmin, addContractor(self) ==');
        {
            const r = await post(serverA.baseUrl, '/api/deploy', {});
            console.log(`  deploy -> ${r.status} (${r.elapsedMs}ms)`);
            if (r.status !== 200) throw new Error(`deploy failed: ${r.rawText}`);
        }
        {
            const sigObj = sig.signBootstrap(identityA, nextNonce());
            const r = await post(serverA.baseUrl, '/api/admin/bootstrap', sigFields(sigObj));
            console.log(`  bootstrapAdmin -> ${r.status} (${r.elapsedMs}ms)`);
            if (r.status !== 200) throw new Error(`bootstrap failed: ${r.rawText}`);
        }
        {
            const sigObj = sig.signAddContractor(identityA, nextNonce(), identityA.pkX, identityA.pkY);
            const r = await post(serverA.baseUrl, '/api/contractors', {
                ...sigFields(sigObj), vendorPubKeyX: b(identityA.pkX), vendorPubKeyY: b(identityA.pkY),
            });
            console.log(`  addContractor(self) -> ${r.status} (${r.elapsedMs}ms)`);
            if (r.status !== 200) throw new Error(`addContractor failed: ${r.rawText}`);
        }

        console.log(`\n== submitTask on A (taskId=${taskId}) ==`);
        {
            const sigObj = sig.signSubmitTask(identityA, nextNonce(), {
                taskId: pad32(taskId), segmentId: pad32('measure-sc-seg'), timestamp: 1960000000n, status: 0,
                reportHash: pad32('measure-sc-report-hash'), measurements: 'measure-shared-cache',
            });
            const r = await post(serverA.baseUrl, '/api/tasks', {
                ...sigFields(sigObj), taskId, segmentId: 'measure-sc-seg', timestamp: '1960000000',
                status: 'PENDING', reportHash: 'measure-sc-report-hash', detailedMeasurements: 'measure-shared-cache',
            });
            console.log(`  submitTask -> ${r.status} (${r.elapsedMs}ms)`);
            if (r.status !== 200 || r.body?.result?.private?.result !== true) {
                throw new Error(`submitTask failed: ${r.rawText}`);
            }
        }

        console.log('\n== A reads its own just-written task (process-cache hit, populates the SHARED cache) ==');
        const aRead = await get(serverA.baseUrl, `/api/tasks/${taskId}`);
        console.log(`  GET on A (Task 6 process-cache hit) -> ${aRead.status} (${aRead.elapsedMs}ms)`);

        console.log(`\n== Spawning server B (separate process, separate wallet, same contract) on port ${PORT_B} ==`);
        serverB = await spawnFreshServer({
            port: PORT_B, addressFile, redeploy: false,
            walletSeed: walletSeedB, dbName: `midnight-level-db-measure-sc-b-${process.pid}`,
        });
        console.log(`   Up. Base URL: ${serverB.baseUrl}\n`);

        console.log('== B reads the SAME taskId -- B has NEVER called submitTask (Task 6 process-cache is a guaranteed miss) ==');
        const bRead1 = await get(serverB.baseUrl, `/api/tasks/${taskId}`);
        console.log(`  GET on B, 1st cross-process read (shared-cache hit, this is the new Task 9 behavior) -> ${bRead1.status} (${bRead1.elapsedMs}ms)`);
        const bRead2 = await get(serverB.baseUrl, `/api/tasks/${taskId}`);
        console.log(`  GET on B, 2nd cross-process read -> ${bRead2.status} (${bRead2.elapsedMs}ms)`);

        const bBefore = await get(serverB.baseUrl, '/api/debug/circuit-calls');
        console.log(`  B's own getTaskStatus circuit-call count after both cross-process reads: ${bBefore.body?.circuitCalls?.getTaskStatus ?? 0} (expect 0 -- neither read should have paid for a transaction)`);

        console.log('\n== Summary ==');
        console.log(`  GET on A, same-process (Task 6 process-cache hit):         ${aRead.elapsedMs}ms`);
        console.log(`  GET on B, cross-process, 1st read (Task 9 shared-cache hit): ${bRead1.elapsedMs}ms`);
        console.log(`  GET on B, cross-process, 2nd read (Task 9 shared-cache hit): ${bRead2.elapsedMs}ms`);
        console.log(`  Before Task 9, this exact scenario (Task 7, cost-model.md "Mixed workload") always fell back: ~19,000-31,000ms, same cost as a write.`);
    } finally {
        if (serverB) await serverB.stop();
        await serverA.stop();
        try { fs.unlinkSync(addressFile); } catch { /* already cleaned up */ }
    }
}

main().catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
});
