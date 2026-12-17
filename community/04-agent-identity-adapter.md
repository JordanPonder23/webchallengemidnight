# Agent identity adapter: give an AI agent a real on-chain identity, without inventing a parallel "agent auth" system

## The problem

You're building an agentic system on a chain that already has a perfectly
good signature-bound identity model for humans — a keypair, a derived
public identifier, signed payloads, replay-protected nonces, a role an
admin/HR process grants. The tempting shortcut is to bolt on a *second*,
agent-specific authentication mechanism ("agents get an API key" / "agents
get a JWT" / "agents get a special service-account flag") because the
human identity path lives in a server-side signer and feels awkward to
reuse from an autonomous process.

That shortcut is actually the expensive path: now you have two trust
models to audit, and the chain's own circuits only verify the signature
scheme — so a parallel "agent auth" mechanism that never touches that
scheme is, by construction, weaker than it looks. The right question
isn't "how do agents authenticate" — it's "can an agent just be issued the
same kind of keypair a human is, and go through the same onboarding
circuits a human would?" If the answer is yes, you don't need new
contract code, new server code, or a new verification path at all.

## The recipe

**Step 1 — isolate the signing math into one file that needs no Node-vs-browser branch.**
Every existing identity in this fork already signs the same way: derive a
Jubjub keypair from a seed, derive `callerKey = persistentHash(pubKeyX,
pubKeyY)` through the contract's own exported pure circuit (never a
hand-rolled reimplementation of that hash), Schnorr-sign a payload digest
with a fresh random nonce `k`, retry if the Fiat-Shamir challenge happens
to fall out of range. The existing fork already had this logic written
*twice* — once for Node (`api-server/signing.js`, `node:crypto`) and once
for the browser (`vendor-console/public/signing-browser.js`, Web Crypto)
— because `node:crypto` and Web Crypto used to be different APIs.

They aren't anymore. Node 20+ ships the same `crypto.subtle` /
`crypto.getRandomValues` globals a browser does, so the identity
adapter's actual cryptography is **one file, unchanged bytes, in both
environments** (`identity-adapter/lib/core.mjs`):

```js
// identity-adapter/lib/core.mjs
export const RJ = 6554484396890773809930967563523245729705921265872317281365359162392183254199n;

export function randScalar() {
    let x;
    do {
        const buf = new Uint8Array(32);
        crypto.getRandomValues(buf);
        x = bytesToBigIntBE(buf) % RJ;
    } while (x === 0n);
    return x;
}

export async function deriveKeypairFromSeed(seed, rt) {
    const seedBytes = typeof seed === 'string' ? new TextEncoder().encode(seed) : new Uint8Array(seed);
    let sk, counter = 0;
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

// callerKey, exactly as the contract derives it in-circuit — called
// through the contract's own exported pure wrapper so this can never
// independently drift from what the chain actually verifies.
export function keyIdFor(pkX, pkY, pureCircuits) {
    return pureCircuits.deriveKeyIdPure(pkX, pkY);
}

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
```

