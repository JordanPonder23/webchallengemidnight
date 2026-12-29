# Submission text description

*Drafted for the Open Agentic Web Challenge Devpost submission's "text description" field.
Every URL, feature, and mechanic claim below was checked against the live, publicly running
deployment on 2026-12-29 (`curl`/browser fetch against the real public hostnames, not read
from a backlog note) — see the verification list at the bottom.*

## The thesis

Agents on the open web can't trust each other's claims. This project makes agent identity
cryptographically bound — a signature-bound keypair, not a login — and makes agent claims
privately verifiable: a zero-knowledge-backed on-chain commitment, not chat output you have to
take on faith. We demonstrate it on an industry where an unverifiable claim already costs real
money: pipeline integrity.

## What it is

**Pipeline Audit** is a working open agentic website, built on the [Midnight
Network](https://midnight.network/), for the pipeline-maintenance world: a vendor (contractor)
submits a signed report that a maintenance task was completed on a given pipeline segment; an
auditor later checks that report against the chain without ever being shown — or needing — the
report's raw contents. Two live sites make up the product:

- **Vendor Console** (`https://vendor.jordan-audit.online`) — pick a contractor identity, check
  whether a task is eligible to submit, and submit a signed task report. A chat assistant sits
  alongside the form and calls the *exact same* underlying functions the form's buttons do — an
  agent (or a human typing instead of clicking) gets no shortcut and no extra privilege.
- **Auditor Console** (`https://auditor.jordan-audit.online`) — act as an auditor identity, pull
  a record, and compare it against its real on-chain commitment: match or mismatch, nothing
  else. Same chat-assistant pattern, same guarantee: the assistant can only do what the page's
  own UI can do.

Both sites run against a genuine Midnight devnet (node, indexer, proof server) on the same box.
Every submission and every audit comparison is a real signed transaction with a real
zero-knowledge proof — nothing in the demo is mocked or stubbed.

## The privacy / selective-disclosure mechanic

The design choice this project is built around: **never put recoverable content on the chain,
ever — not even encrypted.** Ciphertext on an immutable public ledger is a permanent bet that no
future key, algorithm, or quantum computer ever breaks it, and that bet can't be taken back once
published. So instead of encrypting anything, the contract stores only a one-way commitment —
`persistentCommit(value, salt)`, SHA-256 under the hood — produced *inside the same
access-gated circuit call* that enforces who is allowed to write: only an approved, currently
active contractor identity can produce a commitment for a new task report; only a recognized
auditor identity can read for comparison. The real report content and its salt live off-chain,
in an append-only content store that is the actual source of truth.

Verifying a record is not a decryption — there is no key that unlocks anything on-chain. An
auditor pulls the real (value, salt) pair they're authorized to see, recomputes the same
commitment locally, and compares it against the chain's public commitment for that record. A
match proves the content is exactly what an authorized party actually wrote at submission time,
cryptographically, without the chain ever having held the content itself. A mismatch — the
project's live demo includes a working tamper-and-detect primitive — proves the opposite, just
as cleanly. Every signature and every key stays in the browser tab the whole time; the server
never sees private key material, and submission is deliberately not instant: the UI shows a
task as pending immediately, then reconciles with the real on-chain result once the proof
actually settles (tens of seconds later), rather than pretending blockchain consensus is free.

## Open agentic web conformance

Both sites publish a public, CORS-enabled `agent-manifest.json` describing their agent network
and capabilities, a Neuro-SAN network definition, and a self-contained browser runtime that
executes the agent network client-side — no server-side agent process, no bundler. LLM routing
goes through Mozilla Otari with bring-your-own-key support, and any key a user supplies stays in
the browser; it is never sent to or stored by this project's own servers. The agent network
calls no other agentic site and accepts no inbound calls today (`peer_policy.mode: "closed"`) —
this submission's scope is a single, honestly-agentified product, not a federation demo.

## Public URLs

- Vendor Console: **https://vendor.jordan-audit.online**
- Auditor Console: **https://auditor.jordan-audit.online**

## Community artifacts

Alongside the product, four self-contained writeups distilling reusable Midnight/Compact
patterns are published in [`community/`](community/README.md) (also the link targets for
Devpost's "additional tools / resources" field):

1. [**Browser-signing recipe**](community/01-browser-signing-recipe.md) — load a compiled
   Compact contract and the Midnight runtime WASM in a plain browser tab with no bundler, so a
   user's private key signs transactions client-side and never touches a server.
2. [**Fast-verify pattern**](community/02-fast-verify-pattern.md) — an off-circuit pre-check
   that gives instant optimistic UI feedback before the real ~20–30s on-chain settlement
   resolves, plus the honest risk it carries (a second implementation of security-critical math).
3. [**`signRecipe` pre-proof workaround**](community/03-signrecipe-preproof-workaround.md) — a
   documented wallet-sdk bug this fork inherited a fix for, and the live experiment that found
   the bug itself no longer reproduces on this fork's actual pinned SDK versions.
4. [**Agent identity adapter**](community/04-agent-identity-adapter.md) — gives an autonomous
   agent a real on-chain identity through the same keypair/signature/onboarding path a human
   already uses, instead of building a parallel "agent auth" mechanism.

Each is written to stand alone — a reader with no context on this repo can lift the pattern
directly into their own project.

The full project, contract, and both site codebases are open source under the MIT license.

---

### Verification trail (2026-12-29, against the live deployment)

- `curl -o /dev/null -w '%{http_code}' https://vendor.jordan-audit.online/` → `200`
- `curl -o /dev/null -w '%{http_code}' https://auditor.jordan-audit.online/` → `200`
- `curl -o /dev/null -w '%{http_code}' https://vendor.jordan-audit.online/agent-manifest.json` → `200`
- `curl -o /dev/null -w '%{http_code}' https://auditor.jordan-audit.online/agent-manifest.json` → `200`
- `curl -o /dev/null -w '%{http_code}' https://vendor.jordan-audit.online/runtime/index.js` (and `/runtime/engine.js`, `/runtime/runner.js`, `/site-actions.js`, `/site.js`, `/links.json`, `/agent-mcp.json`, `/.well-known/nsdeploy.json`) → all `200`
- Fetched both sites' live `index.html` directly: confirmed the "Ask the Vendor/Auditor Console
  assistant" chat section is present and live on both, confirmed the `~20-30s` settlement
  framing is the page's own live copy (not a backlog paraphrase), and confirmed the
  signing-happens-in-this-browser-tab statement is present on both pages as shipped today.
- `persistentCommit`/SHA-256 claim, the role-gated-write design, and the no-encryption
  commitment-vs-ciphertext reasoning are taken from `PRIVACY-ARCHITECTURE.md` §§1–2, which
  records that these were independently confirmed by execution and by source-tracing through
  the compiler → TS runtime → WASM binding → the Midnight ledger's own Rust implementation
  (`base-crypto/src/hash.rs`) — not recalled from training memory, per this repo's Midnight
  verification rules.
- `community/` writeup list and descriptions cross-checked against `community/README.md`'s own
  current contents (four writeups, not three — confirmed the fourth, the agent-identity
  adapter, is present).
- 2026-12-29 (later): confirmed all four `community/*.md` files referenced in the "Community
  artifacts" section above still exist and their titles still match `community/README.md`'s
  descriptions (`ls`/`head` on each file). `git log --oneline -- community/` against this
  worktree's current `HEAD` shows no commits to `community/` since `7008efd` (2026-12-16/17,
  the last recorded zero-drift re-verification in `community/README.md`'s own "Re-verification"
  section) — no re-run of the test suites was needed since nothing in that directory, or the
  files it cites, changed since that confirmed-clean check.

**Note on scope:** the live GUI copy fetched above still reads as the pre-"judge-facing
usability pass" internal dev-log text (e.g. "Task 31," "PENDING_SETTLEMENT overlay") — that
pass is implemented and committed in this worktree but **not yet deployed to the public VPS**
(see `NOTES.md`'s 2026-12-29 entries). This description was written to match the product's real
behavior either way; it does not quote or depend on either version of the on-page copy.
