// api-server/test-signature-auth.mjs
//
// End-to-end test harness for Task 1 ("bind callerKey to real cryptographic
// signatures"), run against a LIVE api-server + local Midnight stack (not
// mocked -- every call below is a real proof + real chain submission).
//
// Usage: node test-signature-auth.mjs <API_BASE>
// (defaults to http://localhost:3002)
//
// Simulates four independent "wallets" (admin, alice the vendor, the
// auditor, and an attacker), each with its own Jubjub keypair derived from
// its own seed via api-server/signing.js -- exactly as separate, unrelated
// wallets would in a real deployment. The api-server itself never sees or
// uses any of these private keys; it only ever receives already-computed
// signature fields, same as any other HTTP client would send.

import * as sig from './signing.js';
// Task 29b: for recomputing commitments off-chain from the 29a content
// store's own (value, salt) -- same pure wrapper signing.js itself calls
// internally, never a second independently-derived hash implementation.
const { pureCircuits } = await import('../contract/src/pipeline2-out/contract/index.js');
const STATUS_TO_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };

const BASE = process.argv[2] || 'http://localhost:3002';

let passCount = 0;
let failCount = 0;

function check(label, cond, extra = '') {
    if (cond) {
        passCount++;
        console.log(`  PASS  ${label}`);
    } else {
        failCount++;
        console.log(`  FAIL  ${label}  ${extra}`);
    }
}

function b(x) {
    // encode bigint/Uint8Array fields the way the HTTP API expects
    if (typeof x === 'bigint') return x.toString();
    return x;
}