`rt` (the compiled-runtime handle) and `pureCircuits` (the compiled
contract's own exported pure functions) are **passed in**, never imported
inside this file — module resolution is the one thing that genuinely
differs between Node and a browser, so it's pushed out to two tiny,
environment-specific entry points that resolve those two handles the
exact same way the fork's existing Node/browser signers already do, and
hand them to `core.mjs` as plain arguments:

```js
// identity-adapter/node.mjs — resolves rt/pureCircuits exactly the way
// api-server/signing.js already does (same bare specifier, same
// compiled-contract path), so this module can never silently resolve a
// different build than the server-side path already proven live.
import * as rt from '@midnight-ntwrk/compact-runtime';
import { AgentIdentity, NonceTracker } from './lib/agent-identity.mjs';

const CONTRACT_INDEX = path.join(__dirname, '..', 'contract/src/pipeline2-out/contract/index.js');
const { pureCircuits } = await import(CONTRACT_INDEX);
export const deps = { rt, pureCircuits };

export function generateAgentIdentity(nonceTracker) { return AgentIdentity.generate(deps, nonceTracker); }
export function agentIdentityFromSeed(seed, nonceTracker) { return AgentIdentity.fromSeed(seed, deps, nonceTracker); }
```

The browser entry point (`identity-adapter/browser.mjs`) does the same
thing with **relative imports only**, into a `./vendor/` symlink pointed
at the already-proven browser-safe vendor tree (writeup 1's recipe) — so
it drops into any page with zero import map required.

**Step 2 — give every identity a strictly-increasing nonce it can resume from.**
The contract only requires a signer's nonce to strictly increase relative
to *that signer's own* last on-chain-accepted value. A one-shot script can
get away with `BigInt(Date.now())` and nothing else, but a long-running
agent process (or a second process resuming as the same identity) has no
in-memory counter to pick up from — so a wall-clock nonce lower than the
real on-chain value gets rejected as a replay. `NonceTracker` makes that
avoidable with one escape hatch, `observe()`, that raises the floor from a
value the caller already knows is real (e.g. a fresh on-chain nonce read),
and never lowers it:

```js
// identity-adapter/lib/nonce-tracker.mjs
export class NonceTracker {
    #last = new Map();
    next(keyIdHex) {
        const floor = this.#last.get(keyIdHex) ?? 0n;
        const candidate = BigInt(Date.now());
        const nonce = candidate > floor ? candidate : floor + 1n;
        this.#last.set(keyIdHex, nonce);
        return nonce;
    }
    observe(keyIdHex, nonce) {
        const current = this.#last.get(keyIdHex) ?? 0n;
        if (nonce > current) this.#last.set(keyIdHex, nonce);
    }
}
```

**Step 3 — the agent goes through the SAME onboarding circuits a human does, not a shortcut.**
This is the part that actually proves the thesis rather than just
asserting it. An agent identity this module generates is proposed for a
role by an HR identity and approved by an ADMIN identity, through the
real `proposeOnboard`/`approvePendingOnboard` circuits — the chain cannot
tell the difference between this and a vendor employee being hired:

```js
const agent = await agentIdentityFromSeed(`live-submit-agent-${Date.now()}`);
// HR proposes the agent for Role.CONTRACTOR (real onboarding circuit, real HTTP route)
// ADMIN approves (real onboarding circuit, real HTTP route)
// ... then, with zero human identity involved in this step:
const nonce = agent.nonceTracker.next(agent.callerKeyHex);
const sig = await agent.signSubmitTask(payload, nonce);
// POST sig's fields to /api/tasks exactly like vendor-console/page.js does
```

## What bit us

- **An in-process `http.createServer` deadlocked the parity test's own
  dynamic `import()` of an `http://` URL.** The parity suite proves
  `browser.mjs` really works the way a browser loads it, by fetching it
  over real HTTP inside a Node test (via `node:module`'s `register()`
  module-customization hook, the same technique `tests/golden-vectors.mjs`
  already uses). The first version of the static file server serving that
  fetch ran in the *same* OS process as the importing script, and every
  such import hung indefinitely. Isolated by elimination — not IPv4 vs.
  IPv6 binding, not response headers, not chunked-vs-fixed-length
  encoding, not MIME types, all confirmed byte-identical between a
  working and a hanging server — until only "same process vs. a separate
  process" remained. Every other spawn helper in this repo
  (`tests/lib/spawn-gui.mjs`, `spawn-server.mjs`) already avoids this by
  spawning a **separate process**; the fix was to do the same
  (`test/static-server-entry.mjs` is the actual server, spawned via
  `child_process.spawn`; `test/static-server.mjs` is just the
  spawn/readiness wrapper). If you're writing a similar "fetch my own
  browser-targeted file over real HTTP from inside a Node test" harness,
  spawn a child process for the server from the start — don't rediscover
  this by debugging a hang.
- **A correctly-randomized Schnorr signature has no bit-for-bit equality
  to test across implementations, except with `k` pinned.** Same caveat
  writeup 1 makes: don't assert two honest signing calls with the same
  seed/payload produce identical bytes (they shouldn't — every call draws
  a fresh random nonce). What's actually provable: every *deterministic*
  step (seed→keypair, pubkey→`callerKey`, payload→digest) is bit-exact
  across `signing.js`, `signing-browser.js`, and this module's
  `node.mjs`/`browser.mjs`; the full signature matches only once the one
  source of randomness is pinned to the same value on every side.
- **"Resuming as an already-onboarded identity" is a real failure mode a
  stateless demo script never hits — don't skip `NonceTracker.observe()`
  because your test happens to always `generate()` a fresh identity.**
  Every caller in this repo that predates this module gets away with a
  bare wall-clock nonce specifically because it never needs to pick up
  where a prior process left off for the *same* identity. The first
  long-running agent process that restarts, or the first time two
  processes act as the same identity, will not have that luxury.

## Exact versions

| Component | Version | Notes |
|---|---|---|
| `compactc` (produced the committed build this module calls into) | `0.31.0` | same pin as every other writeup in this directory |
| Node.js | `v24.21.0` on this fork, needs only `crypto.subtle`/`crypto.getRandomValues` (Node 20+) | confirmed via `typeof globalThis.crypto` before relying on it, not assumed |
| `@midnight-ntwrk/compact-runtime` (Node entry point's resolution) | `0.15.0` (repo-root hoisted copy) | same intentional version-skew note as writeup 1 — the compiled contract's own internal import separately resolves `0.16.0`; only EC-math functions common to both versions are ever called through the top-level `rt` binding this module receives |

## How to verify this yourself

From a clone of this fork, with the local Midnight stack up (node
`:9944`, indexer `:8088` at `/api/v4/graphql`, proof-server `:6300`):

```sh
cd pipeline-audit-contract/identity-adapter
node test/parity.mjs       # no chain needed — cross-environment signing-math parity
node test/live-submit.mjs  # real chain — cold-starts a fresh contract, real onboarding, real submitTask
```

Re-run on this fork tonight (2026-12-17), against this fork's own code,
with the stack healthy (`podman ps`: node/indexer/proof-server all up):

```
$ node test/parity.mjs
41 passed, 0 failed (identity-adapter parity.mjs)

$ node test/live-submit.mjs
[4/6] AGENT identity generated entirely by identity-adapter/node.mjs ...
      agent callerKey: b8eb14b0108169b27ebf761c38356cc896cee06d1ba2c36a085231ff2aa89488
[5/6] HR proposes the agent for Role.CONTRACTOR; ADMIN approves ...
      ADMIN approved -- agent is now an approvedContractor on-chain
[6/6] AGENT signs and submits a real submitTask call ...
      submitTask settled: {"public":{...},"private":{...,"result":true,...}}
      settlementTxRef: 0013d103c86d3d6006ebc3e37b4899917d61d983b37daa45498fe86642143ee631

-- Independent confirmation via the indexer (raw GraphQL fetch, NOT through the spawned server process) --
   transaction hash: d3bfe5fbe9233cf68cf864805c5cfdceac990f733127a95376c1148abee5f780
   block height:     7850
   block hash:       04d4e3784c6f33fac3aeb0215349836e266af9df0416af49100e1e7d25e02c7a

PASS: agent identity adapter output -> real submitTask -> confirmed landed in a real block via the indexer.
```

The block-inclusion check is queried directly against the indexer's own
GraphQL endpoint — a path independent of the server process that spawned
the demo — which is the actual claim this recipe exists to support: an
identity an agent generated itself, with no human in the loop for the
final step, produced a signature the real chain accepted and included in
a real, numbered block.

## What this pattern deliberately does not cover

Only the one circuit this fork's agent identity actually calls
(`submitTask`) has a dedicated signer here. Every other signed circuit
(onboarding, role changes, disclosure) is signed through the *existing*
human-identity signer — an agent identity calling those circuits uses the
same code a human identity already does, not a second copy. If you're
lifting this pattern, resist the urge to write a per-circuit signer for
every circuit up front; write one for the circuit your agent actually
calls, and reuse the human path for everything else. A single, dependency-
free, call-any-circuit dispatcher is explicitly not what this module is —
see `identity-adapter/README.md`'s own "what this module deliberately
does NOT do" section.
