# BACKLOG.md — Agentic Web Challenge Fork (Open Agentic Web Challenge)

This is the overnight-loop task queue for the hackathon fork of the pipeline-integrity-audit platform.
Deadline: submissions close **January 11, 2027, 16:00 UTC**. Everything here serves the four judging
criteria: Technological Implementation (spec conformance), Design (complete product experience),
Potential Impact (real problem/audience + shared tools), Quality of the Idea (non-obvious agentic use).

## Operating notes (for the human, not the agent)

- **The agent cannot fetch the web** (WebSearch/WebFetch are denied at the tool layer). Anything
  external the agent needs — the Open Agentic Web minimum viable spec, the challenge requirements —
  must be **committed into this repo by hand** before the run. Do this first:
  1. Copy the challenge GitHub repo's minimum-viable-spec into `AGENTIC-WEB-SPEC.md` (repo root).
  2. Copy the challenge requirements ("What to Build" / "What to Submit") into `CHALLENGE-REQS.md`.
  Until both files exist, Task 2 is tagged `[BLOCKED]` — untag it when they're committed.
- Loop config for this fork (edit before first run): `BASE_REPO`, `WORKTREE_ROOT`, and
  `STACK_COMPOSE_FILE` must point at THIS repo's directories, not the original POC's. The loop prompt
  hardcodes "pipeline-integrity PoC" wording — harmless, but updating it to mention this fork is nicer.
- `PROJECTCONTEXT.md` must exist at repo root or preflight fails. It should contain: what this fork
  is (the POC re-framed as an open agentic website), the agent-trust thesis, the deadline, and a
  pointer to the original POC's summary if the repo doesn't include one.
- Conventions carried over from the POC loop: never push; local commits encouraged; prefer working
  over pretty; NOTES.md lab notebook; cold-start everything — do not trust inherited processes or
  pre-deployed contract state; verify the stack (node :9944, indexer :8088 /api/v4/graphql,
  proof-server :6300) is up before blaming code.
- Run rules: hard cap 8 tasks/night, 90-min per-task timeout, `[BLOCKED]`/`[REQUIRES-GO-AHEAD]`
  tagged headings are skipped by the orchestrator without invoking the agent. Untag to unlock.

---

## Task: Fork baseline — verify everything builds and passes before any new work

Ground rules: this is the first task on a fresh clone of the original POC into a new project
directory. Nothing has been changed yet — do NOT refactor anything in this task. You are only
establishing that the fork is green so that every later night's diffs are attributable.

Cold-start everything: bring up the Midnight stack (podman compose, node :9944, indexer :8088,
proof-server :6300), run `npm install --legacy-peer-deps` in `pipeline-audit-contract/` (monorepo
root — npm does NOT live at repo root), start api-server :3000, auditor-gui :3100,
vendor-console :3200 yourself; do not trust inherited processes. Deploy the contract fresh.

Then run the existing test suite (`npm test` in pipeline-audit-contract/). Known environmental
flakiness: the local indexer sometimes crash-loops on a SQLite pool-exhaustion bug under load — that
is an infra issue with a known fix (restart the indexer, or wipe its container-local data to force
resync), not a code regression. Distinguish carefully and record which failures you saw.

Done condition: a `FORK-BASELINE.md` at repo root containing: exact commands run, test results
(176-check lifecycle regression expected), the one end-to-end flow you proved works (deploy →
addContractor → submitTask → disclose), any flakiness encountered and how resolved, and the exact
versions in play (compactc pin, node, stack containers). One local commit: "baseline verified".

## Task: Spec conformance gap analysis — map required deliverables against what exists

[BLOCKED until `AGENTIC-WEB-SPEC.md` and `CHALLENGE-REQS.md` are committed to the repo root — do not
untag before then. If untagged and the files are missing, write in NOTES.md that you skipped for
this reason and stop.]

Read `AGENTIC-WEB-SPEC.md` (the minimum viable specification for a worldwide open agentic web) and
`CHALLENGE-REQS.md` first. Read `PROJECT-SUMMARY-FOR-FORK.md` for the current-state architecture.

Produce `SPEC-GAP-ANALYSIS.md` at repo root, structured as a conformance checklist. For EVERY
requirement in the spec (expected: a publicly accessible conforming `.json` file describing the
agent network and its capabilities; a `runtime` file that runs the agent network in the browser; an
interface allowing users OR agents to interact with the network; optional LLM/key configuration;
agent-network interoperation with the site and optionally with other agentic sites) map:

1. What the spec requires, quoted precisely.
2. What already exists in this codebase that satisfies or partially satisfies it (cite file paths —
   e.g. the vendor-console/auditor-gui browser-side WASM signing via import maps is directly relevant
   to the runtime requirement; the audit surface routes to agent interaction).
3. The gap, and the smallest honest change that closes it.
4. A recommended build order for the remaining tasks in this BACKLOG (you may propose reordering
   or rewording later tasks; propose, don't execute).

Be skeptical of your own mapping: if a spec term is ambiguous, record BOTH readings in the analysis
rather than picking one silently. Do not write any implementation code in this task.

Done condition: SPEC-GAP-ANALYSIS.md committed, every spec requirement accounted for, a proposed
execution order the human can approve by untagging subsequent tasks.

## Task: Debug endpoint lockdown — gate /api/debug/* behind a disabled-by-default flag

This is the pre-deployment security task from the fork summary (§6.2). It does not depend on the
spec and can run any night.

Modify api-server so every route under `/api/debug/` — including
`POST /api/debug/content-store/:recordId/tamper`, which is a deliberate on-demand data-corruption
primitive — is gated behind an environment variable (`DEBUG_MODE=1`), default OFF. When off, every
debug route returns 404 (indistinguishable from nonexistent), not 403. Do not delete the routes or
the tamper primitive itself: the tamper-detection demo depends on it, and reconciliation tests use it.

Add a regression check: with DEBUG_MODE unset, assert every debug route 404s; with it set, assert the
existing test flow that uses tamper still passes. Update NOTES.md with the exact env var name so the
human can record demo footage locally with it on, deployed with it off.

Done condition: tests green both modes, committed, NOTES.md documents the flag.

## Task: Agent identity adapter — agents get keys, roles, nonces like humans

[BLOCKED until the spec gap analysis is merged and the human untags this — build order may change
its shape.]

Core thesis made concrete: an agent's identity rides the SAME signature-bound path as a human's —
Jubjub keypair held client-side, `callerKey = persistentHash(pubKeyX, pubKeyY)`, Schnorr-signed
payloads, strictly-increasing nonces. No parallel "agent auth" mechanism. If the onboarding flow
would let an agent be proposed for a role by HR and approved by ADMIN exactly like a vendor employee,
that is the desired outcome — the chain should not be able to tell the difference.

Build a small module (placement per gap analysis; suggest a new package or shared lib usable from
both Node and browser) that: generates a Jubjub keypair, derives callerKey, computes a submitTask
digest using the existing `*DigestPure` circuit path, signs it, tracks nonce state. Prove parity
with the existing browser flow: the same payload signed by your module must produce the same digest
as the vendor-console signing path (use shared test vectors), and `fast-verify.js` must accept it.

Done condition: parity tests pass against fast-verify and against a real on-chain submitTask from
the module's output (cold-start stack; verify the tx lands in a block via the indexer). Committed.

## Task: Conforming agent-network descriptor — emit the .json capabilities file

[BLOCKED until the identity adapter is merged and the human untags.]

Build a small generator (script or build step) that emits the publicly accessible `.json` file the
spec requires, describing the agent network and its capabilities, from a declarative source-of-truth
config in the repo (list of agents — minimum viable set: Vendor Agent, Auditor Agent, optional
Orchestrator — their capabilities mapped to the real API surface: submitTask via signed circuit
call, /api/audit/* independent on-chain re-verification, /api/tasks/:taskId/disclose). The generator
exists so the descriptor can't silently drift from the code. Validate the emitted file against every
structural requirement you can extract from AGENTIC-WEB-SPEC.md, mechanically, in a test.

Done condition: generated .json validates, served at the public-path location the spec dictates,
generator + validator committed, NOTES.md records the exact conformance claims.

## Task: Browser runtime — run the agent network in the page

[BLOCKED until the descriptor task is merged and the human untags. This is the hardest task — if you
hit the 90-minute timeout mid-flight, commit working intermediate state with a clear NOTES.md
continuation plan; the next night's run should be able to resume.]

Wrap the existing browser-side signing machinery (import map, compiled contract WASM, compact
runtime — already proven in vendor-console and auditor-gui) into the runtime file the spec requires:
an entry point that loads in a plain browser page, instantiates the agents from the descriptor
through the identity adapter, and exposes the interaction interface — human-usable (a minimal agent
playground panel: pick agent, invoke capability, show digest/signature/settlement outcome) and
machine-usable (the same operations callable by another agent/site). Reuse the optimistic
pending→settled reconciliation pattern so the UI never dead-ends during ~20-30s settlement. Add the
optional LLM-provider/key configuration panel (keys stay in the browser, never server-side —
consistent with the existing no-server-keys rule).

Done condition: a single browser page, cold-started per NOTES.md, where a human drives an agent
capability end-to-end through the real chain path, plus a scripted browser test (the suite already
loads real WASM over HTTP — follow that pattern). Committed.

## Task: Deployment spike — find every blocker between this repo and a public URL

Do not attempt actual public deployment overnight (no push, no remote anything). Instead: produce
`DEPLOYMENT-PLAN.md` covering — static hosting of the three frontends (they are static + thin
proxy: identify what the proxies must point at); a hosted node/VPS topology for the Midnight stack
(or a documented testnet path — NOTE: the fee-overhead constant in the client is a hardcoded guess
never verified off local devnet; flag everything that assumption touches); the DEBUG_MODE=off
deployed config; an automated health check + the known indexer-crash-loop restart procedure as a
supervisor script; TLS and what the debug-endpoint lockdown means in the deployed posture. Do a dry
run as far as localhost allows: build the production-mode artifact bundle and verify it serves and
passes its smoke test with DEBUG_MODE unset.

Done condition: DEPLOYMENT-PLAN.md with a concrete, command-level runbook the human can execute on a
VPS in an evening, plus the local production-mode dry run passing. Committed.

## Task: Demo seed + storyboard — make the two-minute video trivial to shoot

[BLOCKED until the runtime task is merged.]

Produce a `demo/` directory: a deterministic seed script that creates the cast (admin, vendor agent
persona, auditor), settles one real attested submission on-chain, and primes one tampered record;
and DEMO-STORYBOARD.md scripting the two-minute arc in beats — (1) agent submits a signed task
report through the browser runtime (show the digest/signature, name the identity binding);
(2) auditor agent independently re-verifies via the audit surface (ZK verification, no content
exposed); (3) the tamper: corruption detected by reconciliation against the on-chain commitment;
(4) close on the thesis in one sentence. Every beat must reference real UI you built, with the exact
clicks. Handle the ~22s settlement latency in the storyboard: pre-settle state so the camera never
waits on a spinner.

Done condition: seed script reproduces the cast deterministically from a cold stack (verify with one
full run), storyboard beats each ≤30s, committed.

## Task: Community-shareable writeup — bank the Potential Impact bonus

Distill the reusable artifacts into `community/` with a plain README that a stranger can follow:
(1) the browser-signing recipe — import-map loading of a compiled Compact contract + runtime, keys
never leaving the browser; (2) the fast-verify pattern WITH its honest caveat (two independent
implementations of the same security-critical math, kept in sync only by shared test vectors — say
this explicitly, it's a feature of honesty and a real known risk); (3) the
signTransactionIntents/pre-proof workaround inherited from the POC if still relevant in this fork's
deps. Each writeup: problem, exact versions (compactc pin!), minimal code, what bit us. Link targets
for the Devpost "additional tools" field come out of this README.

Done condition: three self-contained writeups a stranger could act on without asking us anything,
committed.

---

## Parked ideas (do NOT build — hackathon scope control)

- The Process → Subprocess → line-item hierarchy (§7a of the fork summary): right roadmap, wrong
  contest. The flat Task/Segment/Contractor model plus the privacy mechanic is the whole story.
- Off-chain permissions / second private stack / standalone ZK machinery (§7b): explicitly parked by
  prior decision until a Preprod-equivalent milestone; the hackathon does not need it.
- Testnet migration: only if the deployment spike proves local-devnet hosting is a non-starter.
- Cost model refinement beyond citing the existing measured numbers in the writeups.
- Any redesign of the contract's signature scheme — it is done, verified, and load-bearing; this fork
  wraps it, it does not reopen it.

## Done / retired tasks

(none yet — after each night, move completed task headings here or delete them, per the loop ritual)