async function post(path, body) {
    const res = await fetch(`${BASE}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body, (k, v) => (typeof v === 'bigint' ? v.toString() : v)),
    });
    let json;
    try { json = await res.json(); } catch { json = {}; }
    return { status: res.status, body: json };
}

function sigFields(sigObj) {
    return {
        pubKeyX: b(sigObj.pubKeyX),
        pubKeyY: b(sigObj.pubKeyY),
        sigRx: b(sigObj.sigRx),
        sigRy: b(sigObj.sigRy),
        sigS: b(sigObj.sigS),
        nonce: b(sigObj.nonce),
        // Task 29b: see tests/regression.mjs's identical sigFields comment.
        rand: sigObj.rand,
    };
}

let nonceCounter = BigInt(Date.now());
function nextNonce() {
    nonceCounter += 1n;
    return nonceCounter;
}

async function main() {
    console.log(`Testing against ${BASE}\n`);

    const admin = sig.deriveKeypairFromSeed('task1-test-admin-seed');
    const alice = sig.deriveKeypairFromSeed('task1-test-alice-vendor-seed');
    const auditor = sig.deriveKeypairFromSeed('task1-test-auditor-seed');
    const attacker = sig.deriveKeypairFromSeed('task1-test-attacker-seed');

    console.log('== 0. Health check ==');
    const health = await fetch(`${BASE}/health`).then((r) => r.json());
    check('server healthy', health.status === 'ok', JSON.stringify(health));
    console.log();

    // ---------------------------------------------------------------
    // 1. Unsigned request -> REJECTED
    // ---------------------------------------------------------------
    console.log('== 1. Unsigned request ==');
    {
        const r = await post('/api/admin/bootstrap', {});
        check('unsigned bootstrap -> 400', r.status === 400, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 2. Bootstrap admin (valid signature, first call) -> accepted
    // ---------------------------------------------------------------
    console.log('== 2. Bootstrap admin (valid signature) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signBootstrap(admin, nonce);
        const r = await post('/api/admin/bootstrap', sigFields(sigObj));
        check('valid bootstrap -> 200', r.status === 200, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 3. Duplicate bootstrap -> 409 (existing auth matrix)
    // ---------------------------------------------------------------
    console.log('== 3. Duplicate bootstrap (existing auth matrix) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signBootstrap(admin, nonce);
        const r = await post('/api/admin/bootstrap', sigFields(sigObj));
        check('duplicate bootstrap -> 409', r.status === 409, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 4. Forged identity: attacker signs, but claims admin's pubkey
    //    -> REJECTED
    // ---------------------------------------------------------------
    console.log('== 4. Forged identity (attacker signs, claims admin pubkey) ==');
    {
        const nonce = nextNonce();
        // attacker signs for themselves...
        const honestSig = sig.signOnboard(attacker, nonce, alice.pkX, alice.pkY, 0 /* CONTRACTOR */);
        // ...but the request claims admin's pubkey while keeping attacker's (R,s)
        const forged = { ...honestSig, pubKeyX: admin.pkX, pubKeyY: admin.pkY };
        const r = await post('/api/roles', {
            ...sigFields(forged),
            newUserPubKeyX: b(alice.pkX),
            newUserPubKeyY: b(alice.pkY),
            role: 'CONTRACTOR',
        });
        check('forged identity -> 403', r.status === 403, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 5. Non-admin onboard -> 403 (existing auth matrix)
    // ---------------------------------------------------------------
    console.log('== 5. Non-admin onboard (existing auth matrix) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signOnboard(attacker, nonce, auditor.pkX, auditor.pkY, 1 /* AUDITOR */);
        const r = await post('/api/roles', {
            ...sigFields(sigObj),
            newUserPubKeyX: b(auditor.pkX),
            newUserPubKeyY: b(auditor.pkY),
            role: 'AUDITOR',
        });
        check('non-admin onboard -> 403', r.status === 403, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 6. Valid onboard: admin onboards the auditor -> accepted
    // ---------------------------------------------------------------
    console.log('== 6. Valid onboard (admin onboards auditor) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signOnboard(admin, nonce, auditor.pkX, auditor.pkY, 1 /* AUDITOR */);
        const r = await post('/api/roles', {
            ...sigFields(sigObj),
            newUserPubKeyX: b(auditor.pkX),
            newUserPubKeyY: b(auditor.pkY),
            role: 'AUDITOR',
        });
        check('admin onboards auditor -> 200', r.status === 200, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 7. Replay: resend the EXACT same signed bootstrap-style request
    //    (reuse a previously-accepted nonce for admin) -> REJECTED
    // ---------------------------------------------------------------
    console.log('== 7. Replay (resend a previously-used nonce) ==');
    let capturedOnboardRequest;
    {
        // Admin onboards alice as CONTRACTOR with a *fresh* nonce, capture
        // the exact request body, then resend it verbatim.
        const nonce = nextNonce();
        const sigObj = sig.signOnboard(admin, nonce, alice.pkX, alice.pkY, 0 /* CONTRACTOR */);
        capturedOnboardRequest = {
            ...sigFields(sigObj),
            newUserPubKeyX: b(alice.pkX),
            newUserPubKeyY: b(alice.pkY),
            role: 'CONTRACTOR',
        };
        const first = await post('/api/roles', capturedOnboardRequest);
        check('first use of nonce -> 200', first.status === 200, JSON.stringify(first));

        const replay = await post('/api/roles', capturedOnboardRequest);
        check('verbatim replay -> REJECTED (409)', replay.status === 409, JSON.stringify(replay));
    }
    console.log();

    // ---------------------------------------------------------------
    // 8. Add alice as an approved contractor (admin-signed)
    // ---------------------------------------------------------------
    console.log('== 8. Add contractor (admin-signed) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signAddContractor(admin, nonce, alice.pkX, alice.pkY);
        const r = await post('/api/contractors', {
            ...sigFields(sigObj),
            vendorPubKeyX: b(alice.pkX),
            vendorPubKeyY: b(alice.pkY),
        });
        check('admin adds contractor -> 200', r.status === 200, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 9. Signed task submit by alice (valid) -> accepted
    // ---------------------------------------------------------------
    console.log('== 9. Signed task submit (valid) ==');
    const taskId = `task-sig-${Date.now()}`;
    {
        const nonce = nextNonce();
        const taskIdB = taskIdBytes(taskId);
        const segmentIdB = taskIdBytes('seg-sig-1');
        const reportHashB = taskIdBytes('report-sig-hash');
        const timestamp = 1800000000n;
        const status = 1; // COMPLETED
        const measurements = 'flow=10.0L/min;vibration=ok';

        const sigObj = sig.signSubmitTask(alice, nonce, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status,
            reportHash: reportHashB, measurements,
        });

        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId,
            segmentId: 'seg-sig-1',
            timestamp: timestamp.toString(),
            status: 'COMPLETED',
            reportHash: 'report-sig-hash',
            detailedMeasurements: measurements,
        });
        check('alice signed submit -> 200 and circuit returned true', r.status === 200 && r.body?.result?.private?.result === true, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 10. Non-auditor disclose -> 403 (existing auth matrix)
    // ---------------------------------------------------------------
    console.log('== 10. Non-auditor disclose (existing auth matrix) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(alice, nonce, taskIdBytes(taskId));
        const r = await post(`/api/tasks/${taskId}/disclose`, sigFields(sigObj));
        check('non-auditor disclose -> 403', r.status === 403, JSON.stringify(r));
    }
    console.log();

    // ---------------------------------------------------------------
    // 11. Auditor disclose -> accepted, returns private data, records
    //     the verified signer
    // ---------------------------------------------------------------
    console.log('== 11. Auditor disclose (valid) -- records verified signer ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId));
        const r = await post(`/api/tasks/${taskId}/disclose`, sigFields(sigObj));
        const expectedKeyId = Buffer.from(sig.keyIdFor(auditor.pkX, auditor.pkY)).toString('hex');
        check('auditor disclose -> 200', r.status === 200, JSON.stringify(r));
        check('response records the verified signer keyId', r.body?.verifiedSignerKeyId === expectedKeyId,
            `got ${r.body?.verifiedSignerKeyId} want ${expectedKeyId}`);
        // Task 29b: discloseTaskDetails returns the task's commitment, not
        // PrivateTaskDetails content -- confirm it recomputes correctly
        // from the 29a content store's own (value, salt).
        const historyRes = await fetch(`${BASE}/api/debug/content-store/task:${taskId}/history`);
        const historyBody = await historyRes.json();
        const stored = (historyBody.history ?? []).at(-1);
        const measurementsHash = sig.contentHash(stored.value.measurements ?? '');
        const randBytes = Uint8Array.from(Buffer.from(stored.salt, 'hex'));
        const recomputed = pureCircuits.submitTaskCommitmentPure(
            taskIdBytes(stored.value.taskId), taskIdBytes(stored.value.segmentId), Uint8Array.from(Buffer.from(stored.value.contractorId, 'hex')),
            BigInt(stored.value.timestamp), STATUS_TO_ENUM[stored.value.status], taskIdBytes(stored.value.reportHash), measurementsHash, randBytes,
        );
        const onChainRaw = r.body?.result?.private?.result ?? r.body?.result?.public?.result;
        const onChainHex = onChainRaw ? Buffer.from(Object.values(onChainRaw)).toString('hex') : null;
        check('disclosed commitment recomputed from the 29a store\'s value+salt matches what\'s on-chain',
            onChainHex === Buffer.from(recomputed).toString('hex'), `on-chain=${onChainHex} recomputed=${Buffer.from(recomputed).toString('hex')}`);
    }
    console.log();

    // ---------------------------------------------------------------
    // 12. Forged task submit: attacker claims alice's identity for a
    //     *different* task than they actually signed for -> REJECTED
    //     (confirms the signature is bound to the payload, not just the key)
    // ---------------------------------------------------------------
    console.log('== 12. Tampered payload after signing -> REJECTED ==');
    {
        const nonce = nextNonce();
        const realTaskId = taskIdBytes(`task-sig-real-${Date.now()}`);
        const tamperedTaskIdStr = `task-sig-tampered-${Date.now()}`;
        const tamperedTaskId = taskIdBytes(tamperedTaskIdStr);
        const segmentIdB = taskIdBytes('seg-sig-2');
        const reportHashB = taskIdBytes('report-sig-hash-2');
        const timestamp = 1800000100n;
        const status = 0; // PENDING
        const measurements = 'flow=9.9L/min';

        // alice signs for realTaskId...
        const sigObj = sig.signSubmitTask(alice, nonce, {
            taskId: realTaskId, segmentId: segmentIdB, timestamp, status,
            reportHash: reportHashB, measurements,
        });

        // ...but the request submitted claims tamperedTaskId instead
        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId: tamperedTaskIdStr,
            segmentId: 'seg-sig-2',
            timestamp: timestamp.toString(),
            status: 'PENDING',
            reportHash: 'report-sig-hash-2',
            detailedMeasurements: measurements,
        });
        check('tampered payload -> REJECTED (403)', r.status === 403, JSON.stringify(r));
    }
    console.log();

    console.log(`\n${passCount} passed, ${failCount} failed`);
    process.exit(failCount > 0 ? 1 : 0);
}

function taskIdBytes(str) {
    const buf = Buffer.from(str, 'utf8');
    const result = new Uint8Array(32);
    result.set(buf.subarray(0, 32));
    return result;
}

main().catch((e) => {
    console.error('Test harness crashed:', e);
    process.exit(1);
});
