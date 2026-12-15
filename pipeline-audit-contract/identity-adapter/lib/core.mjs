// identity-adapter/lib/core.mjs
//
// Agent identity adapter -- core signature-bound identity logic, usable
// unmodified from Node (identity-adapter/node.mjs) or a browser
// (identity-adapter/browser.mjs). This is the module BACKLOG.md's "Agent
// identity adapter" task asks for: the thesis it exists to prove is that an
// agent's identity rides the SAME signature-bound path as a human's --
// Jubjub keypair held client-side, `callerKey = persistentHash(pubKeyX,
// pubKeyY)` (here: `keyIdFor`, calling the contract's own
// `deriveKeyIdPure`), Schnorr-signed payloads, strictly-increasing nonces.
// There is no second, agent-flavored auth mechanism anywhere in this file --
// every function here is the same math api-server/signing.js (the
// server-side "wallet" used by test harnesses/demo scripts) and
// vendor-console/public/signing-browser.js (the real browser signing path)
// already implement, called through the contract's own exported *Pure
// circuits so there is nothing here that could independently drift from
// what the on-chain circuit actually verifies.
//
// Why this file (unlike signing.js/signing-browser.js) is ONE file instead
// of two near-duplicates: Node 20+ ships the same Web Crypto global
// (`crypto.subtle`, `crypto.getRandomValues`) a browser does, so the async,
// Web-Crypto-based implementation signing-browser.js was forced into by its
// environment also runs unchanged under Node -- confirmed by this package's
// own test/parity.mjs, which loads this exact file under both Node and a
// real browser-style HTTP+import fetch and checks bit-for-bit agreement.
// `rt` (an `@midnight-ntwrk/compact-runtime`-shaped module) and
// `pureCircuits` (the compiled contract's exported pure-circuit object) are
// passed in by the caller rather than imported directly here, because
// Node and a browser resolve those two differently (Node: node_modules +
// the real contract-out path; browser: the vendored, browser-safe copies
// under ./vendor/) -- see node.mjs/browser.mjs for the two thin entry
// points that supply them. This file itself never touches module
// resolution, so it is the literal same bytes in both environments.

// The embedded curve's (Jubjub) prime subgroup order -- same value
// api-server/signing.js and signing-browser.js both hardcode, confirmed
// against the installed runtime (see those files' own comments on
// provenance). Scalars fed to ecMul/ecMulGenerator must be < RJ.
export const RJ = 6554484396890773809930967563523245729705921265872317281365359162392183254199n;

function bytesToBigIntBE(bytes) {
    let x = 0n;
    for (const b of bytes) x = (x << 8n) | BigInt(b);
    return x;
}

export function randScalar() {
    let x;
    do {
        const buf = new Uint8Array(32);
        crypto.getRandomValues(buf);
        x = bytesToBigIntBE(buf) % RJ;
    } while (x === 0n);
    return x;
}

async function sha256(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return new Uint8Array(digest);
}

// SHA-256 over the UTF-8 bytes of a string -- the off-circuit convention
// api-server/signing.js's `contentHash` established (persistentHash/
// persistentCommit both reject any type containing Opaque<"string">, so a
// raw string can never reach the circuit; only its hash does). Exported so
// a caller hashing `measurements` before calling signSubmitTask below uses
// the IDENTICAL function this module uses internally, never a second
// hand-rolled copy.
export async function contentHash(str) {
    return sha256(new TextEncoder().encode(str ?? ''));
}

// Deterministically derives a Jubjub signing keypair from a seed -- same
// sha256(seed || counter) construction as the two existing signing
// modules, just expressed once. `rt` supplies ecMulGenerator/jubjubPointX/
// jubjubPointY (environment-resolved by the caller, see file header).
export async function deriveKeypairFromSeed(seed, rt) {
    const seedBytes = typeof seed === 'string' ? new TextEncoder().encode(seed) : new Uint8Array(seed);
    let sk;
    let counter = 0;
    do {
        const input = new Uint8Array(seedBytes.length + 1);
        input.set(seedBytes, 0);
        input[seedBytes.length] = counter;
        const h = await sha256(input);
        sk = bytesToBigIntBE(h) % RJ;
        counter++;
    } while (sk === 0n);
    const PK = rt.ecMulGenerator(sk);
    return { sk, pkX: rt.jubjubPointX(PK), pkY: rt.jubjubPointY(PK) };
}

