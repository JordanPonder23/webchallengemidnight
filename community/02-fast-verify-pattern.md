# Fast-verify pattern: optimistic UI without lying to the user

## The problem

A real Midnight transaction — generate a ZK proof, submit it, wait for
block finality — takes **~20–30 seconds** on local devnet (mostly proof
generation + waiting for finality, almost none of it is the actual
business logic). A UI that blocks on that is unusable: every submit is a
20–30s spinner with no feedback on whether the submission even *could*
succeed.

You want to show the user something meaningful in milliseconds — "yes,
your signature and role check out, this is pending" vs. "no, that's
going to fail" — without ever letting that fast answer *replace* the
real on-chain check, and without the fast path quietly becoming the
actual security boundary by accident.

## The pattern

Re-run the exact same cryptographic and role-gate checks the circuit
runs on-chain, but **off-circuit**: no proof generation, no chain round
trip, just the same math against a freshly-read ledger snapshot.

1. **Export the ledger fields the fast path needs to read.** `export`
   in Compact has zero bearing on on-chain privacy (every full node
   already sees every ledger field regardless) — it only controls
   whether the generated TypeScript decoder exposes an accessor. Add
   `export` to the Map/Cell declarations your fast check needs
   (`approvedContractors`, `identityStatus`, `roleRegistry`, `nonces` in
   this repo), recompile, and diff the resulting `.zkir`/`.prover`/
   `.verifier` files against the pre-change build — they should be
   **byte-identical**, proving the only thing that changed is which
   read-only TS accessors got generated, not any circuit logic:

   ```sh
   compactc src/pipeline2.compact src/pipeline2-out   # full build, not --skip-zk
   md5sum old/zkir/*.zkir new/zkir/*.zkir              # must match, per-file
   ```

2. **Mirror the circuit's gate sequence, in the same order, against a
   fresh read.** Not the cached/TTL'd view your app might otherwise use
   — a fresh `getLedgerState()` call, to minimize (not eliminate) the
   chance the fast path approves something a concurrent write just
   invalidated:

   ```js
   export function fastCheckSubmitTask(args, ledgerState) {
       const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, taskId, segmentId,
              timestamp, status, reportHash, measurementsHash, rand] = args;
       const payloadDigest = pureCircuits.submitTaskDigestPure(
           taskId, segmentId, timestamp, status, reportHash, measurementsHash, rand);
       const signed = verifySignedCallerFast({ pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, payloadDigest }, ledgerState);
       if (signed.outcome !== 'ok') return signed;           // bad signature or replayed nonce

       const { keyId, keyIdHex } = signed;
       if (!ledgerState.approvedContractors.member(keyId))
           return { outcome: 'clean-false', reason: 'not approved' };   // mirrors a clean on-chain `false`
       if (!(ledgerState.identityStatus.member(keyId) && ledgerState.identityStatus.lookup(keyId)))
           return { outcome: 'reject', reason: 'Contractor is deactivated' };  // mirrors an on-chain assert
       if (ledgerState.roleRegistry.member(keyId) && ledgerState.roleRegistry.lookup(keyId) === ROLE_AUDITOR)
           return { outcome: 'reject', reason: 'Auditors cannot write' };
       return { outcome: 'ok', keyIdHex };
   }
   ```

   Use a **discriminated result**, not a boolean — `ok` /
   `clean-false` / `reject` map to three genuinely different on-chain
   outcomes (pass, a clean logical `false`, an assert/throw), and
   collapsing them to true/false throws away information your UI needs.

3. **Reuse the circuit's own exported pure helpers for every digest and
   derived ID** (`submitTaskDigestPure`, `deriveKeyIdPure`,
   `computeChallengePure`, …) instead of recomputing them with a second
   hash implementation — see writeup 1 and the honest caveat below for
   why this matters.

4. **The fast check only ever gates whether an optimistic cache entry
   gets written — it must never replace the real call.** The real
   on-chain submission fires for *every* request regardless of what the
   fast check said. A false rejection here costs exactly one thing: no
   optimistic preview for that request. It can never cause a write that
   would fail on-chain to appear to have succeeded, because the fast
   path never produces a response by itself.

## The honest caveat

**This pattern duplicates security-critical math into a second
implementation**, kept in sync with the real circuit only by shared test
vectors and an elliptic-curve constant that is hand-copied, not derived.
Say this plainly, because it's a real, standing risk, not a hypothetical
one:

