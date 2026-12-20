// tests/vendor-console-advanced-panel-e2e.mjs
//
// BACKLOG.md "Vendor-console — bolt an advanced/granular lookup panel onto the
// existing UI" (human decision, 2026-12-19). Proves the advanced panel's done
// condition against a real, disposable api-server + chain, not mocked:
// - a real submitTask settles through the guided flow's existing sign+submit path
//   (page.js's VendorPage._signAndSubmit, exercised via the REAL browser-signing
//   path over real HTTP, same technique task31-vendor-console-e2e.mjs already
//   established -- see task2-import-map-loader.mjs),
// - the advanced panel's underlying read (VendorPage.checkTaskStatus, the exact
//   function app.js's advanced-tab "Look up task" button calls, loaded as the
//   actual public/page.js file served by a real running vendor-console, not a
//   copy) retrieves that same real on-chain-settled record by taskId,
// - the advanced panel's segment lookup (VendorPage.lookupSegment, newly added by
//   this task, proxying api-server's existing GET /api/segments/:segmentId/tasks)
//   lists that same task by segmentId,
// - the new vendor-console/server.js proxy route for that endpoint actually
//   forwards to the real api-server (checked directly via fetch, not just through
//   page.js), and
// - index.html actually ships the tab/toggle markup (advanced-view, tab-advanced,
//   watch-task-id, segment-lookup-id) a human would click through in a browser --
//   a static-shape check, since neither Playwright nor Puppeteer is installed in
//   this worktree (same documented gap agent-playground/README.md and
//   demo/README.md already flag for their own tests).
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { spawnVendorConsole } from './lib/spawn-vendor-console.mjs';
import { deriveKeypairFromSeed, signBootstrap, signAddContractor } from '../api-server/signing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_PORT = Number(process.env.ADVPANEL_E2E_API_PORT || 3098);
const GUI_PORT = Number(process.env.ADVPANEL_E2E_GUI_PORT || 3202);

const VENDOR_SEED = 'advpanel-e2e-vendor';
const ADMIN_SEED = 'advpanel-e2e-admin';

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

let passCount = 0;
let failCount = 0;
const failures = [];
function check(label, cond, detail) {
    if (cond) { passCount++; console.log(`  PASS  ${label}`); }
    else { failCount++; failures.push(label); console.log(`  FAIL  ${label}${detail ? ` (${detail})` : ''}`); }
}

