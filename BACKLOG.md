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

## Task: Conforming agent-network descriptor — emit the .json capabilities file

[UNBLOCKED 2026-12-15 — the identity adapter (below, Done) is merged; this was purely a sequencing
gate. Human go-ahead for the full chain (this task included) already given 2026-12-14; do not re-ask.]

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

[BLOCKED until the descriptor task is merged — purely a sequencing gate now. Human go-ahead for the
full chain (this task included) already given 2026-12-14; do not re-ask, just wait for the merge.
This is the hardest task — if you hit the 90-minute timeout mid-flight, commit working intermediate
state with a clear NOTES.md continuation plan; the next night's run should be able to resume.]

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

- **Segment ID autofill on vendor-console** — done 2026-12-15. New `GET /api/segments`
  (`api-server/server.js`) scans `content-store.js`'s `task:*` records for distinct
  `segmentId` values rather than adding a Redis set to `reverse-index.js` — deliberate,
  since this box's Redis is not actually running (confirmed: no `redis-cli`, nothing
  listening on 6379), so a Redis-set implementation would have silently returned empty,
  same as the pre-existing `GET /api/segments/:segmentId/tasks` does right now on this
  stack (a real, pre-existing gap, not caused by this task, not fixed by it either —
  flagging rather than silently working around it). `vendor-console/public/page.js`
  fetches it once at module load (`VendorPage.segmentIds`, same shape as `wallets`);
  `app.js` renders it into a new `<datalist id="segment-id-suggestions">` wired to
  `#form-segment-id` via the `list` attribute in `index.html` — a suggestion only, no
  `pattern`/required-match added, so free typing is unaffected. `vendor-console/server.js`
  gained a matching `GET /api/segments` proxy (same shape as its existing
  `/api/contract-status` proxy). No hard whitelist built or proposed; not an open question
  either — the task brief's own "do not make this a hard whitelist" default was followed
  without needing to flag a disagreement. Did not touch `pipeline2.compact` or any
  signature/ledger code.
  **Verified against the real local stack** (own disposable `api-server`/`vendor-console`
  pair, ports 3011/3211, so as not to collide with another session's instance already
  running on 3000/3200): deployed a fresh contract, ran `scripts/seed-demo.mjs` in full
  (11/11 tasks seeded), confirmed `GET /api/segments` returns exactly the 5 distinct
  segments the 11 seeded tasks use (`PL-14N-ValleyCrossing`, `PL-14N-RiverTieIn`,
  `PL-22S-CompressorSpur`, `PL-22S-TankFarmLateral`, `PL-07E-RidgeTraverse`); loaded
  `vendor-console/public/page.js` for real over HTTP via the project's own
  `tests/task2-import-map-loader.mjs` technique and confirmed `VendorPage.segmentIds`
  matches; then called `VendorPage.submitTask` with a brand-new segmentId
  (`PL-99X-New-...`, never seen before) through a real CONTRACTOR wallet — settled `true`
  on-chain, and immediately appeared in a follow-up `GET /api/segments`, proving the list
  is live/derived, not a static whitelist. Scratch servers, their sqlite content-store,
  and the test script were all torn down/deleted after verification; nothing left running.
