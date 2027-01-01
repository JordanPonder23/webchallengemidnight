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
// 2026-12-07: the compare/list flows below now go through page.js's AuditorPage, the
// single page object the agent's site-actions.js also calls -- per
// agentify-website-skill/references/site_actions.md's "same functions" rule.
// deriveKeypairFromSeed/keyIdFor are still imported directly here only for the
// identity-preview UI, which has no business-logic outcome to keep in sync.
import { deriveKeypairFromSeed, keyIdFor } from './signing-browser.js';
import { AuditorPage, parseRecordId } from './page.js';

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

// ---- Copy-to-clipboard for full hash/keyId values ----
//
// shortHex() above only ever shows a truncated preview -- this is the only
// way to get the exact full value back out, without digging through a
// collapsed raw-response JSON dump (or not being able to get it at all, the
// judge-facing gap this was built for). Keeps the short display as-is;
// keyidHtml() below just adds a small button next to it.
async function copyToClipboard(text) {
    if (navigator.clipboard?.writeText) {
        try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through to the legacy path */ }
    }
    // Fallback for non-secure contexts / browsers without the Clipboard API:
    // a throwaway, invisible textarea plus the deprecated but still
    // universally-supported execCommand('copy').
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    } catch {
        return false;
    }
}

function keyidHtml(fullHex, startLen, endLen) {
    if (!fullHex) return '';
    const short = shortHex(fullHex, startLen, endLen);
    return `<span class="keyid">${escapeHtml(short)}</span><button type="button" class="copy-btn" data-copy-value="${escapeHtml(fullHex)}" title="Copy the full value">⧉</button>`;
}

// One delegated handler covers every copy-btn rendered anywhere on the
// page, including ones added later by innerHTML re-renders.
document.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.copy-btn');
    if (!btn) return;
    const ok = await copyToClipboard(btn.dataset.copyValue);
    const original = btn.textContent;
    btn.textContent = ok ? '✓' : '✗';
    btn.disabled = true;
    setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 1200);
});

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
    // page.js already fetched /api/wallets once (top-level await, at module load) --
    // reuse that instead of a second fetch. Same array AuditorPage's own methods read.
    wallets = AuditorPage.wallets;
    if (!wallets.length) {
        select.insertAdjacentHTML('beforeend', '<option disabled>No wallets found (is api-server reachable?)</option>');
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
    const keyidMarkup = keyidHtml(keyIdHex);
    return wallet ? `${roleLabel(wallet)} — keyId ${keyidMarkup}` : `unknown signer — keyId ${keyidMarkup}`;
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
        el.innerHTML = `Acting as: <span class="role-pill">${escapeHtml(wallet.role)}</span> ${escapeHtml(wallet.label)} — keyId ${keyidHtml(keyId)}`;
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

// ---- Sibling-site link: point at the matching vendor console, whether this is
// the deployed public site or a local dev server on the conventional port. ----
function siblingSiteUrl() {
    const { hostname, protocol, port } = location;
    if (hostname.startsWith('auditor.')) return `${protocol}//${hostname.replace(/^auditor\./, 'vendor.')}`;
    if (port === '3100') return `${protocol}//${hostname}:3200`;
    return 'https://vendor.jordan-audit.online';
}
document.getElementById('sibling-link').href = siblingSiteUrl();

loadWallets();
loadContractStatus();

// ---- View tabs: Guided audit <-> Advanced lookup ----
//
// Bolt-on, per BACKLOG.md's advanced-panel task (human decision, 2026-12-19) --
// mirrors vendor-console/public/app.js's own showView() exactly: pure show/hide, no
// routing/history, both panels' DOM and JS listeners exist the whole time.
const tabGuided = document.getElementById('tab-guided');
const tabAdvanced = document.getElementById('tab-advanced');
const viewGuided = document.getElementById('guided-view');
const viewAdvanced = document.getElementById('advanced-view');

function showView(which) {
    const guided = which === 'guided';
    viewGuided.hidden = !guided;
    viewAdvanced.hidden = guided;
    tabGuided.classList.toggle('active', guided);
    tabAdvanced.classList.toggle('active', !guided);
    tabGuided.setAttribute('aria-selected', String(guided));
    tabAdvanced.setAttribute('aria-selected', String(!guided));
}
tabGuided.addEventListener('click', () => showView('guided'));
tabAdvanced.addEventListener('click', () => showView('advanced'));
showView('guided');

// ---- Compare a record against the chain ----
//
// The per-kind (proofField/pathFor/proofTaskIdFor) table that used to live here moved
// into page.js's RECORD_KINDS (AuditorPage._signAndCompare) -- this file only still
// needs to know which form fields to show per kind.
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
        return `<p id="reconciliation-note" class="hint">Background reconciliation (runs every ~60s): last pass finished ${escapeHtml(lastPass)}, found no mismatch for this record. Independent corroboration of the result above — this isn't just "matches right now because I just recomputed it."</p>`;
    }
    return `<p id="reconciliation-note" class="hint">⚠️ Background reconciliation has flagged this record as a mismatch too, independently of this on-the-spot check (last pass: ${escapeHtml(lastPass)}, ${mismatches.length} prior mismatch record(s) logged for it).</p>`;
}

