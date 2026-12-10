# Browser-signing recipe: compiled Compact contract + runtime, no bundler, no server-held keys

## The problem

You want a plain HTML page — no webpack, no Vite, no build step a
reviewer has to trust — where a user's browser tab:

1. loads the exact WASM binary and JS glue `compactc` produces for your
   contract,
2. loads `@midnight-ntwrk/compact-runtime`'s elliptic-curve primitives
   (`ecMul`, `ecMulGenerator`, `ecAdd`, `constructJubjubPoint`, …),
3. derives a keypair from a seed and signs a payload with them,

and the private key/seed **never leaves that tab**. Nothing — not even
the payload's digest — should be computed server-side, because then the
server is a second place that could leak the key, which defeats the
entire point of "the chain is the trust boundary."

The obvious approach ("import the npm packages directly in the browser")
doesn't work: `@midnight-ntwrk/onchain-runtime-v3` only ships a Node
loader (`midnight_onchain_runtime_wasm_fs.js`, uses `fs.readFileSync`)
and a loader that does `import * as wasm from "./...wasm"` — syntax no
browser's native ES module loader implements; it only works behind a
bundler with WASM/ESM integration (webpack 5 `asyncWebAssembly`,
`vite-plugin-wasm`, etc). There is no bundler in this project on purpose.

## The recipe

**Step 1 — vendor the exact built artifacts, don't npm-install in the
browser.** Copy the compiled contract's `index.js` (from
`contract/src/pipeline2-out/contract/index.js`) and the runtime's `dist/`
output into a `public/vendor/` tree the static server serves as-is:

```
vendor-console/public/vendor/
├── compact-runtime/        # @midnight-ntwrk/compact-runtime dist, copied verbatim
├── onchain-runtime-v3/     # WASM binary + generated glue, plus ONE hand-written file (step 2)
├── contract/index.js       # the compiled contract's own output, unmodified
└── object-inspect/         # transitive dep the runtime glue imports
```

**Step 2 — write one small browser-native WASM loader.** This is the
only hand-written file in the vendor tree; everything else is an
unmodified copy. (`vendor-console/public/vendor/onchain-runtime-v3/browser-loader.js`,
17 lines of actual logic):

```js
// browser-loader.js — NOT part of the upstream package.
export * from './midnight_onchain_runtime_wasm_bg.js';
import * as exports from './midnight_onchain_runtime_wasm_bg.js';
import { __wbg_set_wasm } from './midnight_onchain_runtime_wasm_bg.js';

const wasmUrl = new URL('./midnight_onchain_runtime_wasm_bg.wasm', import.meta.url);
const response = await fetch(wasmUrl);
const bytes = await response.arrayBuffer();

const imports = {};
imports['./midnight_onchain_runtime_wasm_bg.js'] = exports;

const { instance } = await WebAssembly.instantiate(bytes, imports);
__wbg_set_wasm(instance.exports);
instance.exports.__wbindgen_start();
```

This mirrors exactly what the Node loader does with `readFileSync`,
substituting `fetch` + the standard `WebAssembly.instantiate` API, which
every evergreen browser supports natively. The generated glue
(`midnight_onchain_runtime_wasm_bg.js`) needs zero modification — inspect
it once and confirm it only touches `TextEncoder`/`TextDecoder`/
`globalThis.crypto.getRandomValues`, nothing Node-specific.

**Step 3 — point an import map at the vendor tree**, so your page code
can use the same bare specifiers the npm packages use:

```html
<script type="importmap">
{
  "imports": {
    "@midnight-ntwrk/onchain-runtime-v3": "/vendor/onchain-runtime-v3/browser-loader.js",
    "@midnight-ntwrk/compact-runtime": "/vendor/compact-runtime/index.js",
    "object-inspect": "/vendor/object-inspect/index.js"
  }
}
</script>
<script type="module" src="/site.js"></script>
```

**Step 4 — sign in the tab, using the real compiled circuits for every
hash/digest.** Don't hand-roll the hash function from a spec — import
`pureCircuits` from the *same compiled contract file* your server uses,
just loaded through the browser path above. The only code that's
genuinely different between browser and Node is where randomness/hashing
comes from (`crypto.getRandomValues` vs. `crypto.randomBytes`,
`crypto.subtle.digest` (async) vs. `crypto.createHash` (sync)) — the
actual curve math and contract digests are the literal same bytecode:

```js
// signing-browser.js (abridged — see file for the full signing surface)
import { pureCircuits } from './vendor/contract/index.js';
import * as rt from '@midnight-ntwrk/compact-runtime';

export async function deriveKeypairFromSeed(seed) {
    const seedBytes = typeof seed === 'string' ? new TextEncoder().encode(seed) : new Uint8Array(seed);
    let sk, counter = 0;
    do {
        const input = new Uint8Array(seedBytes.length + 1);
        input.set(seedBytes, 0);
        input[seedBytes.length] = counter;
        const h = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
        sk = bytesToBigIntBE(h) % RJ;
        counter++;
    } while (sk === 0n);
    const PK = rt.ecMulGenerator(sk);
    return { sk, pkX: rt.jubjubPointX(PK), pkY: rt.jubjubPointY(PK) };
}

function signWithDigest(identity, nonce, payloadDigest) {
    for (let attempt = 0; attempt < 1000; attempt++) {
        const k = randScalar();                      // crypto.getRandomValues, not Math.random()
        const R = rt.ecMulGenerator(k);
        const sigRx = rt.jubjubPointX(R), sigRy = rt.jubjubPointY(R);
        const c = pureCircuits.computeChallengePure(sigRx, sigRy, identity.pkX, identity.pkY, nonce, payloadDigest);
        if (c < RJ) {
            const sigS = (k + c * identity.sk) % RJ;
            return { pubKeyX: identity.pkX, pubKeyY: identity.pkY, sigRx, sigRy, sigS, nonce };
        }
    }
    throw new Error('signWithDigest: failed to find an in-range challenge after 1000 attempts');
}
```

