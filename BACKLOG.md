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

## Task: Vendor-console — bolt an advanced/granular lookup panel onto the existing UI

Add a second, more detailed view to the EXISTING vendor-console UI — not a separate site or a
second interface. Human decision, 2026-12-19: one page with a bolt-on "advanced" panel beats two
full interfaces, since a judge who wants to check a specific record can still do it, for a fraction
of the build cost. The advanced panel lets someone type in a specific task ID (or segment ID, once
that lookup exists) and see the real on-chain record and status directly, alongside the existing
friendly guided submission flow — a toggle or tab, not a navigation away from the page. Reuse
existing data paths (`GET /api/tasks/:taskId`, the content-store reads the page already has access
to via its server) rather than inventing new API surface unless something is genuinely missing for
this.

Done condition: from the existing vendor-console page, a visitor can switch into the advanced view,
type in a real task ID, see its real record, and switch back — verified against a real cold-started
stack with at least one real seeded task, not mocked. Committed.

## Task: Auditor-gui — bolt an advanced/granular lookup panel onto the existing UI

Mirror the vendor-console task above for the auditor role: add an advanced panel to the existing
auditor-gui where someone can type in a specific record ID and pull its audit/compare result
directly, alongside the existing guided audit flow. Same decision, same reasoning as the
vendor-console task — read that task first, this one should look like its sibling, not a
reinvention.

Done condition: same shape as the vendor-console task above, verified against the same real stack.
Committed.

## Task: Deployment — verify against the real Preview network, finish a copy-paste VPS runbook

No VPS exists yet (human decision 2026-12-19 — deliberately deferred to a later session). Do NOT
attempt to provision a server, buy a domain, or do anything needing real-world credentials this
task doesn't already have — that is explicitly out of scope tonight, not an oversight to fix.

What IS real, achievable work without a live server: point the already-working local stack at the
real Midnight **Preview** testnet (`rpc.preview.midnight.network`, `indexer.preview.midnight.network`
— both confirmed live in DEPLOYMENT-PLAN.md §3.2) instead of local devnet, and run one real
deploy→submitTask→audit cycle against it — converting "dry-run tested locally" into "verified
against the actual target network" before a VPS is even in the picture. Also re-read
DEPLOYMENT-PLAN.md §1-§5 (hosting, Caddy reverse-proxy config, env vars, systemd units) against
current code and consolidate it into one copy-paste-ready runbook a human can execute on a fresh VPS
in minutes — don't assume it's still accurate, re-verify each specific (ports, env var names,
file paths) against the real files, the same discipline every prior entry in this file has used.

Done condition: one real deploy+submitTask+audit cycle completed against Preview (not local
devnet), exact commands and responses logged in NOTES.md; the consolidated runbook committed.

## Task: Run the official conformance script locally and fix what it finds

A copy of the official `cognizant-ai-labs/agentic-web` repo is already fetched for you at
`/home/claudekaren/projects/openAgenticWebChallenge/agentic-web-conformance/` (sibling to this
repo, outside any worktree) — use that path directly. Do NOT attempt `git clone`/`git fetch` to get
your own copy; both are denied at your tool layer regardless of target, and will simply fail.