function historyTable(history) {
    if (!history || !history.length) return '';
    const rows = history.map((v) => `
        <tr>
            <td>${v.version}</td>
            <td><span class="status-pill status-${v.settlementState === 'SETTLED' ? 'COMPLETED' : 'PENDING'}">${escapeHtml(v.settlementState)}</span></td>
            <td>${keyidHtml(v.salt, 10, 6)}</td>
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
    const ids = collectIds();

    if (!seed || !nonce) { el.textContent = 'Signer seed and nonce are both required.'; return; }

    el.textContent = 'Signing locally...';
    // The real sign+submit+interpret implementation now lives in page.js's
    // AuditorPage -- the exact function site-actions.js's agent tool calls too.
    let receipt;
    try {
        receipt = await AuditorPage.compareRecordWithSeed({ seed, nonce, kind, ...ids });
    } catch (err) {
        el.textContent = `Signing failed: ${err.message}`;
        return;
    }
    if (!receipt.ok) { renderError(el, 400, { error: receipt.reason }); return; }
    renderCompareResult(el, receipt);
});

// ---- List all known records ----
//
// Needs its own proof anchor too (same reason as member/project-info above) --
// reuses whichever of "proof task ID" / "task ID" field currently has something
// typed into it, so a presenter doesn't have to re-type the same taskId twice.
document.getElementById('list-records-btn').addEventListener('click', async () => {
    const seed = document.getElementById('compare-seed').value.trim();
    const nonce = document.getElementById('compare-nonce').value.trim();
    const el = document.getElementById('records-list');
    const ids = collectIds();
    const proofTaskId = ids.proofTaskId || ids.taskId;

    if (!seed || !nonce) { el.textContent = 'Signer seed and nonce are both required.'; return; }
    if (!proofTaskId) { el.textContent = 'Enter a task ID (section above) to use as the proof anchor first.'; return; }

    el.textContent = 'Signing locally...';
    let receipt;
    try {
        receipt = await AuditorPage.listRecordsWithSeed({ seed, nonce, proofTaskId });
    } catch (err) {
        el.textContent = `Signing failed: ${err.message}`;
        return;
    }
    if (!receipt.ok) { renderError(el, 400, { error: receipt.reason }); return; }

    const recordIds = receipt.recordIds || [];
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
});

// recordId namespace (api-server/server.js: taskContentRecordId/
// memberContentRecordId/projectInfoRecordId) is "task:<id>", "members:<id>", or the
// literal singleton "project:info" -- parsed via page.js's parseRecordId (the one
// real parser, shared with the Advanced tab's lookupRecordWithSeed) back into this
// form's kind+id fields so clicking a row is a one-click "load this record," not a
// second place to re-type an id.
function loadRecordIdIntoForm(recordId) {
    const parsed = parseRecordId(recordId);
    if (!parsed) return;
    const kindSelect = document.getElementById('record-kind');
    kindSelect.value = parsed.kind;
    if (parsed.kind === 'task') document.getElementById('record-task-id').value = parsed.taskId;
    if (parsed.kind === 'member') document.getElementById('record-identity-hash').value = parsed.identityHash;
    updateRecordKindFields();
}

// ---- Advanced tab: look up one record directly by its raw recordId ----
//
// Goes through page.js's AuditorPage.lookupRecordWithSeed -- same "page and agent
// call the one real implementation" rule every other action on this page follows --
// rather than re-parsing/re-comparing here. Reuses the Identity section's own
// #compare-seed/#compare-nonce fields (shared across both tabs, since every
// /api/audit/* read needs a real AUDITOR-signed proof regardless of which tab is
// reading it -- unlike vendor-console's advanced lookup, there's no unsigned path).
document.getElementById('lookup-btn').addEventListener('click', async () => {
    const recordId = document.getElementById('lookup-record-id').value.trim();
    const proofTaskId = document.getElementById('lookup-proof-task-id').value.trim();
    const seed = document.getElementById('compare-seed').value.trim();
    const nonce = document.getElementById('compare-nonce').value.trim();
    const el = document.getElementById('lookup-result');

    if (!seed || !nonce) { el.textContent = 'Signer seed and nonce are both required (pick a wallet in the Identity section above).'; return; }
    if (!recordId) { el.textContent = 'Enter a record ID.'; return; }

    el.textContent = 'Signing locally...';
    let receipt;
    try {
        receipt = await AuditorPage.lookupRecordWithSeed({ seed, nonce, recordId, proofTaskId });
    } catch (err) {
        el.textContent = `Signing failed: ${err.message}`;
        return;
    }
    if (!receipt.ok) { renderError(el, 400, { error: receipt.reason }); return; }
    renderCompareResult(el, receipt);
});
