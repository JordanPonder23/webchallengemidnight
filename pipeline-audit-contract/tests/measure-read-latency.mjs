// tests/measure-read-latency.mjs
//
// Task 6 ("read-model cache"): one-off measurement script, NOT wired into
// run-all.mjs (same category as cost-model.mjs/scale-test.mjs -- spends
// real local DUST, takes a few real minutes of setup for ~3 one-time paid
// calls before the actual measurement). Produces the "before/after latency
// for a repeat read of the same task" numbers cited in NOTES.md and
// cost-model.md's "Reads" section.
//
// "Before" = GET /api/tasks/:taskId on a cache miss, which falls back to
// the pre-this-task path: a real getTaskStatus circuit call (full signed
// transaction, proof generation, chain round trip) -- the exact cost every
// read paid before this task, for every repeat read of the same task, every
// time. "After" = GET /api/tasks/:taskId on a cache hit (the read-model
// cache populated synchronously by this same process's own submitTask).
//
//   node tests/measure-read-latency.mjs

import { spawnFreshServer } from './lib/spawn-server.mjs';
import * as sig from '../api-server/signing.js';

const PORT = Number(process.env.MEASURE_READ_LATENCY_PORT || 4201);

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
    console.log(`== Spawning a fresh scratch api-server on port ${PORT} ==`);
    const server = await spawnFreshServer({ port: PORT });
    console.log(`   Up. Base URL: ${server.baseUrl}\n`);

    const self = sig.deriveKeypairFromSeed(`measure-read-latency-${Date.now()}`);
    const taskId = `measure-task-${Date.now()}`;
    let nonceCounter = BigInt(Date.now());
    const nextNonce = () => (nonceCounter += 1n);

    try {
        console.log('== One-time setup: deploy, bootstrapAdmin, addContractor(self) ==');
        {
            const r = await post(server.baseUrl, '/api/deploy', {});
            console.log(`  deploy -> ${r.status} (${r.elapsedMs}ms)`);
            if (r.status !== 200) throw new Error(`deploy failed: ${r.rawText}`);
        }
        {
            const nonce = nextNonce();
            const sigObj = sig.signBootstrap(self, nonce);
            const r = await post(server.baseUrl, '/api/admin/bootstrap', sigFields(sigObj));
            console.log(`  bootstrapAdmin -> ${r.status} (${r.elapsedMs}ms)`);
            if (r.status !== 200) throw new Error(`bootstrap failed: ${r.rawText}`);
        }
        {
            const nonce = nextNonce();
            const sigObj = sig.signAddContractor(self, nonce, self.pkX, self.pkY);
            const r = await post(server.baseUrl, '/api/contractors', {
                ...sigFields(sigObj), vendorPubKeyX: b(self.pkX), vendorPubKeyY: b(self.pkY),
            });
            console.log(`  addContractor(self) -> ${r.status} (${r.elapsedMs}ms)`);
            if (r.status !== 200) throw new Error(`addContractor failed: ${r.rawText}`);
        }

        console.log(`\n== submitTask (taskId=${taskId}) ==`);
        let submitElapsedMs;
        {
            const nonce = nextNonce();
            const timestamp = 1900000000n;
            const status = 0; // PENDING
            const measurements = 'measure-read-latency';
            const sigObj = sig.signSubmitTask(self, nonce, {
                taskId: pad32(taskId), segmentId: pad32('measure-seg'), timestamp, status,
                reportHash: pad32('measure-report-hash'), measurements,
            });
            const r = await post(server.baseUrl, '/api/tasks', {
                ...sigFields(sigObj), taskId, segmentId: 'measure-seg', timestamp: timestamp.toString(),
                status: 'PENDING', reportHash: 'measure-report-hash', detailedMeasurements: measurements,
            });
            submitElapsedMs = r.elapsedMs;
            console.log(`  submitTask -> ${r.status} (${r.elapsedMs}ms)`);
            if (r.status !== 200 || r.body?.result?.private?.result !== true) {
                throw new Error(`submitTask failed: ${r.rawText}`);
            }
        }

        console.log('\n== BEFORE (cache miss -> falls back to a real getTaskStatus circuit call) ==');
        const unknownTaskId = `measure-unk-${Date.now()}`.slice(0, 32);
        const missResult = await get(server.baseUrl, `/api/tasks/${unknownTaskId}`);
        console.log(`  GET (uncached) -> ${missResult.status} (${missResult.elapsedMs}ms)`);

        console.log('\n== AFTER (cache hit -- read-model, populated synchronously by submitTask above) ==');
        const hitResult1 = await get(server.baseUrl, `/api/tasks/${taskId}`);
        console.log(`  GET (cached, 1st repeat read) -> ${hitResult1.status} (${hitResult1.elapsedMs}ms)`);
        const hitResult2 = await get(server.baseUrl, `/api/tasks/${taskId}`);
        console.log(`  GET (cached, 2nd repeat read) -> ${hitResult2.status} (${hitResult2.elapsedMs}ms)`);

        console.log('\n== Summary ==');
        console.log(`  submitTask (the write that populates the cache): ${submitElapsedMs}ms`);
        console.log(`  GET, cache miss (old behavior, every read):      ${missResult.elapsedMs}ms`);
        console.log(`  GET, cache hit, repeat read #1:                  ${hitResult1.elapsedMs}ms`);
        console.log(`  GET, cache hit, repeat read #2:                  ${hitResult2.elapsedMs}ms`);
        console.log(`  speedup (miss / hit #2): ${(missResult.elapsedMs / hitResult2.elapsedMs).toFixed(1)}x`);
    } finally {
        await server.stop();
    }
}

main().catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
});
