// tests/queue-batch-test.mjs
//
// Task 29c: the LIVE-devnet proof that the durable commit queue's batched
// flush genuinely settles a burst of concurrent writes as FEWER real
// on-chain transactions than writes, AND a real, measured DUST cost for
// one such batched flush in THIS environment -- the two things
// tests/commit-queue.mjs's fake-chain unit suite cannot itself prove
// (it proves the ORCHESTRATION logic; this proves it against the real
// node/indexer/proof-server). Same category as cost-model.mjs/
// scale-test.mjs/mixed-load-test.mjs -- a manual/one-off script that
// spends real local DUST and takes real minutes, deliberately NOT wired
// into tests/run-all.mjs.
//
//   node tests/queue-batch-test.mjs
//   QUEUE_BATCH_TEST_N=5 node tests/queue-batch-test.mjs
//
// Isolation: deploys its OWN fresh scratch contract (own addressFile, own
// content-store db, own commit-queue db, own LevelDB dir) so it never
// touches whatever contract/state tests/run-all.mjs's own suites are using
// -- same isolation discipline tests/mixed-load-test.mjs already
// documents for itself. Reuses wallets/admin.env's already-funded,
// already-DUST-registered WALLET_SEED as the chain-level payer (same
// precedent as the Task 20 follow-up PoC: "reused wallets/admin.env's
// already-funded WALLET_SEED, skips the ~5min DUST-accrual race") -- run
// this AFTER any concurrently-running suite that also uses admin.env's
// wallet has finished, not alongside it (two processes submitting from the
// same wallet's UTXOs at once is a real race this script does not try to
// defend against).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { loadParty } from '../wallets/parties.mjs';
import * as sig from '../api-server/signing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });

const PORT = Number(process.env.QUEUE_BATCH_TEST_PORT || 4401);
const N = Number(process.env.QUEUE_BATCH_TEST_N || 5);
const IDLE_BASELINE_MS = Number(process.env.QUEUE_BATCH_TEST_IDLE_MS || 60_000);
const SPECKS_PER_DUST = 1_000_000_000_000_000n; // confirmed 2026-11-29, Section 6 / this task's own cost-model.md fix

