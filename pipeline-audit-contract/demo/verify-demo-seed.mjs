// demo/verify-demo-seed.mjs
//
// Proves demo/seed-demo-cast.mjs's two headline claims against the REAL
// chain it just ran against (not re-derived from the seed script's own
// summary, which only proves the writes succeeded, not that an
// independent auditor recompute actually agrees/disagrees): the Auditor
// Agent persona's own `compare_record`-equivalent call
// (`discloseTaskDetails`, the same circuit agent-playground/public/
// playground.js's auditorCompareRecord wraps) reports `verified: true` for
// the clean task and `verified: false` (plus a reconciliation
// corroboration) for the tampered one. Run demo/seed-demo-cast.mjs first.
//
// Usage:
//   node demo/verify-demo-seed.mjs
//   API_SERVER_URL=http://localhost:3010 node demo/verify-demo-seed.mjs
import { agentIdentityFromSeed, pureCircuits } from '../identity-adapter/node.mjs';
import {
    DEMO_AUDITOR_AGENT_SEED, CLEAN_TASK_ID, TAMPER_TASK_ID,
} from './seed-demo-cast.mjs';

const DISCLOSURE_FIELD_ALL = 2;

function b(x) { return typeof x === 'bigint' ? x.toString() : x; }
function sigFields(s) {
    return { pubKeyX: b(s.pubKeyX), pubKeyY: b(s.pubKeyY), sigRx: b(s.sigRx), sigRy: b(s.sigRy), sigS: b(s.sigS), nonce: b(s.nonce) };
}
function pad32(str) {
    const buf = new TextEncoder().encode(str);
    if (buf.length > 32) throw new Error(`"${str}" exceeds 32 UTF-8 bytes`);
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

async function post(baseUrl, urlPath, body) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leave {} */ }
    return { status: res.status, body: json };
}

async function compareTaskRecord(baseUrl, auditorAgent, taskId) {
    const nonce = auditorAgent.nonceTracker.next(auditorAgent.callerKeyHex);
    const digest = pureCircuits.discloseDigestPure(pad32(taskId), DISCLOSURE_FIELD_ALL);
    const sig = auditorAgent.signDigest(digest, nonce);
    const r = await post(baseUrl, `/api/audit/tasks/${encodeURIComponent(taskId)}`, sigFields(sig));
    if (r.status !== 200) throw new Error(`POST /api/audit/tasks/${taskId} failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
}

async function main() {
    const baseUrl = process.env.API_SERVER_URL || 'http://localhost:3000';
    const auditorAgent = await agentIdentityFromSeed(DEMO_AUDITOR_AGENT_SEED);
    console.log(`Auditor Agent persona callerKey: ${auditorAgent.callerKeyHex}\n`);

    console.log(`[1/2] compare_record("${CLEAN_TASK_ID}") -- expect verified: true`);
    const clean = await compareTaskRecord(baseUrl, auditorAgent, CLEAN_TASK_ID);
    console.log(`      verified=${clean.verified}  onChainCommitment=${clean.onChainCommitment}  recomputedCommitment=${clean.recomputedCommitment}`);
    if (clean.verified !== true) throw new Error(`FAIL: expected verified=true for the clean task, got ${JSON.stringify(clean)}`);

    console.log(`\n[2/2] compare_record("${TAMPER_TASK_ID}") -- expect verified: false + a reconciliation mismatch`);
    const tampered = await compareTaskRecord(baseUrl, auditorAgent, TAMPER_TASK_ID);
    console.log(`      verified=${tampered.verified}  onChainCommitment=${tampered.onChainCommitment}  recomputedCommitment=${tampered.recomputedCommitment}`);
    console.log(`      reconciliation.mismatchesForThisRecord: ${JSON.stringify(tampered.reconciliation?.mismatchesForThisRecord)}`);
    if (tampered.verified !== false) throw new Error(`FAIL: expected verified=false for the tampered task, got ${JSON.stringify(tampered)}`);
    if (!(tampered.reconciliation?.mismatchesForThisRecord?.length >= 1)) {
        throw new Error(`FAIL: expected a corroborating reconciliation mismatch for the tampered task, got ${JSON.stringify(tampered.reconciliation)}`);
    }
    // The disclosed content itself should reflect the CORRUPTED value (this
    // surface never hides/repairs content, same discipline as
    // reconciliation itself -- see tests/regression.mjs section 47's own
    // check of the same property).
    if (!String(tampered.current?.value?.measurements || '').includes('no anomalies detected')) {
        throw new Error(`FAIL: expected the disclosed (corrupted) measurements to be served as-is, got ${JSON.stringify(tampered.current)}`);
    }

    console.log('\nPASS: both live assertions hold against the real chain.');
}

main().catch((err) => {
    console.error('\nFAIL:', err.message);
    process.exit(1);
});
