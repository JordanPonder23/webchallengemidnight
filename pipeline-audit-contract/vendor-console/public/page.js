// page.js — vendor-console's page object.
//
// Single source of truth for this page's operations, per
// agentify-website-skill/references/site_actions.md's "Prepare the site code first"
// rule: the assistant (site-actions.js) and the page's own form (app.js) must call the
// SAME functions, never two separately-maintained copies. Nothing here is new business
// logic — it is app.js's existing submit/read logic, lifted out of its DOM-coupled click
// handler so a second caller (the agent) can use it too. Signing itself is untouched:
// this still just calls signing-browser.js, the same browser-side, never-leaves-the-tab
// Jubjub/Schnorr path NOTES.md Section 5 says never to reopen.
import { deriveKeypairFromSeed, signSubmitTask, keyIdFor } from './signing-browser.js';

// Absolute base for every fetch below. In a real browser tab, `location.origin` is
// this page's own origin (vendor-console, whatever port/host it's served on) -- same
// effective behavior as a plain relative fetch. The `globalThis.__PAGE_BASE_URL__`
// override exists only so tests/*.mjs can load this exact file over HTTP via the
// project's existing import-map Node loader (tests/task2-import-map-loader.mjs) and
// point it at a real running vendor-console instance -- relative fetch() has no
// meaning in that harness (Node has no notion of "current page").
const API_BASE = globalThis.__PAGE_BASE_URL__ || (typeof location !== 'undefined' ? location.origin : 'http://localhost:3200');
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

// Mirrors api-server/server.js's STATUS_ENUM (app.js's own comment on this).
const STATUS_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };

function humanizeError(status, body) {
    const raw = body?.error || '';
    if (status === 403) {
        if (/Contractor is deactivated/i.test(raw)) {
            return 'This wallet is an approved contractor, but has been deactivated — an admin would need to reactivate it before it can submit tasks.';
        }
        if (/Auditors cannot write/i.test(raw)) {
            return 'This wallet holds Role.AUDITOR — auditors are structurally locked out of writes. Pick a CONTRACTOR wallet instead.';
        }
        return 'Signature rejected — either this seed/signature doesn\'t match, or this signer isn\'t an approved, active contractor.';
    }
    if (status === 402) {
        return 'DUST permanent failure — this identity cannot currently afford to write (its DUST cap/generation rate is insufficient). Not a retry-able blip.';
    }
    if (status === 409) {
        if (/Replay: nonce must increase/i.test(raw)) {
            return 'Nonce too low — this signer already used that nonce (or higher) on this contract.';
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

// ---- Wallets: loaded once, kept here so both app.js and the agent tools read the
// same list without a second fetch. Only CONTRACTOR-role wallets are offered to the
// agent (see site-actions.js) -- the "pick the wrong role on purpose" rejection demo
// stays a human-only move via the page's own dropdown, which lists every role.
let wallets = [];
try {
    const res = await fetch(apiUrl('/api/wallets'));
    const body = await res.json();
    wallets = body.wallets || [];
} catch {
    // api-server not reachable yet at page load -- getState()/submitTask() below will
    // surface a clear "not connected" rather than this module failing to load at all.
}

function findWallet(party) {
    return wallets.find((w) => w.party === party);
}

// ---- Segment IDs: same "loaded once at module load, read by app.js" shape as wallets
// above. GET /api/segments is a pure suggestion list (see server.js's own comment on
// that route) -- segmentId has no existence check on-chain, so this is never used to
// validate a submission, only to populate the segment-ID field's <datalist>.
let segmentIds = [];
try {
    const res = await fetch(apiUrl('/api/segments'));
    const body = await res.json();
    segmentIds = body.segmentIds || [];
} catch {
    // Same reasoning as the wallets fetch above -- leaves the datalist empty rather
    // than failing page load.
}

export const VendorPage = {
    /**
     * The wallets currently known (party/label/role only -- never seeds). Used both by
     * app.js's dropdown-population code and by site-actions.js to build its enum.
     */
    wallets,

    /**
     * Every distinct segmentId seen so far -- a suggestion list only, never a
     * whitelist. app.js uses this to populate the segment-ID field's <datalist>.
     */
    segmentIds,

    contractorParties() {
        return wallets.filter((w) => w.role === 'CONTRACTOR').map((w) => w.party);
    },

    async deriveIdentity(party) {
        const wallet = findWallet(party);
        if (!wallet) throw new Error(`Unknown wallet party "${party}"`);
        const identity = await deriveKeypairFromSeed(wallet.seed);
        const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
        return { wallet, identity, keyId };
    },

    /**
     * Read-only state: connection banner, the wallets a signer could act as, and the
     * current wall-clock time (the model has no clock of its own -- site_actions.md).
     */
    async getState() {
        const status = await getJson(apiUrl('/api/contract-status')).catch(() => ({ body: { connected: false } }));
        return {
            connected: !!status.body?.connected,
            contractAddress: status.body?.contractAddress ?? null,
            network: status.body?.network ?? null,
            contractors: wallets.filter((w) => w.role === 'CONTRACTOR').map((w) => ({ party: w.party, label: w.label })),
            nowUnix: Math.floor(Date.now() / 1000),
            cannotDo: [
                'edit or delete a task once submitted (the chain is append-only/immutable by design)',
                'onboard a new contractor or change roles (that is an HR/ADMIN maker-checker flow, not exposed here)',
                'disclose private task detail fields (that is the separate auditor-gui surface, AUDITOR-role-gated)',
            ],
        };
    },

    /**
     * Read-only pre-check an irreversible submit calls first (site_actions.md rule 3):
     * does this taskId already exist (the chain would return a clean `false`, not an
     * error, for a duplicate -- a real rejection worth catching before paying the
     * ~20-30s round trip), and does the chosen party hold CONTRACTOR.
     */
    async checkTaskEligibility({ party, taskId }) {
        const wallet = findWallet(party);
        if (!wallet) return { ok: false, reason: `Unknown wallet party "${party}".`, field: 'party' };
        if (wallet.role !== 'CONTRACTOR') {
            return { ok: false, reason: `"${party}" holds role ${wallet.role}, not CONTRACTOR -- submitTask requires an approved contractor.`, field: 'party' };
        }
        const existing = await getJson(apiUrl(`/api/tasks/${encodeURIComponent(taskId)}`));
        if (existing.status === 200) {
            return { ok: false, reason: `Task "${taskId}" already exists -- taskIds are immutable and cannot be resubmitted.`, field: 'taskId' };
        }
        return { ok: true, party, role: wallet.role, taskId };
    },

    /**
     * The one real implementation of "sign and submit a task report" -- both
     * submitTask() (agent path, below) and app.js's form handler (human path, via
     * submitTaskWithSeed()) call this and nothing else, per site_actions.md's "the
     * assistant must call the same functions as the page's own buttons and forms"
     * rule. The real, ~20-30s on-chain write. Throws only on an unexpected network
     * failure (reported to an agent caller as outcome "unknown"); every expected
     * rejection returns {ok: false, reason}.
     *
     * :param identity: {sk, pkX, pkY} from deriveKeypairFromSeed.
     * :param keyId: Hex keyId for `identity`, already derived by the caller.
     * :param signerLabel: Plain-object signer description to echo back in the receipt
     *   (e.g. {party, role} or {seed: "(pasted)"}).
     */
    async _signAndSubmit({ identity, keyId, signerLabel, nonce, taskId, segmentId, status, reportHash, measurements, timestamp }) {
        let taskIdBytes, segmentIdBytes, reportHashBytes;
        try {
            taskIdBytes = bytes32(taskId);
            segmentIdBytes = bytes32(segmentId);
            reportHashBytes = bytes32(reportHash);
        } catch (err) {
            return { ok: false, reason: err.message, field: err.message.startsWith(`"${segmentId}"`) ? 'segmentId' : 'taskId' };
        }

        const sig = await signSubmitTask(identity, nonce, {
            taskId: taskIdBytes,
            segmentId: segmentIdBytes,
            timestamp: BigInt(timestamp),
            status: STATUS_ENUM[status],
            reportHash: reportHashBytes,
            measurements: measurements ?? '',
        });

        const res = await fetch(apiUrl('/api/tasks'), {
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
                taskId,
                segmentId,
                timestamp: String(timestamp),
                status,
                reportHash,
                detailedMeasurements: measurements ?? '',
            }),
        });

        let body;
        try {
            body = await res.json();
        } catch (err) {
            // A non-JSON response from a reachable server is unexpected -- unknown outcome.
            throw new Error(`api-server returned an unparseable response (HTTP ${res.status}): ${err.message}`);
        }

        if (!res.ok) {
            return { ok: false, reason: humanizeError(res.status, body), signer: { ...signerLabel, keyId } };
        }

        const submitted = body.result?.private?.result ?? body.result?.public?.result;
        if (submitted !== true) {
            return {
                ok: false,
                reason: 'The chain accepted the request but returned false -- the task likely already existed, or this signer was not an approved active contractor at submit time.',
                signer: { ...signerLabel, keyId },
            };
        }

        const real = await getJson(apiUrl(`/api/tasks/${encodeURIComponent(taskId)}`));
        return {
            ok: true,
            taskId,
            segmentId,
            status,
            settlementState: real.ok ? (real.body.pending === true ? 'PENDING_SETTLEMENT' : 'SETTLED') : 'SETTLED (read-back failed)',
            signer: { ...signerLabel, keyId },
            record: real.ok ? real.body : null,
        };
    },

    /**
     * Agent-facing entry point: pick a known contractor party, auto-generate the
     * nonce (the model has no clock, and there's nothing to gain from asking it to
     * invent one), and run the one real submit implementation above.
     */
    async submitTask({ party, taskId, segmentId, status, reportHash, measurements, timestamp }) {
        const check = await VendorPage.checkTaskEligibility({ party, taskId });
        if (!check.ok) return check;
        const { wallet, identity, keyId } = await VendorPage.deriveIdentity(party);
        return VendorPage._signAndSubmit({
            identity, keyId, signerLabel: { party, role: wallet.role },
            nonce: BigInt(Date.now()), taskId, segmentId, status, reportHash, measurements, timestamp,
        });
    },

    /**
     * Human-form-facing entry point: app.js's submit button calls this with whatever
     * is in the seed/nonce fields (a selected test wallet's seed, or any pasted seed,
     * and an editable nonce) -- preserves the form's existing flexibility exactly,
     * while still running through the one real submit implementation above.
     */
    async submitTaskWithSeed({ seed, nonce, taskId, segmentId, status, reportHash, measurements, timestamp }) {
        const identity = await deriveKeypairFromSeed(seed);
        const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
        return VendorPage._signAndSubmit({
            identity, keyId, signerLabel: {},
            nonce: BigInt(nonce), taskId, segmentId, status, reportHash, measurements, timestamp,
        });
    },

    /**
     * Read-only task lookup -- the exact GET the page's own passive widget polls.
     */
    async checkTaskStatus({ taskId }) {
        const res = await getJson(apiUrl(`/api/tasks/${encodeURIComponent(taskId)}`));
        if (res.status === 404) {
            return { ok: false, reason: `No record found for task "${taskId}" yet.` };
        }
        if (!res.ok) {
            return { ok: false, reason: humanizeError(res.status, res.body) };
        }
        return { ok: true, taskId, pending: res.body.pending === true, record: res.body };
    },

    /**
     * Advanced-panel segment lookup: every task currently known to belong to
     * segmentId, via the same derived-view route (Task 19's GET
     * /api/segments/:segmentId/tasks) api-server already exposed -- this page
     * just never proxied/called it until now. Not a whitelist check (same
     * "segmentId has no on-chain existence" reasoning as segmentIds above) --
     * an unknown/never-used segmentId just comes back with an empty list.
     */
    async lookupSegment({ segmentId }) {
        const res = await getJson(apiUrl(`/api/segments/${encodeURIComponent(segmentId)}/tasks`));
        if (!res.ok) {
            return { ok: false, reason: humanizeError(res.status, res.body) };
        }
        return { ok: true, segmentId, tasks: res.body.tasks ?? [] };
    },
};
