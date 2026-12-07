// api-server/fast-verify.js
//
// Task 30 (open question 1/2, resolved 2026-12-06 -- see BACKLOG.md's
// Task 30 entry): the fast, local, off-chain pre-check that decides
// whether a PENDING_SETTLEMENT entry api-server/server.js's submitTask
// handler is about to write into api-server/shared-cache.js is
// trustworthy enough to show, BEFORE the real ~20-30s
// commit-flush.js/enqueueAndAwaitSettlement round trip resolves.
//
// What this does: re-runs the EXACT SAME Schnorr-over-Jubjub signature
// verification math contract/src/pipeline2.compact's `verifySchnorrEq`
// circuit runs on-chain (the project's own hand-built ecAdd/ecMul/
// ecMulGenerator check, per the Ground Rules identity note -- Compact
// 0.31.0 ships no signature-verification stdlib primitive), plus the
// SAME role-gate checks `submitTask` itself runs (approvedContractors
// whitelist, isActive, the Task 26 AUDITOR write-lockout) and the SAME
// replay-nonce check `verifySignedCaller` runs -- but entirely off-circuit:
// no proof generation, no chain round trip. The ~20-30s cost of the real
// path (cost-model.md) is almost entirely proof generation + waiting for
// block finality, NOT this math, which runs in micro-to-low-milliseconds
// (confirmed empirically in this module's own dev-session scratch
// verification against @midnight-ntwrk/compact-runtime before being
// wired in here -- see NOTES.md "Task 30").
//
// What this does NOT do: it never replaces, weakens, or short-circuits
// the real on-chain call. server.js's submitTask handler calls
// commitFlush.enqueueAndAwaitSettlement() for EVERY request, pass or
// fail here -- this module's verdict ONLY gates whether a
// PENDING_SETTLEMENT cache entry gets written. A role/whitelist/replay
// check here reads a FRESH midnightClient.getLedgerState() snapshot
// (zero circuit calls, zero DUST, zero proof -- a GraphQL read + local
// decode), not the TTL'd shared-cache copy, specifically to minimize (it
// cannot fully eliminate) the chance of a false rejection caused by
// indexer lag on a just-settled approval. A false rejection here only
// ever costs the ONE thing it's allowed to cost: no optimistic preview
// for this particular request. It can NEVER cause a write that would
// have failed on-chain to look like it succeeded, because this module
// never produces a response by itself -- see server.js's own comment at
// its call site for the full reasoning and the explicit, deliberate
// choice NOT to adopt the stronger "reject fast, skip the real call
// entirely" reading of the design conversation.
//
// Ledger fields this needs (approvedContractors, identityStatus,
// roleRegistry, nonces) were NOT exported from contract/src/
// pipeline2.compact before this task -- confirmed by direct inspection of
// the compiled contract/src/pipeline2-out/contract/index.d.ts's `Ledger`
// type (only taskCommitments/projectInfoCommitment/memberCommitments/
// membershipLog/membershipLogSeq were exposed). Per Task 27's own
// established precedent (`export` has zero bearing on actual on-chain
// privacy -- every full node already sees every ledger field regardless;
// it only controls whether the generated TS `ledger()` decoder exposes an
// accessor), this task added `export` to those four ledger declarations.
// Verified by a real full recompile (not --skip-zk) whose resulting
// .zkir/.prover/.verifier files are BYTE-IDENTICAL, for every circuit, to
// the pre-this-task committed build (md5sum-compared) -- i.e. zero
// circuit logic changed, only the generated ledger-accessor code grew
// four new read-only map wrappers. See NOTES.md "Task 30" for the full
// diff evidence.
//
// The one hand-copied magic number here (jubjubD, the Edwards curve's
// `d` parameter) is a real duplication risk flagged by this task's own
// open question 2 ("duplicating... the verification math -- real
// implementation work, not free"). Rather than trust the copy blindly,
// this task also added a trivial `export circuit jubjubDPure()` wrapper
// to the contract (also confirmed zero-circuit-impact by the same
// byte-identical-zkir check) so `assertCurveConstantsMatchContract()`
// below can assert the two literals are equal, by execution, every time
// this module is loaded -- not just trust a comment never to drift.

import * as rt from '@midnight-ntwrk/compact-runtime';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTRACT_INDEX = path.join(__dirname, '..', 'contract/src/pipeline2-out/contract/index.js');
const { pureCircuits } = await import(CONTRACT_INDEX);

// BLS12-381 scalar field modulus -- read from the installed runtime
// itself (never hardcoded), same provenance pipeline2.compact's own
// `jubjubD` comment cites ("confirmed via the runtime's own
// `maxField()+1`").
const P = rt.maxField() + 1n;

// The ONE hand-copied constant in this module -- see this file's own
// module comment above for why, and assertCurveConstantsMatchContract()
// below for how it's kept honest. Copied verbatim from
// contract/src/pipeline2.compact's `jubjubD()` circuit.
const JUBJUB_D = 19257038036680949359750312669786877991949435402254120286184196891950884077233n;

