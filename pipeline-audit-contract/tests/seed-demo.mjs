// tests/seed-demo.mjs
//
// Task 2 ("Demo-data seeding script"): proves scripts/seed-demo.mjs does
// what the task brief's three test bullets ask for, against a real fresh
// contract on the live stack:
//   1. Fresh chain + seed -> (GUI-facing) task list populated with >=10
//      tasks, >=3 distinct statuses.
//   2. Re-run seed -> no duplicate tasks (idempotency).
//   3. Auditor disclosure returns believable private report content.
//
// Uses its own scratch api-server (spawnFreshServer, like regression.mjs)
// and its own scratch manifest file (SEED_MANIFEST_FILE override, like
// DEPLOYED_ADDRESS_FILE elsewhere in this suite) so this never touches a
// human's real demo world or a real demo manifest.
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { runSeed, buildTaskPayload, DEMO_TASKS } from '../scripts/seed-demo.mjs';
import { loadParty } from '../wallets/parties.mjs';
import * as sig from '../api-server/signing.js';
// Task 29b: for recomputing commitments off-chain from the 29a content
// store's own (value, salt) -- same pure wrapper signing.js itself calls
// internally, never a second independently-derived hash implementation.
const { pureCircuits } = await import('../contract/src/pipeline2-out/contract/index.js');
const STATUS_TO_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_PORT = Number(process.env.SEED_DEMO_TEST_PORT || 4010);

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

