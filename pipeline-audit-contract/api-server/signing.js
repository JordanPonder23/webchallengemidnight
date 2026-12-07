// api-server/signing.js
//
// Schnorr-over-Jubjub signing utilities. This module is the CLIENT side of
// the scheme the contract verifies in-circuit (contract/src/pipeline2.compact,
// verifySchnorrEq/verifySignedCaller). It is intentionally NOT wired into any
// HTTP endpoint's request handling in server.js -- the server never holds or
// uses a caller's private key. It exists so a test harness or demo script can
// act as an independent "wallet" (admin / vendor / auditor / attacker), each
// with its own keypair, exactly the way a real external wallet would.
//
// See NOTES.md ("Task 1: signature scheme") for the full design rationale,
// in particular why the challenge/digest math here must be byte-for-byte
// identical to the circuit's -- which is why it's computed by calling the
// contract's own exported *pure* circuits (deriveKeyIdPure,
// computeChallengePure, *DigestPure) rather than a second, hand-rolled
// implementation of the same hashes.

import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'node:crypto';
import * as rt from '@midnight-ntwrk/compact-runtime';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTRACT_INDEX = path.join(__dirname, '..', 'contract/src/pipeline2-out/contract/index.js');

const { pureCircuits } = await import(CONTRACT_INDEX);

// The embedded curve's (Jubjub) prime subgroup order. Scalars fed to
// ecMul/ecMulGenerator must be < RJ or the runtime throws "failed to decode
// for built-in type EmbeddedFr" -- confirmed empirically against the
// installed @midnight-ntwrk/compact-runtime/onchain-runtime-v3 before this
// value was trusted (see NOTES.md).
export const RJ = 6554484396890773809930967563523245729705921265872317281365359162392183254199n;

function bytesToBigIntBE(bytes) {
    let x = 0n;
    for (const b of bytes) x = (x << 8n) | BigInt(b);
    return x;
}

export function randScalar() {
    let x;
    do {
        x = bytesToBigIntBE(crypto.randomBytes(32)) % RJ;
    } while (x === 0n);
    return x;
}

// "Wallet-derived keypair": deterministically derives an application-identity
// Jubjub signing key from a seed. In a production deployment this seed would
// be the caller's own Midnight wallet seed (the same way the unshielded
// wallet already derives its own signing key via signingKeyFromBip340 from a
// wallet seed, see midnight-client.js); here, callers of this function
// supply whichever seed represents "their wallet" for the demo/test harness.
export function deriveKeypairFromSeed(seed) {
    const seedBytes = typeof seed === 'string' ? Buffer.from(seed, 'utf8') : Buffer.from(seed);
    let sk;
    let counter = 0;
    do {
        const h = crypto.createHash('sha256').update(seedBytes).update(Buffer.from([counter])).digest();
        sk = bytesToBigIntBE(h) % RJ;
        counter++;
    } while (sk === 0n);
    const PK = rt.ecMulGenerator(sk);
    return { sk, pkX: rt.jubjubPointX(PK), pkY: rt.jubjubPointY(PK) };
}

export function keyIdFor(pkX, pkY) {
    return pureCircuits.deriveKeyIdPure(pkX, pkY);
}

// Task 29b: `persistentCommit`/`persistentHash` both reject any type
// containing `Opaque<"string">` (confirmed via a real scratch compile --
// see contract/src/pipeline2.compact's TaskCommitValue comment), so a raw
// string can never be hashed/committed in-circuit. This is the off-chain
// half of that forced design: SHA-256 over the UTF-8 bytes, a plain,
// unambiguous convention with no dependency on Compact's own struct
// encoding (the string never reaches the circuit at all under this
// design, only its hash does). Exported so api-server/server.js can
// compute the IDENTICAL hash server-side before calling the circuit --
// one function, not two independently-written implementations that could
// drift.
export function contentHash(str) {
    return new Uint8Array(crypto.createHash('sha256').update(Buffer.from(str, 'utf8')).digest());
}

// Task 29b: the caller-supplied commitment salt for submitTask/
// setMemberAccess/setProjectInfo. Accepts a 32-byte Uint8Array, a 64-char
// hex string (matching api-server/content-store.js's own salt encoding),
// or nothing (generates a fresh CSPRNG salt, per PRIVACY-ARCHITECTURE.md
// Section 4) -- always returns { randBytes, randHex } so callers can feed
// the Uint8Array into the pure digest/commitment circuits and the hex
// string into the content-store append that MUST use this exact salt for
// the on-chain commitment to ever recompute-and-match.
function resolveRand(rand) {
    if (rand === undefined || rand === null) {
        const randBytes = crypto.randomBytes(32);
        return { randBytes: new Uint8Array(randBytes), randHex: randBytes.toString('hex') };
    }
    if (typeof rand === 'string') {
        if (!/^[0-9a-fA-F]{64}$/.test(rand)) {
            throw new Error(`resolveRand: hex rand must be exactly 64 hex chars (32 bytes), got "${rand}"`);
        }
        return { randBytes: Uint8Array.from(Buffer.from(rand, 'hex')), randHex: rand.toLowerCase() };
    }
    if (rand instanceof Uint8Array && rand.length === 32) {
        return { randBytes: rand, randHex: Buffer.from(rand).toString('hex') };
    }
    throw new Error('resolveRand: rand must be a 32-byte Uint8Array, a 64-char hex string, or omitted');
}

