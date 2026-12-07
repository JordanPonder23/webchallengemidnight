// tests/task2-e2e.mjs
//
// Task 2 ("Kill the GUI's server-side signing compromise") done-criterion,
// fully automated and self-contained: spawns its own disposable api-server
// + auditor-gui instance, bootstraps an admin, onboards an auditor, adds a
// vendor, submits one task (all via api-server/signing.js acting as a test
// harness "wallet", same role it plays in regression.mjs/three-party.mjs --
// none of that is the thing under test), then signs and sends an auditor
// comparator read *entirely through the browser-targeted code path*
// (auditor-gui/public/signing-browser.js, loaded over real HTTP via the
// same import-map emulation golden-vectors.mjs uses), and finally inspects
// the GUI server's own stdout/stderr for any trace of the seed or the
// derived private scalar.
//
// Task 29e GUI rewrite: this used to drive the GUI's old POST /api/disclose
// proxy (deleted -- see auditor-gui/server.js's header comment and
// NOTES.md "Task 29e"). Re-pointed at the GUI's new generic POST
// /api/audit/* proxy instead (specifically /api/audit/tasks/:taskId,
// which the comparator view's own "Compare" button also calls) --
// signDisclose's signature is unchanged (field defaults to ALL either
// way), so the only thing that moved is which URL the signed request goes
// to and which response shape gets checked. This is, if anything, a MORE
// relevant test of this task's own "zero server key custody" rule than
// before: it's now proving the property for the actual surface the
// comparator GUI ships, not a retired one.
//
// Deliberately run as its own `node` process (see tests/run-all.mjs) rather
// than imported into the main regression-suite process: it calls
// node:module's register() to install a global module-resolution hook
// (task2-import-map-loader.mjs), which has no "unregister" API. Keeping it
// in a disposable child process means that global, process-wide state
// never leaks into regression.mjs/three-party.mjs's process.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { deriveKeypairFromSeed, signBootstrap, signOnboard, signAddContractor, signSubmitTask, contentHash } from '../api-server/signing.js';
// Task 29b: for recomputing commitments off-chain from the 29a content
// store's own (value, salt) -- same pure wrapper signing.js itself calls
// internally, never a second independently-derived hash implementation.
const { pureCircuits } = await import('../contract/src/pipeline2-out/contract/index.js');
const STATUS_TO_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_PORT = Number(process.env.TASK2_E2E_API_PORT || 3098);
const GUI_PORT = Number(process.env.TASK2_E2E_GUI_PORT || 3123);

const SEED = 'task2-e2e-auditor-seed';
const TASK_ID = 'task2-e2e-task';
const MEASUREMENTS = 'flow=5.5L/min;vibration=ok';
const REPORT_HASH = 'task2-e2e-secret-hash';

