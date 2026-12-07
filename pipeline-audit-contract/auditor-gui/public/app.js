// app.js
//
// Task 29e GUI rewrite: this used to drive a five-section task-
// submission/disclosure console (status lookup, disclose-with-field-
// select, HR propose/approve, demo-world seeding). All of that is gone --
// see server.js's header comment and NOTES.md ("Task 29e") for why. What's
// left: the wallet-selector/contract-status plumbing (reused verbatim),
// plus one new thing -- a single "compare a record against the chain"
// action.
//
// Signing still happens entirely in this tab (see signing-browser.js's
// header) -- the comparator's own read is otherwise unauthenticated
// (Section 8: "the chain is already public"), but every /api/audit/*
// route still requires a real on-chain proof of Role.AUDITOR, reusing
// discloseTaskDetails's existing signed-call shape. The seed typed into
// "Signer seed" is never sent anywhere; only the resulting signature
// fields (pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce) go over the wire,
// to this GUI's own server, which forwards them to api-server unread (see
// auditor-gui/server.js's proxyAudit).
import { deriveKeypairFromSeed, signDisclose, keyIdFor, DISCLOSURE_FIELD } from './signing-browser.js';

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

// Shortens a long hex keyId to "154df7ca…0735f" for display -- the full
// value is still available in the raw-response <details> below it.
function shortHex(hex, startLen = 8, endLen = 6) {
    if (!hex || hex.length <= startLen + endLen + 1) return hex || '';
    return `${hex.slice(0, startLen)}…${hex.slice(-endLen)}`;
}

