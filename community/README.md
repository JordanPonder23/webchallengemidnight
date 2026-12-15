# Community writeups — reusable Midnight/Compact patterns

**2026-12-15 re-verification note:** this README and the three writeups below were built and
verified on 2026-12-10 (original content below, unchanged except this note and the new section
at the bottom). Tonight's task re-assigned the identical "Community-shareable writeup" brief;
rather than redraft from scratch, this session checked for drift against current code first —
`git log --oneline 9721338..HEAD` (the commit that introduced this directory) touches
`identity-adapter/`, the segment-ID autofill, and the deployment-spike re-verification, none of
which modify `api-server/signing.js`, `api-server/midnight-client.js`,
`vendor-console/public/signing-browser.js`, or any package.json these writeups cite. Re-ran
every test and version check each writeup's own "How to verify this yourself" section
prescribes, against the real local stack. **Nothing needed fixing — all three writeups'
evidence still holds, byte-for-byte.** See the new "Re-verification" section at the bottom for
the exact re-run output, and NOTES.md's 2026-12-15 entry for the full trail. Per this project's
own BACKLOG/NOTES discipline (task headings move to "Done / retired" only after an explicit
human go-ahead, unless the task's own text pre-authorizes it — the "Community-shareable
writeup" heading does neither), BACKLOG.md's heading is left in the active list rather than
moved, same as the Deployment-spike task's own 2026-12-15 re-verification handled it.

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

## Re-verification — 2026-12-15, against current code (drift check)

Stack confirmed healthy first, not assumed (`podman ps`): node `:9944`
`/health` → `200`, indexer `:8088` `/ready` → `200`, proof-server `:6300`
`/health` → `200`.

Version pins re-checked by reading the actual installed packages, not
re-asserted from memory: `compactc --version` → `0.31.0` (unchanged);
`compact --version` → `0.5.3`, managed compiler `0.36.1` active, `0.37.0`
available (same two-install mix-up as before, still unchanged — this
session did not recompile anything, same reasoning as 2026-12-10). Root
`package.json` vs. `api-server/`'s own resolved `node_modules` versions
for every wallet-sdk-* / compact-runtime / ledger-v8 / onchain-runtime-v3
package in the table above: all identical to what's documented, re-read
directly from each package's own `package.json`, not diffed against a
cached note.

Every test each writeup's own "How to verify this yourself" section
names, re-run tonight, same pass counts as 2026-12-10:

```
$ node tests/golden-vectors.mjs
69 passed, 0 failed (golden-vectors.mjs)

$ node tests/fast-verify.mjs
14 passed, 0 failed (fast-verify.mjs)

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

Writeup 3's specific grep claim re-run directly, not just inferred from
the version number matching: `grep -n "Intent.deserialize"
api-server/node_modules/@midnight-ntwrk/wallet-sdk-facade/dist/index.js`
→ no matches tonight either, same as 2026-12-10.

**Did not re-run** the diagnostic `signRecipe()` bypass experiment itself
(writeup 3's live disproof) — that one requires editing and reverting
production signing code mid-task, which this session judged unnecessary
to repeat since nothing in `api-server/midnight-client.js` or the SDK's
resolved version changed since the original run (confirmed via `git log`
above). If a future session finds that file has changed, re-run that
specific experiment before trusting writeup 3's claim again.

**Conclusion: no drift.** All three writeups' evidence, version tables,
and code excerpts still match this fork's actual current state exactly.
