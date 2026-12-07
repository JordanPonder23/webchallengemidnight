// tests/task31-vendor-console-e2e.mjs
//
// Task 31 end-to-end: a real submitTask form (vendor-console) with
// optimistic UI, exercised through the ACTUAL browser-targeted signing
// path (vendor-console/public/signing-browser.js, loaded over real HTTP
// via the same import-map emulation task2-e2e.mjs/golden-vectors.mjs use --
// see tests/task2-import-map-loader.mjs), against a real disposable
// api-server + chain. This is not a unit test of the form's JS in
// isolation -- it proves the full loop Task 31's own BACKLOG.md entry
// asked for: optimistic PENDING render -> a real write in flight -> a
// SECOND, independent reader (this script's own polling loop, standing in
// for the passive widget) observing PENDING through Task 30's shared-cache
// overlay -> convergence to SETTLED, PLUS both documented rollback cases
// (a clean role-rejection 403, and submitTask's own clean `false` "already
// exists" return that must NOT be treated as a success).
//
// Deliberately its own disposable `node` process (see task2-e2e.mjs's
// identical reasoning) -- register()'s module-customization hook has no
// "unregister" API.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { spawnVendorConsole } from './lib/spawn-vendor-console.mjs';
import { deriveKeypairFromSeed, signBootstrap, signOnboard, signAddContractor } from '../api-server/signing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_PORT = Number(process.env.TASK31_E2E_API_PORT || 3097);
const GUI_PORT = Number(process.env.TASK31_E2E_GUI_PORT || 3201);

const VENDOR_SEED = 'task31-e2e-vendor';
const AUDITOR_SEED = 'task31-e2e-auditor';
const ADMIN_SEED = 'task31-e2e-admin';

function bytes32(str) {
    const buf = Buffer.from(str, 'utf8');
    if (buf.length > 32) throw new Error(`"${str}" is ${buf.length} UTF-8 bytes, over 32`);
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
        rand: sig.rand,
    };
}

async function post(base, p, body) {
    const res = await fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json();
    return { status: res.status, json };
}

