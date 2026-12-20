// vendor-console/server.js
//
// Task 31: a NEW, separate GUI package -- not a reopening of auditor-gui's
// scope. auditor-gui is read-only by deliberate design (Task 29e's rewrite
// explicitly removed its old task-submission console -- see that task's
// NOTES.md entry and auditor-gui/public/app.js's own header comment). This
// package is the write-capable console Task 31's own BACKLOG.md entry
// flagged as the default assumption rather than a silent decision: see
// NOTES.md ("Task 31") for the explicit confirmation this session recorded
// before writing any code here.
//
// Division of labor is IDENTICAL to auditor-gui/server.js's own (see that
// file's header) -- this file is a close structural mirror, not a
// redesign:
//   - Browser (public/*.html, public/app.js, public/signing-browser.js --
//     the LATTER an exact copy of auditor-gui's own, unmodified): derives
//     the keypair from the typed seed AND signs the submitTask payload
//     entirely client-side, via the real compiled-contract WASM
//     (public/vendor/, also copied verbatim from auditor-gui/public/vendor
//     -- same compiled artifacts, so there is no second, independently-
//     built copy of the signing math to drift from the original). The seed
//     and the derived private scalar never leave the tab.
//   - This process: serves those static files, and proxies already-signed
//     requests to the real api-server (default :3000). It reads req.body
//     only to pass it through verbatim to POST /api/tasks -- never
//     computes, inspects, or logs any signature field as key material.
//     There is no signing.js import here, no seed, no private key, no
//     Schnorr math anywhere in this file.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
// Distinct default port from auditor-gui's 3100 -- the two GUIs are meant
// to run side by side (a vendor submitting, an auditor comparing).
const PORT = process.env.GUI_PORT || 3200;
const API_BASE = process.env.API_SERVER_URL || 'http://localhost:3000';

// ---- Wallet directory (reused verbatim from auditor-gui/server.js) ----
//
// Lists the configured test wallets so a presenter can pick a CONTRACTOR
// identity (or, to demo the generic rollback+error path, a non-contractor
// one -- AUDITOR/HR wallets are deliberately left in this list too) from a
// dropdown instead of typing/pasting a seed. Still never touches key
// material server-side -- see auditor-gui/server.js's own comment on this
// same function for the full reasoning, unchanged here.
const SCRIPTS_DIR = path.join(__dirname, '..', 'scripts');
const MANIFEST_PATH = process.env.SEED_MANIFEST_FILE || path.join(SCRIPTS_DIR, 'seed-manifest.json');
const WALLETS_DIR = path.join(__dirname, '..', 'wallets');
const WALLET_PARTIES = [
    { party: 'admin', role: 'ADMIN', fallbackLabel: 'Admin (bootstrap identity)' },
    { party: 'vendor', role: 'CONTRACTOR' },
    { party: 'vendor2', role: 'CONTRACTOR' },
    { party: 'vendor3', role: 'CONTRACTOR' },
    { party: 'auditor', role: 'AUDITOR' },
    { party: 'auditor2', role: 'AUDITOR' },
    { party: 'hr', role: 'HR', fallbackLabel: 'HR (onboarding proposer)' },
];

function readWalletSeed(party) {
    const file = path.join(WALLETS_DIR, `${party}.env`);
    const content = fs.readFileSync(file, 'utf8');
    const m = content.match(/WALLET_SEED=(\S+)/);
    if (!m) throw new Error(`${file}: missing WALLET_SEED`);
    return m[1];
}

function loadManifestLabels() {
    const byParty = {};
    try {
        const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
        for (const v of manifest.vendors || []) byParty[v.party] = v.name;
        for (const a of manifest.auditors || []) byParty[a.party] = a.name;
        for (const h of manifest.hr || []) byParty[h.party] = h.name;
    } catch { /* no manifest yet -- every party falls back below */ }
    return byParty;
}

function handleWallets(req, res) {
    const labels = loadManifestLabels();
    const wallets = [];
    for (const w of WALLET_PARTIES) {
        let seed;
        try {
            seed = readWalletSeed(w.party);
        } catch {
            continue; // this party's wallet file doesn't exist yet -- just omit it
        }
        wallets.push({
            party: w.party,
            role: w.role,
            label: labels[w.party] || w.fallbackLabel || w.party,
            seed,
        });
    }
    sendJson(res, 200, { wallets });
}

