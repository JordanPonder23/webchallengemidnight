// tests/fast-verify.mjs
//
// Task 30: pure module-level unit suite against api-server/fast-verify.js
// -- no live stack, no server process, no Redis, no DUST, no proof
// generation. The EC/Schnorr math and the pure wrapper circuits
// (computeChallengePure/deriveKeyIdPure/submitTaskDigestPure/jubjubDPure)
// run for real here (local, zero-cost, no chain round trip -- the whole
// point of this module); the "on-chain" ledger fast-verify.js reads
// against is a FAKE object shaped like the real decoded Ledger (the same
// dependency-injection-by-plain-argument shape reconciliation.js's own
// test suite already established for the same reason), not a live devnet.
//
// signing.js is used for real here too -- these are genuine Schnorr-
// over-Jubjub signatures (and, for the forged-signature cases, genuine
// forgeries), not stubs, so a bug in fast-verify.js's re-implementation of
// verifySchnorrEq would actually be caught by this suite, not just
// assumed away.

import crypto from 'node:crypto';
import * as sig from '../api-server/signing.js';
import * as fastVerify from '../api-server/fast-verify.js';

function makeChecker() {
    let passCount = 0, failCount = 0;
    const failures = [];
    function check(label, cond, extra = '') {
        if (cond) { passCount++; console.log(`  PASS  ${label}`); }
        else { failCount++; failures.push(label); console.log(`  FAIL  ${label}  ${extra}`); }
    }
    return { check, get passCount() { return passCount; }, get failCount() { return failCount; }, get failures() { return failures; } };
}

