// page.js — auditor-gui's page object.
//
// Single source of truth for this page's operations, per
// agentify-website-skill/references/site_actions.md's "Prepare the site code first"
// rule: the assistant (site-actions.js) and the page's own compare form (app.js) must
// call the SAME functions. Wraps exactly what the current (Task 29e) auditor-gui does
// -- compare one record against its on-chain commitment, and list known records. The
// OLDER standalone "disclose" console was deliberately removed in Task 29e; this file
// does not resurrect it (see app.js's own header comment for why).
// BACKLOG.md "Auditor-gui -- bolt an advanced/granular lookup panel" (human decision,
// 2026-12-19, mirrors the vendor-console sibling task): added parseRecordId +
// lookupRecordWithSeed below. No new comparator implementation -- the Advanced tab's
// single-field lookup runs through the exact same _signAndCompare every other entry
// point here already uses.
import { deriveKeypairFromSeed, signDisclose, keyIdFor, DISCLOSURE_FIELD } from './signing-browser.js';

// See vendor-console/public/page.js's identical comment: relative fetch has no
// meaning under the project's Node test harness (tests/task2-import-map-loader.mjs),
// so every call below goes through this absolute base instead.
const API_BASE = globalThis.__PAGE_BASE_URL__ || (typeof location !== 'undefined' ? location.origin : 'http://localhost:3100');
function apiUrl(pathname) {
    return `${API_BASE}${pathname}`;
}

