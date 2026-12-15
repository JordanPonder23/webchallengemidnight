// identity-adapter/test/live-submit.mjs
//
// The task brief's other done-condition half: "a real on-chain submitTask
// from the module's output (cold-start stack; verify the tx lands in a
// block via the indexer)." Everything up to the signature is the module
// under test (identity-adapter/node.mjs); everything from the HTTP call
// onward is the real, already-proven api-server/contract/chain path --
// this script adds no new server or contract code, it only proves the
// module's output is accepted by what already exists.
//
// Scenario, chosen to make the task brief's thesis literal rather than
// just plausible: "If the onboarding flow would let an agent be proposed
// for a role by HR and approved by ADMIN exactly like a vendor employee,
// that is the desired outcome." So:
//   1. Spawn a disposable api-server against a FRESH contract (cold start
//      -- tests/lib/spawn-server.mjs, same helper the regression suite
//      uses; own port, own address file, own content-store/commit-queue
//      db, nothing inherited).
//   2. ADMIN (api-server/signing.js -- an existing, already-proven human
//      identity, not the subject of this task) bootstraps itself, then
//      onboards HR (also api-server/signing.js).
//   3. An AGENT identity -- generated ENTIRELY by identity-adapter/node.mjs,
//      this task's own module -- is proposed for the CONTRACTOR role by HR
//      and approved by ADMIN via the real proposeOnboard/approvePendingOnboard
//      circuits, through the real /api/onboarding/propose and
//      /api/onboarding/approve HTTP routes. No code path anywhere treats
//      this identity differently because it's an "agent" -- it is just
//      another Jubjub public key HR proposed and ADMIN approved, same as
//      a vendor's employee would be.
//   4. The agent identity signs and submits a REAL submitTask call (POST
//      /api/tasks) using identity-adapter/node.mjs's signSubmitTask + its
//      own NonceTracker -- no human identity involved in this step at all.
//   5. Independently of the spawned server (a raw fetch against the same
//      indexer the server itself reads from), confirm the settled
//      submitTask call is indexed with a real transaction hash AND a real
//      block (height + hash) -- the literal "lands in a block via the
//      indexer" check, not just "the HTTP call returned 200."
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnFreshServer } from '../../tests/lib/spawn-server.mjs';
import * as sig from '../../api-server/signing.js';
import { agentIdentityFromSeed } from '../node.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.LIVE_SUBMIT_PORT || 4511);
const INDEXER_HTTP = process.env.MIDNIGHT_INDEXER_HTTP || 'http://localhost:8088/api/v4/graphql';

function b(x) { return typeof x === 'bigint' ? x.toString() : x; }
function sigFields(s) {
    return { pubKeyX: b(s.pubKeyX), pubKeyY: b(s.pubKeyY), sigRx: b(s.sigRx), sigRy: b(s.sigRy), sigS: b(s.sigS), nonce: b(s.nonce) };
}
function pad32Hex(str) {
    const buf = Buffer.from(str, 'utf8');
    if (buf.length > 32) throw new Error(`"${str}" exceeds 32 UTF-8 bytes`);
    return Buffer.from(buf).toString('hex').padEnd(64, '0');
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

let nonceCounter = BigInt(Date.now());
function nextHumanNonce() { nonceCounter += 1n; return nonceCounter; }

// Independent proof the settled submitTask call is really indexed with a
// real transaction in a real block -- a raw fetch against the SAME
// indexer endpoint api-server/midnight-client.js reads from
// (CONFIG.indexerHttpUrl), not something read back through the spawned
// server's own process.
async function confirmLandedInBlock(contractAddress, settlementTxRef) {
    const res = await fetch(INDEXER_HTTP, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            query: `query($address: HexEncoded!, $offset: ContractActionOffset) {
                contractAction(address: $address, offset: $offset) {
                    transaction { hash block { height hash } }
                }
            }`,
            variables: { address: contractAddress, offset: { transactionOffset: { identifier: settlementTxRef } } },
        }),
    });
    const json = await res.json();
    if (json.errors) throw new Error(`indexer query failed: ${JSON.stringify(json.errors)}`);
    return json.data?.contractAction?.transaction ?? null;
}