// ---- Everything that needs the GUI process alive, isolated so its own
// try/finally can guarantee gui.stop() runs even if a check throws. ----
async function runAgainstGui(api, gui) {
    // ---- Static shape check: the advanced-panel markup actually shipped ----
    const indexHtml = await (await fetch(`${gui.baseUrl}/`)).text();
    for (const needle of ['id="tab-guided"', 'id="tab-advanced"', 'id="guided-view"', 'id="advanced-view"', 'id="watch-task-id"', 'id="segment-lookup-id"']) {
        check(`index.html contains ${needle}`, indexHtml.includes(needle));
    }

    // ---- Seed one real task via the REAL browser-signing path (same technique
    // task31-vendor-console-e2e.mjs established) ----
    register(pathToFileURL(path.join(__dirname, 'task2-import-map-loader.mjs')), {
        parentURL: pathToFileURL(__dirname + '/'),
        data: { guiBase: gui.baseUrl },
    });
    // page.js has no notion of "current page" in Node (no `location`) -- same
    // override agent-playground-e2e.mjs already uses for its own page-object
    // module, set BEFORE importing page.js since it reads this at module load
    // (the top-level-await wallets/segmentIds fetches).
    globalThis.__PAGE_BASE_URL__ = gui.baseUrl;
    const { deriveKeypairFromSeed: deriveBrowser, signSubmitTask: signSubmitTaskBrowser, keyIdFor: keyIdForBrowser } =
        await import(`${gui.baseUrl}/signing-browser.js`);
    const { VendorPage } = await import(`${gui.baseUrl}/page.js`);

    const browserVendor = await deriveBrowser(VENDOR_SEED);
    const vendorKeyIdHex = Array.from(keyIdForBrowser(browserVendor.pkX, browserVendor.pkY)).map((b) => Number(b).toString(16).padStart(2, '0')).join('');

    const taskId = 'advpanel-e2e-task-1';
    const segmentId = 'advpanel-e2e-seg-1';
    const reportHash = 'advpanel-e2e-hash-1';
    const measurements = 'flow=4.1L/min;vibration=ok';
    const timestamp = 1800000200n;

    const sig1 = await signSubmitTaskBrowser(browserVendor, 1n, {
        taskId: bytes32(taskId), segmentId: bytes32(segmentId), timestamp, status: 0, reportHash: bytes32(reportHash), measurements,
    });
    const submit = await post(gui.baseUrl, '/api/tasks', {
        ...sigBody(sig1),
        taskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
    });
    check('seed task submitted (HTTP 200)', submit.status === 200, JSON.stringify(submit.json));
    const submitted = submit.json?.result?.private?.result ?? submit.json?.result?.public?.result;
    check('seed task accepted on-chain (result === true)', submitted === true, JSON.stringify(submit.json));

    // ---- The advanced panel's own deliverable: VendorPage.checkTaskStatus ----
    const lookup = await VendorPage.checkTaskStatus({ taskId });
    check('advanced panel task lookup succeeded', lookup.ok === true, JSON.stringify(lookup));
    check('advanced panel task lookup returned the real settled record (taskId/segmentId/contractorId match)',
        lookup.record?.taskId === taskId && lookup.record?.segmentId === segmentId && lookup.record?.contractorId === vendorKeyIdHex,
        JSON.stringify(lookup));
    check('advanced panel task lookup reports settled, not pending (by now)', lookup.pending === false, JSON.stringify(lookup));

    const missingLookup = await VendorPage.checkTaskStatus({ taskId: 'advpanel-e2e-does-not-exist' });
    check('advanced panel task lookup for a real but nonexistent taskId returns a clean ok:false (not a crash)', missingLookup.ok === false, JSON.stringify(missingLookup));

    // ---- The advanced panel's segment lookup: VendorPage.lookupSegment,
    // exercising the NEW proxy route added by this task ----
    const segLookup = await VendorPage.lookupSegment({ segmentId });
    check('advanced panel segment lookup succeeded', segLookup.ok === true, JSON.stringify(segLookup));
    check('advanced panel segment lookup includes the seeded task',
        segLookup.tasks?.some((t) => t.taskId === taskId), JSON.stringify(segLookup));

    // ---- The new proxy route itself, checked directly (not just through page.js) ----
    const direct = await get(gui.baseUrl, `/api/segments/${encodeURIComponent(segmentId)}/tasks`);
    check('GET /api/segments/:segmentId/tasks proxies through vendor-console/server.js with HTTP 200', direct.status === 200, JSON.stringify(direct.json));
    check('direct proxy response matches page.js\'s own result', direct.json.segmentId === segmentId && direct.json.tasks.some((t) => t.taskId === taskId));

    // ---- Zero-key-custody check, same discipline as task31's own test ----
    const guiOutput = gui.getOutput();
    const seedHexVendor = Buffer.from(VENDOR_SEED, 'utf8').toString('hex');
    const forbidden = [VENDOR_SEED, seedHexVendor, browserVendor.sk.toString(), browserVendor.sk.toString(16)];
    const leaked = forbidden.filter((needle) => guiOutput.includes(needle));
    check('vendor-console server stdout/stderr contains no seed/private-scalar material', leaked.length === 0);
    if (leaked.length > 0) console.log('    leaked substrings found:', leaked);
}

async function main() {
    console.log('== Vendor-console advanced panel end-to-end: real task/segment lookup against a live chain ==\n');

    const api = await spawnFreshServer({ port: API_PORT });
    console.log(`api-server up: ${api.baseUrl}`);

    const admin = deriveKeypairFromSeed(ADMIN_SEED);
    const vendorNode = deriveKeypairFromSeed(VENDOR_SEED);

    try {
        const deploy = await (await fetch(`${api.baseUrl}/api/deploy`, { method: 'POST', body: '{}' })).json();
        check('deploy succeeded', deploy.success === true);

        const bootstrap = await post(api.baseUrl, '/api/admin/bootstrap', sigBody(signBootstrap(admin, 1n)));
        check('bootstrap admin succeeded', bootstrap.status === 200, JSON.stringify(bootstrap.json));

        const addContractor = await post(api.baseUrl, '/api/contractors', {
            ...sigBody(signAddContractor(admin, 2n, vendorNode.pkX, vendorNode.pkY)),
            vendorPubKeyX: vendorNode.pkX.toString(),
            vendorPubKeyY: vendorNode.pkY.toString(),
        });
        check('add contractor (vendor) succeeded', addContractor.status === 200, JSON.stringify(addContractor.json));

        const gui = await spawnVendorConsole({ port: GUI_PORT, apiBase: api.baseUrl });
        console.log(`vendor-console up: ${gui.baseUrl}\n`);
        try {
            await runAgainstGui(api, gui);
        } finally {
            await gui.stop();
        }
    } finally {
        await api.stop();
    }

    console.log(`\n${passCount} passed, ${failCount} failed (vendor-console-advanced-panel-e2e.mjs)`);
    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().then((r) => {
        process.exit(r.failCount > 0 ? 1 : 0);
    }).catch((err) => {
        console.error('\nvendor-console-advanced-panel-e2e.mjs FAILED:', err.stack || err.message);
        process.exit(1);
    });
}

export { main as runVendorConsoleAdvancedPanelE2E };
