// tests/auditor-gui-advanced-panel-e2e.mjs
//
// BACKLOG.md "Auditor-gui — bolt an advanced/granular lookup panel onto the
// existing UI" (human decision, 2026-12-19; explicitly the sibling of
// vendor-console-advanced-panel-e2e.mjs -- same shape, same discipline). Proves the
// advanced panel's done condition against a real, disposable api-server + chain, not
// mocked:
// - a real AUDITOR identity is onboarded and a real task is submitted via the
//   existing admin/vendor flows (same primitives task2-e2e.mjs already uses),
// - the advanced panel's underlying read (AuditorPage.lookupRecordWithSeed, the
//   exact function app.js's Advanced-tab "Look up record" button calls, loaded as
//   the actual public/page.js file served by a real running auditor-gui, not a
//   copy) retrieves that same real on-chain-verified record given only a raw
//   "task:<taskId>" record ID -- no record-kind selector needed,
// - that result is byte-for-byte identical to the Guided tab's own
//   compareRecordWithSeed call for the same record -- proving the Advanced tab is a
//   different ENTRY POINT into the one real comparator, not a second implementation,
// - an unrecognized record-ID shape returns a clean ok:false (not a crash), and
// - index.html actually ships the tab/toggle markup (advanced-view, tab-advanced,
//   lookup-record-id, lookup-btn) a human would click through in a browser -- a
//   static-shape check, since neither Playwright nor Puppeteer is installed in this
//   worktree (same documented gap vendor-console-advanced-panel-e2e.mjs already
//   flags for its own test).
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { spawnGui } from './lib/spawn-gui.mjs';
import { deriveKeypairFromSeed, signBootstrap, signOnboard, signAddContractor, signSubmitTask } from '../api-server/signing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_PORT = Number(process.env.ADVPANEL_AUDITOR_E2E_API_PORT || 3099);
const GUI_PORT = Number(process.env.ADVPANEL_AUDITOR_E2E_GUI_PORT || 3102);

const ADMIN_SEED = 'advpanel-auditor-e2e-admin';
const VENDOR_SEED = 'advpanel-auditor-e2e-vendor';
const AUDITOR_SEED = 'advpanel-auditor-e2e-auditor';

const TASK_ID = 'advpanel-auditor-e2e-task-1';
const SEGMENT_ID = 'advpanel-auditor-e2e-seg-1';
const REPORT_HASH = 'advpanel-auditor-e2e-hash-1';
const MEASUREMENTS = 'flow=3.9L/min;vibration=ok';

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

let passCount = 0;
let failCount = 0;
const failures = [];
function check(label, cond, detail) {
    if (cond) { passCount++; console.log(`  PASS  ${label}`); }
    else { failCount++; failures.push(label); console.log(`  FAIL  ${label}${detail ? ` (${detail})` : ''}`); }
}

// ---- Everything that needs the GUI process alive, isolated so its own
// try/finally can guarantee gui.stop() runs even if a check throws. ----
async function runAgainstGui(gui) {
    // ---- Static shape check: the advanced-panel markup actually shipped ----
    const indexHtml = await (await fetch(`${gui.baseUrl}/`)).text();
    for (const needle of ['id="tab-guided"', 'id="tab-advanced"', 'id="guided-view"', 'id="advanced-view"', 'id="lookup-record-id"', 'id="lookup-btn"']) {
        check(`index.html contains ${needle}`, indexHtml.includes(needle));
    }

    register(pathToFileURL(path.join(__dirname, 'task2-import-map-loader.mjs')), {
        parentURL: pathToFileURL(__dirname + '/'),
        data: { guiBase: gui.baseUrl },
    });
    // page.js has no notion of "current page" in Node (no `location`) -- set BEFORE
    // importing page.js since it reads this at module load (the top-level-await
    // wallets fetch), same override vendor-console-advanced-panel-e2e.mjs uses.
    globalThis.__PAGE_BASE_URL__ = gui.baseUrl;
    const { AuditorPage } = await import(`${gui.baseUrl}/page.js`);

    // ---- The advanced panel's own deliverable: a raw "task:<id>" lookup ----
    const lookup = await AuditorPage.lookupRecordWithSeed({ seed: AUDITOR_SEED, nonce: 1, recordId: `task:${TASK_ID}` });
    check('advanced panel record lookup succeeded', lookup.ok === true, JSON.stringify(lookup));
    check('advanced panel record lookup returned the real record (recordId/verified match)',
        lookup.recordId === `task:${TASK_ID}` && lookup.verified === true, JSON.stringify(lookup));

    // ---- Same record, through the Guided tab's own entry point -- must be identical ----
    const guided = await AuditorPage.compareRecordWithSeed({ seed: AUDITOR_SEED, nonce: 2, kind: 'task', taskId: TASK_ID });
    check('guided-tab compare succeeded too', guided.ok === true, JSON.stringify(guided));
    const { signer: lookupSigner, ...lookupRest } = lookup;
    const { signer: guidedSigner, ...guidedRest } = guided;
    check('advanced lookup result is identical to the guided compare result (same comparator, two entry points)',
        JSON.stringify(lookupRest) === JSON.stringify(guidedRest), `${JSON.stringify(lookupRest)} vs ${JSON.stringify(guidedRest)}`);

    // ---- Unrecognized record-ID shape: clean ok:false, not a crash ----
    const badRecordId = await AuditorPage.lookupRecordWithSeed({ seed: AUDITOR_SEED, nonce: 3, recordId: 'not-a-real-namespace:whatever' });
    check('advanced panel lookup for an unrecognized record-ID shape returns a clean ok:false (not a crash)', badRecordId.ok === false, JSON.stringify(badRecordId));

    // ---- Zero-key-custody check, same discipline as every other browser-signing test ----
    const guiOutput = gui.getOutput();
    const seedHexAuditor = Buffer.from(AUDITOR_SEED, 'utf8').toString('hex');
    const forbidden = [AUDITOR_SEED, seedHexAuditor];
    const leaked = forbidden.filter((needle) => guiOutput.includes(needle));
    check('auditor-gui server stdout/stderr contains no seed material', leaked.length === 0);
    if (leaked.length > 0) console.log('    leaked substrings found:', leaked);
}