Start vendor-console and/or auditor-gui fresh (cold-started, per this file's standing rule), then
run `node /home/claudekaren/projects/openAgenticWebChallenge/agentic-web-conformance/conformance/check_site.mjs http://localhost:<port>/ --local-site`
against each. Read `agentic-web-conformance/conformance/README.md` first — in particular its own
safety note: the check calls real agent actions with made-up values, including ones marked
irreversible, so run it against a freshly-seeded/disposable instance, never anything worth keeping.
Chromium is installed at `/usr/bin/chromium-browser` (Fedora's native package, confirmed NOT
snap's — the conformance script's own Chrome auto-detection already checks this exact path, no
`--chrome` flag needed). If for some reason it's missing when you run this, fall back to
`--files-only` for the file-check half rather than failing the whole task; log clearly in
NOTES.md which half ran.
Fix whatever it reports as a real FAIL (not a WARN/INFO) if the fix is small and obviously correct;
log anything bigger as a finding rather than guessing a fix under time pressure.

Done condition: a conformance report (use `--json`) committed for at least one site, either passing
or with every FAIL explained and either fixed or logged as a known gap in NOTES.md. Committed.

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
- **Real test suite for `pipeline2.compact`'s circuits** (2026-12-19): CI only compiles/tests the
  original template contract (`pipeline.compact` + `counter.test.ts`); `pipeline2.compact` — the
  contract the app actually runs on — had zero CI coverage until a compile-only check was added
  (see `.github/workflows/ci.yaml`, "Compile pipeline2.compact"). A real test suite (simulator +
  witness mocks exercising `verifySchnorrEq`, onboarding, task submission, etc.) is real engineering
  value but not a judged line item for this contest — don't let it compete with the agentic-chain
  work above for time.
- **`@midnight-ntwrk/compact-runtime` version mismatch** (2026-12-19): `contract/package.json` /
  `package-lock.json` lock runtime `0.16.0`, but the installed compiler's output needs `0.21.0`
  (`CompactError: Version mismatch` if you run `npm run compact && npm test` as-is). Found while
  verifying the `ecMul` scalar-type fix in `pipeline2.compact`. Not fixed — bumping a locked
  dependency needs its own explicit approval (CLAUDE.md blocks `package.json` edits by default).
- **README.md is still the unmodified `example-counter` template README** (2026-12-19): describes
  "Counter DApp" / `example-counter/` tree structure, no mention of the real pipeline-audit product.
  Cosmetic, not contest-blocking, but worth a pass before the submission's public URL goes out if
  anyone judges the repo directly.

## Done / retired tasks

- **Browser runtime (agent playground)** — done 2026-12-16/17, merged into main 2026-12-19. See
  `pipeline-audit-contract/agent-playground/` (`README.md` for design/scope) and NOTES.md's
  2026-12-16/17 entry for the full writeup. Wraps `identity-adapter/` into an in-page runtime for
  both real published networks (`pipeline_vendor_assistant`, `pipeline_auditor_assistant`) —
  deliberately did not invent a third network or an Orchestrator agent, since neither exists in
  either manifest by prior deliberate decision. `tests/agent-playground-e2e.mjs`: 17/17 passed
  against a cold-started real stack — two freshly-generated agent identities onboarded end-to-end
  (HR proposes, ADMIN approves) as CONTRACTOR and AUDITOR respectively, one submits a real signed
  task, the other independently audits it, a third never-onboarded identity gets a clean
  `ok:false` rather than a crash. Existing `agent-network-descriptor` drift check and its 46/46
  spec tests still passed clean after this work (purely additive, 0 deletions).
- **Demo seed + storyboard** — done 2026-12-16/17, merged into main 2026-12-19. See
  `pipeline-audit-contract/demo/` (`seed-demo-cast.mjs`, `verify-demo-seed.mjs`,
  `DEMO-STORYBOARD.md`). Deterministic cast (admin, vendor persona, auditor), settles one real
  attested submission plus one secretly-tampered record, two-minute shot-by-shot script already
  timed to beats ≤30s. **Not yet re-verified against a live deployment** — the demo servers used
  for the original verification aren't currently running; re-seed/re-verify before filming, once
  the deployment task below has made progress.
- **Deployment spike** — done 2026-12-10, re-verified with zero drift 2026-12-15 and again
  2026-12-16/17 (this third pass additionally exercised the supervisor script's actual crash-
  recovery branch against a genuine indexer crash-loop, not just its healthy-path branch — see
  that entry's log), retired by explicit human go-ahead 2026-12-16. See `DEPLOYMENT-PLAN.md`
  (§6.3 original dry run, §6.4 2026-12-15 re-verification, plus the 2026-12-16/17 entry) and
  NOTES.md's three matching Agent Log entries for full detail. Done condition (concrete VPS
  runbook + local production-mode dry run passing, DEBUG_MODE unset) met and independently
  re-confirmed three times on the real stack, not just re-asserted.
- **Community-shareable writeup** — done 2026-12-10, re-verified with zero drift 2026-12-15 and
  again 2026-12-16/17 (a fourth writeup covering the agent identity adapter was added on this
  pass — see that entry; whether to fold the done condition's "three writeups" into "four" is
  still an open human call, not resolved by this retirement), retired by explicit human go-ahead
  2026-12-16 for the original three-writeup scope. See `community/README.md` and NOTES.md's three
  matching Agent Log entries. Done condition (three self-contained writeups a stranger could act
  on unassisted) met and independently re-confirmed three times against the real stack.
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
- **Conforming agent-network descriptor** — done 2026-12-16/17, see
  `pipeline-audit-contract/agent-network-descriptor/` (`README.md` for design/scope) and NOTES.md's
  same-dated Agent Log entry for the full writeup and exact conformance claims. The two
  spec-required public artifacts (each site's `agent-manifest.json` + `*.network.json`) already
  existed (built 2026-12-07, `fbed435` — a real gap in two 2026-12-10 decline entries' own "nothing
  exists" claim, flagged not corrected) and needed no edits. What this task actually added: a
  declarative source-of-truth (`capabilities.config.mjs`) mapping every real agent capability to the
  exact HTTP route it hits; a generator (`generate.mjs`) that fails the build if that mapping ever
  drifts from `api-server/server.js`'s/each site's own `server.js`'s real routes, each site's
  `site-actions.js`, or each site's shipped manifest (proved live by deliberately breaking one route
  string and watching it fail, then reverting); and a test (`tests/agent-network-descriptor-spec.mjs`)
  mechanically checking both manifests against AGENTIC-WEB-SPEC.md §2/§2.1/§3.1/§3.3/§3.4, each
  check labeled with its spec citation — **46 passed, 0 failed, 0 skipped**, including live
  public-GET + CORS checks against both sites actually running (`vendor-console`/`auditor-gui`
  started directly, no Midnight stack needed since these files are served straight off disk).
  Deliberately does NOT add a `disclose_task` capability or an "Orchestrator" agent/network, despite
  BACKLOG's own task text naming both — see `capabilities.config.mjs`'s header comment for the full
  citation trail (Task 29e's explicit human scope cut; the 2026-12-07 two-single-agent-networks
  addendum) before reopening either.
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
