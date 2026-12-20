// agent-playground/public/playground.js — BACKLOG.md's "Browser runtime" task.
//
// The runtime file CHALLENGE-REQS.md item 2 and AGENTIC-WEB-SPEC.md §8.3 ask
// for: an entry point that loads in a plain browser page, instantiates the
// two REAL published agent networks (pipeline_vendor_assistant,
// pipeline_auditor_assistant -- see agent-network-descriptor/
// capabilities.config.mjs, this file's own source of truth for which
// capabilities exist and which HTTP route each one hits) through the agent
// identity adapter, and exposes the interaction interface -- both
// human-usable (index.html's playground panel calls everything below
// through plain button clicks) and machine-usable (every function here is
// a plain, directly-callable export; see test/agent-playground-e2e.mjs,
// which calls these same functions from Node, exactly the way site_actions.md
// requires an agent tool and a page's own UI to share one implementation).
//
// Signing: this file does NOT load vendor-console/auditor-gui's
// signing-browser.js (that file needs an import-map-resolved bare
// `@midnight-ntwrk/compact-runtime` specifier, which only exists because
// THEIR index.html declares one). Instead it imports identity-adapter/
// browser.mjs -- itself droppable into any page with zero import map (see
// that file's own header) -- and uses its already-exported `core`/
// `pureCircuits`/`rt` to sign EVERY circuit call this page needs
// (submitTask via AgentIdentity.signSubmitTask, and proposeOnboard/
// approvePendingOnboard/disclose via the lower-level AgentIdentity.signDigest
// generic signer identity-adapter/lib/agent-identity.mjs's own header already
// documents as "exposed for completeness, not a convenience wrapper per
// circuit"). This is still byte-for-byte the SAME signature math
// signing-browser.js/api-server/signing.js implement (identity-adapter/
// test/parity.mjs proves it) -- just reached through the one file in this
// repo that was deliberately built to be import-map-free, per this task's
// brief ("wrap the existing browser-side signing machinery").
import {
    generateAgentIdentity, agentIdentityFromSeed, core, rt, pureCircuits, deps,
} from './identity-adapter/browser.mjs';

// Same test-harness override every other page module in this repo uses
// (vendor-console/public/page.js, auditor-gui/public/page.js) -- relative
// fetch() has no meaning when this file is loaded over HTTP into a bare
// Node process by tests/task2-import-map-loader.mjs instead of a real tab.
const API_BASE = globalThis.__PAGE_BASE_URL__ || (typeof location !== 'undefined' ? location.origin : 'http://localhost:3300');
function apiUrl(pathname) {
    return `${API_BASE}${pathname}`;
}

// Same Role enum ordering signing-browser.js/api-server/server.js's
// ROLE_ENUM both hardcode (contract/src/pipeline2.compact's `enum Role`) --
// not re-derived, just restated, since every one of this file's onboarding
// digests needs it and this file deliberately does not import
// signing-browser.js (see header).
export const ROLE = { CONTRACTOR: 0, AUDITOR: 1, ADMIN: 2, HR: 3 };
export const STATUS_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };
export const DISCLOSURE_FIELD = { REPORT_HASH: 0, MEASUREMENTS: 1, ALL: 2 };