function humanizeError(status, body) {
    const raw = body?.error || '';
    if (status === 403) {
        if (/Only Auditors can view private details/i.test(raw)) {
            return 'This wallet lacks the AUDITOR role — the auditor content-access surface is restricted to a signer an admin has onboarded as AUDITOR.';
        }
        return 'Signature rejected — either this seed/signature doesn\'t match, or this signer doesn\'t hold Role.AUDITOR.';
    }
    if (status === 409) {
        if (/Replay: nonce must increase/i.test(raw)) {
            return 'Nonce too low — this signer already used that nonce (or a higher one) on this contract. Bump the nonce and try again.';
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

function renderError(el, status, body) {
    el.innerHTML = `
        <div class="error-banner">⚠️ ${escapeHtml(humanizeError(status, body))}</div>
        <details class="raw-response"><summary>raw response (HTTP ${status})</summary><pre>${escapeHtml(JSON.stringify(body, null, 2))}</pre></details>
    `;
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

// ---- Wallet directory: GET /api/wallets (reused verbatim) ----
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
    document.getElementById('compare-seed').value = wallet.seed;
    // A fresh wall-clock nonce avoids a confusing 409 "replay" rejection
    // masking the 403 role-check this selector exists to demo (nonces are
    // checked before the role assert -- see verifySignedCaller in
    // contract/src/pipeline2.compact).
    document.getElementById('compare-nonce').value = String(Date.now());
    el.textContent = 'Deriving keyId locally...';
    try {
        const identity = await deriveKeypairFromSeed(wallet.seed);
        const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
        el.innerHTML = `Acting as: <span class="role-pill">${escapeHtml(wallet.role)}</span> ${escapeHtml(wallet.label)} — keyId <span class="keyid">${shortHex(keyId)}</span>`;
    } catch (err) {
        el.textContent = `Failed to derive identity: ${err.message}`;
    }
});

// ---- Contract-status banner: GET /api/contract-status (reused verbatim) ----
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

// ---- Compare a record against the chain ----
//
// Each record kind below maps to exactly one api-server/server.js route
// (see that file's own comment on the AUDITOR ACCESS SURFACE section for
// why the "proof anchor" shape differs for task vs. member/project-info).
// `proofField` is the DISCLOSURE_FIELD granularity the route itself
// hard-codes when it calls discloseTaskDetails to prove Role.AUDITOR --
// the signature has to be computed over the SAME (taskId, field) pair the
// server will replay on-chain, or the chain's own signature check fails.
const RECORD_KINDS = {
    task: {
        proofField: DISCLOSURE_FIELD.ALL,
        pathFor: (ids) => `/api/audit/tasks/${encodeURIComponent(ids.taskId)}`,
        proofTaskIdFor: (ids) => ids.taskId,
        extraBody: () => ({}),
    },
    member: {
        proofField: DISCLOSURE_FIELD.REPORT_HASH,
        pathFor: (ids) => `/api/audit/project/members/${encodeURIComponent(ids.identityHash.toLowerCase())}`,
        proofTaskIdFor: (ids) => ids.proofTaskId,
        extraBody: (ids) => ({ proofTaskId: ids.proofTaskId }),
    },
    'project-info': {
        proofField: DISCLOSURE_FIELD.REPORT_HASH,
        pathFor: () => '/api/audit/project/info',
        proofTaskIdFor: (ids) => ids.proofTaskId,
        extraBody: (ids) => ({ proofTaskId: ids.proofTaskId }),
    },
};

function updateRecordKindFields() {
    const kind = document.getElementById('record-kind').value;
    document.getElementById('task-id-field').style.display = kind === 'task' ? '' : 'none';
    document.getElementById('identity-hash-field').style.display = kind === 'member' ? '' : 'none';
    document.getElementById('proof-task-id-field').style.display = kind === 'member' || kind === 'project-info' ? '' : 'none';
    document.getElementById('proof-task-id-hint').style.display = kind === 'member' || kind === 'project-info' ? '' : 'none';
}
document.getElementById('record-kind').addEventListener('change', updateRecordKindFields);
updateRecordKindFields();

function verifiedBadge(payload) {
    if (!payload.current) {
        return '<div class="pending-banner">No record found in the content store for this id yet.</div>';
    }
    if (payload.current.settlementState !== 'SETTLED') {
        return `<div class="pending-banner">⏳ Current version is still <strong>${escapeHtml(payload.current.settlementState)}</strong> — not yet committed on-chain, nothing to compare against yet.</div>`;
    }
    if (payload.verified === true) {
        return '<div class="success-banner">✅ MATCH — the recomputed commitment equals the real on-chain commitment.</div>';
    }
    return '<div class="error-banner">❌ MISMATCH — the recomputed commitment does NOT equal the on-chain commitment. The content-store value/salt for this record does not match what was actually committed on-chain.</div>';
}

function reconciliationNote(payload) {
    const r = payload.reconciliation || {};
    const mismatches = r.mismatchesForThisRecord || [];
    const lastPass = r.lastPassFinishedAt ? new Date(r.lastPassFinishedAt).toISOString() : 'never run yet';
    if (mismatches.length === 0) {
        return `<p id="reconciliation-note" class="hint">Background reconciliation (Task 29d, runs every ~60s): last pass finished ${escapeHtml(lastPass)}, found no mismatch for this record. Independent corroboration of the result above — this isn't just "matches right now because I just recomputed it."</p>`;
    }
    return `<p id="reconciliation-note" class="hint">⚠️ Background reconciliation (Task 29d) has flagged this record as a mismatch too, independently of this on-the-spot check (last pass: ${escapeHtml(lastPass)}, ${mismatches.length} prior mismatch record(s) logged for it).</p>`;
}

function historyTable(history) {
    if (!history || !history.length) return '';
    const rows = history.map((v) => `
        <tr>
            <td>${v.version}</td>
            <td><span class="status-pill status-${v.settlementState === 'SETTLED' ? 'COMPLETED' : 'PENDING'}">${escapeHtml(v.settlementState)}</span></td>
            <td><span class="keyid">${escapeHtml(shortHex(v.salt, 10, 6))}</span></td>
            <td>${describeSigner(v.writerIdentity)}</td>
            <td>${new Date(v.writtenAt).toISOString()}</td>
        </tr>
    `).join('');
    return `
        <table>
            <thead><tr><th>Version</th><th>State</th><th>Salt (per-version, literal)</th><th>Writer</th><th>Written at</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>
    `;
}

function renderCompareResult(el, payload) {
    const current = payload.current;
    el.innerHTML = `
        <div class="success-banner">Record <span class="keyid">${escapeHtml(payload.recordId)}</span> — proved by signature: ${describeSigner(payload.verifiedSignerKeyId)}</div>
        ${verifiedBadge(payload)}
        ${current ? `
            <p><strong>Current value</strong> (raw, from the content store — nothing encoded, an independent party could recompute <code>persistentCommit(value, salt)</code> directly from this):</p>
            <pre class="result">${escapeHtml(JSON.stringify(current.value, null, 2))}</pre>
            <p><strong>Salt:</strong> <span class="keyid">${escapeHtml(current.salt)}</span></p>
            <p><strong>On-chain commitment:</strong> <span class="keyid">${escapeHtml(payload.onChainCommitment ?? '(not settled yet)')}</span></p>
            <p><strong>Recomputed commitment</strong> (computed server-side via the same pure wrapper circuits the chain itself uses — see reconciliation.js's <code>_internals</code> — never a second, independently-derived hash implementation):
                <span class="keyid">${escapeHtml(payload.recomputedCommitment ?? '(not settled yet)')}</span></p>
            ${reconciliationNote(payload)}
        ` : ''}
        <p class="hint">Full version history for this record (${(payload.history || []).length} version(s)):</p>
        ${historyTable(payload.history)}
        <details class="raw-response"><summary>raw response</summary><pre>${escapeHtml(JSON.stringify(payload, null, 2))}</pre></details>
    `;
}

function collectIds() {
    return {
        taskId: document.getElementById('record-task-id').value.trim(),
        identityHash: document.getElementById('record-identity-hash').value.trim(),
        proofTaskId: document.getElementById('record-proof-task-id').value.trim(),
    };
}

document.getElementById('compare-btn').addEventListener('click', async () => {
    const kind = document.getElementById('record-kind').value;
    const seed = document.getElementById('compare-seed').value.trim();
    const nonce = document.getElementById('compare-nonce').value.trim();
    const el = document.getElementById('compare-result');
    const spec = RECORD_KINDS[kind];
    const ids = collectIds();

    if (!seed || !nonce) { el.textContent = 'Signer seed and nonce are both required.'; return; }
    if (kind === 'task' && !ids.taskId) { el.textContent = 'Enter a task ID.'; return; }
    if (kind === 'member' && (!ids.identityHash || !ids.proofTaskId)) { el.textContent = 'Enter the member identity hash and a proof task ID.'; return; }
    if (kind === 'project-info' && !ids.proofTaskId) { el.textContent = 'Enter a proof task ID.'; return; }

    const proofTaskId = spec.proofTaskIdFor(ids);
    let proofTaskIdBytes;
    try {
        proofTaskIdBytes = bytes32(proofTaskId);
    } catch (err) {
        el.textContent = err.message;
        return;
    }

    el.textContent = 'Signing locally...';
    try {
        const identity = await deriveKeypairFromSeed(seed);
        const sig = signDisclose(identity, BigInt(nonce), proofTaskIdBytes, spec.proofField);
        const { ok, status, body } = await showResultData(spec.pathFor(ids), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                pubKeyX: sig.pubKeyX.toString(),
                pubKeyY: sig.pubKeyY.toString(),
                sigRx: sig.sigRx.toString(),
                sigRy: sig.sigRy.toString(),
                sigS: sig.sigS.toString(),
                nonce: sig.nonce.toString(),
                ...spec.extraBody(ids),
            }),
        });
        if (!ok) { renderError(el, status, body); return; }
        renderCompareResult(el, body);
    } catch (err) {
        el.textContent = `Signing failed: ${err.message}`;
    }
});