function b(x) { return typeof x === 'bigint' ? x.toString() : x; }
function sigFields(s) {
    return { pubKeyX: b(s.pubKeyX), pubKeyY: b(s.pubKeyY), sigRx: b(s.sigRx), sigRy: b(s.sigRy), sigS: b(s.sigS), nonce: b(s.nonce), rand: s.rand };
}
// signSubmitTask's taskId/segmentId/reportHash args are already-encoded
// Bytes<32> (Uint8Array), NOT raw strings -- see tests/regression.mjs's
// own taskIdBytes()/tests/scale-test.mjs's pad32() for the same helper.
function pad32(str) {
    const buf = Buffer.from(str, 'utf8');
    if (buf.length > 32) throw new Error(`pad32: "${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
    const u = new Uint8Array(32);
    u.set(buf);
    return u;
}
// signSubmitTask's `status` is the NUMERIC Status enum (0/1/2), matching
// what submitTaskDigestPure expects on-chain -- the HTTP body's `status`
// field is the separate STRING label server.js's own statusToEnum()
// converts; see tests/regression.mjs section 8 for the same split.
const STATUS_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };
async function post(base, p, body) {
    const res = await fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json };
}
async function get(base, p) {
    const res = await fetch(`${base}${p}`);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json };
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function specksToDust(specks) {
    const neg = specks < 0n;
    const abs = neg ? -specks : specks;
    const s = (Number(abs) / Number(SPECKS_PER_DUST)).toFixed(6);
    return (neg ? '-' : '') + s;
}

async function main() {
    console.log(`=== Task 29c live queue-batch test: N=${N} concurrent submitTask writes, one server ===\n`);

    const admin = loadParty('admin');
    console.log(`Admin identity keyId: ${admin.keyId.slice(0, 16)}...`);

    console.log('\n=== 1. Deploy a fresh scratch contract, bootstrap admin, approve admin as its own contractor ===');
    const server = await spawnFreshServer({ port: PORT, walletSeed: admin.seedHex, redeploy: true });
    console.log(`   Server up at ${server.baseUrl}`);

    {
        const nonce = 1n;
        const s = sig.signBootstrap(admin.identity, nonce);
        const r = await post(server.baseUrl, '/api/admin/bootstrap', sigFields(s));
        if (r.status !== 200) throw new Error(`bootstrapAdmin failed: ${JSON.stringify(r.body)}`);
        console.log('   bootstrapAdmin -> 200');
    }
    {
        const nonce = 2n;
        const s = sig.signAddContractor(admin.identity, nonce, admin.identity.pkX, admin.identity.pkY);
        const r = await post(server.baseUrl, '/api/contractors', {
            ...sigFields(s), vendorPubKeyX: b(admin.identity.pkX), vendorPubKeyY: b(admin.identity.pkY),
        });
        if (r.status !== 200) throw new Error(`addContractor failed: ${JSON.stringify(r.body)}`);
        console.log('   addContractor (admin approves itself) -> 200');
    }

    console.log(`\n=== 2. Idle DUST-accrual baseline (${IDLE_BASELINE_MS}ms, no transaction in flight) ===`);
    const idleBefore = await get(server.baseUrl, '/api/wallet/balance');
    await sleep(IDLE_BASELINE_MS);
    const idleAfter = await get(server.baseUrl, '/api/wallet/balance');
    const idleRaw = BigInt(idleAfter.body.dust) - BigInt(idleBefore.body.dust);
    const idleRatePerMs = Number(idleRaw) / IDLE_BASELINE_MS;
    console.log(`   idle accrual: ${idleRaw} raw Specks over ${IDLE_BASELINE_MS}ms (${idleRatePerMs.toFixed(2)} raw/ms)`);

    console.log(`\n=== 3. Fire ${N} submitTask writes CONCURRENTLY (Promise.all, no await between dispatches) ===`);
    const before = await get(server.baseUrl, '/api/debug/circuit-calls');
    const balanceBefore = await get(server.baseUrl, '/api/wallet/balance');
    const t0 = Date.now();

    const promises = [];
    for (let i = 0; i < N; i++) {
        const nonce = BigInt(3 + i); // sequential, assigned before dispatch -- see api-server/signing.js's replay defense
        const taskId = `queue-batch-${Date.now()}-${i}`;
        const s = sig.signSubmitTask(admin.identity, nonce, {
            taskId: pad32(taskId), segmentId: pad32('queue-batch-seg'), timestamp: BigInt(1_800_000_000 + i),
            status: STATUS_ENUM.PENDING, reportHash: pad32(`report-${i}`), measurements: `measurement-detail-${i}`,
        });
        promises.push(post(server.baseUrl, '/api/tasks', {
            ...sigFields(s), taskId, segmentId: 'queue-batch-seg', timestamp: String(1_800_000_000 + i),
            status: 'PENDING', reportHash: `report-${i}`, detailedMeasurements: `measurement-detail-${i}`,
        }));
    }
    const results = await Promise.all(promises);
    const windowMs = Date.now() - t0;

    const after = await get(server.baseUrl, '/api/debug/circuit-calls');
    const balanceAfter = await get(server.baseUrl, '/api/wallet/balance');
    const queueStats = await get(server.baseUrl, '/api/debug/commit-queue');

    const allSucceeded = results.every((r) => r.status === 200 && (r.body?.result?.private?.result ?? r.body?.result?.public?.result) === true);
    const flushDelta = (after.body.flushTransactionCount ?? 0) - (before.body.flushTransactionCount ?? 0);
    const submitTaskCircuitDelta = (after.body.circuitCalls?.submitTask ?? 0) - (before.body.circuitCalls?.submitTask ?? 0);

    console.log(`\n=== RESULTS ===`);
    console.log(`   writes attempted/succeeded: ${N} / ${results.filter((r) => r.status === 200).length}`);
    console.log(`   all ${N} returned result:true: ${allSucceeded}`);
    console.log(`   wall-clock for the whole burst: ${windowMs}ms`);
    console.log(`   flushTransactionCount delta (real on-chain TRANSACTIONS submitted): ${flushDelta}`);
    console.log(`   circuitCalls.submitTask delta (circuit CALLS, should equal N regardless of batching): ${submitTaskCircuitDelta}`);
    console.log(`   commit-queue stats after: ${JSON.stringify(queueStats.body.commitQueue)}`);
    console.log(`   FEWER TRANSACTIONS THAN WRITES: ${flushDelta < N && flushDelta >= 1} (${flushDelta} tx for ${N} writes)`);

    const rawDelta = BigInt(balanceAfter.body.dust) - BigInt(balanceBefore.body.dust);
    const idleAccrualDuringWindow = BigInt(Math.round(idleRatePerMs * windowMs));
    const accrualCorrectedCost = idleAccrualDuringWindow - rawDelta;
    console.log(`\n   DUST: raw balance delta during burst (naive, accrual masks it): ${rawDelta}`);
    console.log(`   idle accrual that would have happened over the same ${windowMs}ms: ${idleAccrualDuringWindow}`);
    console.log(`   accrual-corrected REAL cost of this ENTIRE burst (${flushDelta} tx): ${accrualCorrectedCost} raw Specks (${specksToDust(accrualCorrectedCost)} DUST)`);
    if (flushDelta > 0) {
        const perTx = accrualCorrectedCost / BigInt(flushDelta);
        console.log(`   -> per FLUSH TRANSACTION: ${perTx} raw Specks (${specksToDust(perTx)} DUST)`);
    }
    const perWrite = accrualCorrectedCost / BigInt(N);
    console.log(`   -> per WRITE (amortized across all ${N}, the number that actually matters for an operator): ${perWrite} raw Specks (${specksToDust(perWrite)} DUST)`);

    await server.stop();

    const ok = allSucceeded && flushDelta < N && flushDelta >= 1 && submitTaskCircuitDelta === N;
    console.log(`\n${ok ? 'PASS' : 'FAIL'}: N=${N} concurrent writes settled as ${flushDelta} transaction(s), all succeeded, every circuit call still individually counted.`);
    process.exit(ok ? 0 : 1);
}

main().catch((err) => {
    console.error('queue-batch-test crashed:', err);
    process.exit(1);
});