function bytes32(str) {
    const buf = new TextEncoder().encode(str);
    if (buf.length > 32) throw new Error(`"${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

function toHex(bytesLike) {
    const arr = bytesLike instanceof Uint8Array ? bytesLike : Uint8Array.from(Object.values(bytesLike));
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sigFields(sig) {
    return {
        pubKeyX: sig.pubKeyX.toString(), pubKeyY: sig.pubKeyY.toString(),
        sigRx: sig.sigRx.toString(), sigRy: sig.sigRy.toString(), sigS: sig.sigS.toString(),
        nonce: sig.nonce.toString(),
    };
}

async function getJson(url, opts) {
    const res = await fetch(url, opts);
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body };
}

function humanizeError(status, body) {
    const raw = body?.error || '';
    if (status === 403) return `Rejected (403) — signature/role check failed on-chain: ${raw}`;
    if (status === 409) return `Rejected (409) — nonce/replay or duplicate: ${raw}`;
    if (status === 402) return `Rejected (402) — DUST permanent failure: ${raw}`;
    if (status === 400) return `Rejected before reaching the chain (400): ${raw}`;
    return raw || `Request failed with HTTP ${status}.`;
}

// ---- Capability metadata: fetched from agent-network-descriptor's own
// generated, drift-checked output (agent-capabilities.json is symlinked
// into public/ below) -- never hand-duplicated here, so this page's
// capability list can never silently diverge from what generate.mjs
// cross-checked against the real routes/site-actions/manifests. ----
let _capabilitiesCache = null;
export async function loadCapabilities() {
    if (_capabilitiesCache) return _capabilitiesCache;
    const res = await fetch(apiUrl('/agent-capabilities.json'));
    _capabilitiesCache = await res.json();
    return _capabilitiesCache;
}

// ---- A small monotonic nonce source for the long-lived HR/ADMIN test
// identities (shared across the whole demo stack, possibly across many
// prior sessions) -- same Date.now()-based convention identity-adapter/
// test/live-submit.mjs's own nextHumanNonce() and vendor-console/public/
// page.js's VendorPage.submitTask both already use, just bumped by 1 on
// every call within the same millisecond so two signs in the same tick
// (e.g. propose then approve) never collide. ----
let _humanNonceFloor = 0n;
function nextHumanNonce() {
    const candidate = BigInt(Date.now());
    _humanNonceFloor = candidate > _humanNonceFloor ? candidate : _humanNonceFloor + 1n;
    return _humanNonceFloor;
}

// ---- Wallets: the pre-seeded test identities (scripts/seed-demo.mjs) this
// page needs ADMIN/HR from to onboard a fresh agent identity exactly like
// a vendor employee (identity-adapter/test/live-submit.mjs's scenario,
// replayed here from a browser). Same "loaded once" shape as VendorPage's/
// AuditorPage's own module-level wallets list. ----
let _walletsCache = null;
export async function loadWallets() {
    if (_walletsCache) return _walletsCache;
    const res = await fetch(apiUrl('/api/wallets'));
    const body = await res.json();
    _walletsCache = body.wallets || [];
    return _walletsCache;
}

async function requirePartyIdentity(party) {
    const wallets = await loadWallets();
    const wallet = wallets.find((w) => w.party === party);
    if (!wallet) {
        throw new Error(`No wallet seed found for party "${party}" -- has scripts/seed-demo.mjs been run against this api-server yet?`);
    }
    // agentIdentityFromSeed wraps ANY seed-derived keypair -- an existing
    // human test wallet's seed included -- in the same AgentIdentity class
    // a freshly-generated agent uses below. This is the literal point of
    // this task: there is no second code path for "human identity" vs
    // "agent identity", only one Jubjub-keypair-plus-nonce-tracker shape.
    return { wallet, agentIdentity: await agentIdentityFromSeed(wallet.seed) };
}

// ---- Agent identity lifecycle -------------------------------------------

// A fresh, CSPRNG-generated agent identity -- "the agent mints its own
// key" path, zero human involvement. Returns the AgentIdentity instance
// itself (callerKeyHex, pubkey, signing methods) so the caller can hold it
// across multiple capability invocations in one session.
export async function generateAgent() {
    return generateAgentIdentity();
}

export async function agentFromSeed(seed) {
    return agentIdentityFromSeed(seed);
}

// Proposes `agent` for `roleName` via HR, then approves it via ADMIN --
// the real proposeOnboard/approvePendingOnboard circuits, through the real
// /api/onboarding/propose and /api/onboarding/approve routes, exactly
// identity-adapter/test/live-submit.mjs's scenario ("HR proposes, ADMIN
// approves, exactly like a vendor employee") -- just driven from a browser
// tab's button click instead of a Node script. Assumes ADMIN/HR already
// exist on the target api-server (scripts/seed-demo.mjs's normal cold-start
// path) -- this page does not attempt bootstrapAdmin itself, since that is
// a one-time lock that would collide with a stack another session already
// seeded.
export async function onboardAgent(agent, roleName) {
    const roleEnum = ROLE[roleName];
    if (roleEnum === undefined) throw new Error(`Unknown role "${roleName}" (expected one of ${Object.keys(ROLE).join(', ')})`);

    const { agentIdentity: hr } = await requirePartyIdentity('hr');
    const { agentIdentity: admin } = await requirePartyIdentity('admin');

    const proposeDigest = pureCircuits.proposeOnboardDigestPure(agent.identity.pkX, agent.identity.pkY, roleEnum);
    const proposeSig = hr.signDigest(proposeDigest, nextHumanNonce());
    const proposeRes = await getJson(apiUrl('/api/onboarding/propose'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ...sigFields(proposeSig),
            newUserPubKeyX: agent.identity.pkX.toString(),
            newUserPubKeyY: agent.identity.pkY.toString(),
            requestedRole: roleName,
        }),
    });
    const step1 = { ok: proposeRes.ok, status: proposeRes.status, body: proposeRes.body, signature: sigFields(proposeSig) };
    if (!proposeRes.ok) {
        return { ok: false, step: 'propose', reason: humanizeError(proposeRes.status, proposeRes.body), steps: { propose: step1 } };
    }
    if (proposeRes.body.targetKeyId !== agent.callerKeyHex) {
        return { ok: false, step: 'propose', reason: `server computed targetKeyId ${proposeRes.body.targetKeyId}, expected agent's own ${agent.callerKeyHex}`, steps: { propose: step1 } };
    }

    const approveDigest = pureCircuits.approvePendingOnboardDigestPure(agent.callerKey);
    const approveSig = admin.signDigest(approveDigest, nextHumanNonce());
    const approveRes = await getJson(apiUrl('/api/onboarding/approve'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sigFields(approveSig), targetKeyId: agent.callerKeyHex }),
    });
    const step2 = { ok: approveRes.ok, status: approveRes.status, body: approveRes.body, signature: sigFields(approveSig) };
    if (!approveRes.ok) {
        return { ok: false, step: 'approve', reason: humanizeError(approveRes.status, approveRes.body), steps: { propose: step1, approve: step2 } };
    }

    return { ok: true, role: roleName, callerKey: agent.callerKeyHex, steps: { propose: step1, approve: step2 } };
}

