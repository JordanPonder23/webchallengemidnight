// demo/seed-demo-cast.mjs
//
// BACKLOG.md's "Demo seed + storyboard" task -- the deterministic half.
// Targets an already cold-started api-server (same convention as
// scripts/seed-demo.mjs: deploys a contract first if the target doesn't
// have one yet) and creates exactly the cast + on-chain state
// demo/DEMO-STORYBOARD.md's beats are filmed against:
//
//   - ADMIN / HR: this project's existing human test identities
//     (wallets/parties.mjs's loadParty -- the SAME persisted seeds
//     scripts/seed-demo.mjs already uses; not duplicated, not
//     regenerated).
//   - Vendor Agent persona / Auditor Agent persona: two agent identities
//     generated ENTIRELY by identity-adapter/node.mjs (this fork's agent
//     identity adapter, not api-server/signing.js) from FIXED, hardcoded
//     seed strings -- not CSPRNG -- so this script is reproducible: the
//     exact same callerKey comes out of every run, on every machine. This
//     matters for filming: the presenter types the SAME seed string into
//     agent-playground's "Seed" field live and derives the exact agent
//     this script already onboarded on-chain, with zero new signing
//     secrets to manage.
//   - ONE real, settled, CLEAN attested submission -- signed and
//     submitted entirely by the Vendor Agent persona, zero human identity
//     involved in that step (identity-adapter/test/live-submit.mjs's own
//     scenario, replayed here with a fixed seed instead of a
//     Date.now()-suffixed one). This is the "attested claim verifies"
//     beat.
//   - ONE real, settled submission that is THEN corrupted out-of-band via
//     the existing debug tamper primitive (api-server/server.js's
//     POST /api/debug/content-store/:recordId/tamper, DEBUG_MODE=1 only --
//     see NOTES.md Section 6 rule 3: never remove it, it is the demo's
//     tamper primitive) and immediately run through a forced
//     reconciliation pass (POST /api/debug/reconciliation/run-now) so the
//     mismatch is already on record, not waiting for the background
//     scheduler's own interval. This is the "tampered claim caught by
//     reconciliation" beat. The on-chain commitment for this record is
//     NEVER touched -- only the off-chain content-store row is, which is
//     the exact failure mode Section 7/8's reconciliation design exists to
//     catch.
//
// Deliberately does NOT drive this through any browser UI (agent-playground
// /vendor-console/auditor-gui) -- same "Node script calls the real HTTP
// routes directly" shape scripts/seed-demo.mjs and identity-adapter/test/
// live-submit.mjs already use for seeding. demo/DEMO-STORYBOARD.md is what
// tells a human operator which exact clicks reproduce this state live in
// agent-playground for filming.
//
// Idempotent, same discipline as scripts/seed-demo.mjs's own header:
//   - admin bootstrap / HR onboarding: Compact Map.insert semantics mean a
//     repeat call overwrites harmlessly (contract/src/pipeline2.compact's
//     own onboardUser comment) -- bootstrap additionally handles the
//     one-time-lock 409 explicitly, same as scripts/seed-demo.mjs.
//   - agent onboarding (HR proposeOnboard + ADMIN approvePendingOnboard):
//     same overwrite semantics; pendingOnboarding.remove on approval means
//     a second propose+approve pair for an already-approved agent just
//     re-proposes then re-approves the same role, a no-op in effect.
//   - the two taskIds are FIXED, not timestamp-suffixed -- a re-run reports
//     "already existed" (submitTask returning boolean false, not an
//     error) instead of inserting a duplicate.
//   - re-tampering the tamper-target record with the SAME corrupted value
//     overwrites the row with identical bytes -- a no-op in effect.
//
// Usage:
//   node demo/seed-demo-cast.mjs                      # targets http://localhost:3000
//   API_SERVER_URL=http://localhost:3010 node demo/seed-demo-cast.mjs
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadParty } from '../wallets/parties.mjs';
import * as sig from '../api-server/signing.js';
import { agentIdentityFromSeed } from '../identity-adapter/node.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Overridable so a verification run can point this at a scratch manifest
// instead of clobbering a human's real demo manifest (same convention as
// scripts/seed-demo.mjs's own MANIFEST_PATH).
export const MANIFEST_PATH = process.env.DEMO_MANIFEST_FILE || path.join(__dirname, 'demo-manifest.json');

