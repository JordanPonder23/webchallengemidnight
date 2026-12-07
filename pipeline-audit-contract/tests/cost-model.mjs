// tests/cost-model.mjs
//
// Task 3 ("DUST cost model"): measures what each circuit call actually
// costs in DUST (the fee token), on the real local Midnight stack, using
// the SAME three genuinely-distinct wallets (admin/vendor/auditor) Task 1
// set up -- see wallets/parties.mjs and NOTES.md ("Task 1: three-party
// wallets"). This is a live, real-money (well, real-DUST) measurement run,
// not a regression test: it submits real transactions and spends real
// (locally-minted) DUST, and takes several real minutes. It is deliberately
// NOT wired into tests/run-all.mjs for that reason -- run it by hand:
//
//   node tests/cost-model.mjs
//
// Methodology (see pipeline-audit-contract/cost-model.md for the write-up):
//   1. For each of admin/vendor/auditor's own server, GET /api/wallet/balance
//      (added to api-server/server.js and midnight-client.js this task)
//      BEFORE and AFTER each operation that server's wallet pays for.
//   2. "Before" and "after" DUST readings are polled, not single-shot --
//      the indexer takes a few seconds to reflect a submitted tx in wallet
//      state, so we poll until the balance changes (or a timeout), and
//      record the observed latency alongside the delta.
//   3. DUST also accrues passively over time (it's generated continuously
//      from registered NIGHT, independent of any tx) -- so a raw
//      before/after delta conflates "fee spent" with "accrual earned
//      during the same window". We separately measure each wallet's idle
//      accrual rate (no tx in flight) and report BOTH the raw observed
//      delta and an accrual-adjusted estimate net of that baseline.
//   4. Who pays is observed directly: whichever party's own server/wallet
//      the HTTP request is sent to is the one whose balance moves --
//      independent of whose Schnorr signature is embedded in the request
//      body (see server.js comments on the caller-signature vs tx-sender
//      distinction).
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { ensureSeed } from '../wallets/parties.mjs';
import * as sig from '../api-server/signing.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ADMIN_PORT = Number(process.env.COST_MODEL_ADMIN_PORT || 4101);
const VENDOR_PORT = Number(process.env.COST_MODEL_VENDOR_PORT || 4102);
const AUDITOR_PORT = Number(process.env.COST_MODEL_AUDITOR_PORT || 4103);

const IDLE_BASELINE_MS = Number(process.env.COST_MODEL_IDLE_MS || 60_000);
const POLL_INTERVAL_MS = 5_000;
const POLL_TIMEOUT_MS = 120_000;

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
    const res = await fetch(`${base}${p}`);
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* keep {} */ }
    return { status: res.status, body: json, rawText: text };
}

async function readBalance(baseUrl) {
    const r = await get(baseUrl, '/api/wallet/balance');
    if (r.status !== 200 || !r.body.dust) {
        throw new Error(`/api/wallet/balance on ${baseUrl} failed: ${r.rawText}`);
    }
    return { dust: BigInt(r.body.dust), night: BigInt(r.body.night), observedAt: r.body.observedAt };
}

// Polls a party's balance endpoint until the DUST figure differs from
// `before`, or POLL_TIMEOUT_MS elapses. Returns the last reading either
// way (per the task brief: "values recorded, not hard-asserted").
async function pollUntilChanged(baseUrl, before, label) {
    const start = Date.now();
    let last = before;
    while (Date.now() - start < POLL_TIMEOUT_MS) {
        await sleep(POLL_INTERVAL_MS);
        last = await readBalance(baseUrl);
        if (last.dust !== before.dust) {
            return { balance: last, elapsedMs: Date.now() - start, changed: true };
        }
    }
    console.log(`  [warn] ${label}: DUST balance did not change within ${POLL_TIMEOUT_MS}ms (recording unchanged reading)`);
    return { balance: last, elapsedMs: Date.now() - start, changed: false };
}

// Wraps one paid operation: reads balance before, runs `fn` (expected to
// POST the operation), then polls for the balance to move. Returns a
// measurement record -- never throws on a DUST-side issue, only on the
// operation's own HTTP call failing outright (a real bug, not a cost
// data point).
async function measureOp({ name, payer, baseUrl, fn }) {
    console.log(`\n== Measuring: ${name} (payer: ${payer}) ==`);
    const before = await readBalance(baseUrl);
    console.log(`  dust before: ${before.dust}  night before: ${before.night}`);

    const opResult = await fn();
    console.log(`  op HTTP status: ${opResult.status}  (${opResult.elapsedMs}ms)`);

    const { balance: after, elapsedMs: observeMs, changed } = await pollUntilChanged(baseUrl, before, name);
    const delta = after.dust - before.dust;
    console.log(`  dust after:  ${after.dust}  night after: ${after.night}`);
    console.log(`  dust delta:  ${delta}  (observed after ${observeMs}ms poll; changed=${changed})`);

    return {
        name,
        payer,
        httpStatus: opResult.status,
        opElapsedMs: opResult.elapsedMs,
        dustBefore: before.dust.toString(),
        dustAfter: after.dust.toString(),
        dustDeltaRaw: delta.toString(),
        nightBefore: before.night.toString(),
        nightAfter: after.night.toString(),
        balanceChangeObservedMs: observeMs,
        balanceChanged: changed,
        timestampBefore: before.observedAt,
        timestampAfter: after.observedAt,
    };
}