// ---- List all known records: POST /api/audit/records ----
//
// Needs its own proof anchor too (same reason as member/project-info
// above) -- reuses whichever of "proof task ID" / "task ID" field
// currently has something typed into it, so a presenter doesn't have to
// re-type the same taskId into two places when only comparing tasks.
document.getElementById('list-records-btn').addEventListener('click', async () => {
    const seed = document.getElementById('compare-seed').value.trim();
    const nonce = document.getElementById('compare-nonce').value.trim();
    const el = document.getElementById('records-list');
    const ids = collectIds();
    const proofTaskId = ids.proofTaskId || ids.taskId;

    if (!seed || !nonce) { el.textContent = 'Signer seed and nonce are both required.'; return; }
    if (!proofTaskId) { el.textContent = 'Enter a task ID (section above) to use as the proof anchor first.'; return; }

    let proofTaskIdBytes;
    try {
        proofTaskIdBytes = bytes32(proofTaskId);
    } catch (err) {
        el.textContent = err.message;
        return;
    }

    el.textContent = 'Signing locally...';
    try {
        const identity = await deriveKeypairFromSeed(seed);
        const sig = signDisclose(identity, BigInt(nonce), proofTaskIdBytes, DISCLOSURE_FIELD.REPORT_HASH);
        const { ok, status, body } = await showResultData('/api/audit/records', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                pubKeyX: sig.pubKeyX.toString(),
                pubKeyY: sig.pubKeyY.toString(),
                sigRx: sig.sigRx.toString(),
                sigRy: sig.sigRy.toString(),
                sigS: sig.sigS.toString(),
                nonce: sig.nonce.toString(),
                proofTaskId,
            }),
        });
        if (!ok) { renderError(el, status, body); return; }
        const recordIds = body.recordIds || [];
        if (!recordIds.length) {
            el.innerHTML = '<p class="hint">No records in the content store yet.</p>';
            return;
        }
        el.innerHTML = `
            <p class="hint">${recordIds.length} record(s) on file — click one to load it into the compare form above.</p>
            <table>
                <thead><tr><th>Record ID</th><th></th></tr></thead>
                <tbody>${recordIds.map((id) => `<tr class="use-task-row" data-record-id="${escapeHtml(id)}"><td><span class="keyid">${escapeHtml(id)}</span></td><td>use ↑</td></tr>`).join('')}</tbody>
            </table>
        `;
        for (const row of el.querySelectorAll('tr.use-task-row')) {
            row.addEventListener('click', () => loadRecordIdIntoForm(row.dataset.recordId));
        }
    } catch (err) {
        el.textContent = `Signing failed: ${err.message}`;
    }
});

// recordId namespace (api-server/server.js: taskContentRecordId/
// memberContentRecordId/projectInfoRecordId) is "task:<id>",
// "members:<id>", or the literal singleton "project:info" -- parsed back
// into this form's kind+id fields so clicking a row is a one-click "load
// this record," not a second place to re-type an id.
function loadRecordIdIntoForm(recordId) {
    const kindSelect = document.getElementById('record-kind');
    if (recordId === 'project:info') {
        kindSelect.value = 'project-info';
    } else if (recordId.startsWith('task:')) {
        kindSelect.value = 'task';
        document.getElementById('record-task-id').value = recordId.slice('task:'.length);
    } else if (recordId.startsWith('members:')) {
        kindSelect.value = 'member';
        document.getElementById('record-identity-hash').value = recordId.slice('members:'.length);
    }
    updateRecordKindFields();
}