// ---- Vendor Agent capabilities (pipeline_vendor_assistant) ---------------
// Every function below hits the EXACT route agent-network-descriptor/
// capabilities.config.mjs declares for this capability name -- see that
// file (cross-checked by generate.mjs against api-server/server.js's real
// routes) for the citation.

export async function vendorGetConsoleState() {
    const res = await getJson(apiUrl('/api/contract-status'));
    return { ok: res.ok, request: { method: 'GET', path: '/api/contract-status' }, response: res.body };
}

export async function vendorCheckTaskEligibility({ taskId }) {
    const res = await getJson(apiUrl(`/api/tasks/${encodeURIComponent(taskId)}`));
    const exists = res.status === 200;
    return {
        ok: !exists,
        reason: exists ? `Task "${taskId}" already exists -- taskIds are immutable.` : undefined,
        request: { method: 'GET', path: `/api/tasks/${taskId}` },
        response: res.body,
    };
}

// `agent` must already be approved as an active CONTRACTOR (see
// onboardAgent above) -- same real on-chain role check submitTask's own
// assert performs; an unapproved identity gets a clean 403, not a crash.
export async function vendorSubmitTask(agent, { taskId, segmentId, status, reportHash, measurements, timestamp }) {
    const taskIdBytes = bytes32(taskId);
    const segmentIdBytes = bytes32(segmentId);
    const reportHashBytes = bytes32(reportHash);
    const sig = await agent.signSubmitTask({
        taskId: taskIdBytes, segmentId: segmentIdBytes, timestamp: BigInt(timestamp),
        status: STATUS_ENUM[status], reportHash: reportHashBytes, measurements: measurements ?? '',
    });
    const digest = {
        signer: 'agent', callerKey: agent.callerKeyHex,
        pubKeyX: sig.pubKeyX.toString(), pubKeyY: sig.pubKeyY.toString(),
        sigRx: sig.sigRx.toString(), sigRy: sig.sigRy.toString(), sigS: sig.sigS.toString(),
        nonce: sig.nonce.toString(), rand: sig.rand,
    };
    const body = {
        ...sigFields(sig), rand: sig.rand,
        taskId, segmentId, timestamp: String(timestamp), status, reportHash,
        detailedMeasurements: measurements ?? '',
    };
    const res = await getJson(apiUrl('/api/tasks'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok) {
        return { ok: false, reason: humanizeError(res.status, res.body), request: { method: 'POST', path: '/api/tasks', body }, response: res.body, signature: digest };
    }
    const submitted = res.body.result?.private?.result ?? res.body.result?.public?.result;
    return {
        ok: submitted === true,
        reason: submitted === true ? undefined : 'The chain accepted the request but returned false -- the task likely already existed.',
        taskId,
        settlementState: 'PENDING_SETTLEMENT', // caller should poll vendorCheckTaskStatus -- see watchTaskSettlement below
        request: { method: 'POST', path: '/api/tasks', body },
        response: res.body,
        signature: digest,
    };
}

export async function vendorCheckTaskStatus({ taskId }) {
    const res = await getJson(apiUrl(`/api/tasks/${encodeURIComponent(taskId)}`));
    if (res.status === 404) return { ok: false, reason: `No record found for task "${taskId}" yet.`, request: { method: 'GET', path: `/api/tasks/${taskId}` } };
    return { ok: res.ok, pending: res.body.pending === true, request: { method: 'GET', path: `/api/tasks/${taskId}` }, response: res.body };
}

// Optimistic pending->settled reconciliation -- the exact tri-state rule
// NOTES.md §6 rule 5 requires (`pending` is true/false/ABSENT=settled,
// never just true/false) and the exact pattern vendor-console/public/
// app.js's watch widget already implements, reused here via polling
// instead of re-derived. `onUpdate(state)` is called once immediately and
// again on every poll tick until settled or `timeoutMs` elapses.
export function watchTaskSettlement(taskId, onUpdate, { intervalMs = 1500, timeoutMs = 60_000 } = {}) {
    let stopped = false;
    const startedAt = Date.now();
    async function tick() {
        if (stopped) return;
        const res = await vendorCheckTaskStatus({ taskId });
        const settled = res.ok && res.pending !== true;
        onUpdate({ ...res, settled, elapsedMs: Date.now() - startedAt });
        if (settled || Date.now() - startedAt > timeoutMs) {
            stopped = true;
            return;
        }
        setTimeout(tick, intervalMs);
    }
    tick();
    return () => { stopped = true; };
}

// ---- Auditor Agent capabilities (pipeline_auditor_assistant) -------------

export async function auditorGetConsoleState() {
    const res = await getJson(apiUrl('/api/contract-status'));
    return { ok: res.ok, request: { method: 'GET', path: '/api/contract-status' }, response: res.body };
}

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

// `agent` must already be approved as AUDITOR (onboardAgent(agent, 'AUDITOR')).
// Signs via AgentIdentity.signDigest -- the same generic low-level signer
// onboardAgent above uses, since compare_record's proof is a
// discloseDigestPure-shaped call, not submitTask's.
export async function auditorCompareRecord(agent, { kind, taskId, identityHash, proofTaskId }) {
    const spec = RECORD_KINDS[kind];
    if (!spec) return { ok: false, reason: `Unknown record kind "${kind}" (expected one of ${Object.keys(RECORD_KINDS).join(', ')})` };
    const ids = { taskId, identityHash, proofTaskId };
    const resolvedProofTaskId = spec.proofTaskIdFor(ids);
    if (!resolvedProofTaskId) return { ok: false, reason: 'proofTaskId (or taskId, for kind "task") is required.' };

    const proofTaskIdBytes = bytes32(resolvedProofTaskId);
    const nonce = agent.nonceTracker.next(agent.callerKeyHex);
    const digest = pureCircuits.discloseDigestPure(proofTaskIdBytes, spec.proofField);
    const sig = agent.signDigest(digest, nonce);
    const path = spec.pathFor(ids);
    const body = { ...sigFields(sig), ...spec.extraBody(ids) };
    const res = await getJson(apiUrl(path), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return {
        ok: res.ok, reason: res.ok ? undefined : humanizeError(res.status, res.body),
        request: { method: 'POST', path, body }, response: res.body,
        signature: { signer: 'agent', callerKey: agent.callerKeyHex, ...sigFields(sig) },
    };
}

export async function auditorListRecords(agent, { proofTaskId }) {
    if (!proofTaskId) return { ok: false, reason: 'proofTaskId is required (any existing task ID works as the proof anchor).' };
    const proofTaskIdBytes = bytes32(proofTaskId);
    const nonce = agent.nonceTracker.next(agent.callerKeyHex);
    const digest = pureCircuits.discloseDigestPure(proofTaskIdBytes, DISCLOSURE_FIELD.REPORT_HASH);
    const sig = agent.signDigest(digest, nonce);
    const body = { ...sigFields(sig), proofTaskId };
    const res = await getJson(apiUrl('/api/audit/records'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return {
        ok: res.ok, reason: res.ok ? undefined : humanizeError(res.status, res.body),
        request: { method: 'POST', path: '/api/audit/records', body }, response: res.body,
        signature: { signer: 'agent', callerKey: agent.callerKeyHex, ...sigFields(sig) },
    };
}

// ---- Single machine-usable dispatch surface ------------------------------
//
// NOT a `call_any_circuit(name, args)` tool (site-actions-generator/
// README.md and this project's own guardrails forbid that shape) --
// `capability` must be one of the fixed names below, each wired to its own
// typed function above, same closed-set posture agent-network-descriptor/
// capabilities.config.mjs declares. This is the one function another
// agent/site calling this page's exports (not a human clicking the panel)
// would realistically want: "run named capability X with args Y and tell
// me what happened," without having to know which of the functions above
// needs an onboarded agent vs just a GET.
export async function invoke(agentNetwork, capability, args, agent) {
    const key = `${agentNetwork}.${capability}`;
    switch (key) {
        case 'vendor.get_vendor_console_state': return vendorGetConsoleState();
        case 'vendor.check_task_eligibility': return vendorCheckTaskEligibility(args);
        case 'vendor.submit_task': return vendorSubmitTask(agent, args);
        case 'vendor.check_task_status': return vendorCheckTaskStatus(args);
        case 'auditor.get_auditor_console_state': return auditorGetConsoleState();
        case 'auditor.compare_record': return auditorCompareRecord(agent, args);
        case 'auditor.list_records': return auditorListRecords(agent, args);
        default: throw new Error(`Unknown capability "${key}" -- see agent-capabilities.json for the real, published list.`);
    }
}

export { toHex };
