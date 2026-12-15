// identity-adapter/test/parity.mjs
//
// Proves the agent identity adapter (identity-adapter/{node,browser}.mjs)
// computes exactly what the two existing, already-proven signing paths
// compute -- api-server/signing.js (the server-side "wallet" test harnesses
// use) and vendor-console/public/signing-browser.js (the real browser
// signing path, loaded over real HTTP exactly as a browser would fetch it,
// same technique tests/golden-vectors.mjs already established). Same
// "what does 'identical' mean for a randomized Schnorr signature" framing
// as golden-vectors.mjs: deterministic sub-computations (keypair
// derivation, keyId, digests, challenge) must match bit-for-bit; the full
// signature is only checked with a fixed k (the one source of randomness)
// pinned, per golden-vectors.mjs's own reasoning.
//
// Then proves the module's output is accepted by the real security gate
// api-server/server.js's submitTask handler relies on
// (api-server/fast-verify.js's fastCheckSubmitTask) -- the "fast-verify.js
// must accept it" half of the task brief -- against a fake ledger shaped
// exactly like tests/fast-verify.mjs's own fixtures.
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnGui } from '../../tests/lib/spawn-gui.mjs';
import { startStaticServer } from './static-server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GUI_PORT = Number(process.env.PARITY_GUI_PORT || 4211);
const IA_PORT = Number(process.env.PARITY_IA_PORT || 4212);

let passCount = 0;
let failCount = 0;
const failures = [];