function bytes32(str) {
    const buf = new TextEncoder().encode(str);
    if (buf.length > 32) {
        throw new Error(`"${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
    }
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

export function toHex(bytesOrBigints) {
    return Array.from(bytesOrBigints)
        .map((b) => Number(b).toString(16).padStart(2, '0'))
        .join('');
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
            return 'Nonce too low — this signer already used that nonce (or a higher one) on this contract.';
        }
        return 'Rejected as a duplicate/replay by the chain.';
    }
    if (status === 400) {
        return `Request rejected before reaching the chain: ${raw}`;
    }
    return raw || `Request failed with HTTP ${status}.`;
}

async function getJson(url, opts) {
    const res = await fetch(url, opts);
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body };
}

let wallets = [];
try {
    const res = await fetch(apiUrl('/api/wallets'));
    const body = await res.json();
    wallets = body.wallets || [];
} catch {
    // api-server/this GUI not reachable yet -- getState() surfaces "not connected"
    // rather than this module failing to load entirely.
}

function findWallet(party) {
    return wallets.find((w) => w.party === party);
}

// recordId namespace (api-server/server.js: taskContentRecordId/
// memberContentRecordId/projectInfoRecordId) is "task:<id>", "members:<id>", or the
// literal singleton "project:info" -- the one real parser for that shape, shared by
// the Advanced tab's single-field lookup (lookupRecordWithSeed below) and, via
// app.js's own loadRecordIdIntoForm, the Guided tab's "click a listed record to load
// it" convenience. One real implementation, not two independently-maintained ones.
export function parseRecordId(recordId) {
    if (recordId === 'project:info') return { kind: 'project-info' };
    if (recordId.startsWith('task:')) return { kind: 'task', taskId: recordId.slice('task:'.length) };
    if (recordId.startsWith('members:')) return { kind: 'member', identityHash: recordId.slice('members:'.length) };
    return null;
}

// Each record kind maps to exactly one api-server route (see api-server/server.js's
// AUDITOR ACCESS SURFACE section) -- app.js's RECORD_KINDS table, unchanged.
const RECORD_KINDS = {
    task: {
        proofField: DISCLOSURE_FIELD.ALL,
        pathFor: (ids) => `/api/audit/tasks/${encodeURIComponent(ids.taskId)}`,
        proofTaskIdFor: (ids) => ids.taskId,
        extraBody: () => ({}),
    },
    member: {
        proofField: DISCLOSURE_FIELD.REPORT_HASH,
        pathFor: (ids) => `/api/audit/project/members/${encodeURIComponent(String(ids.identityHash).toLowerCase())}`,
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

export const AuditorPage = {
    wallets,

    auditorParties() {
        return wallets.filter((w) => w.role === 'AUDITOR').map((w) => w.party);
    },

    async deriveIdentity(party) {
        const wallet = findWallet(party);
        if (!wallet) throw new Error(`Unknown wallet party "${party}"`);
        const identity = await deriveKeypairFromSeed(wallet.seed);
        const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
        return { wallet, identity, keyId };
    },

    /**
     * Read-only state: connection banner, the AUDITOR identities available, and the
     * record kinds this page can compare.
     */
    async getState() {
        const status = await getJson(apiUrl('/api/contract-status')).catch(() => ({ body: { connected: false } }));
        return {
            connected: !!status.body?.connected,
            contractAddress: status.body?.contractAddress ?? null,
            network: status.body?.network ?? null,
            auditors: wallets.filter((w) => w.role === 'AUDITOR').map((w) => ({ party: w.party, label: w.label })),
            recordKinds: Object.keys(RECORD_KINDS),
            cannotDo: [
                'submit or edit a task (that is the separate Vendor Console, CONTRACTOR-role-gated)',
                'see the private content of a record the content store does not already hold (there is no decryption key -- this is a commitment comparison, not a data-retrieval backdoor)',
                'change a record\'s stored value or salt',
            ],
        };
    },

    /**
     * The one real implementation of "sign a proof-of-AUDITOR-role call and compare a
     * record". Both compareRecord() (agent path) and compareRecordWithSeed() (human
     * path, called by app.js) go through this and nothing else -- per
     * site_actions.md's "same functions" rule. Real on-chain proof (an AUDITOR-signed
     * discloseTaskDetails-shaped call), but no content-store state changes -- marked
     * "read" for the agent (see site-actions.js). Throws only on an unexpected
     * network failure; an expected rejection returns {ok: false, reason}.
     */
    async _signAndCompare({ identity, keyId, signerLabel, nonce, kind, taskId, identityHash, proofTaskId }) {
        const spec = RECORD_KINDS[kind];
        if (!spec) return { ok: false, reason: `Unknown record kind "${kind}".`, field: 'kind' };

        const ids = { taskId, identityHash, proofTaskId };
        const resolvedProofTaskId = spec.proofTaskIdFor(ids);
        if (!resolvedProofTaskId) {
            return { ok: false, reason: kind === 'task' ? 'taskId is required for kind "task".' : 'proofTaskId is required for this record kind.', field: kind === 'task' ? 'taskId' : 'proofTaskId' };
        }
        if (kind === 'member' && !identityHash) {
            return { ok: false, reason: 'identityHash is required for kind "member".', field: 'identityHash' };
        }

        let proofTaskIdBytes;
        try {
            proofTaskIdBytes = bytes32(resolvedProofTaskId);
        } catch (err) {
            return { ok: false, reason: err.message, field: 'proofTaskId' };
        }

        const sig = signDisclose(identity, nonce, proofTaskIdBytes, spec.proofField);
        const res = await getJson(apiUrl(spec.pathFor(ids)), {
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

        if (!res.ok) {
            return { ok: false, reason: humanizeError(res.status, res.body), signer: { ...signerLabel, keyId } };
        }
        return { ok: true, signer: { ...signerLabel, keyId }, ...res.body };
    },

    /**
     * Agent-facing entry point: pick a known AUDITOR party, auto-generate the nonce.
     */
    async compareRecord({ party, kind, taskId, identityHash, proofTaskId }) {
        const { wallet, identity, keyId } = await AuditorPage.deriveIdentity(party);
        if (wallet.role !== 'AUDITOR') {
            return { ok: false, reason: `"${party}" holds role ${wallet.role}, not AUDITOR -- the comparator requires an onboarded auditor.`, field: 'party' };
        }
        return AuditorPage._signAndCompare({
            identity, keyId, signerLabel: { party, role: wallet.role },
            nonce: BigInt(Date.now()), kind, taskId, identityHash, proofTaskId,
        });
    },

    /**
     * Human-form-facing entry point: app.js's compare button calls this with
     * whatever is in the seed/nonce fields -- preserves the form's existing
     * flexibility exactly, while running through the one real comparison above.
     */
    async compareRecordWithSeed({ seed, nonce, kind, taskId, identityHash, proofTaskId }) {
        const identity = await deriveKeypairFromSeed(seed);
        const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
        return AuditorPage._signAndCompare({
            identity, keyId, signerLabel: {},
            nonce: BigInt(nonce), kind, taskId, identityHash, proofTaskId,
        });
    },

    /**
     * Advanced-tab entry point: a single raw recordId (e.g. "task:VALLEYX-01",
     * "members:<hex>", or "project:info") instead of the Guided tab's record-kind
     * selector + per-kind fields. Parses it via parseRecordId above and runs the
     * EXACT same _signAndCompare as compareRecordWithSeed -- bypassing the kind
     * selector changes nothing about which comparator implementation runs.
     */
    async lookupRecordWithSeed({ seed, nonce, recordId, proofTaskId }) {
        const parsed = parseRecordId(String(recordId || '').trim());
        if (!parsed) {
            return { ok: false, reason: `Unrecognized record ID "${recordId}" -- expected "task:<id>", "members:<hex>", or the literal "project:info".`, field: 'recordId' };
        }
        const identity = await deriveKeypairFromSeed(seed);
        const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
        return AuditorPage._signAndCompare({
            identity, keyId, signerLabel: {},
            nonce: BigInt(nonce), kind: parsed.kind, taskId: parsed.taskId, identityHash: parsed.identityHash, proofTaskId,
        });
    },

    /**
     * The one real implementation of "list every recordId", shared the same way as
     * _signAndCompare above.
     */
    async _signAndListRecords({ identity, keyId, signerLabel, nonce, proofTaskId }) {
        if (!proofTaskId) return { ok: false, reason: 'proofTaskId is required (any existing task ID works as the proof anchor).', field: 'proofTaskId' };
        let proofTaskIdBytes;
        try {
            proofTaskIdBytes = bytes32(proofTaskId);
        } catch (err) {
            return { ok: false, reason: err.message, field: 'proofTaskId' };
        }
        const sig = signDisclose(identity, nonce, proofTaskIdBytes, DISCLOSURE_FIELD.REPORT_HASH);
        const res = await getJson(apiUrl('/api/audit/records'), {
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
        if (!res.ok) {
            return { ok: false, reason: humanizeError(res.status, res.body), signer: { ...signerLabel, keyId } };
        }
        return { ok: true, signer: { ...signerLabel, keyId }, recordIds: res.body.recordIds || [] };
    },

    /**
     * Agent-facing entry point: pick a known AUDITOR party, auto-generate the nonce.
     */
    async listRecords({ party, proofTaskId }) {
        const { wallet, identity, keyId } = await AuditorPage.deriveIdentity(party);
        if (wallet.role !== 'AUDITOR') {
            return { ok: false, reason: `"${party}" holds role ${wallet.role}, not AUDITOR.`, field: 'party' };
        }
        return AuditorPage._signAndListRecords({
            identity, keyId, signerLabel: { party, role: wallet.role }, nonce: BigInt(Date.now()), proofTaskId,
        });
    },

    /**
     * Human-form-facing entry point: app.js's "List all known records" button.
     */
    async listRecordsWithSeed({ seed, nonce, proofTaskId }) {
        const identity = await deriveKeypairFromSeed(seed);
        const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
        return AuditorPage._signAndListRecords({
            identity, keyId, signerLabel: {}, nonce: BigInt(nonce), proofTaskId,
        });
    },
};