function bytes32(str) {
    const buf = Buffer.from(str, 'utf8');
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

function sigBody(sig) {
    return {
        pubKeyX: sig.pubKeyX.toString(),
        pubKeyY: sig.pubKeyY.toString(),
        sigRx: sig.sigRx.toString(),
        sigRy: sig.sigRy.toString(),
        sigS: sig.sigS.toString(),
        nonce: sig.nonce.toString(),
        // Task 29b: see tests/task2-setup-fixture.mjs's identical comment.
        rand: sig.rand,
    };
}

async function post(base, p, body) {
    const res = await fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json();
    return { status: res.status, json };
}

let passCount = 0;
let failCount = 0;
const failures = [];
function check(label, cond) {
    if (cond) { passCount++; console.log(`  PASS  ${label}`); }
    else { failCount++; failures.push(label); console.log(`  FAIL  ${label}`); }
}

async function main() {
    console.log('== Task 2 end-to-end: disclose signed entirely by the browser path, zero server-side key material ==\n');

    const api = await spawnFreshServer({ port: API_PORT });
    console.log(`api-server up: ${api.baseUrl}\n`);

    try {
        const admin = deriveKeypairFromSeed('task2-e2e-admin');
        const alice = deriveKeypairFromSeed('task2-e2e-vendor');
        const auditor = deriveKeypairFromSeed(SEED);

        const deploy = await (await fetch(`${api.baseUrl}/api/deploy`, { method: 'POST', body: '{}' })).json();
        check('deploy succeeded', deploy.success === true);

        const bootstrap = await post(api.baseUrl, '/api/admin/bootstrap', sigBody(signBootstrap(admin, 1n)));
        check('bootstrap admin succeeded', bootstrap.status === 200);

        const onboard = await post(api.baseUrl, '/api/roles', {
            ...sigBody(signOnboard(admin, 2n, auditor.pkX, auditor.pkY, 1)),
            newUserPubKeyX: auditor.pkX.toString(),
            newUserPubKeyY: auditor.pkY.toString(),
            role: 'AUDITOR',
        });
        check('onboard auditor succeeded', onboard.status === 200);

        const addContractor = await post(api.baseUrl, '/api/contractors', {
            ...sigBody(signAddContractor(admin, 3n, alice.pkX, alice.pkY)),
            vendorPubKeyX: alice.pkX.toString(),
            vendorPubKeyY: alice.pkY.toString(),
        });
        check('add contractor succeeded', addContractor.status === 200);

        const taskSig = signSubmitTask(alice, 1n, {
            taskId: bytes32(TASK_ID),
            segmentId: bytes32('seg-1'),
            timestamp: 1700000000n,
            status: 1,
            reportHash: bytes32(REPORT_HASH),
            measurements: MEASUREMENTS,
        });
        const submitTask = await post(api.baseUrl, '/api/tasks', {
            ...sigBody(taskSig),
            taskId: TASK_ID, segmentId: 'seg-1', timestamp: 1700000000, status: 'COMPLETED',
            reportHash: REPORT_HASH, detailedMeasurements: MEASUREMENTS,
        });
        check('submit task succeeded', submitTask.status === 200 && submitTask.json?.result?.private?.result === true);

        // Re-spawn the GUI pointed at this disposable api-server.
        const guiProc = await spawnGuiWithApiBase(GUI_PORT, api.baseUrl);

        // ---- The part under test: sign via the browser path, over real HTTP ----
        register(pathToFileURL(path.join(__dirname, 'task2-import-map-loader.mjs')), {
            parentURL: pathToFileURL(__dirname + '/'),
            data: { guiBase: `http://localhost:${GUI_PORT}` },
        });
        const { deriveKeypairFromSeed: deriveBrowser, signDisclose: signDiscloseBrowser } =
            await import(`http://localhost:${GUI_PORT}/signing-browser.js`);

        const browserIdentity = await deriveBrowser(SEED);
        check('browser-derived pubkey matches Node-derived pubkey for the same seed',
            browserIdentity.pkX === auditor.pkX && browserIdentity.pkY === auditor.pkY);

        const disclosureNonce = 1n;
        // signDisclose's field defaults to ALL -- the exact granularity
        // POST /api/audit/tasks/:taskId itself hard-codes server-side (see
        // api-server/server.js's proveAuditorViaDisclose call site), so no
        // explicit field argument is needed here either.
        const sig = signDiscloseBrowser(browserIdentity, disclosureNonce, bytes32(TASK_ID));
        const requestBody = { ...sigBody(sig) };

        const auditRes = await fetch(`http://localhost:${GUI_PORT}/api/audit/tasks/${encodeURIComponent(TASK_ID)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(requestBody),
        });
        const auditBody = await auditRes.json();

        check('browser-signed auditor comparator read (Task 29e) succeeded end-to-end', auditRes.status === 200 && auditBody.success === true);
        // Task 29e's own route already pulls the content store's (value,
        // salt) and recomputes against the chain -- but the point of THIS
        // test is to prove an INDEPENDENT party could do the same thing
        // from the raw (value, salt) alone, not just trust the route's own
        // "verified: true" claim. Recompute separately here, from
        // auditBody.current (the same shape PRIVACY-ARCHITECTURE.md
        // Section 8 asks for: plain, openly-documented JSON, not an
        // app-proprietary encoding), using the same pure wrapper circuit
        // signing.js/reconciliation.js already call -- never a second,
        // independently-derived hash implementation.
        const stored = auditBody.current;
        check('content store holds this task\'s real content', !!stored);
        const measurementsHash = contentHash(stored?.value?.measurements ?? '');
        const randBytes = Uint8Array.from(Buffer.from(stored?.salt ?? '', 'hex'));
        const recomputed = pureCircuits.submitTaskCommitmentPure(
            bytes32(stored?.value?.taskId ?? ''), bytes32(stored?.value?.segmentId ?? ''),
            Uint8Array.from(Buffer.from(stored?.value?.contractorId ?? '', 'hex')),
            BigInt(stored?.value?.timestamp ?? 0), STATUS_TO_ENUM[stored?.value?.status], bytes32(stored?.value?.reportHash ?? ''),
            measurementsHash, randBytes,
        );
        const recomputedHex = Buffer.from(recomputed).toString('hex');
        check('independently recomputed commitment (this test\'s own pureCircuits call) matches the real on-chain commitment the comparator route reported',
            recomputedHex === auditBody.onChainCommitment,
            `got=${recomputedHex} want=${auditBody.onChainCommitment}`);
        check('the comparator route\'s own recomputedCommitment/verified agree with this independent recompute',
            auditBody.recomputedCommitment === recomputedHex && auditBody.verified === true,
            `recomputedCommitment=${auditBody.recomputedCommitment} verified=${auditBody.verified}`);

        const guiOutput = guiProc.getOutput();
        const seedHex = Buffer.from(SEED, 'utf8').toString('hex');
        const forbidden = [SEED, seedHex, browserIdentity.sk.toString(), browserIdentity.sk.toString(16)];
        const leaked = forbidden.filter((needle) => guiOutput.includes(needle));
        check('GUI server stdout/stderr contains no seed/private-scalar material', leaked.length === 0);
        if (leaked.length > 0) console.log('    leaked substrings found:', leaked);

        await guiProc.stop();
    } finally {
        await api.stop();
    }

    console.log(`\n${passCount} passed, ${failCount} failed (task2-e2e.mjs)`);
    return { passCount, failCount, failures };
}

// spawnGui (lib/spawn-gui.mjs) doesn't take an API base today -- add the
// one extra env var here rather than widening that helper's signature for
// a single caller.
async function spawnGuiWithApiBase(port, apiBase) {
    const { spawn } = await import('child_process');
    const proc = spawn('node', ['server.js'], {
        cwd: path.join(__dirname, '..', 'auditor-gui'),
        env: { ...process.env, GUI_PORT: String(port), API_SERVER_URL: apiBase },
    });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (c) => { stdout += c.toString(); });
    proc.stderr.on('data', (c) => { stderr += c.toString(); });
    await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('gui did not start in time')), 20_000);
        const check = () => { if (stdout.includes('Auditor GUI listening')) { clearTimeout(t); resolve(); } };
        proc.stdout.on('data', check);
        proc.on('error', reject);
        check();
    });
    return {
        getOutput: () => stdout + stderr,
        async stop() {
            proc.kill('SIGTERM');
            await new Promise((r) => { proc.once('exit', r); setTimeout(r, 3000); });
        },
    };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().then(({ failCount }) => process.exit(failCount > 0 ? 1 : 0)).catch((err) => {
        console.error('task2-e2e.mjs crashed:', err);
        process.exit(1);
    });
}

export { main as runTask2E2E };