function check(label, actual, expected) {
    const a = JSON.stringify(actual, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    const e = JSON.stringify(expected, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    if (a === e) {
        passCount++;
        console.log(`  PASS  ${label}`);
    } else {
        failCount++;
        failures.push(label);
        console.log(`  FAIL  ${label}\n        actual:   ${a}\n        expected: ${e}`);
    }
}

function pad32(str) {
    const buf = Buffer.from(str, 'utf8');
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

function hex(bytesLike) {
    const arr = bytesLike instanceof Uint8Array ? bytesLike : Uint8Array.from(Object.values(bytesLike));
    return Buffer.from(arr).toString('hex');
}

// Same injected-fixed-k replication as golden-vectors.mjs's signWithFixedK
// -- the one deliberate deviation from the real (randomized) signer,
// needed to make "same signature" checkable. `coreMod` is whichever
// identity-adapter core module (file-local or HTTP-fetched) is under test.
function signWithFixedK(rt, pureCircuits, identity, nonce, payloadDigest, k, RJ) {
    const R = rt.ecMulGenerator(k);
    const sigRx = rt.jubjubPointX(R);
    const sigRy = rt.jubjubPointY(R);
    const c = pureCircuits.computeChallengePure(sigRx, sigRy, identity.pkX, identity.pkY, nonce, payloadDigest);
    const sigS = (k + c * identity.sk) % RJ;
    return { sigRx, sigRy, sigS, c };
}

async function main() {
    console.log('== identity-adapter parity: node.mjs / browser.mjs vs signing.js / signing-browser.js ==\n');

    const gui = await spawnGui({ port: GUI_PORT }); // serves auditor-gui/public (signing-browser.js + its vendor)
    const ia = await startStaticServer({ port: IA_PORT }); // serves identity-adapter/ itself
    console.log(`auditor-gui static server up at ${gui.baseUrl}`);
    console.log(`identity-adapter static server up at ${ia.baseUrl}\n`);

    try {
        register(pathToFileURL(path.join(__dirname, '..', '..', 'tests', 'task2-import-map-loader.mjs')), {
            parentURL: pathToFileURL(__dirname + '/'),
            data: { guiBase: gui.baseUrl },
        });

        // Reference path 1: the real, unmodified api-server/signing.js (Node).
        const nodeSigning = await import('../../api-server/signing.js');
        const nodeContract = await import('../../contract/src/pipeline2-out/contract/index.js');
        const nodePure = nodeContract.pureCircuits;
        const nodeRt = await import('@midnight-ntwrk/compact-runtime');

        // Reference path 2: the real, unmodified public/signing-browser.js,
        // fetched over real HTTP exactly as a browser would.
        const browserSigning = await import(`${gui.baseUrl}/signing-browser.js`);

        // Subject 1: identity-adapter/node.mjs, imported as a plain local file.
        const iaNode = await import('../node.mjs');

        // Subject 2: identity-adapter/browser.mjs, fetched over real HTTP --
        // proves the module genuinely works when loaded the way a browser
        // page would load it (relative ./vendor/ imports resolved against an
        // http(s) origin), not just as a Node-local file.
        const iaBrowser = await import(`${ia.baseUrl}/browser.mjs`);

        console.log('-- PA-A: deriveKeypairFromSeed(seed), via every path, must match exactly --');
        const seeds = ['parity-admin-root', 'parity-agent-1', ''];
        const refIdentities = {};
        for (const seed of seeds) {
            const ref = nodeSigning.deriveKeypairFromSeed(seed);
            refIdentities[seed] = ref;
            const browserId = await browserSigning.deriveKeypairFromSeed(seed);
            check(`signing-browser.js deriveKeypairFromSeed(${JSON.stringify(seed)}) sk`, browserId.sk, ref.sk);

            const iaNodeId = (await iaNode.agentIdentityFromSeed(seed)).identity;
            check(`identity-adapter/node.mjs deriveKeypairFromSeed(${JSON.stringify(seed)}) sk`, iaNodeId.sk, ref.sk);
            check(`identity-adapter/node.mjs deriveKeypairFromSeed(${JSON.stringify(seed)}) pkX/pkY`, [iaNodeId.pkX, iaNodeId.pkY], [ref.pkX, ref.pkY]);

            const iaBrowserId = (await iaBrowser.agentIdentityFromSeed(seed)).identity;
            check(`identity-adapter/browser.mjs deriveKeypairFromSeed(${JSON.stringify(seed)}) sk`, iaBrowserId.sk, ref.sk);
            check(`identity-adapter/browser.mjs deriveKeypairFromSeed(${JSON.stringify(seed)}) pkX/pkY`, [iaBrowserId.pkX, iaBrowserId.pkY], [ref.pkX, ref.pkY]);
        }

        console.log('\n-- PA-B: callerKey (keyIdFor / deriveKeyIdPure), must match exactly --');
        const admin = refIdentities['parity-admin-root'];
        {
            const refKeyId = hex(nodeSigning.keyIdFor(admin.pkX, admin.pkY));
            const iaNodeAgent = await iaNode.agentIdentityFromSeed('parity-admin-root');
            const iaBrowserAgent = await iaBrowser.agentIdentityFromSeed('parity-admin-root');
            check('identity-adapter/node.mjs callerKeyHex', iaNodeAgent.callerKeyHex, refKeyId);
            check('identity-adapter/browser.mjs callerKeyHex', iaBrowserAgent.callerKeyHex, refKeyId);
        }

        console.log('\n-- PA-C: submitTaskDigestPure, called directly through every pureCircuits instance, must match exactly --');
        const taskId = pad32('parity-task-1');
        const segmentId = pad32('parity-seg-1');
        const reportHash = pad32('parity-report-1');
        const measurements = 'flow nominal, pressure 42psi';
        const measurementsHash = nodeSigning.contentHash(measurements);
        const golden29bRand = pad32('parity-rand-1');
        const browserPureDirect = (await import(`${gui.baseUrl}/vendor/contract/index.js`)).pureCircuits;
        const refDigest = nodePure.submitTaskDigestPure(taskId, segmentId, 1700000001n, 1, reportHash, measurementsHash, golden29bRand);
        check(
            'signing-browser.js\'s own vendored pureCircuits.submitTaskDigestPure(...)',
            browserPureDirect.submitTaskDigestPure(taskId, segmentId, 1700000001n, 1, reportHash, measurementsHash, golden29bRand),
            refDigest,
        );
        check('identity-adapter/node.mjs pureCircuits.submitTaskDigestPure(...)', iaNode.pureCircuits.submitTaskDigestPure(taskId, segmentId, 1700000001n, 1, reportHash, measurementsHash, golden29bRand), refDigest);
        check('identity-adapter/browser.mjs pureCircuits.submitTaskDigestPure(...)', iaBrowser.pureCircuits.submitTaskDigestPure(taskId, segmentId, 1700000001n, 1, reportHash, measurementsHash, golden29bRand), refDigest);

        console.log('\n-- PA-D: identity-adapter signSubmitTask\'s measurementsHash (async, Web Crypto) matches signing.js\'s contentHash (sync, node:crypto) for the same string --');
        {
            const iaNodeAgent = await iaNode.agentIdentityFromSeed('parity-agent-1');
            const iaBrowserAgent = await iaBrowser.agentIdentityFromSeed('parity-agent-1');
            const nonce = 42n;
            const payload = { taskId, segmentId, timestamp: 1700000001n, status: 1, reportHash, measurements, rand: golden29bRand };

            const nodeSig = await iaNodeAgent.signSubmitTask(payload, nonce);
            const browserSig = await iaBrowserAgent.signSubmitTask(payload, nonce);

            check('identity-adapter node measurementsHash matches signing.js contentHash', hex(nodeSig.measurementsHash), hex(measurementsHash));
            check('identity-adapter browser measurementsHash matches signing.js contentHash', hex(browserSig.measurementsHash), hex(measurementsHash));
            check('identity-adapter node rand round-trips unchanged', nodeSig.rand, hex(golden29bRand));
        }

        console.log('\n-- PA-E: GV-E-style fixed-k signature check -- same (k, payload, key) -> bit-identical (R, s) across node.mjs AND browser.mjs AND signing.js --');
        {
            const RJ = nodeSigning.RJ;
            check('identity-adapter node.mjs RJ matches signing.js RJ', iaNode.core.RJ, RJ);
            check('identity-adapter browser.mjs RJ matches signing.js RJ', iaBrowser.core.RJ, RJ);

            const fixedKs = [777n, 1n, RJ - 1n];
            const payloadDigest = refDigest;
            for (const k of fixedKs) {
                const nonce = 7n;
                const ref = signWithFixedK(nodeRt, nodePure, admin, nonce, payloadDigest, k, RJ);
                const iaNodePure = iaNode.pureCircuits;
                const iaNodeSig = signWithFixedK(iaNode.rt, iaNodePure, admin, nonce, payloadDigest, k, RJ);
                const iaBrowserPure = iaBrowser.pureCircuits;
                const iaBrowserSig = signWithFixedK(iaBrowser.rt, iaBrowserPure, admin, nonce, payloadDigest, k, RJ);
                check(`k=${k} sigRx: node.mjs matches signing.js`, iaNodeSig.sigRx, ref.sigRx);
                check(`k=${k} sigS: node.mjs matches signing.js`, iaNodeSig.sigS, ref.sigS);
                check(`k=${k} sigRx: browser.mjs matches signing.js`, iaBrowserSig.sigRx, ref.sigRx);
                check(`k=${k} sigS: browser.mjs matches signing.js`, iaBrowserSig.sigS, ref.sigS);
            }
        }

        console.log('\n-- PA-F: fast-verify.js accepts a real signSubmitTask output from identity-adapter/node.mjs --');
        {
            const fastVerify = await import('../../api-server/fast-verify.js');
            const iaAgent = await iaNode.agentIdentityFromSeed(`parity-fastverify-agent-${Date.now()}`);
            const nonce = iaAgent.nonceTracker.next(iaAgent.callerKeyHex);
            const sig = await iaAgent.signSubmitTask({
                taskId: pad32('fv-task-1'), segmentId: pad32('fv-seg-1'), timestamp: 1700000002n, status: 0,
                reportHash: pad32('fv-report-1'), measurements: 'all nominal',
            }, nonce);
            const args = [
                sig.pubKeyX, sig.pubKeyY, sig.sigRx, sig.sigRy, sig.sigS, sig.nonce,
                pad32('fv-task-1'), pad32('fv-seg-1'), 1700000002n, 0, pad32('fv-report-1'),
                sig.measurementsHash, Uint8Array.from(Buffer.from(sig.rand, 'hex')),
            ];
            function fakeLedger({ approvedContractors = {}, identityStatus = {}, roleRegistry = {}, nonces = {} } = {}) {
                function mapOf(obj) {
                    return { member: (key) => hex(key) in obj, lookup: (key) => obj[hex(key)] };
                }
                return { approvedContractors: mapOf(approvedContractors), identityStatus: mapOf(identityStatus), roleRegistry: mapOf(roleRegistry), nonces: mapOf(nonces) };
            }
            const ledger = fakeLedger({
                approvedContractors: { [iaAgent.callerKeyHex]: true },
                identityStatus: { [iaAgent.callerKeyHex]: true },
            });
            const result = fastVerify.fastCheckSubmitTask(args, ledger);
            check('fast-verify.js outcome is "ok" for an agent-identity-adapter signed submitTask call', result.outcome, 'ok');
            check('fast-verify.js derives the same keyIdHex as the adapter\'s own callerKeyHex', result.keyIdHex, iaAgent.callerKeyHex);
        }

        console.log('\n-- PA-G: NonceTracker produces strictly-increasing nonces per identity, and observe() raises the floor --');
        {
            const { NonceTracker } = iaNode;
            const t = new NonceTracker();
            const n1 = t.next('agent-a');
            const n2 = t.next('agent-a');
            check('n2 > n1 for the same identity', n2 > n1, true);
            t.observe('agent-b', 999999999999999n);
            const n3 = t.next('agent-b');
            check('next() after observe() is strictly greater than the observed floor', n3 > 999999999999999n, true);
        }
    } finally {
        await gui.stop();
        await ia.stop();
    }

    console.log(`\n${passCount} passed, ${failCount} failed (identity-adapter parity.mjs)`);
    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().then(({ failCount }) => process.exit(failCount > 0 ? 1 : 0)).catch((err) => {
        console.error('identity-adapter parity.mjs crashed:', err);
        process.exit(1);
    });
}

export { main as runIdentityAdapterParitySuite };
