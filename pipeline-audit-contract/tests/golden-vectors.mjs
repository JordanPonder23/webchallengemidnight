// tests/golden-vectors.mjs
//
// Task 2 ("Kill the GUI's server-side signing compromise"): proves the
// browser signing path (auditor-gui/public/signing-browser.js +
// public/vendor/*) computes exactly what api-server/signing.js computes,
// not an approximation of it. See NOTES.md for the full writeup of *why*
// this repo went with "reuse the real WASM + compiled contract, loaded via
// a browser-compatible path" instead of hand-deriving the hash function
// from a spec -- there was no spec available to this session (no internet
// access), and guessing at a cryptographic hash's internals is exactly the
// kind of mistake this task exists to eliminate, not reproduce.
//
// What "identical" means for a *signature*: Schnorr is randomized (the
// nonce k is fresh random scalar every call), so two honest calls to the
// same signing function with the same seed/payload do NOT produce the same
// (sigRx, sigRy, sigS) -- that's by design, not a bug, and literal
// bit-for-bit "same signature" equivalence isn't a meaningful thing to test
// for a correctly-randomized scheme. What IS meaningful, and tested here:
//   1. Every *deterministic* computation feeding a signature (seed -> keypair,
//      pubkey -> keyId, payload -> digest, (R, pubkey, nonce, digest) -> challenge)
//      is bit-exact between the two paths (GV-A..GV-D).
//   2. With the one source of randomness (k) pinned to the same value on
//      both sides, the two paths DO produce a bit-identical signature
//      (GV-E) -- this is the strongest form of "same payload + key ->
//      identical signature" that's actually true of a randomized scheme,
//      and it's what the task brief is really asking to be proven.
// tests/run-all.mjs's golden-vectors.mjs invocation + task2-e2e.mjs's live
// GUI-proxied auditor-comparator read together cover the brief's other
// requirement ("GUI flow end-to-end with user-held key; server log shows
// zero key material") -- see task2-e2e.mjs for that half. (That half used
// to live in tests/verify-no-server-signing.mjs, a manual-only script
// superseded by task2-e2e.mjs once both existed; removed in Task 29e's GUI
// rewrite since it also called the GUI's now-deleted POST /api/disclose
// proxy -- see NOTES.md "Task 29e".)
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnGui } from './lib/spawn-gui.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN_PORT = Number(process.env.GOLDEN_VECTORS_GUI_PORT || 3121);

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

function hex(bytesLike) {
    const arr = bytesLike instanceof Uint8Array ? bytesLike : Uint8Array.from(Object.values(bytesLike));
    return Buffer.from(arr).toString('hex');
}