function pad32(str) {
    const buf = Buffer.from(str, 'utf8');
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

function bytesToHex(bytes) {
    return Buffer.from(bytes).toString('hex');
}

// Same mapOf-by-hex-key pattern tests/reconciliation.mjs already
// established, for the same reason (Uint8Array keys have no reference
// equality, so a real JS Map can't be keyed on them directly).
function fakeLedger({ approvedContractors = {}, identityStatus = {}, roleRegistry = {}, nonces = {} } = {}) {
    function mapOf(obj) {
        return {
            member: (key) => bytesToHex(key) in obj,
            lookup: (key) => obj[bytesToHex(key)],
        };
    }
    return {
        approvedContractors: mapOf(approvedContractors),
        identityStatus: mapOf(identityStatus),
        roleRegistry: mapOf(roleRegistry),
        nonces: mapOf(nonces),
    };
}

function contentHash(str) {
    return new Uint8Array(crypto.createHash('sha256').update(Buffer.from(str, 'utf8')).digest());
}

// Builds the exact SAME args array shape server.js hands to
// commitFlush.enqueueAndAwaitSettlement (submitTask's own circuit
// argument order) -- see fast-verify.js's own fastCheckSubmitTask comment.
function buildSubmitTaskArgs(identity, nonce) {
    const measurements = 'all nominal';
    const sigObj = sig.signSubmitTask(identity, nonce, {
        taskId: pad32('task-1'), segmentId: pad32('seg-1'), timestamp: 1700000000n, status: 0,
        reportHash: pad32('report-1'), measurements,
    });
    const randBytes = Uint8Array.from(Buffer.from(sigObj.rand, 'hex'));
    return [
        sigObj.pubKeyX, sigObj.pubKeyY, sigObj.sigRx, sigObj.sigRy, sigObj.sigS, sigObj.nonce,
        pad32('task-1'), pad32('seg-1'), 1700000000n, 0, pad32('report-1'),
        contentHash(measurements),
        randBytes,
    ];
}

export async function runFastVerifySuite() {
    const checker = makeChecker();
    const { check } = checker;

    let nonceCounter = BigInt(Date.now());
    function nextNonce() { nonceCounter += 1n; return nonceCounter; }

    const vendor = sig.deriveKeypairFromSeed(`fast-verify-vendor-${Date.now()}`);
    const auditor = sig.deriveKeypairFromSeed(`fast-verify-auditor-${Date.now()}`);
    const vendorKeyId = Buffer.from(sig.keyIdFor(vendor.pkX, vendor.pkY)).toString('hex');
    const auditorKeyId = Buffer.from(sig.keyIdFor(auditor.pkX, auditor.pkY)).toString('hex');

    console.log('== fast-verify unit: a genuinely approved, active, non-AUDITOR signer -> outcome "ok" ==');
    {
        const nonce = nextNonce();
        const args = buildSubmitTaskArgs(vendor, nonce);
        const ledger = fakeLedger({
            approvedContractors: { [vendorKeyId]: true },
            identityStatus: { [vendorKeyId]: true },
        });
        const r = fastVerify.fastCheckSubmitTask(args, ledger);
        check('outcome is ok', r.outcome === 'ok', JSON.stringify(r));
        check('the derived keyIdHex matches the real deriveKeyIdPure-based keyIdFor', r.keyIdHex === vendorKeyId, JSON.stringify(r));
    }
    console.log();

    console.log('== fast-verify unit: a forged signature (tampered sigS) -> rejected, never throws uncaught ==');
    {
        const nonce = nextNonce();
        const args = buildSubmitTaskArgs(vendor, nonce);
        args[4] = (args[4] + 1n) % (2n ** 250n); // tamper sigS
        const ledger = fakeLedger({ approvedContractors: { [vendorKeyId]: true }, identityStatus: { [vendorKeyId]: true } });
        let threw = false;
        let r;
        try { r = fastVerify.fastCheckSubmitTask(args, ledger); } catch { threw = true; }
        check('does not throw on a forged signature -- returns a clean reject instead', !threw);
        check('outcome is reject with an Invalid signature reason', r?.outcome === 'reject' && r.reason === 'Invalid signature', JSON.stringify(r));
    }
    console.log();

    console.log('== fast-verify unit: a forged (pubKey) with an unrelated real signature -> rejected, never throws uncaught (EmbeddedFr/torsion-trap class) ==');
    {
        const nonce = nextNonce();
        const args = buildSubmitTaskArgs(vendor, nonce);
        args[0] = args[0] + 12345n; // tamper pubKeyX -- no longer a point this sig is valid for
        const ledger = fakeLedger({ approvedContractors: { [vendorKeyId]: true }, identityStatus: { [vendorKeyId]: true } });
        let threw = false;
        let r;
        try { r = fastVerify.fastCheckSubmitTask(args, ledger); } catch { threw = true; }
        check('does not throw on a forged pubkey -- returns a clean reject instead (mirrors mapCircuitError\'s EmbeddedFr/ContractRuntimeError handling)', !threw);
        check('outcome is reject with an Invalid signature reason', r?.outcome === 'reject' && r.reason === 'Invalid signature', JSON.stringify(r));
    }
    console.log();

    console.log('== fast-verify unit: a never-approved caller -> clean-false, NOT an error (mirrors the real circuit\'s own clean `false` return) ==');
    {
        const nonce = nextNonce();
        const args = buildSubmitTaskArgs(vendor, nonce);
        const ledger = fakeLedger(); // no approvedContractors entry at all
        const r = fastVerify.fastCheckSubmitTask(args, ledger);
        check('outcome is clean-false', r.outcome === 'clean-false', JSON.stringify(r));
    }
    console.log();

    console.log('== fast-verify unit: approved but deactivated -> reject, "Contractor is deactivated" (mirrors the real circuit\'s assert) ==');
    {
        const nonce = nextNonce();
        const args = buildSubmitTaskArgs(vendor, nonce);
        const ledger = fakeLedger({ approvedContractors: { [vendorKeyId]: true }, identityStatus: { [vendorKeyId]: false } });
        const r = fastVerify.fastCheckSubmitTask(args, ledger);
        check('outcome is reject', r.outcome === 'reject', JSON.stringify(r));
        check('reason is "Contractor is deactivated"', r.reason === 'Contractor is deactivated', JSON.stringify(r));
    }
    console.log();

    console.log('== fast-verify unit: approved, active, but holds the AUDITOR role -> reject, "Auditors cannot write" (Task 26 write-lockout) ==');
    {
        const nonce = nextNonce();
        const args = buildSubmitTaskArgs(auditor, nonce);
        const ledger = fakeLedger({
            approvedContractors: { [auditorKeyId]: true }, // mistakenly whitelisted, same gap Task 26 closed
            identityStatus: { [auditorKeyId]: true },
            roleRegistry: { [auditorKeyId]: 1 }, // Role.AUDITOR = 1
        });
        const r = fastVerify.fastCheckSubmitTask(args, ledger);
        check('outcome is reject', r.outcome === 'reject', JSON.stringify(r));
        check('reason is "Auditors cannot write"', r.reason === 'Auditors cannot write', JSON.stringify(r));
    }
    console.log();

    console.log('== fast-verify unit: a stale/replayed nonce -> reject, "Replay: nonce must increase" ==');
    {
        const nonce = nextNonce();
        const args = buildSubmitTaskArgs(vendor, nonce);
        const ledger = fakeLedger({
            approvedContractors: { [vendorKeyId]: true },
            identityStatus: { [vendorKeyId]: true },
            nonces: { [vendorKeyId]: nonce }, // already at/above this request's own nonce
        });
        const r = fastVerify.fastCheckSubmitTask(args, ledger);
        check('outcome is reject', r.outcome === 'reject', JSON.stringify(r));
        check('reason is "Replay: nonce must increase"', r.reason === 'Replay: nonce must increase', JSON.stringify(r));
    }
    console.log();

    console.log('== fast-verify unit: a nonce strictly greater than the last-accepted one is accepted ==');
    {
        const priorNonce = nextNonce();
        const newNonce = nextNonce();
        const args = buildSubmitTaskArgs(vendor, newNonce);
        const ledger = fakeLedger({
            approvedContractors: { [vendorKeyId]: true },
            identityStatus: { [vendorKeyId]: true },
            nonces: { [vendorKeyId]: priorNonce },
        });
        const r = fastVerify.fastCheckSubmitTask(args, ledger);
        check('outcome is ok', r.outcome === 'ok', JSON.stringify(r));
    }
    console.log();

    return { passCount: checker.passCount, failCount: checker.failCount, failures: checker.failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    (async () => {
        const r = await runFastVerifySuite();
        console.log(`\n${r.passCount} passed, ${r.failCount} failed (fast-verify.mjs)`);
        process.exit(r.failCount > 0 ? 1 : 0);
    })();
}
