// auditor-gui/server.js
//
// Task 29e amendment (2026-12-01, human direction): this GUI's scope was
// cut down from a full task-submission/disclosure console to a single
// thing -- "basically just a gui for auditor to compare data." This file
// used to be 476 lines built for the OLD flat Task/Segment/Contractor +
// granular-disclosure model (task status lookup, disclose-with-field-
// select, HR propose/approve onboarding, demo-world seeding) and had only
// been minimally patched, not redesigned, to keep compiling through
// 29b/29c's rewrite. All of that is gone from this file now -- gutted
// down to the two genuinely reusable pieces (static file serving, the
// wallet-selector plumbing) plus one new thing: a generic proxy for the
// POST /api/audit/* routes Task 29e's server.js change adds to the real
// api-server. See NOTES.md ("Task 29e") for the full writeup of what was
// kept, what was dropped, and why.
//
// Division of labor, unchanged from before this rewrite:
//   - Browser (public/*.html, public/app.js, public/signing-browser.js):
//     derives the keypair from the seed typed into the form AND produces
//     the signature, entirely client-side, using the real
//     @midnight-ntwrk/onchain-runtime-v3 WASM + compiled contract loaded via
//     a browser-compatible path (see public/vendor/ and NOTES.md "Task 2").
//     The seed and the derived private scalar never leave the tab.
//   - This process: serves those static files, and proxies already-signed
//     requests to the real api-server (api-server/server.js, default
//     :3000) -- which is what actually talks to the chain. It reads
//     req.body only to pass it through verbatim; it never computes,
//     inspects the meaning of, or logs any signature field as key
//     material. There is no signing.js import here, no seed, no private
//     key, no Schnorr math anywhere in this file -- grep it, there's
//     nothing to find.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = process.env.GUI_PORT || 3100;
const API_BASE = process.env.API_SERVER_URL || 'http://localhost:3000';

// Demo-data manifest (scripts/seed-demo.mjs, one level up) -- read ONLY to
// give the wallet selector below nicer labels ("Ferrovia Pipeline
// Services (CONTRACTOR)" instead of a bare "vendor"). PUBLIC fields only
// (party -> display name), same file the old GUI used for the same
// purpose -- see scripts/seed-demo.mjs's own header for why reading it
// needs no signature at all. This GUI no longer has any button that
// triggers seeding -- that was part of the submission-era demo-world
// flow this rewrite dropped (see file header).
const SCRIPTS_DIR = path.join(__dirname, '..', 'scripts');
const MANIFEST_PATH = process.env.SEED_MANIFEST_FILE || path.join(SCRIPTS_DIR, 'seed-manifest.json');

// ---- Wallet selector (reused as-is from the pre-rewrite skeleton) ----
//
// Lists the configured test wallets (wallets/<party>.env, created by
// wallets/parties.mjs / scripts/seed-demo.mjs) so a presenter can pick one
// from a dropdown instead of typing/copy-pasting a seed string. This still
// doesn't touch key material server-side: it reads back the SEED string
// each file already holds (the same "0x..." text a presenter would
// otherwise type into the seed field by hand) and hands it to the
// browser; keyId/signing math stays entirely client-side in
// signing-browser.js. Kept in this rewrite because the comparator view
// below still needs an auditor identity to sign the proof-of-Role.AUDITOR
// call every /api/audit/* route requires (see that route's own comment in
// api-server/server.js) -- "no wallet-based signing flow" in this task's
// own amendment means no OLD submission-style signing flow, not "no
// signing at all"; the zero-server-key-custody rule still applies to
// whatever signing IS still needed.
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

// ---- Contract-status banner (reused as-is) ----
//
// Thin reshape of api-server's existing GET /health (contractAddress +
// network) -- no new on-chain read, just a browser-friendly shape for the
// "we're on a real chain" banner.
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

// ---- Auditor comparator proxy: POST /api/audit/* ----
//
// The real api-server (Task 29e) already exposes exactly four routes --
// POST /api/audit/tasks/:taskId, POST /api/audit/project/members/:id,
// POST /api/audit/project/info, POST /api/audit/records -- each expecting
// a browser-signed body (pubKeyX/pubKeyY/sigRx/sigRy/sigS/nonce, plus
// proofTaskId for the latter three; see that file's own header comment
// for why). This GUI's own path shape mirrors api-server's exactly, so a
// single generic proxy forwards any POST under /api/audit/ straight
// through -- same "read req.body only to pass it through verbatim, never
// inspect it as key material" rule the old handleDisclose followed, now
// written once instead of once per route.
async function proxyAudit(req, res, pathname) {
    let body;
    try {
        body = await readJsonBody(req);
    } catch {
        return sendJson(res, 400, { error: 'invalid JSON body' });
    }
    try {
        const upstream = await fetch(`${API_BASE}${pathname}`, {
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

// ---- Agent-network public files (AGENTIC-WEB-SPEC.md Section 2/8: agent-manifest.json
// and every network file it declares need public GET + CORS; agentify-website-skill's
// scripts/serve_site.mjs sends these on exactly this file set, replicated here since
// this GUI runs its own hand-rolled server rather than that dev-only script).
const AGENT_PUBLIC_PATHS = new Set([
    '/agent-manifest.json',
    '/links.json',
    '/agent-mcp.json',
    '/pipeline_auditor.network.json',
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
        if (url.pathname.startsWith('/api/audit/') && req.method === 'POST') {
            return await proxyAudit(req, res, url.pathname);
        }
    } catch (err) {
        return sendJson(res, 500, { error: err.message });
    }

    return serveStatic(req, res, url.pathname);
});

server.listen(PORT, () => {
    // Keep the exact substring "Auditor GUI listening" in this line --
    // tests/lib/spawn-gui.mjs, tests/task2-e2e.mjs (both wired into `npm
    // test`) poll stdout for it to know the process is ready. Changing the
    // wording here means updating both.
    console.log(`\u{1F50E} Auditor GUI listening (comparator view) on http://localhost:${PORT}`);
    console.log(`   Proxying signed calls to api-server at ${API_BASE}`);
    console.log(`   GET  /api/wallets for the configured test-wallet list (wallet selector).`);
    console.log(`   GET  /api/contract-status for the connected-address/chain banner.`);
    console.log(`   POST /api/audit/tasks/:taskId | /api/audit/project/members/:identityHash | /api/audit/project/info | /api/audit/records`);
    console.log(`        -- generic proxy to api-server's auditor content-access + verification surface (AUDITOR-signed; Task 29e).`);
});