// Role enum ordinals -- must match contract/src/pipeline2.compact's
// `Role` enum declaration order (CONTRACTOR=0, AUDITOR=1, ADMIN=2, HR=3),
// same convention api-server/server.js's own ROLE_ENUM already uses.
const ROLE_AUDITOR = 1;

// Throws loudly if the hand-copied JUBJUB_D above has ever drifted from
// the contract's own real constant -- called once at module load (see
// bottom of this file). A mismatch here means this module's on-curve
// check would silently accept/reject the WRONG points, which is exactly
// the kind of cryptographic bug that must fail loudly, not be caught by
// chance in a test.
function assertCurveConstantsMatchContract() {
    const real = pureCircuits.jubjubDPure();
    if (real !== JUBJUB_D) {
        throw new Error(
            `fast-verify.js: JUBJUB_D (${JUBJUB_D}) no longer matches the contract's own ` +
            `jubjubDPure() (${real}) -- this module's off-chain signature check would silently ` +
            `diverge from the real on-chain one. Update the hardcoded JUBJUB_D constant in this file.`
        );
    }
}

// Mirrors pipeline2.compact's isOnCurveJubjub: does (x,y) satisfy the
// twisted Edwards equation a*x^2 + y^2 = 1 + d*x^2*y^2 (mod p), a = -1?
function isOnCurveJubjub(x, y) {
    const x2 = (x * x) % P;
    const y2 = (y * y) % P;
    const lhs = ((y2 - x2) % P + P) % P;
    const rhs = (1n + (JUBJUB_D * ((x2 * y2) % P)) % P) % P;
    return lhs === rhs;
}

// Mirrors pipeline2.compact's isCorrectSubgroupJubjub: cofactor-8 check
// via the SAME ecMul/constructJubjubPoint stdlib primitives the circuit
// itself calls (not a hand-rolled curve-arithmetic reimplementation) --
// this is the one piece of real EC computation in this module, not just
// Field arithmetic. Can throw a WASM-level trap for a genuine non-identity
// torsion point (the same documented runtime caveat
// pipeline2.compact's own comment flags); callers below treat any
// exception here the same as a failed check, never let it propagate as
// an unhandled rejection.
function isCorrectSubgroupJubjub(x, y) {
    const pt = rt.constructJubjubPoint(x, y);
    const eightP = rt.ecMul(pt, 8n);
    const identity = rt.constructJubjubPoint(0n, 1n);
    const idX = rt.jubjubPointX(identity);
    const idY = rt.jubjubPointY(identity);
    return !(rt.jubjubPointX(eightP) === idX && rt.jubjubPointY(eightP) === idY);
}

function isValidJubjubPoint(x, y) {
    return isOnCurveJubjub(x, y) && isCorrectSubgroupJubjub(x, y);
}

// Mirrors pipeline2.compact's verifySchnorrEq, assert-for-assert (identity
// rejection, then both points' full on-curve+subgroup validity, then the
// Schnorr equation g^s == R + c*PK). Returns false for a cleanly-failing
// check; THROWS for the same inputs that make the real circuit throw
// (EmbeddedFr-range decode failure on a forged challenge/scalar, or a
// WASM-level torsion-point trap) -- callers must catch, exactly as
// api-server/server.js's mapCircuitError already does for the real
// circuit's own equivalent failures.
function verifySchnorrEqFast(pubKeyX, pubKeyY, sigRx, sigRy, sigS, c) {
    if (pubKeyX === 0n && pubKeyY === 1n) return false;
    if (!isValidJubjubPoint(pubKeyX, pubKeyY)) return false;
    if (!isValidJubjubPoint(sigRx, sigRy)) return false;

    const pk = rt.constructJubjubPoint(pubKeyX, pubKeyY);
    const r = rt.constructJubjubPoint(sigRx, sigRy);
    const lhs = rt.ecMulGenerator(sigS);
    const rhs = rt.ecAdd(r, rt.ecMul(pk, c));
    return rt.jubjubPointX(lhs) === rt.jubjubPointX(rhs) && rt.jubjubPointY(lhs) === rt.jubjubPointY(rhs);
}