export async function runSeedDemoSuite() {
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

    const manifestPath = path.join(__dirname, '.tmp', `seed-manifest.test-${process.pid}-${Date.now()}.json`);

    console.log(`== Spawning a fresh, disposable api-server on port ${TEST_PORT} ==`);
    const server = await spawnFreshServer({ port: TEST_PORT });
    console.log(`   Up. Base URL: ${server.baseUrl}\n`);

    try {
        console.log('== 1. Fresh chain + seed ==');
        const first = await runSeed({ baseUrl: server.baseUrl, manifestPath, log: () => {} });

        check(
            'all DEMO_TASKS were newly inserted on a fresh contract',
            first.summary.tasksInserted === DEMO_TASKS.length,
            `inserted=${first.summary.tasksInserted} expected=${DEMO_TASKS.length}`
        );
        check('zero tasks skipped on first run', first.summary.tasksSkipped === 0, `skipped=${first.summary.tasksSkipped}`);

        const manifestOnDisk = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        check('manifest has >= 10 tasks', manifestOnDisk.tasks.length >= 10, `got ${manifestOnDisk.tasks.length}`);
        const distinctStatuses = new Set(manifestOnDisk.tasks.map((t) => t.status));
        check('manifest covers >= 3 distinct statuses', distinctStatuses.size >= 3, `got [${[...distinctStatuses].join(', ')}]`);
        check('manifest tasks carry only public fields (no reportHash/measurements)', manifestOnDisk.tasks.every(
            (t) => !('reportHash' in t) && !('measurements' in t) && !('narrative' in t)
        ));

        console.log('\n== 2. Re-run seed (idempotency) ==');
        const second = await runSeed({ baseUrl: server.baseUrl, manifestPath, log: () => {} });
        check('re-run inserts zero NEW tasks', second.summary.tasksInserted === 0, `inserted=${second.summary.tasksInserted}`);
        check(
            're-run reports every task as already-existing (skipped)',
            second.summary.tasksSkipped === DEMO_TASKS.length,
            `skipped=${second.summary.tasksSkipped} expected=${DEMO_TASKS.length}`
        );
        check('re-run does not grow the task count', second.manifest.tasks.length === manifestOnDisk.tasks.length);
        check('bootstrap on re-run reports already-bootstrapped (not a fresh bootstrap)', second.summary.bootstrapped === false);

        console.log('\n== 3. Auditor disclosure: commitment recomputes correctly from the believable private report content in the 29a store ==');
        // Task 29b: discloseTaskDetails no longer returns PrivateTaskDetails
        // content (the chain holds no plaintext at all -- see
        // contract/src/pipeline2.compact's discloseTaskDetails comment) --
        // it returns the task's commitment. The believable-content check
        // this section is actually named for now happens by reading the
        // real reportHash/measurements straight from the 29a content store
        // (the system of record for content per PRIVACY-ARCHITECTURE.md
        // Section 3) and confirming THAT recomputes to exactly what the
        // chain has, rather than trusting a plaintext echo from the chain.
        const sampleTask = DEMO_TASKS.find((t) => t.id === 'VALLEYX-01');
        const { reportHash: expectedReportHash, measurements: expectedMeasurements } = buildTaskPayload(sampleTask);
        const auditor = loadParty('auditor');
        const nonce = BigInt(Date.now()) + 999999n; // clear of every nonce runSeed() already used for this signer
        const s = sig.signDisclose(auditor.identity, nonce, pad32(sampleTask.id));
        const res = await fetch(`${server.baseUrl}/api/tasks/${sampleTask.id}/disclose`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(sigFields(s)),
        });
        const discloseBody = await res.json();
        check('disclose call succeeds (200)', res.status === 200, `got ${res.status}: ${JSON.stringify(discloseBody)}`);

        const historyRes = await fetch(`${server.baseUrl}/api/debug/content-store/task:${sampleTask.id}/history`);
        const historyBody = await historyRes.json();
        const stored = (historyBody.history ?? []).at(-1);
        check('content store actually holds this task\'s real content', !!stored, JSON.stringify(historyBody));
        check('stored measurements match what the vendor actually submitted', stored?.value?.measurements === expectedMeasurements);
        check(
            'stored measurements read as a real maintenance narrative, not a placeholder',
            typeof stored?.value?.measurements === 'string' && /inspection|weld|coating|crew/i.test(stored.value.measurements),
            stored?.value?.measurements
        );
        check('stored reportHash matches the recorded hash tag', stored?.value?.reportHash === expectedReportHash,
            `got ${stored?.value?.reportHash} want ${expectedReportHash}`);

        const measurementsHash = sig.contentHash(stored.value.measurements ?? '');
        const randBytes = Uint8Array.from(Buffer.from(stored.salt, 'hex'));
        const recomputed = pureCircuits.submitTaskCommitmentPure(
            pad32(stored.value.taskId), pad32(stored.value.segmentId), Uint8Array.from(Buffer.from(stored.value.contractorId, 'hex')),
            BigInt(stored.value.timestamp), STATUS_TO_ENUM[stored.value.status], pad32(stored.value.reportHash), measurementsHash, randBytes,
        );
        const onChainRaw = discloseBody.result?.private?.result ?? discloseBody.result?.public?.result;
        const onChainHex = onChainRaw ? Buffer.from(Object.values(onChainRaw)).toString('hex') : null;
        check('disclosed commitment recomputed from the 29a store\'s value+salt matches what\'s on-chain',
            onChainHex === Buffer.from(recomputed).toString('hex'), `on-chain=${onChainHex} recomputed=${Buffer.from(recomputed).toString('hex')}`);
        check(
            'verifiedSignerKeyId echoes the auditor who disclosed',
            discloseBody.verifiedSignerKeyId === auditor.keyId,
            `got ${discloseBody.verifiedSignerKeyId} want ${auditor.keyId}`
        );
    } finally {
        await server.stop();
        try { fs.unlinkSync(manifestPath); } catch { /* fine if absent */ }
    }

    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    runSeedDemoSuite().then(({ passCount, failCount, failures }) => {
        console.log(`\n${passCount} passed, ${failCount} failed`);
        if (failCount > 0) {
            console.log('Failed checks:');
            for (const f of failures) console.log(`  - ${f}`);
        }
        process.exit(failCount > 0 ? 1 : 0);
    }).catch((err) => {
        console.error('Fatal error running seed-demo suite:', err);
        process.exit(1);
    });
}