async function main() {
    console.log('== identity-adapter live on-chain demo: agent proposed by HR, approved by ADMIN, submits a real task ==\n');

    console.log(`[1/6] cold-starting a fresh disposable api-server on port ${PORT} (own address file, own contract, REDEPLOY=true)...`);
    const server = await spawnFreshServer({ port: PORT, redeploy: true, readyTimeoutMs: 180_000 });
    console.log(`      up at ${server.baseUrl}`);

    try {
        // spawnFreshServer's REDEPLOY=true only means "don't reconnect to a
        // pre-existing address file" -- the server itself still needs an
        // explicit POST /api/deploy before it has a contract (same as
        // scripts/seed-demo.mjs's own cold-start check).
        const deployResult = await post(server.baseUrl, '/api/deploy', {});
        if (deployResult.status !== 200 || !deployResult.body?.address) {
            throw new Error(`POST /api/deploy failed: HTTP ${deployResult.status} ${JSON.stringify(deployResult.body)}`);
        }
        const health = { contractAddress: deployResult.body.address };
        console.log(`      deployed fresh contract: ${health.contractAddress}\n`);

        const admin = sig.deriveKeypairFromSeed(`live-submit-admin-${Date.now()}`);
        const hr = sig.deriveKeypairFromSeed(`live-submit-hr-${Date.now()}`);

        console.log('[2/6] ADMIN (existing, already-proven identity path -- api-server/signing.js) bootstraps itself...');
        {
            const s = sig.signBootstrap(admin, nextHumanNonce());
            const r = await post(server.baseUrl, '/api/admin/bootstrap', sigFields(s));
            if (r.status !== 200) throw new Error(`bootstrapAdmin failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
            console.log(`      admin bootstrapped (keyId ${Buffer.from(sig.keyIdFor(admin.pkX, admin.pkY)).toString('hex')})`);
        }

        console.log('\n[3/6] ADMIN onboards HR (onboardUser, Role.HR) -- same circuit/path a human HR hire would use...');
        {
            const s = sig.signOnboard(admin, nextHumanNonce(), hr.pkX, hr.pkY, 3 /* Role.HR */);
            const r = await post(server.baseUrl, '/api/roles', {
                ...sigFields(s), newUserPubKeyX: b(hr.pkX), newUserPubKeyY: b(hr.pkY), role: 'HR',
            });
            if (r.status !== 200) throw new Error(`onboardUser(HR) failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
            console.log(`      HR onboarded (keyId ${Buffer.from(sig.keyIdFor(hr.pkX, hr.pkY)).toString('hex')})`);
        }

        console.log('\n[4/6] AGENT identity generated entirely by identity-adapter/node.mjs (this task\'s module -- Jubjub keypair + nonce tracker, no human in the loop)...');
        const agent = await agentIdentityFromSeed(`live-submit-agent-${Date.now()}`);
        console.log(`      agent callerKey (= persistentHash(pubKeyX, pubKeyY)): ${agent.callerKeyHex}`);

        console.log('\n[5/6] HR proposes the agent for Role.CONTRACTOR; ADMIN approves -- the exact onboarding path a vendor employee would go through, the chain cannot tell the difference...');
        {
            const s = sig.signProposeOnboard(hr, nextHumanNonce(), agent.identity.pkX, agent.identity.pkY, 0 /* Role.CONTRACTOR */);
            const r = await post(server.baseUrl, '/api/onboarding/propose', {
                ...sigFields(s), newUserPubKeyX: b(agent.identity.pkX), newUserPubKeyY: b(agent.identity.pkY), requestedRole: 'CONTRACTOR',
            });
            if (r.status !== 200) throw new Error(`proposeOnboard(agent) failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
            if (r.body.targetKeyId !== agent.callerKeyHex) {
                throw new Error(`proposeOnboard targetKeyId (${r.body.targetKeyId}) != agent's own callerKey (${agent.callerKeyHex}) -- HR proposed the WRONG key`);
            }
            console.log(`      HR proposed agent for CONTRACTOR (targetKeyId ${r.body.targetKeyId})`);

            const approveSig = sig.signApprovePendingOnboard(admin, nextHumanNonce(), agent.callerKey);
            const ar = await post(server.baseUrl, '/api/onboarding/approve', { ...sigFields(approveSig), targetKeyId: agent.callerKeyHex });
            if (ar.status !== 200) throw new Error(`approvePendingOnboard(agent) failed: HTTP ${ar.status} ${JSON.stringify(ar.body)}`);
            console.log(`      ADMIN approved -- agent is now an approvedContractor on-chain`);
        }

        console.log('\n[6/6] AGENT signs and submits a real submitTask call -- signature + nonce entirely from identity-adapter/node.mjs, zero human identity involved in this step...');
        const taskId = `agent-task-${Date.now()}`;
        const measurements = 'Autonomous inspection pass: no anomalies detected. Agent-signed attestation.';
        let settlementTxRef;
        {
            const nonce = agent.nonceTracker.next(agent.callerKeyHex);
            const payload = {
                taskId: Buffer.from(pad32Hex(taskId), 'hex'),
                segmentId: Buffer.from(pad32Hex('PL-AGENT-DEMO'), 'hex'),
                timestamp: BigInt(Math.floor(Date.now() / 1000)),
                status: 0, // PENDING
                reportHash: Buffer.from(pad32Hex('agent-report-hash-1'), 'hex'),
                measurements,
            };
            const s = await agent.signSubmitTask(payload, nonce);
            const r = await post(server.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId, segmentId: 'PL-AGENT-DEMO', timestamp: String(payload.timestamp),
                status: 'PENDING', reportHash: 'agent-report-hash-1',
                detailedMeasurements: measurements, rand: s.rand,
            });
            if (r.status !== 200 || r.body?.result?.private?.result !== true && r.body?.result?.public?.result !== true) {
                throw new Error(`submitTask failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
            }
            console.log(`      submitTask settled: ${JSON.stringify(r.body.result)}`);

            const history = await fetch(`${server.baseUrl}/api/debug/content-store/${encodeURIComponent(`task:${taskId}`)}/history`).then((res) => res.json());
            settlementTxRef = history.history?.[0]?.settlementTxRef;
            if (!settlementTxRef) throw new Error(`no settlementTxRef recorded for task:${taskId} -- cannot independently confirm block inclusion. history=${JSON.stringify(history)}`);
            console.log(`      settlementTxRef: ${settlementTxRef}`);
        }

        console.log('\n-- Independent confirmation via the indexer (raw GraphQL fetch, NOT through the spawned server process) --');
        const confirmed = await confirmLandedInBlock(health.contractAddress, settlementTxRef);
        if (!confirmed) {
            throw new Error(`indexer has no contractAction for identifier ${settlementTxRef} -- the write did not land in a block`);
        }
        console.log(`   transaction hash: ${confirmed.hash}`);
        console.log(`   block height:     ${confirmed.block.height}`);
        console.log(`   block hash:       ${confirmed.block.hash}`);
        console.log('\nPASS: agent identity adapter output -> real submitTask -> confirmed landed in a real block via the indexer.');
        return { ok: true, contractAddress: health.contractAddress, taskId, agentCallerKey: agent.callerKeyHex, settlementTxRef, block: confirmed.block };
    } finally {
        await server.stop();
    }
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().then((r) => {
        console.log('\nResult:', JSON.stringify(r, null, 2));
        process.exit(0);
    }).catch((err) => {
        console.error('\nFAIL:', err.message);
        process.exit(1);
    });
}

export { main as runLiveSubmitDemo };