// A fresh, CSPRNG-derived identity -- the "an agent generates its own
// keypair, client-side, same as a human's wallet would" path. Internally
// just deriveKeypairFromSeed() fed 32 random bytes instead of a
// human-chosen passphrase; there is no separate code path for "agent" vs
// "human" key generation.
export async function generateIdentity(rt) {
    const seed = new Uint8Array(32);
    crypto.getRandomValues(seed);
    return deriveKeypairFromSeed(seed, rt);
}

// callerKey, exactly as the contract derives it in-circuit (deriveKeyId:
// persistentHash<PubKeyBytes>({x: pubKeyX, y: pubKeyY})) -- called through
// the contract's own exported pure wrapper so this can never independently
// drift from what submitTask/verifySignedCaller actually computes on-chain.
export function keyIdFor(pkX, pkY, pureCircuits) {
    return pureCircuits.deriveKeyIdPure(pkX, pkY);
}

// Schnorr-over-Jubjub signature over (sigR, pubKey, nonce, payloadDigest),
// with the same rejection-sampling retry api-server/signing.js's
// signWithDigest uses: the EmbeddedFr range restriction means the
// Fiat-Shamir challenge `c` must be < RJ, which only holds for a random
// ~255-bit hash output about 1/32 of the time.
export function signWithDigest(identity, nonce, payloadDigest, { rt, pureCircuits }) {
    for (let attempt = 0; attempt < 1000; attempt++) {
        const k = randScalar();
        const R = rt.ecMulGenerator(k);
        const sigRx = rt.jubjubPointX(R);
        const sigRy = rt.jubjubPointY(R);
        const c = pureCircuits.computeChallengePure(sigRx, sigRy, identity.pkX, identity.pkY, nonce, payloadDigest);
        if (c < RJ) {
            const sigS = (k + c * identity.sk) % RJ;
            return { pubKeyX: identity.pkX, pubKeyY: identity.pkY, sigRx, sigRy, sigS, nonce };
        }
    }
    throw new Error('signWithDigest: failed to find an in-range challenge after 1000 attempts');
}

function resolveRand(rand) {
    if (rand === undefined || rand === null) {
        const bytes = new Uint8Array(32);
        crypto.getRandomValues(bytes);
        return { randBytes: bytes, randHex: Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('') };
    }
    if (typeof rand === 'string') {
        const randBytes = Uint8Array.from(rand.match(/.{2}/g).map((h) => parseInt(h, 16)));
        return { randBytes, randHex: rand.toLowerCase() };
    }
    return { randBytes: rand, randHex: Array.from(rand).map((b) => b.toString(16).padStart(2, '0')).join('') };
}

// Computes submitTask's payload digest via the contract's own
// submitTaskDigestPure (never a second, hand-rolled hash), signs it, and
// returns the full argument set api-server/server.js's POST /api/tasks
// expects (see that handler's own comment for the exact circuit argument
// order this mirrors). This is the one circuit-specific convenience this
// module ships, per the task brief's own scope ("computes a submitTask
// digest ... signs it, tracks nonce state") -- every other signed circuit
// (onboarding, addContractor, disclose, ...) already has a proven signer in
// api-server/signing.js / signing-browser.js and does not need a third copy
// here; an agent identity calling THOSE circuits signs them exactly the way
// a human identity already does, via those existing modules.
export async function signSubmitTask(identity, nonce, { taskId, segmentId, timestamp, status, reportHash, measurements, rand }, deps) {
    const { randBytes, randHex } = resolveRand(rand);
    const measurementsHash = await contentHash(measurements);
    const digest = deps.pureCircuits.submitTaskDigestPure(taskId, segmentId, timestamp, status, reportHash, measurementsHash, randBytes);
    const sigObj = signWithDigest(identity, nonce, digest, deps);
    sigObj.rand = randHex;
    sigObj.measurementsHash = measurementsHash;
    return sigObj;
}