async function main() {
    console.log('== Auditor-gui advanced panel end-to-end: raw record-ID lookup against a live chain ==\n');

    const api = await spawnFreshServer({ port: API_PORT });
    console.log(`api-server up: ${api.baseUrl}`);

    const admin = deriveKeypairFromSeed(ADMIN_SEED);
    const vendor = deriveKeypairFromSeed(VENDOR_SEED);
    const auditor = deriveKeypairFromSeed(AUDITOR_SEED);

    try {
        const deploy = await (await fetch(`${api.baseUrl}/api/deploy`, { method: 'POST', body: '{}' })).json();
        check('deploy succeeded', deploy.success === true);

        const bootstrap = await post(api.baseUrl, '/api/admin/bootstrap', sigBody(signBootstrap(admin, 1n)));
        check('bootstrap admin succeeded', bootstrap.status === 200, JSON.stringify(bootstrap.json));

        const onboardAuditor = await post(api.baseUrl, '/api/roles', {
            ...sigBody(signOnboard(admin, 2n, auditor.pkX, auditor.pkY, 1)),
            newUserPubKeyX: auditor.pkX.toString(),
            newUserPubKeyY: auditor.pkY.toString(),
            role: 'AUDITOR',
        });
        check('onboard auditor succeeded', onboardAuditor.status === 200, JSON.stringify(onboardAuditor.json));

        const addContractor = await post(api.baseUrl, '/api/contractors', {
            ...sigBody(signAddContractor(admin, 3n, vendor.pkX, vendor.pkY)),
            vendorPubKeyX: vendor.pkX.toString(),
            vendorPubKeyY: vendor.pkY.toString(),
        });
        check('add contractor (vendor) succeeded', addContractor.status === 200, JSON.stringify(addContractor.json));

        const taskSig = signSubmitTask(vendor, 1n, {
            taskId: bytes32(TASK_ID), segmentId: bytes32(SEGMENT_ID), timestamp: 1800000300n, status: 1,
            reportHash: bytes32(REPORT_HASH), measurements: MEASUREMENTS,
        });
        const submitTask = await post(api.baseUrl, '/api/tasks', {
            ...sigBody(taskSig),
            taskId: TASK_ID, segmentId: SEGMENT_ID, timestamp: '1800000300', status: 'COMPLETED',
            reportHash: REPORT_HASH, detailedMeasurements: MEASUREMENTS,
        });
        check('seed task submitted and accepted on-chain', submitTask.status === 200 && (submitTask.json?.result?.private?.result === true || submitTask.json?.result?.public?.result === true), JSON.stringify(submitTask.json));

        const gui = await spawnGui({ port: GUI_PORT, apiBase: api.baseUrl });
        console.log(`auditor-gui up: ${gui.baseUrl}\n`);
        try {
            await runAgainstGui(gui);
        } finally {
            await gui.stop();
        }
    } finally {
        await api.stop();
    }

    console.log(`\n${passCount} passed, ${failCount} failed (auditor-gui-advanced-panel-e2e.mjs)`);
    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().then((r) => {
        process.exit(r.failCount > 0 ? 1 : 0);
    }).catch((err) => {
        console.error('\nauditor-gui-advanced-panel-e2e.mjs FAILED:', err.stack || err.message);
        process.exit(1);
    });
}

export { main as runAuditorGuiAdvancedPanelE2E };