// ---- Contract-status banner (reused verbatim from auditor-gui/server.js) ----
async function handleContractStatus(req, res) {
    try {
        const upstream = await fetch(`${API_BASE}/health`);
        const body = await upstream.json();
        if (!upstream.ok) {
            return sendJson(res, 200, { connected: false, error: body.error || `api-server returned HTTP ${upstream.status}` });
        }
        sendJson(res, 200, {
            connected: true,
            contractAddress: body.contractAddress,
            network: body.network,
        });
    } catch (err) {
        sendJson(res, 200, { connected: false, error: `Could not reach api-server at ${API_BASE}: ${err.message}` });
    }
}

// ---- Segment-ID suggestions: GET /api/segments ----
//
// Same proxy shape as handleContractStatus above -- a plain read-through to the real
// api-server's new GET /api/segments (segment-ID autofill task). This is a suggestion
// list only; it never validates or blocks a submit, see page.js's VendorPage.segmentIds.
async function handleSegments(req, res) {
    try {
        const upstream = await fetch(`${API_BASE}/api/segments`);
        const body = await upstream.json();
        sendJson(res, upstream.status, body);
    } catch (err) {
        sendJson(res, 200, { segmentIds: [], error: `Could not reach api-server at ${API_BASE}: ${err.message}` });
    }
}

// ---- Advanced-panel segment lookup: GET /api/segments/:segmentId/tasks ----
//
// Same plain read-through shape as handleSegments above, proxying to an api-server
// route that already existed (Task 19's derived-view endpoint) but this GUI never
// exposed -- the advanced lookup panel's "look up every task in a segment" half.
// Reusing this existing route rather than inventing a new one, per the advanced-panel
// task's own instruction.
async function handleSegmentTasks(req, res, segmentId) {
    try {
        const upstream = await fetch(`${API_BASE}/api/segments/${encodeURIComponent(segmentId)}/tasks`);
        const body = await upstream.json();
        sendJson(res, upstream.status, body);
    } catch (err) {
        sendJson(res, 502, { error: `Could not reach api-server at ${API_BASE}: ${err.message}` });
    }
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.wasm': 'application/wasm',
};

function sendJson(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(data);
}

async function readJsonBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    return raw ? JSON.parse(raw) : {};
}

