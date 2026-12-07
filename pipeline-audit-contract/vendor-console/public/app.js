// app.js (vendor-console)
//
// Task 31. Division of labor matches auditor-gui/public/app.js's own
// (see signing-browser.js's header for the full "signing never leaves this
// tab" story) -- this file signs submitTask calls instead of disclose
// calls, and adds the optimistic-UI + passive-widget mechanics that are
// this task's actual deliverable.
import { deriveKeypairFromSeed, signSubmitTask, keyIdFor } from './signing-browser.js';

function bytes32(str) {
    const buf = new TextEncoder().encode(str);
    if (buf.length > 32) {
        throw new Error(`"${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
    }
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

function toHex(bytesOrBigints) {
    return Array.from(bytesOrBigints)
        .map((b) => Number(b).toString(16).padStart(2, '0'))
        .join('');
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function shortHex(hex, startLen = 8, endLen = 6) {
    if (!hex || hex.length <= startLen + endLen + 1) return hex || '';
    return `${hex.slice(0, startLen)}…${hex.slice(-endLen)}`;
}

// Mirrors api-server/server.js's own STATUS_ENUM/STATUS_LABEL -- the form's
// dropdown value (a label) needs to become the numeric enum submitTaskDigestPure
// expects for signing, and the preview needs to show the SAME label the
// server's own publicRecord will end up carrying.
const STATUS_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };

function humanizeError(status, body) {
    const raw = body?.error || '';
    if (status === 403) {
        if (/Contractor is deactivated/i.test(raw)) {
            return 'This wallet is an approved contractor, but has been deactivated — an admin would need to reactivate it before it can submit tasks.';
        }
        if (/Auditors cannot write/i.test(raw)) {
            return 'This wallet holds Role.AUDITOR — auditors are structurally locked out of writes (Task 26). Pick a CONTRACTOR wallet instead.';
        }
        return 'Signature rejected — either this seed/signature doesn\'t match, or this signer isn\'t an approved, active contractor.';
    }
    if (status === 402) {
        return 'DUST permanent failure — this identity cannot currently afford to write (its DUST cap/generation rate is insufficient). Not a retry-able blip.';
    }
    if (status === 409) {
        if (/Replay: nonce must increase/i.test(raw)) {
            return 'Nonce too low — this signer already used that nonce (or higher) on this contract. Bump the nonce and try again.';
        }
        return 'Rejected as a duplicate/replay by the chain.';
    }
    if (status === 400) {
        return `Request rejected before reaching the chain: ${raw}`;
    }
    if (status === 502) {
        return `Could not reach the API server — is it running? (${raw})`;
    }
    return raw || `Request failed with HTTP ${status}.`;
}

async function showResultData(url, opts) {
    try {
        const res = await fetch(url, opts);
        const body = await res.json();
        return { ok: res.ok, status: res.status, body };
    } catch (err) {
        return { ok: false, status: 0, body: { error: err.message } };
    }
}

// ---- Wallet directory: GET /api/wallets (reused verbatim from auditor-gui) ----
let wallets = [];
const keyIdIndex = new Map();

function roleLabel(wallet) {
    return `${wallet.label} (${wallet.role})`;
}

async function loadWallets() {
    const select = document.getElementById('wallet-select');
    try {
        const res = await fetch('/api/wallets');
        const body = await res.json();
        wallets = body.wallets || [];
    } catch (err) {
        select.insertAdjacentHTML('beforeend', `<option disabled>Failed to load wallets: ${escapeHtml(err.message)}</option>`);
        return;
    }

    for (const w of wallets) {
        const opt = document.createElement('option');
        opt.value = w.party;
        opt.textContent = roleLabel(w);
        select.appendChild(opt);
    }

    await Promise.all(wallets.map(async (w) => {
        try {
            const identity = await deriveKeypairFromSeed(w.seed);
            const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
            keyIdIndex.set(keyId, w);
        } catch {
            // Leaves this wallet out of the keyId index -- its label just
            // won't resolve later. Doesn't block the rest of the dropdown.
        }
    }));
}

function describeSigner(keyIdHex) {
    const wallet = keyIdIndex.get(keyIdHex);
    const short = shortHex(keyIdHex);
    return wallet ? `${roleLabel(wallet)} — keyId <span class="keyid">${short}</span>` : `unknown signer — keyId <span class="keyid">${short}</span>`;
}

document.getElementById('wallet-select').addEventListener('change', async (ev) => {
    const party = ev.target.value;
    const el = document.getElementById('wallet-identity');
    if (!party) { el.textContent = ''; return; }
    const wallet = wallets.find((w) => w.party === party);
    document.getElementById('form-seed').value = wallet.seed;
    // Fresh wall-clock nonce avoids a confusing 409 "replay" rejection
    // masking the 403 role/status check a deliberately-wrong wallet pick
    // is meant to demo -- same reasoning as auditor-gui's own wallet-select
    // handler (nonces are checked before the role/status asserts).
    document.getElementById('form-nonce').value = String(Date.now());
    el.textContent = 'Deriving keyId locally...';
    try {
        const identity = await deriveKeypairFromSeed(wallet.seed);
        const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
        el.innerHTML = `Acting as: <span class="role-pill">${escapeHtml(wallet.role)}</span> ${escapeHtml(wallet.label)} — keyId <span class="keyid">${shortHex(keyId)}</span>`;
    } catch (err) {
        el.textContent = `Failed to derive identity: ${err.message}`;
    }
});

// ---- Contract-status banner (reused verbatim) ----
async function loadContractStatus() {
    const el = document.getElementById('contract-status-banner');
    try {
        const res = await fetch('/api/contract-status');
        const body = await res.json();
        el.className = 'status-banner ' + (body.connected ? 'status-banner-connected' : 'status-banner-disconnected');
        el.textContent = body.connected
            ? `🟢 Connected — chain: ${body.network} · contract: ${shortHex(body.contractAddress, 10, 8)}`
            : `🔴 Not connected — ${body.error || 'api-server unreachable'}`;
    } catch (err) {
        el.className = 'status-banner status-banner-disconnected';
        el.textContent = `🔴 Could not check contract status: ${err.message}`;
    }
}

loadWallets();
loadContractStatus();
document.getElementById('form-timestamp').value = String(Math.floor(Date.now() / 1000));

// ---- Submit form: optimistic UI around POST /api/tasks ----

function renderError(el, status, body) {
    el.innerHTML = `
        <div class="error-banner">⚠️ ${escapeHtml(humanizeError(status, body))}</div>
        <details class="raw-response"><summary>raw response (HTTP ${status})</summary><pre>${escapeHtml(JSON.stringify(body, null, 2))}</pre></details>
    `;
}

// The "it's the actual optimistic-UI deliverable" render -- built ENTIRELY
// from the form's own data plus the signer's own locally-derived keyId
// (which IS the contractorId the server will independently compute the
// exact same way -- see api-server/server.js's `keyIdFor(pubKeyX, pubKeyY)`
// call at its submitTask handler's own publicRecord construction). Nothing
// here has been confirmed by the server yet.
function renderPendingPreview(el, record) {
    el.innerHTML = `
        <div class="pending-banner">⏳ PENDING — submitted locally, not yet confirmed on-chain (~20-30s typical). This is the optimistic preview, rendered before the request even resolved.</div>
        <pre class="result">${escapeHtml(JSON.stringify(record, null, 2))}</pre>
    `;
}

function renderSettled(el, record, keyIdHex) {
    el.innerHTML = `
        <div class="success-banner">✅ SETTLED — confirmed on-chain, read back through GET /api/tasks/:taskId.</div>
        <p>Submitted by: ${describeSigner(keyIdHex)}</p>
        <pre class="result">${escapeHtml(JSON.stringify(record, null, 2))}</pre>
    `;
}

function renderRolledBack(el, reasonHtml, lastPreview) {
    el.innerHTML = `
        <div class="error-banner">↩️ ROLLED BACK — ${reasonHtml}</div>
        ${lastPreview ? `<p class="hint">The optimistic preview that was showing (now withdrawn):</p><pre class="result">${escapeHtml(JSON.stringify(lastPreview, null, 2))}</pre>` : ''}
    `;
}

function collectFormTask() {
    return {
        taskId: document.getElementById('form-task-id').value.trim(),
        segmentId: document.getElementById('form-segment-id').value.trim(),
        status: document.getElementById('form-status').value,
        reportHash: document.getElementById('form-report-hash').value.trim(),
        measurements: document.getElementById('form-measurements').value,
        timestamp: document.getElementById('form-timestamp').value.trim(),
    };
}

document.getElementById('submit-btn').addEventListener('click', async () => {
    const el = document.getElementById('submit-result');
    const seed = document.getElementById('form-seed').value.trim();
    const nonce = document.getElementById('form-nonce').value.trim();
    const task = collectFormTask();

    if (!seed || !nonce) { el.textContent = 'Signer seed and nonce are both required.'; return; }
    if (!task.taskId || !task.segmentId || !task.reportHash || !task.timestamp) {
        el.textContent = 'Task ID, segment ID, report hash, and timestamp are all required.';
        return;
    }

    let taskIdBytes, segmentIdBytes, reportHashBytes;
    try {
        taskIdBytes = bytes32(task.taskId);
        segmentIdBytes = bytes32(task.segmentId);
        reportHashBytes = bytes32(task.reportHash);
    } catch (err) {
        el.textContent = err.message;
        return;
    }

    el.textContent = 'Signing locally...';
    let identity, keyIdHex, sig;
    try {
        identity = await deriveKeypairFromSeed(seed);
        keyIdHex = toHex(keyIdFor(identity.pkX, identity.pkY));
        sig = await signSubmitTask(identity, BigInt(nonce), {
            taskId: taskIdBytes,
            segmentId: segmentIdBytes,
            timestamp: BigInt(task.timestamp),
            status: STATUS_ENUM[task.status],
            reportHash: reportHashBytes,
            measurements: task.measurements,
        });
    } catch (err) {
        el.textContent = `Signing failed: ${err.message}`;
        return;
    }

    // ---- The optimistic-UI deliverable itself: render BEFORE fetch() ----
    const preview = {
        taskId: task.taskId,
        segmentId: task.segmentId,
        contractorId: keyIdHex,
        timestamp: task.timestamp,
        status: task.status,
    };
    renderPendingPreview(el, preview);

    // Auto-wire the passive widget to the same taskId and start watching --
    // the concrete "a different widget sees it too" proof, driven by the
    // same submit action instead of requiring a second manual step.
    document.getElementById('watch-task-id').value = task.taskId;
    startWatching(task.taskId);

    const { ok, status, body } = await showResultData('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            pubKeyX: sig.pubKeyX.toString(),
            pubKeyY: sig.pubKeyY.toString(),
            sigRx: sig.sigRx.toString(),
            sigRy: sig.sigRy.toString(),
            sigS: sig.sigS.toString(),
            nonce: sig.nonce.toString(),
            rand: sig.rand,
            taskId: task.taskId,
            segmentId: task.segmentId,
            timestamp: task.timestamp,
            status: task.status,
            reportHash: task.reportHash,
            detailedMeasurements: task.measurements,
        }),
    });

    if (!ok) {
        renderError(el, status, body);
        return;
    }

    // Task 30's own comment: submitTask returns a clean `false` (not a
    // throw) for "already exists" / "caller not approved" -- an HTTP 200
    // with `result === false` is a REAL rejection, not a success, and must
    // roll back exactly like a thrown/non-2xx response. See BACKLOG.md's
    // Task 30 entry, direction point 1, for why this is called out
    // explicitly rather than left to be discovered the hard way.
    const submitted = body.result?.private?.result ?? body.result?.public?.result;
    if (submitted !== true) {
        renderRolledBack(el, 'the chain accepted the request but returned <code>false</code> — the task likely already exists, or this signer is not an approved contractor (the circuit does not distinguish which).', preview);
        return;
    }

    // Success: re-fetch the real record through the SAME GET route the
    // passive widget uses -- never trust the raw CallResult shape as the
    // display value, and never bypass Task 30's shared-cache overlay for
    // this read either (see this file's own proxyGetTask comment in
    // vendor-console/server.js).
    const real = await showResultData(`/api/tasks/${encodeURIComponent(task.taskId)}`);
    if (real.ok) {
        renderSettled(el, real.body, keyIdHex);
    } else {
        // Settled on-chain (submitted === true above), but the read-back
        // itself failed -- still a success, just report it plainly rather
        // than pretending we have the server's row.
        el.innerHTML = `
            <div class="success-banner">✅ SETTLED on-chain, but the read-back request failed (HTTP ${real.status}) -- see raw response.</div>
            <details class="raw-response"><summary>raw response</summary><pre>${escapeHtml(JSON.stringify(real.body, null, 2))}</pre></details>
        `;
    }
});

// ---- Passive widget: independent GET /api/tasks/:taskId poller ----
//
// Point 4's own deliverable. This code path shares NOTHING with the submit
// handler above except the taskId string -- no shared in-memory object, no
// direct call into the optimistic-preview renderer. It only ever calls
// GET /api/tasks/:taskId, exactly like any unrelated dashboard/service
// would, which is what makes "it sees PENDING too, independently" a real
// demonstration rather than a staged one.
let watchTimer = null;

function renderWatch(el, status, body) {
    if (status === 404) {
        el.innerHTML = `<p class="hint">No record found yet for this task ID.</p>`;
        return;
    }
    if (status !== 200) {
        el.innerHTML = `<div class="error-banner">⚠️ ${escapeHtml(humanizeError(status, body))}</div>`;
        return;
    }
    // `pending` is `true`/`false` once the response has been through Task
    // 30's cacheAside() fallback path; it's simply ABSENT (undefined) for
    // the content-store-served branch, which only ever returns an
    // already-settled row by construction (see api-server/server.js's own
    // comment on GET /api/tasks/:taskId) -- treat "not === true" as settled
    // in both cases, never require an explicit `false`.
    const pending = body.pending === true;
    el.innerHTML = `
        <div class="${pending ? 'pending-banner' : 'success-banner'}">
            ${pending ? '⏳ PENDING_SETTLEMENT (shared-cache overlay)' : '✅ SETTLED'}
        </div>
        <pre class="result">${escapeHtml(JSON.stringify(body, null, 2))}</pre>
    `;
}

async function pollOnce(taskId, el) {
    const { status, body } = await showResultData(`/api/tasks/${encodeURIComponent(taskId)}`);
    renderWatch(el, status, body);
}

function startWatching(taskId) {
    if (!taskId) return;
    const el = document.getElementById('watch-result');
    if (watchTimer) clearInterval(watchTimer);
    pollOnce(taskId, el);
    // 1.5s poll cadence -- fast enough to visibly show the PENDING ->
    // SETTLED transition over the ~20-30s settlement window without
    // hammering the shared cache (a cheap Redis GET either way, but no
    // reason to poll faster than a human can usefully watch).
    watchTimer = setInterval(() => pollOnce(taskId, el), 1500);
}

function stopWatching() {
    if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
}

document.getElementById('watch-btn').addEventListener('click', () => {
    startWatching(document.getElementById('watch-task-id').value.trim());
});
document.getElementById('stop-watch-btn').addEventListener('click', stopWatching);