- **Agent identity adapter** — done 2026-12-15, see `pipeline-audit-contract/identity-adapter/`
  (`README.md` for design/placement/usage). One isomorphic core (`lib/core.mjs`, Web-Crypto-based,
  literal same bytes under Node 20+ and a browser) plus two thin entry points (`node.mjs`,
  `browser.mjs`) that each resolve `rt`/`pureCircuits` the way `api-server/signing.js` /
  `vendor-console/public/signing-browser.js` already do. No parallel agent-auth mechanism — every
  circuit-specific signer this module ships (`signSubmitTask`) calls the contract's own `*DigestPure`
  wrappers, never a hand-rolled hash. `test/parity.mjs`: 41/41 passed — every deterministic
  sub-computation (seed→keypair, callerKey, `submitTaskDigestPure`, the measurements content hash)
  matches bit-for-bit across `signing.js`, `signing-browser.js` (fetched over real HTTP), and both
  of this module's own entry points (browser.mjs also fetched over real HTTP, via this package's own
  `test/static-server.mjs`); the full randomized signature matches with `k` pinned (same technique as
  `tests/golden-vectors.mjs`); `api-server/fast-verify.js` accepts a real `signSubmitTask` output.
  `test/live-submit.mjs`: cold-started a disposable `api-server` + fresh contract, had ADMIN
  bootstrap itself and onboard HR (both via the existing, untouched `api-server/signing.js` — not
  the subject of this task), then had HR `proposeOnboard` an agent identity generated **entirely by
  this module** for `Role.CONTRACTOR` and ADMIN `approvePendingOnboard` it — the literal "proposed by
  HR, approved by ADMIN, exactly like a vendor employee" scenario the task brief named. The agent
  then signed and submitted a real `submitTask` call with zero human identity involved in that step;
  independently re-queried the indexer (raw GraphQL fetch against the same endpoint
  `midnight-client.js` reads from, not a read-back through the spawned server) and confirmed the
  settled call landed in a real, numbered block (height 6759 on this run). **Real environmental
  finding, not a code bug, logged in NOTES.md's Agent Log:** an in-process `http.createServer` hit by
  this same process's own `node:module` `register()`-based dynamic `import()` of an `http://`
  URL hangs indefinitely — every other spawn helper in this repo (`spawn-gui.mjs`,
  `spawn-server.mjs`, `spawn-vendor-console.mjs`) already avoids this by spawning a **separate OS
  process**; `test/static-server.mjs` was fixed to do the same (`static-server-entry.mjs`) once this
  was isolated empirically (ruled out IPv4/IPv6 binding, headers, chunked-vs-fixed-length responses,
  and MIME types first — none of those were it).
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
- **Contract-aware site-actions generator** — done 2026-12-10, see
  `pipeline-audit-contract/site-actions-generator/` (`README.md` for what it is/isn't,
  `VALIDATION.md` for the validation-plan run against `pipeline2-out`'s real
  `contract-info.json`). All four guardrails hold and are each covered by a passing
  `node --test` case (13/13 green); the validation run included exactly
  `get_task_status`/`submit_task`/`disclose_task_details` and excluded all 24 other
  circuits. **Load-bearing finding, not silently fixed:** a correctly-guardrailed config
  can still produce `disclose_task_details` as a standalone, model-callable tool — a
  strictly more exposed capability than the hand-written `auditor-gui` ever offers
  (which only ever calls the same circuit internally, as a fixed-granularity proof
  anchor, discarding its disclosed-content return value). See `VALIDATION.md` finding 1.
  This is why the generator's output is a draft requiring human sign-off, not a thing to
  wire into `agentTools` unreviewed — see NOTES.md's 2026-12-10 entry for the full
  "safe/not safe" guidance. Not done: wiring any generated draft into a real site (out of
  scope — the task was the generator itself, scoped to stop at a reviewable draft).
- **Debug endpoint lockdown** — done 2026-12-10, see NOTES.md's 2026-12-10 "debug endpoint
  lockdown" entry. `/api/debug/*` (including the tamper primitive) now gated behind
  `DEBUG_MODE=1` in `api-server/server.js`, default OFF, bare 404 (not 403) when off.
  `tests/debug-lockdown.mjs` (new, wired into `run-all.mjs`): 19/19 green proving both
  postures. `tests/regression.mjs` (the existing tamper/reconciliation flow, sections
  47/47b) re-run standalone with the flag on: 176/0. **Real environmental blocker hit
  and fixed, not a regression from this task:** the standalone node's own simulated
  chain clock had drifted ~11.6 days from wall-clock time (`OutOfDustValidityWindow`
  mempool rejections) after being left running across many sessions — `podman compose
  down && up -d` on the whole `standalone.yml` stack (no host volumes, so a true
  from-genesis reset) fixed it; the documented indexer-crash-loop trap was ALSO hit
  separately this session (needed `stop`+`rm`, a bare `restart` wasn't enough). NOTES.md
  recommends — but does not itself add — a fourth "known trap" entry for the clock-drift
  failure mode; a human should fold that into this file's/NOTES.md §6's trap list on
  review.