// ---- submitTask proxy: POST /api/tasks ----
//
// Forwards the browser's already-signed body straight through to the real
// api-server, unread -- same "pass it through verbatim, never inspect it
// as key material" rule auditor-gui/server.js's proxyAudit follows for its
// own routes. This is the ONE write route this GUI exposes, matching Task
// 30's own scoping of the backend overlay to submitTask alone (see
// BACKLOG.md's Task 30 entry, open question 5).
async function proxySubmitTask(req, res) {
    let body;
    try {
        body = await readJsonBody(req);
    } catch {
        return sendJson(res, 400, { error: 'invalid JSON body' });
    }
    try {
        const upstream = await fetch(`${API_BASE}/api/tasks`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const upstreamBody = await upstream.json();
        sendJson(res, upstream.status, upstreamBody);
    } catch (err) {
        sendJson(res, 502, { error: `Could not reach api-server at ${API_BASE}: ${err.message}` });
    }
}

// ---- Task read-back proxy: GET /api/tasks/:taskId ----
//
// Both the submit form's own reconciliation read AND the passive second
// widget (Task 31 point 4) go through THIS one route -- neither ever talks
// to content-store or the chain directly from the browser, and neither
// gets a special code path different from the other: both are just a
// GET of this same URL, which is exactly the "a different widget looking
// at data straight from the cache" scenario Task 30's design conversation
// started from. See api-server/server.js's own GET /api/tasks/:taskId
// comment for what's actually behind this (content-store first, Task 30's
// shared-cache PENDING-overlay-aware cacheAside() as the fallback).
async function proxyGetTask(req, res, taskId) {
    try {
        const upstream = await fetch(`${API_BASE}/api/tasks/${encodeURIComponent(taskId)}`);
        const upstreamBody = await upstream.json();
        sendJson(res, upstream.status, upstreamBody);
    } catch (err) {
        sendJson(res, 502, { error: `Could not reach api-server at ${API_BASE}: ${err.message}` });
    }
}

// ---- Agent-network public files (AGENTIC-WEB-SPEC.md Section 2/8: agent-manifest.json
// and every network file it declares need public GET + CORS; agentify-website-skill's
// scripts/serve_site.mjs sends these on exactly this file set, replicated here since
// this GUI runs its own hand-rolled server rather than that dev-only script).
const AGENT_PUBLIC_PATHS = new Set([
    '/agent-manifest.json',
    '/links.json',
    '/agent-mcp.json',
    '/pipeline_vendor.network.json',
    '/.well-known/nsdeploy.json',
    '/.well-known/nsdeploy-agent.json',
]);
// The coded-tool sandbox worker needs this CSP (AGENTIC-WEB-SPEC.md Section 6: coded
// tools run isolated, no network, no further workers) -- same policy serve_site.mjs sends.
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

function serveStatic(req, res, pathname) {
    const rel = pathname === '/' ? '/index.html' : pathname;
    const filePath = path.join(PUBLIC_DIR, rel);
    // Prevent escaping PUBLIC_DIR via a path-traversal pathname (e.g. "/../server.js").
    if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
        res.writeHead(403);
        return res.end('Forbidden');
    }
    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404);
            return res.end('Not found');
        }
        const ext = path.extname(filePath);
        const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
        if (AGENT_PUBLIC_PATHS.has(pathname)) {
            headers['Access-Control-Allow-Origin'] = '*';
        }
        if (pathname === '/runtime/sandbox-worker.js') {
            headers['Content-Security-Policy'] = WORKER_CSP;
        }
        res.writeHead(200, headers);
        res.end(data);
    });
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    try {
        if (url.pathname === '/api/wallets' && req.method === 'GET') {
            return handleWallets(req, res);
        }
        if (url.pathname === '/api/contract-status' && req.method === 'GET') {
            return await handleContractStatus(req, res);
        }
        if (url.pathname === '/api/segments' && req.method === 'GET') {
            return await handleSegments(req, res);
        }
        const segmentTasksMatch = url.pathname.match(/^\/api\/segments\/([^/]+)\/tasks$/);
        if (segmentTasksMatch && req.method === 'GET') {
            return await handleSegmentTasks(req, res, decodeURIComponent(segmentTasksMatch[1]));
        }
        if (url.pathname === '/api/tasks' && req.method === 'POST') {
            return await proxySubmitTask(req, res);
        }
        const taskMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)$/);
        if (taskMatch && req.method === 'GET') {
            return await proxyGetTask(req, res, decodeURIComponent(taskMatch[1]));
        }
    } catch (err) {
        return sendJson(res, 500, { error: err.message });
    }

    return serveStatic(req, res, url.pathname);
});

server.listen(PORT, () => {
    // Keep the exact substring "Vendor Console listening" in this line if
    // a future test harness ever polls stdout for readiness, mirroring
    // auditor-gui/server.js's own "Auditor GUI listening" convention
    // (tests/lib/spawn-gui.mjs).
    console.log(`\u{1F4DD} Vendor Console listening (submitTask + optimistic UI) on http://localhost:${PORT}`);
    console.log(`   Proxying signed calls to api-server at ${API_BASE}`);
    console.log(`   GET  /api/wallets for the configured test-wallet list (wallet selector).`);
    console.log(`   GET  /api/contract-status for the connected-address/chain banner.`);
    console.log(`   GET  /api/segments for the segment-ID autofill <datalist> (suggestion only, not a whitelist).`);
    console.log(`   GET  /api/segments/:segmentId/tasks for the advanced panel's segment lookup.`);
    console.log(`   POST /api/tasks -- forwards a browser-signed submitTask call verbatim.`);
    console.log(`   GET  /api/tasks/:taskId -- read-back proxy (Task 30's shared-cache PENDING overlay underneath).`);
});