// Fixed, never-randomized -- see header. Namespaced "owac" (Open Agentic
// Web Challenge) to make collision with scripts/seed-demo.mjs's own
// unrelated demo world (different taskId/segmentId namespace entirely)
// obviously impossible by inspection.
export const DEMO_VENDOR_AGENT_SEED = 'owac-demo-vendor-agent-v1';
export const DEMO_AUDITOR_AGENT_SEED = 'owac-demo-auditor-agent-v1';
export const DEMO_SEGMENT_ID = 'PL-OWAC-Demo';
export const CLEAN_TASK_ID = 'owac-demo-clean-01';
export const TAMPER_TASK_ID = 'owac-demo-tampered-01';
export const CLEAN_REPORT_HASH = 'owac-clean-hash-01';
export const TAMPER_REPORT_HASH = 'owac-tampered-hash-01';

// The tampered task's ORIGINAL (honest) measurements, as actually signed
// and submitted by the Vendor Agent persona -- a real, on-thesis finding
// (moderate wall-loss, flagged for follow-up), not a bland placeholder.
export const TAMPER_TASK_ORIGINAL_MEASUREMENTS =
    'Girth-weld integrity check, segment PL-OWAC-Demo: moderate wall-loss ' +
    '(10.4%) logged at station 2+100, flagged for follow-up repair. Signed ' +
    'attestation by the Vendor Agent persona (Open Agentic Web Challenge demo cast).';

// What an out-of-band corruption of the off-chain content store replaces
// it with -- the exact liability scenario this fork's thesis names: a
// silently altered claim, with the on-chain commitment never touched, so
// it no longer matches the stored (now-corrupted) content.
export const TAMPER_TASK_CORRUPTED_MEASUREMENTS =
    'Girth-weld integrity check, segment PL-OWAC-Demo: no anomalies ' +
    'detected. Signed attestation by the Vendor Agent persona (Open ' +
    'Agentic Web Challenge demo cast).';

export const CLEAN_TASK_MEASUREMENTS =
    'Inline inspection, segment PL-OWAC-Demo: no anomalies detected. ' +
    'Signed attestation by the Vendor Agent persona (Open Agentic Web ' +
    'Challenge demo cast).';

