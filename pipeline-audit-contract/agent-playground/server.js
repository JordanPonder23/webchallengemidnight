// agent-playground/server.js
//
// BACKLOG.md's "Browser runtime — run the agent network in the page" task.
// Structural mirror of vendor-console/server.js and auditor-gui/server.js
// (see those files' own headers) -- same division of labor: this process
// serves static files and proxies ALREADY-SIGNED requests to the real
// api-server; it never imports signing.js, never sees a seed, never
// computes or logs a signature field as key material. There is no new
// server-side business logic here at all.
//
// Unlike the two existing GUIs (each of which exposes a hand-picked subset
// of api-server routes, one proxy function per route, for documentation
// clarity), this page's whole point is to drive EVERY capability BOTH
// published agent networks (agent-network-descriptor/capabilities.config.mjs)
// claim, plus the onboarding routes needed to get a fresh agent identity
// approved as a CONTRACTOR exactly like a human employee (identity-adapter/
// test/live-submit.mjs's own scenario, replayed from a browser instead of a
// Node script) -- so instead of N hand-written passthroughs, this file has
// ONE generic proxy for any method under /api/*, forwarding body/query
// verbatim and returning api-server's own status+json unread. api/wallets
// is the one read this process answers itself (reused as-is from the other
// two GUIs' own handleWallets) since it reads local wallet seed files, not
// api-server.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
// Distinct default port from vendor-console (3200) and auditor-gui (3100) --
// all three are meant to run side by side.
const PORT = process.env.GUI_PORT || 3300;
const API_BASE = process.env.API_SERVER_URL || 'http://localhost:3000';

// ---- Wallet directory (reused verbatim from vendor-console/server.js /
// auditor-gui/server.js) -- the playground needs ADMIN and HR's seeds (to
// propose/approve a fresh agent identity's onboarding) in addition to the
// CONTRACTOR/AUDITOR ones the other two GUIs already list. ----
const SCRIPTS_DIR = path.join(__dirname, '..', 'scripts');
const MANIFEST_PATH = process.env.SEED_MANIFEST_FILE || path.join(SCRIPTS_DIR, 'seed-manifest.json');
const WALLETS_DIR = path.join(__dirname, '..', 'wallets');
const WALLET_PARTIES = [
    { party: 'admin', role: 'ADMIN', fallbackLabel: 'Admin (bootstrap identity)' },
    { party: 'hr', role: 'HR', fallbackLabel: 'HR (onboarding proposer)' },
    { party: 'vendor', role: 'CONTRACTOR' },
    { party: 'vendor2', role: 'CONTRACTOR' },
    { party: 'vendor3', role: 'CONTRACTOR' },
    { party: 'auditor', role: 'AUDITOR' },
    { party: 'auditor2', role: 'AUDITOR' },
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
        wallets.push({ party: w.party, role: w.role, label: labels[w.party] || w.fallbackLabel || w.party, seed });
    }
    sendJson(res, 200, { wallets });
}

// ---- Contract-status banner (reused verbatim from vendor-console/server.js
// / auditor-gui/server.js) -- NOT a generic /api/* passthrough: api-server
// itself has no /api/contract-status route, only GET /health. Both other
// GUIs reshape that into this banner-friendly shape locally; this one does
// the exact same reshape rather than 404ing on a bare proxy. ----
async function handleContractStatus(req, res) {
    try {
        const upstream = await fetch(`${API_BASE}/health`);
        const body = await upstream.json();
        if (!upstream.ok) {
            return sendJson(res, 200, { connected: false, error: body.error || `api-server returned HTTP ${upstream.status}` });
        }
        sendJson(res, 200, { connected: true, contractAddress: body.contractAddress, network: body.network });
    } catch (err) {
        sendJson(res, 200, { connected: false, error: `Could not reach api-server at ${API_BASE}: ${err.message}` });
    }
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.wasm': 'application/wasm',
    '.json': 'application/json; charset=utf-8',
};

function sendJson(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(data);
}

async function readRawBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks);
}

// ---- Generic /api/* proxy (everything except /api/wallets above) ----
//
// Forwards method + query string + body verbatim to api-server and returns
// its status + body unread/uninspected -- same "pass it through, never
// touch it as key material" rule the other two GUIs' own per-route proxies
// follow, just written once for the full route set this page needs
// (onboarding propose/approve, tasks, audit/*, segments, contract-status)
// instead of one function per route.
async function proxyApi(req, res, pathnameWithSearch) {
    let body;
    try {
        body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readRawBody(req);
    } catch {
        return sendJson(res, 400, { error: 'could not read request body' });
    }
    try {
        const upstream = await fetch(`${API_BASE}${pathnameWithSearch}`, {
            method: req.method,
            headers: body ? { 'Content-Type': 'application/json' } : undefined,
            body,
        });
        const text = await upstream.text();
        res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
        res.end(text);
    } catch (err) {
        sendJson(res, 502, { error: `Could not reach api-server at ${API_BASE}: ${err.message}` });
    }
}

// ---- Agent-network public files + coded-tool sandbox CSP ----
//
// This page does NOT publish its own agent-manifest.json/network.json --
// it is the cross-network playground/runtime harness for the two REAL
// published networks (vendor-console's, auditor-gui's), not a third
// network (see agent-network-descriptor/capabilities.config.mjs's header
// comment on why a third, orchestrator-fronted network is explicitly out
// of scope). The sandbox-worker CSP is still needed if a future session
// mounts a coded-tool bundle from this page.
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

function serveStatic(req, res, pathname) {
    const rel = pathname === '/' ? '/index.html' : pathname;
    const filePath = path.join(PUBLIC_DIR, rel);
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
        if (url.pathname.startsWith('/api/')) {
            return await proxyApi(req, res, url.pathname + url.search);
        }
    } catch (err) {
        return sendJson(res, 500, { error: err.message });
    }
    return serveStatic(req, res, url.pathname);
});

server.listen(PORT, () => {
    // Keep the exact substring "Agent Playground listening" -- tests/lib/
    // spawn-agent-playground.mjs polls stdout for it, same convention as
    // the other two GUIs' own spawn helpers.
    console.log(`\u{1F916} Agent Playground listening on http://localhost:${PORT}`);
    console.log(`   Proxying /api/* to api-server at ${API_BASE}`);
});