// Signs over (sigR, pubKey, nonce, payloadDigest) using rejection sampling:
// the EmbeddedFr range restriction means the Fiat-Shamir challenge `c` must
// be < RJ, which a generic ~255-bit hash output only satisfies ~1/32 of the
// time, so a fresh nonce candidate (k, hence R, hence c) is retried until
// one lands in range. This mirrors exactly what the contract's own
// verifySignedCaller requires to not throw.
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

// Task 29b: `measurements` is still passed as a raw string here (the HTTP
// wire shape server.js/every test call site already uses is unchanged) --
// this function is where it gets hashed, exactly once, via the same
// `contentHash` the server independently applies to the same raw string
// before calling the circuit, so the two sides can never compute a
// different digest for the same request. `rand` is optional: omit it to
// get a fresh CSPRNG salt (the normal case); the resulting salt comes
// back on the returned object as `.rand` (hex) so the caller can forward
// it in the HTTP body and reuse it, unchanged, for the content-store
// append that has to match this exact on-chain commitment.
export function signSubmitTask(identity, nonce, { taskId, segmentId, timestamp, status, reportHash, measurements, rand }) {
    const { randBytes, randHex } = resolveRand(rand);
    const measurementsHash = contentHash(measurements ?? '');
    const digest = pureCircuits.submitTaskDigestPure(taskId, segmentId, timestamp, status, reportHash, measurementsHash, randBytes);
    const sigObj = signWithDigest(identity, nonce, digest);
    sigObj.rand = randHex;
    return sigObj;
}

// Disclosure granularity v0 (contract/src/pipeline2.compact, DisclosureField
// enum): REPORT_HASH/MEASUREMENTS return only that slice of PrivateTaskDetails
// (the other field zeroed/placeholder'd in-circuit); ALL is the pre-existing
// full-struct behavior and stays the default so every pre-granularity caller
// of signDisclose keeps working unchanged.
export const DISCLOSURE_FIELD = { REPORT_HASH: 0, MEASUREMENTS: 1, ALL: 2 };

export function signDisclose(identity, nonce, taskId, field = DISCLOSURE_FIELD.ALL) {
    const digest = pureCircuits.discloseDigestPure(taskId, field);
    return signWithDigest(identity, nonce, digest);
}

// Task 11: universal active/inactive status. `targetKeyId` is a derived
// keyId (Bytes<32>), e.g. from keyIdFor(pkX, pkY) -- same as every other
// map key in this contract, never a caller-chosen label.
export function signSetIdentityStatus(identity, nonce, targetKeyId, active) {
    const digest = pureCircuits.setIdentityStatusDigestPure(targetKeyId, active);
    return signWithDigest(identity, nonce, digest);
}

// Task 12: HR role, two-step pending onboarding. Role enum gained a 4th
// member (HR, appended -- see contract/src/pipeline2.compact's comment on
// why appending preserves CONTRACTOR=0/AUDITOR=1/ADMIN=2); this file's
// callers now have four numeric role values available, not three.
export const ROLE = { CONTRACTOR: 0, AUDITOR: 1, ADMIN: 2, HR: 3 };

export function signProposeOnboard(identity, nonce, newUserPkX, newUserPkY, requestedRoleEnum) {
    const digest = pureCircuits.proposeOnboardDigestPure(newUserPkX, newUserPkY, requestedRoleEnum);
    return signWithDigest(identity, nonce, digest);
}

export function signApprovePendingOnboard(identity, nonce, targetKeyId) {
    const digest = pureCircuits.approvePendingOnboardDigestPure(targetKeyId);
    return signWithDigest(identity, nonce, digest);
}

// Task 21: project membership/access-level schema. `targetKeyId` is a
// derived keyId (Bytes<32>), same convention as signSetIdentityStatus
// above -- never a caller-chosen label.
export const ACCESS_LEVEL = { NONE: 0, VIEWER: 1, CONTRIBUTOR: 2 };

// Task 29b: `rand` optional, same convention as signSubmitTask above --
// omit for a fresh CSPRNG salt, returned as `.rand` (hex) on the result.
export function signSetMemberAccess(identity, nonce, targetKeyId, levelEnum, rand) {
    const { randBytes, randHex } = resolveRand(rand);
    const digest = pureCircuits.setMemberAccessDigestPure(targetKeyId, levelEnum, randBytes);
    const sigObj = signWithDigest(identity, nonce, digest);
    sigObj.rand = randHex;
    return sigObj;
}

// Task 29b: `name`/`description`/`scope` stay raw strings in this
// function's own signature (same reasoning as signSubmitTask above) --
// hashed here via `contentHash`, exactly matching what the server
// independently computes from the same raw strings before calling the
// circuit. `rand` optional, same convention as above.
export function signSetProjectInfo(identity, nonce, name, description, scope, rand) {
    const { randBytes, randHex } = resolveRand(rand);
    const nameHash = contentHash(name ?? '');
    const descriptionHash = contentHash(description ?? '');
    const scopeHash = contentHash(scope ?? '');
    const digest = pureCircuits.setProjectInfoDigestPure(nameHash, descriptionHash, scopeHash, randBytes);
    const sigObj = signWithDigest(identity, nonce, digest);
    sigObj.rand = randHex;
    return sigObj;
}

// The free-read companion check: does `level` (e.g. from
// midnightClient.getMemberAccessCommitment()) satisfy `required`? Pure,
// off-circuit, no signature/nonce/proof involved at all -- this is not a
// "sign a call" helper like everything else in this file, it's exposed
// here purely so callers of the free read don't have to re-derive the
// NONE < VIEWER < CONTRIBUTOR ranking by hand.
export function accessLevelMeets(level, required) {
    return pureCircuits.accessLevelMeetsPure(level, required);
}