// Idle baseline: watch a wallet's DUST balance for IDLE_BASELINE_MS with
// no transaction in flight, to estimate passive accrual rate (DUST/ms).
// This is what lets cost-model.md net the "fee spent" signal out of the
// raw before/after deltas above, which otherwise conflate spend with
// ongoing accrual.
async function measureIdleAccrual(baseUrl, label) {
    console.log(`\n== Idle baseline: ${label} (watching for ${IDLE_BASELINE_MS}ms, no tx) ==`);
    const t0 = await readBalance(baseUrl);
    await sleep(IDLE_BASELINE_MS);
    const t1 = await readBalance(baseUrl);
    const deltaDust = t1.dust - t0.dust;
    const ms = IDLE_BASELINE_MS;
    console.log(`  ${label}: dust ${t0.dust} -> ${t1.dust}  (+${deltaDust} over ${ms}ms)`);
    return {
        label,
        dustStart: t0.dust.toString(),
        dustEnd: t1.dust.toString(),
        deltaDust: deltaDust.toString(),
        windowMs: ms,
        ratePerSecond: Number(deltaDust) / (ms / 1000),
    };
}

async function main() {
    const results = { idleBaseline: [], operations: [] };

    const adminSeed = ensureSeed('admin');
    const vendorSeed = ensureSeed('vendor');
    const auditorSeed = ensureSeed('auditor');
    const adminIdentity = sig.deriveKeypairFromSeed(adminSeed);
    const vendorIdentity = sig.deriveKeypairFromSeed(vendorSeed);
    const auditorIdentity = sig.deriveKeypairFromSeed(auditorSeed);

    let nonceCounter = BigInt(Date.now());
    const nextNonce = () => (nonceCounter += 1n);

    const tmpDir = path.join(__dirname, '.tmp');
    fs.mkdirSync(tmpDir, { recursive: true });
    const sharedAddressFile = path.join(tmpDir, `deployed-address.cost-model-${process.pid}-${Date.now()}.json`);

    console.log('== Task 3: DUST cost model measurement run ==');
    console.log(`admin seed wallet, vendor seed wallet, auditor seed wallet (see wallets/*.env)`);
    console.log(`fresh scratch contract via sharedAddressFile=${sharedAddressFile}`);

    let adminServer, vendorServer, auditorServer;
    try {
        console.log('\n== Spawning admin server (will deploy a fresh scratch contract) ==');
        adminServer = await spawnFreshServer({
            port: ADMIN_PORT,
            walletSeed: adminSeed,
            dbName: `midnight-level-db-admin-cost-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: true,
        });
        console.log(`  admin server up: ${adminServer.baseUrl}`);

        // ---- 0. Idle baseline (admin wallet, before anything happens) ----
        results.idleBaseline.push(await measureIdleAccrual(adminServer.baseUrl, 'admin (pre-deploy idle)'));

        // ---- 1. deploy (admin pays) ----
        let deployedAddress;
        results.operations.push(await measureOp({
            name: 'deploy',
            payer: 'admin',
            baseUrl: adminServer.baseUrl,
            fn: async () => {
                const r = await post(adminServer.baseUrl, '/api/deploy', {});
                deployedAddress = r.body.address;
                return r;
            },
        }));
        console.log(`  deployed contract address: ${deployedAddress}`);

        console.log('\n== Spawning vendor + auditor servers (reconnect to admin\'s contract) ==');
        vendorServer = await spawnFreshServer({
            port: VENDOR_PORT,
            walletSeed: vendorSeed,
            dbName: `midnight-level-db-vendor-cost-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: false,
        });
        console.log(`  vendor server up: ${vendorServer.baseUrl}`);
        auditorServer = await spawnFreshServer({
            port: AUDITOR_PORT,
            walletSeed: auditorSeed,
            dbName: `midnight-level-db-auditor-cost-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: false,
        });
        console.log(`  auditor server up: ${auditorServer.baseUrl}`);

        // ---- 2. bootstrapAdmin (admin pays) ----
        results.operations.push(await measureOp({
            name: 'bootstrapAdmin',
            payer: 'admin',
            baseUrl: adminServer.baseUrl,
            fn: () => {
                const s = sig.signBootstrap(adminIdentity, nextNonce());
                return post(adminServer.baseUrl, '/api/admin/bootstrap', sigFields(s));
            },
        }));

        // ---- 3. onboardUser (admin pays; onboarding the AUDITOR's pubkey) ----
        results.operations.push(await measureOp({
            name: 'onboardUser',
            payer: 'admin',
            baseUrl: adminServer.baseUrl,
            fn: () => {
                const s = sig.signOnboard(adminIdentity, nextNonce(), auditorIdentity.pkX, auditorIdentity.pkY, 1 /* AUDITOR */);
                return post(adminServer.baseUrl, '/api/roles', {
                    ...sigFields(s),
                    newUserPubKeyX: b(auditorIdentity.pkX), newUserPubKeyY: b(auditorIdentity.pkY), role: 'AUDITOR',
                });
            },
        }));

        // ---- 4. addContractor (admin pays; approving the VENDOR's pubkey) ----
        results.operations.push(await measureOp({
            name: 'addContractor',
            payer: 'admin',
            baseUrl: adminServer.baseUrl,
            fn: () => {
                const s = sig.signAddContractor(adminIdentity, nextNonce(), vendorIdentity.pkX, vendorIdentity.pkY);
                return post(adminServer.baseUrl, '/api/contractors', {
                    ...sigFields(s),
                    vendorPubKeyX: b(vendorIdentity.pkX), vendorPubKeyY: b(vendorIdentity.pkY),
                });
            },
        }));

        // ---- Idle baseline for vendor + auditor (parallel with no tx) ----
        results.idleBaseline.push(await measureIdleAccrual(vendorServer.baseUrl, 'vendor (pre-submit idle)'));
        results.idleBaseline.push(await measureIdleAccrual(auditorServer.baseUrl, 'auditor (pre-disclose idle)'));

        // ---- 5. submitTask (vendor pays, signs with its own key) ----
        const taskId = `cost-model-task-${Date.now()}`;
        results.operations.push(await measureOp({
            name: 'submitTask',
            payer: 'vendor',
            baseUrl: vendorServer.baseUrl,
            fn: () => {
                const timestamp = 1900001000n;
                const status = 1; // COMPLETED
                const measurements = 'flow=10.1L/min;cost-model-probe';
                const reportHash = 'cost-model-report-hash';
                const segmentId = 'cost-model-seg';
                const s = sig.signSubmitTask(vendorIdentity, nextNonce(), {
                    taskId: pad32(taskId), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
                });
                return post(vendorServer.baseUrl, '/api/tasks', {
                    ...sigFields(s),
                    taskId, segmentId, timestamp: timestamp.toString(), status: 'COMPLETED', reportHash, detailedMeasurements: measurements,
                });
            },
        }));

        // ---- 6. discloseTaskDetails (auditor pays, signs with its own key) ----
        results.operations.push(await measureOp({
            name: 'discloseTaskDetails',
            payer: 'auditor',
            baseUrl: auditorServer.baseUrl,
            fn: () => {
                const s = sig.signDisclose(auditorIdentity, nextNonce(), pad32(taskId));
                return post(auditorServer.baseUrl, `/api/tasks/${taskId}/disclose`, sigFields(s));
            },
        }));

        // ---- Sanity: per-op deltas non-zero (recorded, not hard-asserted) ----
        console.log('\n== Sanity check: per-operation DUST deltas ==');
        for (const op of results.operations) {
            const nonZero = op.dustDeltaRaw !== '0';
            console.log(`  ${nonZero ? 'OK  ' : 'WARN'} ${op.name}: dustDeltaRaw=${op.dustDeltaRaw}${nonZero ? '' : '  (no observed delta -- recorded anyway, see cost-model.md caveats)'}`);
        }

        const outFile = path.join(tmpDir, `cost-model-results-${Date.now()}.json`);
        fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
        console.log(`\n== Raw results written to ${outFile} ==`);
        console.log(JSON.stringify(results, null, 2));
    } finally {
        console.log('\n== Tearing down all three servers ==');
        if (auditorServer) await auditorServer.stop();
        if (vendorServer) await vendorServer.stop();
        if (adminServer) await adminServer.stop();
        try { fs.unlinkSync(sharedAddressFile); } catch { /* already cleaned up */ }
    }
}

main().catch((e) => {
    console.error('COST MODEL MEASUREMENT FAILED:', e);
    process.exit(1);
});