// Mirrors pipeline2.compact's verifySignedCaller: verify the signature,
// derive the keyId via the SAME exported pure wrapper api-server/
// signing.js already uses (deriveKeyIdPure -- zero risk of a second,
// independently-written hash drifting from the real one), then enforce
// the strictly-increasing replay nonce against `ledgerState.nonces`
// (Task 30's newly-exported ledger map).
//
// Returns a discriminated result, mirroring the real circuit's own
// three-way branching so callers (and future logging/instrumentation)
// can tell exactly which check failed:
//   { outcome: 'ok', keyId: Uint8Array, keyIdHex: string }
//   { outcome: 'reject', reason: string }  -- a cryptographic/replay
//     failure equivalent to what the real circuit throws
function verifySignedCallerFast({ pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, payloadDigest }, ledgerState) {
    let c;
    let eqHolds;
    try {
        c = pureCircuits.computeChallengePure(sigRx, sigRy, pubKeyX, pubKeyY, nonce, payloadDigest);
        eqHolds = verifySchnorrEqFast(pubKeyX, pubKeyY, sigRx, sigRy, sigS, c);
    } catch {
        // Mirrors mapCircuitError's EmbeddedFr/ContractRuntimeError
        // handling for the real circuit -- a forged (pubKey, sig) pair
        // overwhelmingly fails this way (a challenge/scalar outside the
        // embedded curve's valid range), not by cleanly evaluating to
        // false. Either way, the signature didn't check out.
        return { outcome: 'reject', reason: 'Invalid signature' };
    }
    if (!eqHolds) {
        return { outcome: 'reject', reason: 'Invalid signature' };
    }

    const keyId = pureCircuits.deriveKeyIdPure(pubKeyX, pubKeyY);
    const hasPriorNonce = ledgerState.nonces.member(keyId);
    if (hasPriorNonce) {
        const lastNonce = ledgerState.nonces.lookup(keyId);
        if (!(nonce > lastNonce)) {
            return { outcome: 'reject', reason: 'Replay: nonce must increase' };
        }
    }
    return { outcome: 'ok', keyId, keyIdHex: Buffer.from(keyId).toString('hex') };
}

// Mirrors submitTask's own gate sequence exactly, in the exact same
// order (signature -> whitelist -> active -> AUDITOR lockout), against a
// FRESH `ledgerState` (the caller -- server.js -- is responsible for
// passing a just-read midnightClient.getLedgerState() snapshot, not a
// TTL'd cache).
//
// `args` is the EXACT SAME array server.js builds and passes to
// `commitFlush.enqueueAndAwaitSettlement` for the real circuit call --
// submitTask's own argument order (confirmed against contract/src/
// pipeline2-out/compiler/contract-info.json): [pubKeyX, pubKeyY, sigRx,
// sigRy, sigS, nonce, taskId, segmentId, timestamp, status, reportHash,
// measurementsHash, rand]. Taking the literal args array (rather than a
// separately-computed payload digest) means this check can never
// accidentally verify a DIFFERENT payload than the one about to be
// submitted -- there is only one array, used for both.
//
// Discriminated result:
//   { outcome: 'ok', keyIdHex: string }                 -- trustworthy;
//     caller may write a PENDING_SETTLEMENT entry.
//   { outcome: 'reject', reason: string }               -- a real
//     cryptographic/role-gate failure the on-chain circuit would also
//     throw/assert on.
//   { outcome: 'clean-false', reason: string }          -- a legitimate,
//     non-exceptional outcome the real circuit returns `false` for
//     (never-approved caller) -- NOT an error, just nothing optimistic
//     to show.
//
// Deliberately does NOT check `taskCommitments.member(taskId)` (the
// "already exists" case) -- out of scope per this task's resolved open
// question 1 text, which names signature+role verification specifically,
// and because that check's staleness risk (a concurrent submit for the
// same taskId landing between this read and the real settlement) is
// exactly the kind of race the real on-chain check, not this shortcut,
// must remain the authority for.
export function fastCheckSubmitTask(args, ledgerState) {
    const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, taskId, segmentId, timestamp, status, reportHash, measurementsHash, rand] = args;
    const payloadDigest = pureCircuits.submitTaskDigestPure(taskId, segmentId, timestamp, status, reportHash, measurementsHash, rand);
    const signed = verifySignedCallerFast({ pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, payloadDigest }, ledgerState);
    if (signed.outcome !== 'ok') {
        return signed;
    }
    const { keyId, keyIdHex } = signed;

    // 1. Contractor whitelist -- a clean, non-exceptional `false` on-chain,
    // not an assert. Mirrored here the same way.
    if (!ledgerState.approvedContractors.member(keyId)) {
        return { outcome: 'clean-false', reason: 'not approved' };
    }

    // 1b. Task 11: whitelisted, but deactivated -- an assert on-chain.
    const active = ledgerState.identityStatus.member(keyId) && ledgerState.identityStatus.lookup(keyId);
    if (!active) {
        return { outcome: 'reject', reason: 'Contractor is deactivated' };
    }

    // 1c. Task 26: structural AUDITOR write-lockout -- an assert on-chain.
    // Mirrors `hasRole(callerKey, Role.AUDITOR)`: known in roleRegistry,
    // active (already confirmed true above), and role === AUDITOR.
    const hasAuditorRole = ledgerState.roleRegistry.member(keyId) && ledgerState.roleRegistry.lookup(keyId) === ROLE_AUDITOR;
    if (hasAuditorRole) {
        return { outcome: 'reject', reason: 'Auditors cannot write' };
    }

    return { outcome: 'ok', keyIdHex };
}

assertCurveConstantsMatchContract();
