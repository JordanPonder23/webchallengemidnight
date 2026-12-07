// signing-browser.js
//
// Browser port of api-server/signing.js. This is the client half of
// Task 2's fix: the GUI used to send a raw seed to auditor-gui/server.js,
// which derived the keypair and produced the signature *in the server
// process* (see git history of auditor-gui/server.js before this task).
// That handed the server custody of the user's key -- exactly backwards for
// a product whose pitch is "the chain is the trust boundary." Now every
// signing step in this file runs in the browser tab; the seed/private key
// never leaves it. auditor-gui/server.js only ever sees the *output*
// (pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce) and forwards it unread.
//
// The math here is intentionally a byte-for-byte port of signing.js's
// scheme, not a redesign -- RJ, the rejection-sampling loop, the Fiat-Shamir
// challenge shape, all identical. The only real differences are
// environment-forced:
//   - crypto.randomBytes(32)       -> crypto.getRandomValues(new Uint8Array(32))
//   - crypto.createHash('sha256') (sync) -> crypto.subtle.digest('SHA-256', ...) (async)
//     -> deriveKeypairFromSeed is `async` here; it is `sync` in signing.js.
// Everything downstream of those two calls -- the actual EC/hash math -- is
// executed by the *literal same* compiled WASM and compiled-contract code
// signing.js uses (see ./vendor/ and NOTES.md): `pureCircuits` here is
// imported from the same contract/src/pipeline2-out/contract/index.js file
// signing.js imports, just loaded by a browser-compatible WASM loader
// instead of Node's fs-based one. That's why this is not a "reimplement the
// hash function and hope it matches" exercise -- there is no second
// implementation of transientHash/persistentHash/ecMul/etc to drift from
// the original; both paths call the same bytecode. tests/golden-vectors.mjs
// proves this empirically too (see NOTES.md for why "prove it" beats "it's
// obviously fine" for anything touching signature verification).
import { pureCircuits } from './vendor/contract/index.js';
import * as rt from '@midnight-ntwrk/compact-runtime';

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

// Async because Web Crypto's digest is async where Node's createHash is
// sync -- see file header. Same derivation otherwise: sha256(seed || counter),
// incrementing counter on the (astronomically unlikely) zero-scalar edge case.
export async function deriveKeypairFromSeed(seed) {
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

export function keyIdFor(pkX, pkY) {
    return pureCircuits.deriveKeyIdPure(pkX, pkY);
}

function signWithDigest(identity, nonce, payloadDigest) {
    for (let attempt = 0; attempt < 1000; attempt++) {
        const k = randScalar();
        const R = rt.ecMulGenerator(k);
        const sigRx = rt.jubjubPointX(R);
        const sigRy = rt.jubjubPointY(R);
        const c = pureCircuits.computeChallengePure(sigRx, sigRy, identity.pkX, identity.pkY, nonce, payloadDigest);
        if (c < RJ) {
            const sigS = (k + c * identity.sk) % RJ;
            return {
                pubKeyX: identity.pkX,
                pubKeyY: identity.pkY,
                sigRx, sigRy, sigS,
                nonce,
            };
        }
    }
    throw new Error('signWithDigest: failed to find an in-range challenge after 1000 attempts');
}

export function signBootstrap(identity, nonce) {
    return signWithDigest(identity, nonce, 0n);
}

export function signOnboard(identity, nonce, newUserPkX, newUserPkY, roleEnum) {
    const digest = pureCircuits.onboardDigestPure(newUserPkX, newUserPkY, roleEnum);
    return signWithDigest(identity, nonce, digest);
}

export function signAddContractor(identity, nonce, vendorPkX, vendorPkY) {
    const digest = pureCircuits.addContractorDigestPure(vendorPkX, vendorPkY);
    return signWithDigest(identity, nonce, digest);
}

// Task 29b: browser-side mirror of api-server/signing.js's own updated
// signSubmitTask -- `measurements` is hashed here (via this file's own
// `sha256`, same Web Crypto primitive every other hash in this file
// already uses) instead of flowing raw into the digest, and `rand`
// (the commitment salt) is bound into the signature the same way. Async
// for the same environment-forced reason `deriveKeypairFromSeed` already
// is in this file (Web Crypto's digest is async where Node's is sync) --
// see this file's own header comment.
function resolveRandBrowser(rand) {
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

export async function signSubmitTask(identity, nonce, { taskId, segmentId, timestamp, status, reportHash, measurements, rand }) {
    const { randBytes, randHex } = resolveRandBrowser(rand);
    const measurementsHash = await sha256(new TextEncoder().encode(measurements ?? ''));
    const digest = pureCircuits.submitTaskDigestPure(taskId, segmentId, timestamp, status, reportHash, measurementsHash, randBytes);
    const sigObj = signWithDigest(identity, nonce, digest);
    sigObj.rand = randHex;
    return sigObj;
}

// See api-server/signing.js's DISCLOSURE_FIELD comment -- same enum, same
// default (ALL == the pre-granularity full-struct behavior).
export const DISCLOSURE_FIELD = { REPORT_HASH: 0, MEASUREMENTS: 1, ALL: 2 };

export function signDisclose(identity, nonce, taskId, field = DISCLOSURE_FIELD.ALL) {
    const digest = pureCircuits.discloseDigestPure(taskId, field);
    return signWithDigest(identity, nonce, digest);
}

// Task 11: universal active/inactive status -- see api-server/signing.js's
// signSetIdentityStatus (same shape, browser-side mirror).
export function signSetIdentityStatus(identity, nonce, targetKeyId, active) {
    const digest = pureCircuits.setIdentityStatusDigestPure(targetKeyId, active);
    return signWithDigest(identity, nonce, digest);
}

// Task 12: HR role, two-step pending onboarding -- see api-server/signing.js's
// ROLE/signProposeOnboard/signApprovePendingOnboard (same shapes, browser-side mirror).
export const ROLE = { CONTRACTOR: 0, AUDITOR: 1, ADMIN: 2, HR: 3 };

export function signProposeOnboard(identity, nonce, newUserPkX, newUserPkY, requestedRoleEnum) {
    const digest = pureCircuits.proposeOnboardDigestPure(newUserPkX, newUserPkY, requestedRoleEnum);
    return signWithDigest(identity, nonce, digest);
}

export function signApprovePendingOnboard(identity, nonce, targetKeyId) {
    const digest = pureCircuits.approvePendingOnboardDigestPure(targetKeyId);
    return signWithDigest(identity, nonce, digest);
}