- The Schnorr-over-Jubjub verification math
  (`isOnCurveJubjub`/`isCorrectSubgroupJubjub`/`verifySchnorrEqFast`) is
  a from-scratch JS port of the circuit's own hand-built check — Compact
  0.31.0 ships no signature-verification stdlib primitive, so the
  contract itself had to hand-roll this, and the fast path hand-rolls it
  *again*. Two independent implementations of the same security-critical
  math is exactly the kind of thing that drifts silently.
- One curve constant (`JUBJUB_D`, the twisted-Edwards `d` parameter) is
  **copied as a literal**, not derived. We mitigated the single biggest
  version of "the constant silently went stale" by adding a tiny
  `export circuit jubjubDPure()` wrapper to the contract (confirmed
  zero-circuit-impact by the same byte-identical-zkir check from step 1)
  so the fast-verify module asserts the two literals are equal, by
  execution, **every time the module loads**:

  ```js
  function assertCurveConstantsMatchContract() {
      const real = pureCircuits.jubjubDPure();
      if (real !== JUBJUB_D) {
          throw new Error(`fast-verify.js: JUBJUB_D (${JUBJUB_D}) no longer matches ` +
              `the contract's own jubjubDPure() (${real}) — this module's off-chain ` +
              `signature check would silently diverge from the real on-chain one.`);
      }
  }
  assertCurveConstantsMatchContract();   // called at module load, not just in a test
  ```

  This catches *that one constant* drifting. It does **not** catch the
  rest of the hand-rolled curve-arithmetic logic drifting — that's only
  caught by the parity tests below, and only for the inputs those tests
  actually cover.
- If you adopt this pattern: treat every new circuit-side assert as a
  change that **also** needs a fast-path mirror and a parity test, not a
  one-time port. The two will drift the moment someone edits one side
  and forgets the other — there is no compiler check tying them
  together, only test discipline.

## Exact versions

Same contract build as writeup 1: `compactc 0.31.0`, language version
`0.23.0`, `@midnight-ntwrk/compact-runtime` `0.16.0` (the fast-verify
module runs server-side in Node, so it uses the root/contract-local
Node install of `compact-runtime`, not the browser vendor copy).

## How to verify this yourself

```sh
cd pipeline-audit-contract
node tests/fast-verify.mjs
```

Re-run on this fork on 2026-12-10:

```
== fast-verify unit: a genuinely approved, active, non-AUDITOR signer -> outcome "ok" ==
  PASS  outcome is ok
  PASS  the derived keyIdHex matches the real deriveKeyIdPure-based keyIdFor

== fast-verify unit: a forged signature (tampered sigS) -> rejected, never throws uncaught ==
  PASS  does not throw on a forged signature -- returns a clean reject instead
  PASS  outcome is reject with an Invalid signature reason

== fast-verify unit: a forged (pubKey) with an unrelated real signature -> rejected (EmbeddedFr/torsion-trap class) ==
  PASS  does not throw on a forged pubkey -- returns a clean reject instead
  PASS  outcome is reject with an Invalid signature reason

== fast-verify unit: a never-approved caller -> clean-false, NOT an error ==
  PASS  outcome is clean-false

== fast-verify unit: approved but deactivated -> reject, "Contractor is deactivated" ==
  PASS  outcome is reject
  PASS  reason is "Contractor is deactivated"

== fast-verify unit: approved, active, but holds the AUDITOR role -> reject, "Auditors cannot write" ==
  PASS  outcome is reject
  PASS  reason is "Auditors cannot write"

== fast-verify unit: a stale/replayed nonce -> reject, "Replay: nonce must increase" ==
  PASS  outcome is reject
  PASS  reason is "Replay: nonce must increase"

== fast-verify unit: a nonce strictly greater than the last-accepted one is accepted ==
  PASS  outcome is ok

14 passed, 0 failed (fast-verify.mjs)
```

These are unit-level parity tests (forged signatures, forged pubkeys,
role/nonce edge cases) against the real `pureCircuits` export from the
compiled contract — not a benchmark, and not proof that every possible
input is covered. If you adopt this pattern, budget real time for
writing the equivalent tests for *your* contract's gates, not just
copying these.