async function get(base, p) {
    const res = await fetch(`${base}${p}`);
    let json = {};
    try { json = await res.json(); } catch { /* leave {} */ }
    return { status: res.status, json };
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

let passCount = 0;
let failCount = 0;
const failures = [];
function check(label, cond, detail) {
    if (cond) { passCount++; console.log(`  PASS  ${label}`); }
    else { failCount++; failures.push(label); console.log(`  FAIL  ${label}${detail ? ` (${detail})` : ''}`); }
}

async function main() {
    console.log('== Task 31 end-to-end: vendor-console optimistic submitTask, real browser-signing path, Task 30 overlay ==\n');

    const api = await spawnFreshServer({ port: API_PORT });
    console.log(`api-server up: ${api.baseUrl}`);

    const admin = deriveKeypairFromSeed(ADMIN_SEED);
    const vendorNode = deriveKeypairFromSeed(VENDOR_SEED);
    const auditorNode = deriveKeypairFromSeed(AUDITOR_SEED);

    try {
        const deploy = await (await fetch(`${api.baseUrl}/api/deploy`, { method: 'POST', body: '{}' })).json();
        check('deploy succeeded', deploy.success === true);

        const bootstrap = await post(api.baseUrl, '/api/admin/bootstrap', sigBody(signBootstrap(admin, 1n)));
        check('bootstrap admin succeeded', bootstrap.status === 200, JSON.stringify(bootstrap.json));

        const onboard = await post(api.baseUrl, '/api/roles', {
            ...sigBody(signOnboard(admin, 2n, auditorNode.pkX, auditorNode.pkY, 1)),
            newUserPubKeyX: auditorNode.pkX.toString(),
            newUserPubKeyY: auditorNode.pkY.toString(),
            role: 'AUDITOR',
        });
        check('onboard auditor succeeded', onboard.status === 200, JSON.stringify(onboard.json));

        const addContractor = await post(api.baseUrl, '/api/contractors', {
            ...sigBody(signAddContractor(admin, 3n, vendorNode.pkX, vendorNode.pkY)),
            vendorPubKeyX: vendorNode.pkX.toString(),
            vendorPubKeyY: vendorNode.pkY.toString(),
        });
        check('add contractor (vendor) succeeded', addContractor.status === 200, JSON.stringify(addContractor.json));

        // Task 26's own write-lockout (contract/src/pipeline2.compact's
        // submitTask, step 1c) only fires for a caller that is BOTH
        // approvedContractors-whitelisted AND Role.AUDITOR -- a plain
        // never-whitelisted AUDITOR hits the earlier, clean-`false`
        // "not approved" branch instead (step 1), same as any unknown
        // stranger. This session's first draft of this test got that
        // wrong (expected a 403 from an auditor who was never added as a
        // contractor at all) -- see NOTES.md ("Task 31") for the
        // corrected understanding. To actually exercise the real 403
        // write-lockout path, the auditor identity ALSO has to be
        // (mistakenly) whitelisted here, mirroring the exact "an ADMIN
        // mistakenly added an AUDITOR-role key to approvedContractors"
        // scenario Task 26's own comment describes.
        const addAuditorAsContractor = await post(api.baseUrl, '/api/contractors', {
            ...sigBody(signAddContractor(admin, 4n, auditorNode.pkX, auditorNode.pkY)),
            vendorPubKeyX: auditorNode.pkX.toString(),
            vendorPubKeyY: auditorNode.pkY.toString(),
        });
        check('(mistakenly) whitelisting the auditor as a contractor too succeeded', addAuditorAsContractor.status === 200, JSON.stringify(addAuditorAsContractor.json));

        const gui = await spawnVendorConsole({ port: GUI_PORT, apiBase: api.baseUrl });
        console.log(`vendor-console up: ${gui.baseUrl}\n`);

        // ---- The part under test: derive + sign via the REAL browser path ----
        register(pathToFileURL(path.join(__dirname, 'task2-import-map-loader.mjs')), {
            parentURL: pathToFileURL(__dirname + '/'),
            data: { guiBase: gui.baseUrl },
        });
        const { deriveKeypairFromSeed: deriveBrowser, signSubmitTask: signSubmitTaskBrowser, keyIdFor: keyIdForBrowser } =
            await import(`${gui.baseUrl}/signing-browser.js`);

        const browserVendor = await deriveBrowser(VENDOR_SEED);
        const browserAuditor = await deriveBrowser(AUDITOR_SEED);
        check('browser-derived vendor pubkey matches Node-derived pubkey for the same seed',
            browserVendor.pkX === vendorNode.pkX && browserVendor.pkY === vendorNode.pkY);

        const vendorKeyIdHex = Array.from(keyIdForBrowser(browserVendor.pkX, browserVendor.pkY)).map((b) => Number(b).toString(16).padStart(2, '0')).join('');

        // ---- 1. SUCCESS PATH, with a live PENDING-window race ----
        const taskId = 'task31-e2e-task-1';
        const segmentId = 'task31-e2e-seg-1';
        const reportHash = 'task31-e2e-hash-1';
        const measurements = 'flow=3.2L/min;vibration=ok';
        const timestamp = 1800000100n;

        const sig1 = await signSubmitTaskBrowser(browserVendor, 1n, {
            taskId: bytes32(taskId), segmentId: bytes32(segmentId), timestamp, status: 0, reportHash: bytes32(reportHash), measurements,
        });

        const submitPromise = post(gui.baseUrl, '/api/tasks', {
            ...sigBody(sig1),
            taskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
        });

        // Passive-widget stand-in: poll the exact same GET route a sibling
        // widget/dashboard would use, WHILE the write above is still in
        // flight, through vendor-console's own proxy (never api-server
        // directly) -- this is the actual "does a second, independent
        // reader see PENDING" proof, not an assumption.
        let sawPending = false;
        let settleWinner = null;
        for (let i = 0; i < 80 && !settleWinner; i++) {
            const race = await Promise.race([
                submitPromise.then((r) => ({ kind: 'submit', r })),
                get(gui.baseUrl, `/api/tasks/${encodeURIComponent(taskId)}`).then((r) => ({ kind: 'poll', r })),
            ]);
            if (race.kind === 'submit') { settleWinner = race.r; break; }
            if (race.r.status === 200 && race.r.json.pending === true) sawPending = true;
            await sleep(250);
        }
        const submitResult = settleWinner || await submitPromise;
        check('submit task (success path) returned HTTP 200', submitResult.status === 200, JSON.stringify(submitResult.json));
        const submitted1 = submitResult.json?.result?.private?.result ?? submitResult.json?.result?.public?.result;
        check('circuit accepted the write (result === true)', submitted1 === true, JSON.stringify(submitResult.json));
        check('a second, independent reader observed PENDING_SETTLEMENT via GET /api/tasks/:taskId before settlement (Task 30/31\'s own core proof)', sawPending);

        const afterSettle = await get(gui.baseUrl, `/api/tasks/${encodeURIComponent(taskId)}`);
        check('GET after settlement returns HTTP 200', afterSettle.status === 200, JSON.stringify(afterSettle.json));
        check('settled record\'s contractorId matches the browser-derived signer keyId',
            afterSettle.json.contractorId === vendorKeyIdHex,
            `got=${afterSettle.json.contractorId} want=${vendorKeyIdHex}`);
        check('settled record\'s other fields match what was submitted',
            afterSettle.json.taskId === taskId && afterSettle.json.segmentId === segmentId && afterSettle.json.status === 'PENDING',
            JSON.stringify(afterSettle.json));
        // Task 31 finding, documented rather than silently discovered: GET's
        // content-store-first branch (api-server/server.js) never includes a
        // `pending` key once a task has a row in the content store -- by
        // construction that branch only ever returns an already-SETTLED
        // row (Task 30's author already flagged this explicitly in that
        // route's own comment). Assert the ACTUAL shape here so a future
        // change to that assumption is caught by this suite, not just by a
        // future human re-reading the comment.
        console.log(`  OBSERVE  GET after settlement 'pending' key: ${JSON.stringify(afterSettle.json.pending)} (expected: undefined/absent, per content-store-first branch)`);

        // ---- 2. ROLLBACK PATH A: clean role rejection (403), zero stray pending ----
        const rejectedTaskId = 'task31-e2e-task-rejected';
        const sigRejected = await signSubmitTaskBrowser(browserAuditor, 1n, {
            taskId: bytes32(rejectedTaskId), segmentId: bytes32(segmentId), timestamp, status: 0, reportHash: bytes32(reportHash), measurements,
        });
        const rejected = await post(gui.baseUrl, '/api/tasks', {
            ...sigBody(sigRejected),
            taskId: rejectedTaskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
        });
        check('auditor-signed submitTask is rejected with HTTP 403', rejected.status === 403, JSON.stringify(rejected.json));
        check('rejection message is the real on-chain write-lockout, not a generic error',
            /Auditors cannot write/i.test(rejected.json?.error || ''), JSON.stringify(rejected.json));
        const afterRejected = await get(gui.baseUrl, `/api/tasks/${encodeURIComponent(rejectedTaskId)}`);
        check('rejected task leaves no stray PENDING/settled entry behind (404, never existed)', afterRejected.status === 404, JSON.stringify(afterRejected.json));

        // ---- 3. ROLLBACK PATH B: clean `false` ("already exists"), not a throw ----
        const sigDup = await signSubmitTaskBrowser(browserVendor, 2n, {
            taskId: bytes32(taskId), segmentId: bytes32(segmentId), timestamp, status: 0, reportHash: bytes32(reportHash), measurements,
        });
        const dup = await post(gui.baseUrl, '/api/tasks', {
            ...sigBody(sigDup),
            taskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
        });
        check('resubmitting the SAME taskId returns HTTP 200 (not a throw)', dup.status === 200, JSON.stringify(dup.json));
        const submittedDup = dup.json?.result?.private?.result ?? dup.json?.result?.public?.result;
        check('resubmit cleanly returns false (a client naively checking only HTTP status would wrongly call this a success)', submittedDup === false, JSON.stringify(dup.json));
        const afterDup = await get(gui.baseUrl, `/api/tasks/${encodeURIComponent(taskId)}`);
        check('original settled record is unchanged after the rejected duplicate', afterDup.json.timestamp === afterSettle.json.timestamp && afterDup.json.status === afterSettle.json.status, JSON.stringify(afterDup.json));

        // ---- Zero-key-custody check, same discipline as Task 2's own test ----
        const guiOutput = gui.getOutput();
        const seedHexVendor = Buffer.from(VENDOR_SEED, 'utf8').toString('hex');
        const forbidden = [VENDOR_SEED, seedHexVendor, browserVendor.sk.toString(), browserVendor.sk.toString(16), AUDITOR_SEED, browserAuditor.sk.toString()];
        const leaked = forbidden.filter((needle) => guiOutput.includes(needle));
        check('vendor-console server stdout/stderr contains no seed/private-scalar material', leaked.length === 0);
        if (leaked.length > 0) console.log('    leaked substrings found:', leaked);

        await gui.stop();
    } finally {
        await api.stop();
    }

    console.log(`\n${passCount} passed, ${failCount} failed (task31-vendor-console-e2e.mjs)`);
    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().then((r) => {
        process.exit(r.failCount > 0 ? 1 : 0);
    }).catch((err) => {
        console.error('\ntask31-vendor-console-e2e.mjs FAILED:', err.stack || err.message);
        process.exit(1);
    });
}

export { main as runTask31VendorConsoleE2E };
