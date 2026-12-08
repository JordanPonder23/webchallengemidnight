# BACKLOG.md — Agentic Web Challenge Fork (Open Agentic Web Challenge)

This is the overnight-loop task queue for the hackathon fork of the pipeline-integrity-audit platform.
Deadline: submissions close **January 11, 2027, 16:00 UTC**. Everything here serves the four judging
criteria: Technological Implementation (spec conformance), Design (complete product experience),
Potential Impact (real problem/audience + shared tools), Quality of the Idea (non-obvious agentic use).

## Operating notes (for the human, not the agent)

- **The autonomous overnight-loop agent cannot fetch the web** (WebSearch/WebFetch are denied at
  its tool layer — this does NOT necessarily hold for an interactive session with the human live,
  which may have working WebFetch/WebSearch; see NOTES.md's Agent Log, 2026-12-07, for the one time
  this distinction mattered). `AGENTIC-WEB-SPEC.md` and `CHALLENGE-REQS.md` are **committed**
  (2026-12-07) — `SPEC-UPSTREAM-VERBATIM.md` is also committed (the real upstream spec text,
  fetched directly; `AGENTIC-WEB-SPEC.md` is a paraphrase — trust the verbatim file if they disagree).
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

## Task: Contract-aware site-actions generator — scoped, build-time only

Added 2026-12-07 from a live design conversation (not yet executed — queue this early,
per explicit human direction, but it is not blocked on anything and can start any
night). See `graphs-diagrams/07-agentic-two-networks.html`,
`08-agentic-request-flow.html`, and `09-contract-aware-generator-proposed.html` for the
visual version of everything below; the third one is the actual design doc for this task.

**The goal this serves:** today, `vendor-console/public/{page.js,site-actions.js}` and
`auditor-gui/public/{page.js,site-actions.js}` are hand-written against this one
contract's specific shape (`taskId`, `segmentId`, `CONTRACTOR`/`AUDITOR`, the exact
`/api/tasks` and `/api/audit/*` routes). Swap the Compact contract for a different
industry entirely and someone has to hand-write a new pair from scratch. Every compiled
contract already emits `contract-info.json` — every circuit's name and typed arguments,
machine-readable, today, no new compiler work needed. The ask: a build-time generator
that reads that file and produces a *draft* `site-actions.js` + manifest, so swapping
industries becomes "point the generator at a new contract and review its draft," not
"hand-write the adapter again."

**The explicit constraint, stated up front because it's the whole risk of this task:**
this must never become "the agent can call any circuit with any arguments." That would
throw away the one thing that makes the hand-written tools safe today — access-gated,
pre-checked, human-reviewed writes. Four guardrails, all required, none optional:

1. **Allowlist, opt-in only.** A human-maintained config names which circuit(s) are even
   eligible to become a tool. Nothing is included by default. Identity/admin circuits
   (`bootstrapAdmin`, `onboardUser`, `setIdentityStatus`, anything role-management-shaped)
   are never auto-included — a human has to deliberately opt one in.
2. **Human-supplied effect + description per circuit, never inferred.** `read` / `write`
   / `irreversible` is assigned by a person, not guessed from the circuit's argument
   shape. A write circuit must never silently end up classified `read` because an
   inference heuristic got it wrong.
3. **Identity/signature arguments stripped automatically, always.** Any argument that
   looks like `pubKeyX`/`pubKeyY`/`sigRx`/`sigRy`/`sigS`/`nonce` (or matches the existing
   signed-call shape) is removed from the model-facing JSON Schema unconditionally and
   routed through the existing identity/signing boundary (`page.js` resolving a known
   wallet `party`) — never exposed as a literal tool argument, exactly like
   `submit_task`/`compare_record` already do by hand.
4. **Irreversible needs a paired read-only check, or it doesn't ship.** Mirrors
   `check_task_eligibility` today — the generator should look for (or require a human to
   name) a corresponding read-only circuit/query and wire it as the pre-check; an
   irreversible tool with no pre-check is rejected, not generated anyway.

**Build-time only — the one rule that makes the other four meaningful.** The generator
runs once per contract, like `agentify-website-skill/scripts/build_network.mjs`, and
emits static, versioned files a human reviews before they're wired into `agentTools`.
There is no `website_call_circuit(name, args)` dynamic-dispatch tool, ever, at any point
in this design — the live agent only ever sees the finite, named tools that existed at
build time, same as today's hand-written ones. If a future idea reintroduces a generic
circuit-calling tool, that is a regression of this task's whole point, not an extension
of it.

**Validation plan:** run the generator against `pipeline2-out`'s own `contract-info.json`
and compare its draft output to the existing, trusted, hand-written
`vendor-console`/`auditor-gui` `site-actions.js` as ground truth — a contract we already
have a known-correct answer for is the right first test, before trying it on anything new.

Done condition: generator committed, its four guardrails each covered by a test that
proves the guardrail actually holds (e.g., a circuit not on the allowlist never appears
in output; an identity-shaped argument never appears in a generated `inputSchema`), the
validation-plan comparison run and its differences from the hand-written version written
up (not silently reconciled), NOTES.md records what it is and isn't safe to do with it.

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

- **Fork baseline** — done 2026-12-07, see `FORK-BASELINE.md`. Stack cold-started, `npm install`
  clean, both new agent networks (below) build and validate clean. One real gap carried forward,
  not silently dropped: the live on-chain proof (deploy → addContractor → submitTask → disclose, or
  now its agent-tool equivalent) was never completed end-to-end this session — blocked by the
  documented local-devnet indexer crash loop, caught directly (`midnight-indexer` exited code 1
  right after a restart). **Residual follow-up, not yet a task of its own:** once the stack holds
  steady, run `node scripts/seed-demo.mjs` then `node tests/agentic-web-vendor-e2e.mjs` and
  `node tests/agentic-web-auditor-e2e.mjs` to close this out for real.
- **Spec conformance gap analysis** — done 2026-12-07, see `SPEC-GAP-ANALYSIS.md`. Finding that
  reshaped everything below it: the challenge spec's own repo ships a reusable reference toolchain
  (`pipeline-audit-contract/agentify-website-skill/`, vendored verbatim) for the "agentify a
  website" scope option — so Tasks 4/5/6 below shrink from "build a generator/runtime from
  scratch" to "wrap this project's real signed actions using that toolchain," already substantially
  done. See the task headings below and `SPEC-GAP-ANALYSIS.md` §4 for the revised shape.
