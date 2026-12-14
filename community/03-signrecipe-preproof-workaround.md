# `signRecipe` pre-proof workaround: a wallet-sdk bug we inherited, verified, and found fixed upstream

## Why this writeup exists

This fork's codebase carries a documented workaround for a wallet-sdk
bug, ported from an earlier Preprod migration (`agent.md`, in
`pipeline-audit-contract/`). The hackathon task brief that produced this
`community/` directory specifically asked for this pattern "if still
relevant in this fork's deps" — so, instead of just reporting the
workaround as received, we **re-tested the original bug against this
fork's actual pinned dependency versions**, right now, by bypassing the
workaround and running real deploy/call transactions through the chain.

**Result: the bug the workaround exists for does not reproduce on this
fork's pinned SDK versions.** The workaround is currently dead code —
harmless, but not doing anything. This writeup documents the original
bug (because the *pattern* — "don't call a broken SDK method, replicate
its job yourself with the one-line fix it needs" — is still a useful
recipe to know), how we verified it's no longer needed here, and why we
did not go ahead and delete it as part of this documentation task.

## The originally-documented bug

On `@midnight-ntwrk/wallet-sdk-unshielded-wallet@1.0.0` (the version an
earlier Preprod migration hit this against — see `agent.md`'s "Bug
Workaround" section), calling the wallet's own `signRecipe()` after
proving a transaction threw:

```
Error: Failed to clone intent
```

**Documented root cause:** `TransactionOps.addSignature()` hardcoded the
`'pre-proof'` type marker when cloning an intent via
`ledger.Intent.deserialize('signature', 'pre-proof', 'pre-binding', ...)`.
That's correct for an unproven transaction, but a transaction's *base*
intent, post-`proveTx()`, carries `Proof` data, not `PreProof` — so
deserializing it with the wrong marker made the WASM deserializer reject
it outright.

**Documented workaround** (still present in this fork, unmodified, in
`pipeline-audit-contract/counter-cli/src/api.ts` and ported into
`pipeline-audit-contract/api-server/midnight-client.js`'s `balanceTx()`):
bypass `signRecipe()` entirely, clone+sign each intent yourself with the
*correct* marker passed explicitly — `'proof'` for the base transaction,
`'pre-proof'` for the balancing transaction:

```js
function signTransactionIntents(tx, signFn, proofMarker) {
    if (!tx.intents || tx.intents.size === 0) return;
    for (const segment of tx.intents.keys()) {
        const intent = tx.intents.get(segment);
        if (!intent) continue;
        const cloned = ledger.Intent.deserialize(
            'signature', proofMarker, 'pre-binding', intent.serialize(),
        );
        const sigData = cloned.signatureData(segment);
        const signature = signFn(sigData);
        if (cloned.fallibleUnshieldedOffer) {
            const sigs = cloned.fallibleUnshieldedOffer.inputs.map(
                (_, i) => cloned.fallibleUnshieldedOffer.signatures.at(i) ?? signature);
            cloned.fallibleUnshieldedOffer = cloned.fallibleUnshieldedOffer.addSignatures(sigs);
        }
        if (cloned.guaranteedUnshieldedOffer) {
            const sigs = cloned.guaranteedUnshieldedOffer.inputs.map(
                (_, i) => cloned.guaranteedUnshieldedOffer.signatures.at(i) ?? signature);
            cloned.guaranteedUnshieldedOffer = cloned.guaranteedUnshieldedOffer.addSignatures(sigs);
        }
        tx.intents.set(segment, cloned);
    }
}
// balanceTx(): signTransactionIntents(recipe.baseTransaction, signFn, 'proof');
//              signTransactionIntents(recipe.balancingTransaction, signFn, 'pre-proof');
```

## What we actually checked, and how

Source-level: `grep -rn "Intent.deserialize" api-server/node_modules/@midnight-ntwrk/wallet-sdk-facade/dist/index.js`
returns **nothing** — the version of the facade this fork's API server
actually resolves at runtime no longer routes signing through
`Intent.deserialize` at all. Reading
`api-server/node_modules/@midnight-ntwrk/wallet-sdk-unshielded-wallet/dist/v1/TransactionOps.js`
confirms why: `addSignature()` now mutates `intent.fallibleUnshieldedOffer`/
`intent.guaranteedUnshieldedOffer` **in place**, by calling
`offer.addSignatures(signatures)` directly on the existing intent object
— there is no clone-via-deserialize step left to carry a wrong marker.
The bug's specific mechanism appears to have been redesigned out of the
SDK by this version (the method still carries a
`// @TODO - https://shielded.atlassian.net/browse/PM-21260` comment, so
upstream considers something about it still unfinished — but it is not
the marker-mismatch bug this workaround targets).

Source reading alone isn't proof something works on Midnight's
fast-moving SDK — so we executed the actual bypass. We temporarily
edited `api-server/midnight-client.js`'s `balanceTx()` to call the SDK's
own native `signRecipe()` directly instead of the custom
`signTransactionIntents()` workaround:

```js
// DIAGNOSTIC ONLY — reverted immediately after, not the shipped code:
const signFn = (payload) => this.keystore.signData(payload);
const signedRecipe = await this.wallet.signRecipe(recipe, signFn);
return await this.wallet.finalizeRecipe(signedRecipe);
```

...then ran this fork's own `tests/task2-e2e.mjs` against the real local
stack (node `:9944`, indexer `:8088`, proof-server `:6300`, all healthy)
on 2026-12-10. That test exercises five separately-proven,
separately-balanced-and-signed transactions in sequence — exactly the
kind of real "base transaction already proven, now needs signing" case
the original bug is specific to:

```
  PASS  deploy succeeded
  PASS  bootstrap admin succeeded
  PASS  onboard auditor succeeded
  PASS  add contractor succeeded
  PASS  submit task succeeded
  ...
11 passed, 0 failed (task2-e2e.mjs)
```

Zero "Failed to clone intent" errors, across all five circuit calls,
with the workaround fully bypassed. We then reverted the diagnostic edit
(`git checkout -- api-server/midnight-client.js`) and deleted the
scratch test file — the shipped code still carries the original
workaround, unchanged.

## Why we didn't just delete the dead workaround

This was a documentation task, not a refactor task, and
`balanceTx()`/`signTransactionIntents()` sits directly on this fork's
load-bearing on-chain write path (every deploy, every circuit call).
Swapping it for the native `signRecipe()` is a one-line change with a
real, verified-working test behind it — but it's still a change to
production signing code made in the course of writing a README, which
is exactly the kind of scope creep this fork's own operating rules warn
against (see `BACKLOG.md`'s parked-ideas list: "it is done, verified,
and load-bearing; this fork wraps it, it does not reopen it" — written
about the signature scheme specifically, but the same caution applies
here). We verified the finding rigorously and reverted the experiment
instead of leaving it live.

**If you're building something new and don't have an inherited
workaround to begin with:** on this SDK generation
(`wallet-sdk-unshielded-wallet@3.1.0` / `wallet-sdk-facade@4.0.1`), the
native `wallet.signRecipe(recipe, signFn)` → `wallet.finalizeRecipe(...)`
path worked for us with zero signing errors across deploy and every
circuit call we tried. You likely do not need this workaround at all —
but verify against *your own* pinned versions before trusting that,
the same way we just did, because this SDK has already changed its
signing internals at least once underneath this exact workaround.

**If you're carrying this exact workaround forward from an older
project:** it's harmless to keep (it still produces a correctly signed
transaction, it just does more work than necessary), but worth retiring
deliberately rather than copy-pasting indefinitely — each version drifts
further from being "a one-line fix for a known bug" to being
unmaintained dead code nobody re-checks.

## Exact versions

What the *original* bug report (`agent.md`) was written against, vs.
what this fork actually resolves at runtime for the code path that
carries the workaround (`api-server/`, which has its own local
`node_modules` override independent of the repo-root pins — see
writeup 1's version-skew note for why that matters generally):

| Package | Originally reported against | Actually resolved by `api-server/` today |
|---|---|---|
| `@midnight-ntwrk/wallet-sdk-unshielded-wallet` | `1.0.0` | `3.1.0` |
| `@midnight-ntwrk/wallet-sdk-facade` | not stated | `4.0.1` |
| `@midnight-ntwrk/wallet-sdk-dust-wallet` | not stated | `4.1.0` |
| `@midnight-ntwrk/wallet-sdk-shielded` | not stated | `3.0.1` |
| `@midnight-ntwrk/wallet-sdk` (umbrella package) | not stated | `1.1.0` |
| `@midnight-ntwrk/ledger-v8` (provides `Intent.deserialize`) | not stated | `8.1.3` |

Note the repo-root `package.json` pins
(`wallet-sdk-unshielded-wallet: ^2.0.0`, `wallet-sdk-facade: ^3.0.0`) are
**not** what actually loads for `api-server/midnight-client.js` — that
package has its own `node_modules` with newer local overrides
(`^3.1.0`/`^4.0.1` respectively, per `api-server/package.json`). Always
check the resolving package's *own* `package.json` and, if in doubt,
`node -e "console.log(require('./<pkg>/node_modules/@midnight-ntwrk/<name>/package.json').version)"`
from the exact directory the code runs in — don't trust the repo-root
pin for a monorepo with per-package overrides.

## How to verify this yourself

```sh
cd pipeline-audit-contract
node -e "console.log(require('./api-server/node_modules/@midnight-ntwrk/wallet-sdk-unshielded-wallet/package.json').version)"
grep -n "Intent.deserialize" api-server/node_modules/@midnight-ntwrk/wallet-sdk-facade/dist/index.js   # expect: no matches, on a version where this bug is fixed
```

To reproduce our live bypass test: temporarily replace the
`signTransactionIntents(...)` calls in `api-server/midnight-client.js`'s
`balanceTx()` with `await this.wallet.signRecipe(recipe, signFn)` →
`this.wallet.finalizeRecipe(signedRecipe)`, run `node tests/task2-e2e.mjs`
against a healthy local stack, then `git checkout -- api-server/midnight-client.js`
to revert. If it still throws "Failed to clone intent" on *your* SDK
version, the workaround in this writeup is exactly what you need; if it
passes clean like it did here, you likely don't.
