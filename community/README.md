# Community writeups — reusable Midnight/Compact patterns

Three self-contained writeups distilled out of this hackathon fork
(`pipeline-audit-contract/`, a Midnight-based pipeline-maintenance audit
trail). Each one stands alone: a stranger with no context on this repo
should be able to read one file and lift the pattern into their own
Midnight project without asking us anything.

These are also the link targets for Devpost's "additional tools /
resources" field:

1. [**Browser-signing recipe**](01-browser-signing-recipe.md) — load a
   compiled Compact contract + the Midnight runtime WASM in a plain
   browser tab with *no bundler*, so a user's private key can sign
   transactions client-side and never touch a server.
2. [**Fast-verify pattern**](02-fast-verify-pattern.md) — an off-circuit
   pre-check that gives instant optimistic UI feedback before the real
   ~20–30s on-chain settlement resolves, plus the honest risk it carries
   (a second implementation of security-critical math).
3. [**`signRecipe` pre-proof workaround**](03-signrecipe-preproof-workaround.md)
   — a documented wallet-sdk bug this fork inherited a fix for, and the
   live experiment that found the bug itself no longer reproduces on
   this fork's actual pinned SDK versions — the honest result of
   actually re-testing an inherited workaround instead of trusting the
   comment above it.

## Versions this was all proven against

Pin these exactly if you're copying code — Midnight's SDK breaks across
minor versions without much warning (see each writeup's own version
table for the specific package used by that pattern):

| Component | Version |
|---|---|
| `compactc` (compiler that produced the committed contract build) | `0.31.0` |
| Compact language version (`pragma`) | `>= 0.23.0` |
| `@midnight-ntwrk/compact-runtime` (contract's own pin, `contract/package.json`) | `^0.16.0` |
| `@midnight-ntwrk/compact-runtime` (repo-root pin, `package.json`) | `0.15.0` — **deliberately different, see writeup 1's version-skew note** |
| `@midnight-ntwrk/onchain-runtime-v3` (WASM runtime) | `3.1.2` |
| `@midnight-ntwrk/ledger-v8` | `8.1.3` |
| `@midnight-ntwrk/midnight-js` family | `^4.0.4` |
| `@midnight-ntwrk/wallet-sdk-*` (repo-root `package.json` pins) | `^3.0.0` (facade/hd/dust-wallet/address-format), `^2.0.0` (shielded/unshielded-wallet) |
| `@midnight-ntwrk/wallet-sdk-*` (actually resolved by `api-server/`, which has its own newer local overrides — **this is what writeup 3's live test ran against, not the row above**) | `wallet-sdk-unshielded-wallet@3.1.0`, `wallet-sdk-facade@4.0.1`, `wallet-sdk-dust-wallet@4.1.0`, `wallet-sdk-shielded@3.0.1`, `wallet-sdk@1.1.0` |
| Node.js | tested on the version with `node:module` customization hooks and no `--experimental-network-imports` flag (removed outright in recent Node — see writeup 1) |

This machine actually has **two separate Compact installs**, which is
easy to mix up — check which one you're actually invoking:

- `compactc` (the direct compiler binary on `PATH`, a fixed install, NOT
  managed by the dev-tool below) → `compactc --version` reports
  `0.31.0`, an exact match for the committed build's
  `compiler-version` in `contract-info.json`. This is the one that
  actually produced every artifact this writeup cites.
- `compact` (the Compact Dev Tool CLI, a separate multi-version
  manager) → `compact --version` reports `0.5.3` for the tool itself,
  and its *currently-active managed compiler* is `0.36.1` (`compact
  list` marks it with `→`), with `0.37.0` available as a further
  update (`compact check`). This is a completely different compiler
  install from the `compactc` binary above, not a newer copy of it.

We did **not** recompile against either newer version for this
writeup; recompiling is a separate, riskier change (new
`.zkir`/prover/verifier keys) that's out of scope for a documentation
task. If you re-derive any of this from a fresh `compactc`/`compact
compile`, expect to regenerate keys and re-run the parity tests below
before trusting the result — and run `compactc --version` (not `compact
--version`) to know which compiler you actually just used.

## How each writeup was verified, today, against this fork

Not just "read the code and assert it works" — every claim below was
re-run against this fork's own committed code on 2026-12-10, with the
local Midnight stack (node `:9944`, indexer `:8088` `/api/v4/graphql`,
proof-server `:6300`) up and healthy:

- `node tests/golden-vectors.mjs` → **69 passed, 0 failed** (browser vs.
  server signing math, see writeup 1).
- `node tests/fast-verify.mjs` → **14 passed, 0 failed** (off-circuit
  pre-check vs. the real circuit's own gates, see writeup 2).
- `node tests/task2-e2e.mjs` → full GUI-driven deploy/onboard/submit flow
  signed entirely through the browser-targeted code path, then the
  spawned server's stdout/stderr inspected for key material. Result
  logged in writeup 1's own verification section (this one takes a real
  on-chain proof + settlement, so it runs longer than the other two).
- `node tests/task2-e2e.mjs` **again**, with `api-server/midnight-client.js`'s
  `signTransactionIntents()` workaround temporarily bypassed in favor of
  the SDK's own native `signRecipe()` — the live re-test behind writeup
  3's finding that the bug this workaround targets no longer reproduces
  on this fork's pinned dependencies. The diagnostic edit was reverted
  (`git checkout -- api-server/midnight-client.js`) immediately after;
  the shipped code is unchanged.

Exact commands are in each writeup's own "How to verify this yourself"
section — copy-pasteable, no project-specific setup beyond cloning this
repo and having the stack up.