function bytes32(str) {
    const buf = Buffer.from(str, 'utf8');
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

// Replicates signWithDigest (api-server/signing.js / public/signing-browser.js)
// but with an injected, fixed `k` instead of a freshly-sampled random one --
// the one deliberate deviation from the real signing functions, needed to
// make "same signature" a meaningful, checkable claim for a randomized
// scheme. Takes `rt`/`pureCircuits` as parameters so the exact same function
// body can be run against either the Node-resolved or the browser-loaded
// copies.
function signWithFixedK(rt, pureCircuits, identity, nonce, payloadDigest, k) {
    const R = rt.ecMulGenerator(k);
    const sigRx = rt.jubjubPointX(R);
    const sigRy = rt.jubjubPointY(R);
    const c = pureCircuits.computeChallengePure(sigRx, sigRy, identity.pkX, identity.pkY, nonce, payloadDigest);
    const sigS = (k + c * identity.sk) % identity.RJ;
    return { pubKeyX: identity.pkX, pubKeyY: identity.pkY, sigRx, sigRy, sigS, nonce, c };
}

async function main() {
    console.log('== Golden vectors: browser signing path vs api-server/signing.js ==\n');

    const gui = await spawnGui({ port: GOLDEN_PORT });
    console.log(`GUI (static vendor server) up at ${gui.baseUrl}\n`);

    try {
        register(pathToFileURL(path.join(__dirname, 'task2-import-map-loader.mjs')), {
            parentURL: pathToFileURL(__dirname + '/'),
            data: { guiBase: gui.baseUrl },
        });

        // Node path: the real, unmodified api-server/signing.js, plus its
        // own direct dependencies, resolved exactly as it resolves them in
        // production (api-server/signing.js imports these same specifiers).
        const nodeSigning = await import('../api-server/signing.js');
        const nodeRt = await import('@midnight-ntwrk/compact-runtime');
        const nodeContract = await import('../contract/src/pipeline2-out/contract/index.js');
        const nodePure = nodeContract.pureCircuits;

        // Browser path: the real, unmodified public/signing-browser.js,
        // served over real HTTP and resolved via the import map registered
        // above -- the exact mapping index.html gives an actual browser.
        // Each entry point below is fetched by its literal http(s) URL
        // (never a bare specifier) so there's no ambiguity with the
        // Node-side imports just above sharing the same package names --
        // see task2-import-map-loader.mjs's resolve() comment for why a
        // bare specifier is deliberately *not* overloaded to mean two
        // different things depending on hidden state.
        const browserSigning = await import(`${gui.baseUrl}/signing-browser.js`);
        const browserRt = await import(`${gui.baseUrl}/vendor/compact-runtime/index.js`);
        const browserContract = await import(`${gui.baseUrl}/vendor/contract/index.js`);
        const browserPure = browserContract.pureCircuits;

        console.log('-- GV-A: deriveKeypairFromSeed(seed) -- deterministic, must match exactly --');
        const seeds = ['admin-root', 'alice-the-vendor', 'auditor-1', 'gui-probe-auditor-seed', ''];
        const nodeIdentities = {};
        const browserIdentities = {};
        for (const seed of seeds) {
            const nodeId = nodeSigning.deriveKeypairFromSeed(seed);
            const browserId = await browserSigning.deriveKeypairFromSeed(seed);
            nodeIdentities[seed] = nodeId;
            browserIdentities[seed] = browserId;
            check(`deriveKeypairFromSeed(${JSON.stringify(seed)}) sk`, browserId.sk, nodeId.sk);
            check(`deriveKeypairFromSeed(${JSON.stringify(seed)}) pkX`, browserId.pkX, nodeId.pkX);
            check(`deriveKeypairFromSeed(${JSON.stringify(seed)}) pkY`, browserId.pkY, nodeId.pkY);
        }

        console.log('\n-- GV-B: keyIdFor(pkX, pkY) -- persistentHash, must match exactly --');
        const pubkeyFixtures = [[1n, 2n], [0n, 0n], [nodeIdentities['admin-root'].pkX, nodeIdentities['admin-root'].pkY]];
        for (const [x, y] of pubkeyFixtures) {
            check(`keyIdFor(${x}, ${y})`, hex(browserSigning.keyIdFor(x, y)), hex(nodeSigning.keyIdFor(x, y)));
        }

        console.log('\n-- GV-C: computeChallengePure(...) -- transientHash, must match exactly --');
        const challengeFixtures = [
            [10n, 20n, 30n, 40n, 1n, 50n],
            [0n, 0n, 0n, 0n, 0n, 0n],
            [123456789n, 987654321n, 111n, 222n, 42n, 999999n],
        ];
        for (const args of challengeFixtures) {
            check(`computeChallengePure(${args.join(',')})`, browserPure.computeChallengePure(...args), nodePure.computeChallengePure(...args));
        }

        console.log('\n-- GV-D: per-circuit payload digests -- transientHash over a struct, must match exactly --');
        check('onboardDigestPure(5n, 6n, 1)', browserPure.onboardDigestPure(5n, 6n, 1), nodePure.onboardDigestPure(5n, 6n, 1));
        check('addContractorDigestPure(7n, 8n)', browserPure.addContractorDigestPure(7n, 8n), nodePure.addContractorDigestPure(7n, 8n));
        const taskId = bytes32('golden-vector-task-1');
        const segmentId = bytes32('seg-1');
        const reportHash = bytes32('deadbeef-golden');
        // Task 29b: submitTaskDigestPure now takes measurementsHash (not
        // the raw string) + rand -- contentHash is api-server/signing.js's
        // real SHA-256-over-UTF8 helper (the exact one both the server and
        // the real signing path use), not a second hand-rolled hash, same
        // "no second implementation to drift" discipline this whole file
        // exists to prove. `rand` is pinned to a fixed value here (not
        // random) so this check stays a deterministic equality, same
        // reasoning signWithFixedK's own `k` pinning already applies to
        // the signature half below.
        const measurementsHash = nodeSigning.contentHash('flow=1.0L/min');
        const golden29bRand = bytes32('golden-vector-rand-1');
        check(
            'submitTaskDigestPure(...)',
            browserPure.submitTaskDigestPure(taskId, segmentId, 1700000000n, 1, reportHash, measurementsHash, golden29bRand),
            nodePure.submitTaskDigestPure(taskId, segmentId, 1700000000n, 1, reportHash, measurementsHash, golden29bRand),
        );
        // Disclosure granularity v0: discloseDigestPure now also takes the
        // DisclosureField selector (0=REPORT_HASH, 1=MEASUREMENTS, 2=ALL) --
        // check all three so a divergence specific to one field value can't
        // hide behind the others matching.
        for (const field of [0, 1, 2]) {
            check(`discloseDigestPure(taskId, ${field})`, browserPure.discloseDigestPure(taskId, field), nodePure.discloseDigestPure(taskId, field));
        }
        // Task 11: setIdentityStatusDigestPure(targetKeyId, active) -- check
        // both booleans so a divergence specific to one doesn't hide behind
        // the other matching.
        const targetKeyId = bytes32('golden-vector-target-key');
        for (const active of [true, false]) {
            check(`setIdentityStatusDigestPure(targetKeyId, ${active})`, browserPure.setIdentityStatusDigestPure(targetKeyId, active), nodePure.setIdentityStatusDigestPure(targetKeyId, active));
        }
        // Task 12: proposeOnboardDigestPure/approvePendingOnboardDigestPure --
        // check every Role value (0-3, HR included) so a divergence specific
        // to the new ordinal can't hide behind the pre-existing three matching.
        for (const role of [0, 1, 2, 3]) {
            check(`proposeOnboardDigestPure(9n, 10n, ${role})`, browserPure.proposeOnboardDigestPure(9n, 10n, role), nodePure.proposeOnboardDigestPure(9n, 10n, role));
        }
        check('approvePendingOnboardDigestPure(targetKeyId)', browserPure.approvePendingOnboardDigestPure(targetKeyId), nodePure.approvePendingOnboardDigestPure(targetKeyId));
        // Domain-separation check (see pipeline2.compact's ProposeOnboardPayload
        // comment): the SAME (x, y, role) values fed to onboardDigestPure and
        // proposeOnboardDigestPure must NOT collide -- onboardDigest hashes a
        // bare [Field, Field, Role] tuple, proposeOnboardDigest hashes a named
        // struct with the identical field types/values. If these ever matched,
        // a signed onboardUser payload could be replayed as a proposeOnboard
        // payload (or vice versa) for the same signer/nonce.
        check('onboardDigestPure and proposeOnboardDigestPure do NOT collide for identical (x,y,role)',
            nodePure.onboardDigestPure(9n, 10n, 1) === nodePure.proposeOnboardDigestPure(9n, 10n, 1), false);

        // Task 21: setMemberAccessDigestPure(targetKeyId, level) /
        // setProjectInfoDigestPure(name, description, scope) -- both new
        // payload structs fold in their own `tag: Field` constant from the
        // start (2101/2102), the same insurance Task 12 had to retrofit
        // onto proposeOnboardDigest after finding transientHash<T> hashes
        // a struct purely by field VALUES, no type-tag. Check every
        // AccessLevel value (0-2) so a divergence specific to one ordinal
        // can't hide behind the others matching.
        //
        // Task 29b: both now also take `rand: Bytes<32>` (pinned fixed
        // values here, same determinism reasoning as submitTaskDigestPure
        // above), and setProjectInfoDigestPure takes nameHash/
        // descriptionHash/scopeHash instead of the raw strings.
        const golden29bRand2 = bytes32('golden-vector-rand-2');
        for (const level of [0, 1, 2]) {
            check(`setMemberAccessDigestPure(targetKeyId, ${level})`, browserPure.setMemberAccessDigestPure(targetKeyId, level, golden29bRand2), nodePure.setMemberAccessDigestPure(targetKeyId, level, golden29bRand2));
        }
        const nameHash = nodeSigning.contentHash('Valley Crossing');
        const descriptionHash = nodeSigning.contentHash('demo');
        const scopeHash = nodeSigning.contentHash('Segments A-F');
        check(
            'setProjectInfoDigestPure(nameHash, descriptionHash, scopeHash, rand)',
            browserPure.setProjectInfoDigestPure(nameHash, descriptionHash, scopeHash, golden29bRand2),
            nodePure.setProjectInfoDigestPure(nameHash, descriptionHash, scopeHash, golden29bRand2),
        );
        // Domain-separation check, same reasoning as the onboard/proposeOnboard
        // check above: SetMemberAccessPayload{targetKeyId, level, rand} and
        // SetIdentityStatusPayload{targetKeyId, active} share a field COUNT
        // and a field TYPE-SHAPE (Bytes<32> + a value that's 0 for
        // level=NONE/active=false) -- exactly the case the tag fields exist
        // to rule out. Without the tag, a signed setMemberAccess(targetKeyId,
        // NONE) payload could be replayable as setIdentityStatus(targetKeyId,
        // false), or vice versa.
        check('setMemberAccessDigestPure(NONE) and setIdentityStatusDigestPure(false) do NOT collide',
            nodePure.setMemberAccessDigestPure(targetKeyId, 0, golden29bRand2) === nodePure.setIdentityStatusDigestPure(targetKeyId, false), false);

        console.log('\n-- GV-D2: accessLevelMeetsPure(level, required) -- pure comparison, no ledger, must match exactly and be logically correct --');
        const AL = { NONE: 0, VIEWER: 1, CONTRIBUTOR: 2 };
        const meetsCases = [
            [AL.CONTRIBUTOR, AL.VIEWER, true], [AL.VIEWER, AL.CONTRIBUTOR, false],
            [AL.NONE, AL.VIEWER, false], [AL.VIEWER, AL.VIEWER, true],
            [AL.CONTRIBUTOR, AL.CONTRIBUTOR, true], [AL.NONE, AL.NONE, true],
        ];
        for (const [level, required, expected] of meetsCases) {
            check(`accessLevelMeetsPure(${level}, ${required}) matches between paths`, browserPure.accessLevelMeetsPure(level, required), nodePure.accessLevelMeetsPure(level, required));
            check(`accessLevelMeetsPure(${level}, ${required}) === ${expected}`, nodePure.accessLevelMeetsPure(level, required), expected);
        }

        console.log('\n-- GV-E: full signature, randomness pinned -- same (k, payload, key) -> bit-identical (R, s) --');
        const RJ = nodeSigning.RJ;
        check('RJ constant matches between paths', browserSigning.RJ, RJ);
        const fixedKs = [12345n, 1n, RJ - 1n, 999999999999999999999999999999n % RJ];
        const identity = { ...nodeIdentities['admin-root'], RJ };
        for (const k of fixedKs) {
            const nonce = 1n;
            const payloadDigest = nodePure.discloseDigestPure(taskId, 2 /* ALL */);
            const nodeSig = signWithFixedK(nodeRt, nodePure, identity, nonce, payloadDigest, k);
            const browserSig = signWithFixedK(browserRt, browserPure, identity, nonce, payloadDigest, k);
            check(`signature with k=${k} (sigRx)`, browserSig.sigRx, nodeSig.sigRx);
            check(`signature with k=${k} (sigRy)`, browserSig.sigRy, nodeSig.sigRy);
            check(`signature with k=${k} (sigS)`, browserSig.sigS, nodeSig.sigS);
            check(`signature with k=${k} (challenge c)`, browserSig.c, nodeSig.c);
        }
    } finally {
        await gui.stop();
    }

    console.log(`\n${passCount} passed, ${failCount} failed (golden-vectors.mjs)`);
    return { passCount, failCount, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().then(({ failCount }) => process.exit(failCount > 0 ? 1 : 0)).catch((err) => {
        console.error('golden-vectors.mjs crashed:', err);
        process.exit(1);
    });
}

export { main as runGoldenVectorSuite };