The private key (`identity.sk`) and seed live only in this module's
closures, in that tab, for that page load. The server that eventually
receives a signed submission sees only `{pubKeyX, pubKeyY, sigRx, sigRy,
sigS, nonce}` — the output, never the input.

## What bit us

- **No native browser WASM entry point.** As above — the upstream
  package assumes a bundler. Hand-writing the 17-line loader was
  cheaper and more auditable than pulling in a bundler just for this.
- **The vendor copy can silently drift from `node_modules` — there is no
  automated sync script.** We vendor by hand-copying from
  `contract/node_modules/@midnight-ntwrk/compact-runtime/dist`, not
  `node_modules/@midnight-ntwrk/compact-runtime/dist` at the repo root —
  and those two are **different versions** (`0.16.0` vs. `0.15.0`, see
  below). If you add a vendor-sync step, make it assert the vendored
  `versionString` matches the version that produced your compiled
  contract's `runtime-version` field, not just "the newest thing in
  `node_modules`."
- **Version skew between the repo-root `compact-runtime` pin (`0.15.0`)
  and the contract package's own pin (`^0.16.0`, resolves to `0.16.0`)
  is real and already caused a production-bundling bug in this repo**
  (`contract/node_modules` vs. hoisted root `node_modules` disagreeing on
  which `compact-runtime` loads first — see this repo's
  `DEPLOYMENT-PLAN.md` §6.2 for the full incident). The browser vendor
  tree must be copied from whichever `compact-runtime` actually matches
  your *compiled contract's* `runtime-version`
  (`contract/src/pipeline2-out/compiler/contract-info.json`), not
  whichever copy happens to be hoisted highest in `node_modules`.
- **Testing this without a browser is harder than it looks.** Node has
  no native concept of an HTML `<script type="importmap">`. We built a
  `node:module` customization hook
  (`tests/task2-import-map-loader.mjs`) that intercepts bare-specifier
  resolution for modules fetched over `http://` and redirects them
  through the same map the page's `<script type="importmap">` declares
  — so the test runs the literal browser files, fetched over real HTTP,
  with Node's loader standing in for the browser's. We originally
  reached for `--experimental-network-imports`; **it was removed outright
  in recent Node versions**, which is why the loader hook does its own
  relative-URL resolution for `http(s)` parents instead of relying on
  that flag.
- **Schnorr signatures are randomized — don't test for bit-identical
  signatures across two implementations as your proof of correctness.**
  Two honest calls with the same seed/payload produce *different*
  signatures by design (fresh random nonce `k` each time). What's
  actually provable and meaningful: every *deterministic* step
  (seed→keypair, pubkey→keyId, payload→digest, (R, pubkey, nonce,
  digest)→challenge) is bit-exact across the two paths, and — with the
  one source of randomness pinned to a fixed value on both sides — the
  full signature *is* bit-identical. That's the real test
  (`tests/golden-vectors.mjs`'s "GV-E"), not naive signature-equality.

## Exact versions

| Package | Version | Where pinned |
|---|---|---|
| `compactc` (produced the committed build) | `0.31.0` | `contract/src/pipeline2-out/compiler/contract-info.json` |
| Compact language version | `0.23.0` | same file |
| `@midnight-ntwrk/compact-runtime` (vendored into the browser) | `0.16.0` | copied from `contract/node_modules`, matches `contract-info.json`'s `runtime-version` |
| `@midnight-ntwrk/compact-runtime` (repo-root `package.json`) | `0.15.0` | **intentionally NOT what's vendored** — see "what bit us" above |
| `@midnight-ntwrk/onchain-runtime-v3` | `3.1.2` | `node_modules/@midnight-ntwrk/onchain-runtime-v3/package.json` |

## How to verify this yourself

From a clone of this repo, with the local Midnight stack up (node
`:9944`, indexer `:8088` at `/api/v4/graphql`, proof-server `:6300`):

```sh
cd pipeline-audit-contract
npm install --legacy-peer-deps
node tests/golden-vectors.mjs   # browser-vs-Node signing math, bit-for-bit
node tests/task2-e2e.mjs        # full deploy/onboard/submit flow signed via
                                 # the literal browser code path, then asserts
                                 # the server's own stdout/stderr contains no
                                 # seed/private-scalar material
```

Re-run on this fork on 2026-12-10, against this fork's own code, with the
stack healthy:

```
$ node tests/golden-vectors.mjs
69 passed, 0 failed (golden-vectors.mjs)

$ node tests/task2-e2e.mjs
  PASS  deploy succeeded
  PASS  bootstrap admin succeeded
  PASS  onboard auditor succeeded
  PASS  add contractor succeeded
  PASS  submit task succeeded
  PASS  browser-derived pubkey matches Node-derived pubkey for the same seed
  PASS  browser-signed auditor comparator read (Task 29e) succeeded end-to-end
  PASS  content store holds this task's real content
  PASS  independently recomputed commitment ... matches the real on-chain commitment
  PASS  the comparator route's own recomputedCommitment/verified agree with this independent recompute
  PASS  GUI server stdout/stderr contains no seed/private-scalar material
11 passed, 0 failed (task2-e2e.mjs)
```

That last line is the actual claim this whole recipe exists to support:
grep a running server's logs for key material, from a real end-to-end
deploy+sign+submit+verify flow, and find none.
