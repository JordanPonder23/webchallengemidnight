// One-off fixture script for the manual end-to-end check in NOTES.md
// ("Task 2"). Uses api-server/signing.js purely as a *test harness* wallet
// stand-in (same role it plays in tests/regression.mjs / three-party.mjs),
// to bootstrap an admin, onboard an auditor, add a contractor, and submit
// one task on a freshly-deployed contract -- so there's something real for
// the browser-signed disclose call to disclose.
import { deriveKeypairFromSeed, signBootstrap, signOnboard, signAddContractor, signSubmitTask } from '../api-server/signing.js';

const BASE = process.argv[2] || 'http://localhost:3020';

function sigBody(sig) {
    return {
        pubKeyX: sig.pubKeyX.toString(),
        pubKeyY: sig.pubKeyY.toString(),
        sigRx: sig.sigRx.toString(),
        sigRy: sig.sigRy.toString(),
        sigS: sig.sigS.toString(),
        nonce: sig.nonce.toString(),
        // Task 29b: carries submitTask/setMemberAccess/setProjectInfo's
        // commitment salt through (already a hex string, no .toString()
        // needed) -- undefined for every other signed circuit, which
        // JSON.stringify omits.
        rand: sig.rand,
    };
}

async function post(path, body) {
    const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json();
    console.log(`POST ${path} -> ${res.status}`, JSON.stringify(json).slice(0, 300));
    return { status: res.status, json };
}

const admin = deriveKeypairFromSeed('admin-root');
const alice = deriveKeypairFromSeed('alice-the-vendor');
const auditor = deriveKeypairFromSeed('gui-probe-auditor-seed');

await post('/api/admin/bootstrap', sigBody(signBootstrap(admin, 1n)));
await post('/api/roles', { ...sigBody(signOnboard(admin, 2n, auditor.pkX, auditor.pkY, 1)), newUserPubKeyX: auditor.pkX.toString(), newUserPubKeyY: auditor.pkY.toString(), role: 'AUDITOR' });
await post('/api/contractors', { ...sigBody(signAddContractor(admin, 3n, alice.pkX, alice.pkY)), vendorPubKeyX: alice.pkX.toString(), vendorPubKeyY: alice.pkY.toString() });

const taskPayload = { taskId: 'gui-probe-task-3', segmentId: 'seg-1', timestamp: 1700000000, status: 'COMPLETED', reportHash: 'gui-probe-secret-hash', detailedMeasurements: 'flow=9.9L/min' };
function bytes32(str) {
    const buf = Buffer.from(str, 'utf8');
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}
const taskSig = signSubmitTask(alice, 1n, {
    taskId: bytes32(taskPayload.taskId),
    segmentId: bytes32(taskPayload.segmentId),
    timestamp: BigInt(taskPayload.timestamp),
    status: 1,
    reportHash: bytes32(taskPayload.reportHash),
    measurements: taskPayload.detailedMeasurements,
});
await post('/api/tasks', { ...sigBody(taskSig), ...taskPayload });

console.log('\nFixture ready. Auditor seed for the GUI disclose form: gui-probe-auditor-seed');
console.log('Task ID:', taskPayload.taskId, ' Nonce to use for disclose: 1');