function pad32(str) {
    const buf = new TextEncoder().encode(str);
    if (buf.length > 32) {
        throw new Error(`"${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
    }
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

function b(x) { return typeof x === 'bigint' ? x.toString() : x; }
function sigFields(s) {
    return { pubKeyX: b(s.pubKeyX), pubKeyY: b(s.pubKeyY), sigRx: b(s.sigRx), sigRy: b(s.sigRy), sigS: b(s.sigS), nonce: b(s.nonce) };
}

async function post(baseUrl, urlPath, body) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leave {} */ }
    return { status: res.status, body: json };
}

async function get(baseUrl, urlPath) {
    const res = await fetch(`${baseUrl}${urlPath}`);
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leave {} */ }
    return { status: res.status, body: json };
}

// Same "one shared, monotonically-increasing counter" convention
// scripts/seed-demo.mjs's own nextNonce() uses, for the two HUMAN signers
// (admin/hr) this script drives directly via api-server/signing.js. The
// two AGENT personas use identity-adapter's own per-identity NonceTracker
// instead (via agent.signSubmitTask/agent.nonceTracker.next), exactly the
// way agent-playground/public/playground.js already does -- no second,
// hand-rolled agent nonce scheme introduced here.
let nonceCounter = BigInt(Date.now());
function nextHumanNonce() { nonceCounter += 1n; return nonceCounter; }

function taskRecordId(taskId) { return `task:${taskId}`; }

export async function runDemoSeed({ baseUrl, manifestPath = MANIFEST_PATH, log = console.log } = {}) {
    baseUrl = baseUrl || process.env.API_SERVER_URL || 'http://localhost:3000';

    const admin = loadParty('admin');
    const hr = loadParty('hr');

    let health;
    try {
        health = await fetch(`${baseUrl}/health`).then((r) => r.json());
    } catch (e) {
        throw new Error(`api-server unreachable at ${baseUrl}: ${e.message} -- start it first (see NOTES.md).`);
    }

    // Same cold-start convenience as scripts/seed-demo.mjs: deploy if the
    // target has no contract yet, rather than requiring a separate manual
    // POST /api/deploy first.
    if (!health.contractAddress || health.contractAddress === 'not deployed') {
        log(`  [deploy]      no contract deployed yet at ${baseUrl} -- deploying one now...`);
        const d = await post(baseUrl, '/api/deploy', {});
        if (d.status !== 200 || !d.body?.address) {
            throw new Error(`POST /api/deploy failed: HTTP ${d.status} ${JSON.stringify(d.body)}`);
        }
        health.contractAddress = d.body.address;
        log(`  [deploy]      deployed fresh contract at ${d.body.address}`);
    }
    log(`Target api-server: ${baseUrl}  (contract: ${health.contractAddress})`);

    const summary = {
        bootstrapped: false, hrOnboarded: false,
        vendorAgentOnboarded: false, auditorAgentOnboarded: false,
        cleanTaskInserted: false, tamperTaskInserted: false, tampered: false,
    };

    // 1. Bootstrap ADMIN (idempotent -- 409 means "already done, by us",
    // same handling as scripts/seed-demo.mjs).
    {
        const s = sig.signBootstrap(admin.identity, nextHumanNonce());
        const r = await post(baseUrl, '/api/admin/bootstrap', sigFields(s));
        if (r.status === 200) {
            summary.bootstrapped = true;
            log(`  [bootstrap]   admin bootstrapped fresh (keyId ${admin.keyId})`);
        } else if (r.status === 409) {
            log(`  [bootstrap]   already bootstrapped (ok -- idempotent no-op)`);
        } else {
            throw new Error(`bootstrapAdmin failed unexpectedly: HTTP ${r.status} ${JSON.stringify(r.body)}`);
        }
    }

    // 2. Onboard HR (idempotent Map overwrite, same as scripts/seed-demo.mjs).
    {
        const s = sig.signOnboard(admin.identity, nextHumanNonce(), hr.identity.pkX, hr.identity.pkY, 3 /* Role.HR */);
        const r = await post(baseUrl, '/api/roles', {
            ...sigFields(s), newUserPubKeyX: b(hr.identity.pkX), newUserPubKeyY: b(hr.identity.pkY), role: 'HR',
        });
        if (r.status !== 200) {
            throw new Error(`onboardUser(HR) failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
        }
        summary.hrOnboarded = true;
        log(`  [hr]          ${hr.keyId} onboarded as HR`);
    }

    // 3. Agent personas: generated ENTIRELY by identity-adapter/node.mjs
    // from fixed seeds -- no human identity involved in minting these keys.
    const vendorAgent = await agentIdentityFromSeed(DEMO_VENDOR_AGENT_SEED);
    const auditorAgent = await agentIdentityFromSeed(DEMO_AUDITOR_AGENT_SEED);
    log(`  [agent]       Vendor Agent persona callerKey  ${vendorAgent.callerKeyHex}  (seed "${DEMO_VENDOR_AGENT_SEED}")`);
    log(`  [agent]       Auditor Agent persona callerKey ${auditorAgent.callerKeyHex}  (seed "${DEMO_AUDITOR_AGENT_SEED}")`);

    // 4. Onboard both agent personas via the real HR-proposes/ADMIN-approves
    // two-step flow -- "exactly like a vendor employee", the literal thesis
    // identity-adapter/test/live-submit.mjs and agent-playground's own
    // onboardAgent() already prove this path accepts an agent-minted key.
    async function onboardAgentPersona(agent, roleEnum, roleName) {
        const proposeSig = sig.signProposeOnboard(hr.identity, nextHumanNonce(), agent.identity.pkX, agent.identity.pkY, roleEnum);
        const proposeRes = await post(baseUrl, '/api/onboarding/propose', {
            ...sigFields(proposeSig),
            newUserPubKeyX: b(agent.identity.pkX), newUserPubKeyY: b(agent.identity.pkY), requestedRole: roleName,
        });
        if (proposeRes.status !== 200) {
            throw new Error(`proposeOnboard(${roleName} agent) failed: HTTP ${proposeRes.status} ${JSON.stringify(proposeRes.body)}`);
        }
        if (proposeRes.body.targetKeyId !== agent.callerKeyHex) {
            throw new Error(`proposeOnboard targetKeyId (${proposeRes.body.targetKeyId}) != agent's own callerKey (${agent.callerKeyHex})`);
        }
        const approveSig = sig.signApprovePendingOnboard(admin.identity, nextHumanNonce(), agent.callerKey);
        const approveRes = await post(baseUrl, '/api/onboarding/approve', { ...sigFields(approveSig), targetKeyId: agent.callerKeyHex });
        if (approveRes.status !== 200) {
            throw new Error(`approvePendingOnboard(${roleName} agent) failed: HTTP ${approveRes.status} ${JSON.stringify(approveRes.body)}`);
        }
        log(`  [onboard]     Vendor/Auditor Agent persona (${roleName}) proposed by HR, approved by ADMIN -- now an active ${roleName} on-chain`);
    }
    await onboardAgentPersona(vendorAgent, 0 /* Role.CONTRACTOR */, 'CONTRACTOR');
    summary.vendorAgentOnboarded = true;
    await onboardAgentPersona(auditorAgent, 1 /* Role.AUDITOR */, 'AUDITOR');
    summary.auditorAgentOnboarded = true;

    // 5. The Vendor Agent persona signs and submits the CLEAN task -- zero
    // human identity involved in this step. Fixed taskId -> naturally
    // idempotent (submitTask returns boolean false, not an error, if it
    // already exists).
    async function submitAgentTask(taskId, reportHash, measurements) {
        const nonce = vendorAgent.nonceTracker.next(vendorAgent.callerKeyHex);
        const timestamp = BigInt(Math.floor(Date.now() / 1000));
        const payload = {
            taskId: pad32(taskId), segmentId: pad32(DEMO_SEGMENT_ID), timestamp,
            status: 1 /* Status.COMPLETED */, reportHash: pad32(reportHash), measurements,
        };
        const s = await vendorAgent.signSubmitTask(payload, nonce);
        const r = await post(baseUrl, '/api/tasks', {
            ...sigFields(s), rand: s.rand,
            taskId, segmentId: DEMO_SEGMENT_ID, timestamp: timestamp.toString(), status: 'COMPLETED',
            reportHash, detailedMeasurements: measurements,
        });
        if (r.status !== 200) {
            throw new Error(`submitTask(${taskId}) failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
        }
        const inserted = r.body?.result?.private?.result === true || r.body?.result?.public?.result === true;
        log(`  [task]        ${taskId}: ${inserted ? 'settled (new, agent-signed)' : 'already existed -- skipped'}`);
        return inserted;
    }
    summary.cleanTaskInserted = await submitAgentTask(CLEAN_TASK_ID, CLEAN_REPORT_HASH, CLEAN_TASK_MEASUREMENTS);
    summary.tamperTaskInserted = await submitAgentTask(TAMPER_TASK_ID, TAMPER_REPORT_HASH, TAMPER_TASK_ORIGINAL_MEASUREMENTS);

    // 6. Corrupt the tamper-target's off-chain content-store row
    // out-of-band, via the existing debug tamper primitive -- the on-chain
    // commitment for this record is never touched, only the stored value.
    // Read the CURRENT value first and mutate only `measurements`: the
    // tamper endpoint replaces the whole value column, so re-sending a
    // partial object would also erase taskId/segmentId/contractorId/
    // timestamp/status/reportHash from the row.
    {
        const recordId = taskRecordId(TAMPER_TASK_ID);
        const historyRes = await get(baseUrl, `/api/debug/content-store/${encodeURIComponent(recordId)}/history`);
        const current = historyRes.body?.history?.[historyRes.body.history.length - 1];
        if (!current) {
            throw new Error(`no content-store history found for ${recordId} -- was DEBUG_MODE=1 set and did the submit above actually settle?`);
        }
        const corrupted = { ...current.value, measurements: TAMPER_TASK_CORRUPTED_MEASUREMENTS };
        const tamperRes = await post(baseUrl, `/api/debug/content-store/${encodeURIComponent(recordId)}/tamper`, { value: corrupted });
        if (tamperRes.status !== 200) {
            throw new Error(`tamper(${recordId}) failed: HTTP ${tamperRes.status} ${JSON.stringify(tamperRes.body)} -- is DEBUG_MODE=1 set on the target api-server?`);
        }
        summary.tampered = true;
        log(`  [tamper]      ${recordId}: measurements corrupted out-of-band ("${TAMPER_TASK_ORIGINAL_MEASUREMENTS.slice(0, 40)}..." -> "${TAMPER_TASK_CORRUPTED_MEASUREMENTS.slice(0, 40)}..."); on-chain commitment untouched`);
    }

    // 7. Force an immediate reconciliation pass so the mismatch is already
    // on record (GET /api/debug/reconciliation) rather than waiting for the
    // scheduler's own interval -- the "already caught by a background job,
    // not just an on-demand recompute" half of the demo's money shot.
    {
        const passRes = await post(baseUrl, '/api/debug/reconciliation/run-now', {});
        if (passRes.status !== 200) {
            throw new Error(`reconciliation run-now failed: HTTP ${passRes.status} ${JSON.stringify(passRes.body)}`);
        }
        const mismatches = passRes.body?.mismatches ?? [];
        const ours = mismatches.filter((m) => m.recordId === taskRecordId(TAMPER_TASK_ID));
        if (ours.length === 0) {
            throw new Error(`forced reconciliation pass did not report a mismatch for ${taskRecordId(TAMPER_TASK_ID)} -- tamper may not have taken effect. Full pass: ${JSON.stringify(passRes.body)}`);
        }
        log(`  [reconcile]   forced pass detected ${ours.length} mismatch(es) for ${taskRecordId(TAMPER_TASK_ID)} (of ${mismatches.length} total this pass)`);
    }

    // 8. Write a small reference manifest for the storyboard/presenter --
    // exact seeds, taskIds, callerKeys, nothing private (no reportHash/
    // measurements plaintext -- same "public fields only" discipline
    // scripts/seed-demo.mjs's own manifest comment states).
    const manifest = {
        generatedAt: new Date().toISOString(),
        apiServerUrl: baseUrl,
        contractAddress: health.contractAddress,
        vendorAgent: { seed: DEMO_VENDOR_AGENT_SEED, callerKey: vendorAgent.callerKeyHex, role: 'CONTRACTOR' },
        auditorAgent: { seed: DEMO_AUDITOR_AGENT_SEED, callerKey: auditorAgent.callerKeyHex, role: 'AUDITOR' },
        segmentId: DEMO_SEGMENT_ID,
        cleanTask: { taskId: CLEAN_TASK_ID, expectedVerified: true },
        tamperedTask: { taskId: TAMPER_TASK_ID, expectedVerified: false },
    };
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    log(`  [manifest]    wrote ${manifestPath}`);

    return { summary, manifest };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    runDemoSeed().then((r) => {
        console.log('\nDemo cast seed complete.');
        console.log(JSON.stringify(r.summary, null, 2));
        process.exit(0);
    }).catch((err) => {
        console.error('\nDemo cast seed FAILED:', err.message);
        process.exit(1);
    });
}
