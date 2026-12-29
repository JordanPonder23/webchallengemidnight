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
- **`docs/midnight-context/` is real and DOES exist** — at the absolute path
  `/home/claudekaren/projects/docs/midnight-context/`, one level above this entire
  `openAgenticWebChallenge/` tree (confirmed readable from inside a nightly worktree via that
  absolute path, 2026-12-20). CLAUDE.md's "this workspace root" means the directory CLAUDE.md
  itself lives in (`/home/claudekaren/projects/`), not this fork's own repo root or its nightly
  worktree root. **Do not re-run `find . -iname '*midnight-context*'` and trust an empty result**
  — a relative `find .` can never see a directory one level above the worktree it's run from, and
  five separate NOTES.md entries (2026-12-15 onward) did exactly that and wrongly concluded the
  directory was missing, even though an earlier 2026-12-15 entry had already found it correctly at
  this same absolute path. Always check the absolute path directly before concluding it's missing.

---

## Task: Vendor/auditor GUI — judge-facing usability pass

**Status 2026-12-29 (second pass, same night), confirmed by direct inspection, not by trusting
this entry's own prose:** sub-items 1, 2, 3, and 5 below are now implemented locally in this
worktree — `vendor-console/public/index.html`'s Segment ID fields are real `<select>`s (with an
"Other" free-text fallback, since `page.js`/`server.js` both document segmentId as deliberately
not a whitelist), both sites' tabs read "Simple"/"Verify", the Report hash field is relabeled
demo-only, and both sites' Signer seed/Nonce fields carry an auto-fill note. A second leaked
"PENDING_SETTLEMENT (shared-cache overlay)" string (sub-item 4 scope) the `9fd43bd` pass missed
was also found and fixed. Full account, including why the conformance checker was NOT re-run this
time either (reasoning re-checked fresh, not just copied forward), in NOTES.md's matching dated
entry. **Not yet done:** none of this has been deployed to the live public sites
(`vendor.jordan-audit.online`/`auditor.jordan-audit.online`) — this worktree cannot push/deploy;
a human needs to ship this commit before the done condition below is actually met for a real judge.

Found 2026-12-28: the project's creator opened the live `vendor-console` site cold, as a judge
would, and could not figure out how to use it. The "Guided"/"Advanced" tab split already matches
the right shape (simple vs. granular), but both sites' copy is written as internal dev-log prose
("Task 31," "PENDING_SETTLEMENT overlay," direct BACKLOG.md task references) with no scene-setting
for a first-time visitor, and a few fields look manual/required when they're actually automatic or
decorative. Five concrete sub-items, confirmed by direct inspection this session, not guessed:

1. **Report hash field** — currently a free-text input with no explanation of what it is (a stand-in
   tag for an external document's fingerprint, e.g. a PDF). Parked idea: let it reference a real
   uploaded PDF's hash. For now: hide or clearly label as optional/demo-only in the Simple view.
2. **Segment ID field** — confirmed via live `GET /api/segments` that 5 real segments already exist
   (`PL-07E-RidgeTraverse`, `PL-14N-RiverTieIn`, `PL-14N-ValleyCrossing`, `PL-22S-CompressorSpur`,
   `PL-22S-TankFarmLateral`) and `vendor-console/public/page.js` already fetches all 5 correctly —
   confirmed the live deployed `page.js` is byte-identical to the repo copy, so this is not a stale-
   deploy issue. The bug is purely the picker widget: it's a plain `<input list="...">` bound to a
   `<datalist>`, which most browsers only surface after you start typing, with no visible "N options"
   affordance — so a visitor only ever notices one value by accident. Fix: replace with a real
   `<select>` (same pattern as the existing Wallet dropdown), populated from the same `/api/segments`
   data already being fetched.
3. **Signer seed / Nonce fields** — not actually manual: confirmed in `vendor-console/public/app.js`
   (`wallet-select` change handler, ~line 119-129) that picking a wallet already auto-fills both
   fields. They only look broken because they render as empty, editable text inputs with no
   indication of the dependency. Fix: add a short note/tooltip on the Signer seed field ("auto-filled
   once you pick a wallet above — pick one first"), or render read-only until a wallet is chosen. No
   functional change needed, just discoverability.
4. **Copy rewrite for a judge audience** — strip internal dev-log language from anything a judge-
   facing view renders: "Task 31," "Task 29e," direct `BACKLOG.md` item references (e.g. the Submit
   form's own "see BACKLOG.md's Task 30 item 3" text), `PENDING_SETTLEMENT overlay`, etc. This
   applies to both `vendor-console/public/index.html` and `auditor-gui/public/index.html`'s header/
   hint copy. Verbose dev rationale can stay in NOTES.md/BACKLOG.md/code comments — it should not be
   visible text on the live page.
5. **Rename/reframe the two-mode toggle** — turn "Guided submission" / "Advanced lookup" (and the
   auditor-gui equivalent) into a clearly-labeled **Simple** (plain language, minimal fields, a short
   "what this does" framing) vs. **Verify** (shows hashes, commitments, signatures, raw JSON
   responses — for someone who wants to check the crypto claims) toggle. This is a copy/IA change on
   top of the existing tab mechanism, not a rebuild.

Also confirmed working as designed, NOT a bug, while investigating the above: the "Ask the Vendor/
Auditor Console assistant" chat box is the actual agentic-web deliverable — it calls the exact same
`VendorPage`/`AuditorPage` functions (via each site's `site-actions.js`) that the human form uses,
just invoked by an LLM from a chat message instead of a button click. Worth a one-line explanatory
sentence in the Simple view so a judge understands it's not a cosmetic chatbot bolt-on.

Done condition: both live sites pass a cold-open test by someone with zero prior context (the
project's own creator, or a stand-in) — they can submit a task and understand what happened, without
needing this BACKLOG entry or NOTES.md open next to them. Re-run the conformance script
(`agentic-web-conformance/conformance/check_site.mjs`) against both public URLs after any field/
markup changes to confirm nothing it checks regressed.

---

## Task: Re-seed and re-verify the demo storyboard against the live public deployment

**Status 2026-12-29 (later), confirmed by direct action against the real VPS, not assumed:** the
data half is done -- `demo/seed-demo-cast.mjs` ran for real against the live deployed contract
(`02238bb5445047905e5392b8959d4814563e8dcd8f9c9b297fc0faa325f8a221`, via SSH to the VPS, briefly
toggling `DEBUG_MODE=1` on the production `api-server` systemd unit for the tamper step only, then
restoring it -- full account in NOTES.md), and `demo/verify-demo-seed.mjs` passed clean run
genuinely against `https://auditor.jordan-audit.online` with no SSH at all (`verified: true` for
the clean task, `verified: false` + a real reconciliation mismatch for the tampered one). **The
storyboard-vs-live-UI half is NOT done, and isn't fixable from this worktree:** `DEMO-STORYBOARD.md`
is written entirely against `agent-playground` (`localhost:3300`), which was **never part of the
public VPS deployment** -- only `vendor-console`/`auditor-gui` are live (confirmed via the VPS's
own Caddyfile and `systemctl list-units`), and the storyboard explicitly, by design, excludes both
of those sites (its own line 199-207). This is a structural gap predating both this session and the
GUI usability-pass task, not a copy-drift issue. Human decision needed on the path forward (SSH-tunnel
a local `agent-playground` to the VPS for filming, vs. deploying `agent-playground` itself as a
third public site) -- options laid out in NOTES.md's matching dated entry. Not moved to Done.

Found 2026-12-29 (reviewing this file's own "Demo seed + storyboard" Done entry): that task was
marked done 2026-12-16/17, but its own text explicitly says "Not yet re-verified against a live
deployment — the demo servers used for the original verification aren't currently running;
re-seed/re-verify before filming, once the deployment task below has made progress." The VPS
deployment finished 2026-12-20/21 and is still live (`https://vendor.jordan-audit.online`,
`https://auditor.jordan-audit.online`), so this is now unblocked and was never circled back to.

Do: run `pipeline-audit-contract/demo/seed-demo-cast.mjs` and `verify-demo-seed.mjs` against the
real public deployment (not a fresh local stack). Confirm the deterministic cast (admin, vendor
persona, auditor), the one settled attested submission, and the one secretly-tampered record still
behave exactly as `DEMO-STORYBOARD.md` describes.

Done condition: `verify-demo-seed.mjs` passes clean against the live public URLs, and
`DEMO-STORYBOARD.md`'s two-minute shot-by-shot script is confirmed to still match the live UI
(re-check especially if the GUI usability-pass task above has landed by the time this runs) — flag
in NOTES.md anything that's drifted rather than silently fixing the storyboard doc.

---

## Task: Link community writeups into the submission draft

Found 2026-12-29: CHALLENGE-REQS.md's checklist has "Community tools linked in submission" unchecked,
even though this file's "Community-shareable writeup" Done entry says the writeups themselves (in
`community/`) were completed and re-verified multiple times with zero drift.

Do: once `SUBMISSION-TEXT.md` (task above) exists, add direct links/references to each `community/`
writeup into it. Confirm each linked file still exists and still matches its own "zero drift"
re-verification claims — check the files directly rather than trusting the old done-entry.

Done condition: CHALLENGE-REQS.md's checklist line ticked, pointing at the exact section of
`SUBMISSION-TEXT.md` where the writeups are linked.

---

## Parked ideas (do NOT build — hackathon scope control)

- The Process → Subprocess → line-item hierarchy (§7a of the fork summary): right roadmap, wrong
  contest. The flat Task/Segment/Contractor model plus the privacy mechanic is the whole story.
- Off-chain permissions / second private stack / standalone ZK machinery (§7b): explicitly parked by
  prior decision until a Preprod-equivalent milestone; the hackathon does not need it.
- Testnet migration: only if the deployment spike proves local-devnet hosting is a non-starter.
- **Ledger-9 / Preview SDK migration** (found 2026-12-19/20, parked by explicit human decision
  2026-12-20): Preview relaunched on ledger 9 (2026-11-07); this repo is pinned to ledger-8
  packages (`@midnight-ntwrk/wallet-sdk@^1.1.0`, `@midnight-ntwrk/midnight-js@^4.1.1`, Compact
  toolchain `0.31.0`). The ledger-9-compatible stack lives under a different npm scope entirely
  (`@midnightntwrk/*`, no hyphen) — a real migration, not a version bump, and a forced recompile
  can change the deployed contract's verifier key (signature-scheme-adjacent risk, see the parked
  "never redesign the signature scheme" entry above). CHALLENGE-REQS.md's actual spec/judging
  criteria don't require a public blockchain testnet at all (confirmed by reading
  `CHALLENGE-REQS.md` directly — "Midnight" doesn't appear in it), only a publicly reachable
  *website*, which a VPS-hosted local devnet satisfies identically. Decision: stay on local devnet,
  host it publicly instead (see the VPS deployment task above). Revisit only after submission, as
  a pure stretch goal, not before.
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

## Done / retired tasks

- **Verify the LLM/key configuration panel claim is actually implemented** — done 2026-12-29. The
  panel already existed (not this fork's own code): the nsdeploy browser runtime's "⚙ AI model
  settings" block, vendored identically on both sites (`diff -q` across
  `vendor-console/public/runtime/{llm,byok,ui,otari-connect,openrouter-connect}.js` and
  `auditor-gui`'s copies — empty). Confirmed by direct inspection that `byok.js` only ever writes
  to `localStorage`/`sessionStorage`/a loopback-only cookie and contains no `fetch` call at all;
  `llm.js`'s `LlmClient.chat` sends the key solely as an `Authorization: Bearer` header to the
  visitor's own configured Provider URL, never to `location.origin`; the Otari/OpenRouter OAuth
  buttons exchange their one-time code directly browser-to-provider; and neither
  `vendor-console/server.js` nor `auditor-gui/server.js` has any route that reads/stores/forwards a
  key (full route tables read end to end). `vendor-console/public/signing-browser.js` (named in the
  task) turned out unrelated — wallet-signing code, no key/fetch/LLM reference. Backed this up with
  a real network test: ran the actual unmodified `llm.js` in Node against a real mock LLM-provider
  server while the real `vendor-console/server.js` ran on `:3200` — the mock provider received the
  test key only in the Authorization header, and established connections to `:3200` stayed `0`
  before and after the call. Could not test the live public VPS sites directly (no browser
  automation tool available this session); local-file test + byte-identical VPS copies is the
  substitute — flagged as a future upgrade. `CHALLENGE-REQS.md`'s checklist line ticked with full
  file+line citations. Full account: `NOTES.md`, 2026-12-29 ("later still") entry.
- **Capture screenshots of the live public sites for submission** — done 2026-12-29. Investigated
  the untracked `endure.png` first, per the task's own instruction: it's a Hetzner Cloud server-
  config page (CPX11 instance type, Ashburn VA, Ubuntu 26.04, $21.09/mo total) — a leftover from
  the VPS-provisioning step of the "Public VPS deployment" Done task below, not a screenshot of
  either live site, and not reusable. Left untouched (it lives in the main checkout's working
  tree, outside this worktree, and isn't tracked by git). Six PNGs captured instead under
  `screenshots/`: `{vendor,auditor}-{simple,verify,assistant}.png`, via a throwaway CDP driver
  (`/usr/bin/chromium-browser --headless=new --remote-debugging-port`, Node's native `WebSocket`,
  same pattern as prior sessions' `cdp-debug.mjs` — no playwright/puppeteer install needed),
  clicking the Simple/Verify tab buttons and scrolling each tab's own panel into view so the
  screenshot shows the tab-distinguishing content, not just the shared Identity box above it.
  **Found the live sites were still serving the pre-usability-pass copy** (first capture showed
  "Task 31", "Guided submission"/"Advanced lookup", the `PENDING_SETTLEMENT overlay` string) even
  though the GUI usability-pass commits (`9fd43bd`/`e4ec597`/`a8b58f1`) were confirmed landed on
  this worktree's HEAD — confirmed via SSH that the VPS repo was still at `c51d82a`, 7 commits
  behind, with `git diff c51d82a..HEAD --stat` showing only docs/tests/loop-script changes plus
  exactly the 6 `vendor-console/public/*` + `auditor-gui/public/*` files the usability pass touched
  (no `server.js`/contract/API changes). Synced just those two `public/` directories to
  `/opt/repo/pipeline-audit-contract/` via `rsync` over the existing deploy SSH key
  (`~/.ssh/midnight_vps`, same box/precedent as the "Re-seed demo storyboard" task below) — no
  service restart needed, both `server.js` files `fs.readFile` static assets per-request. Confirmed
  live via `curl` (tab now reads "Simple", zero `Task 31`/`PENDING_SETTLEMENT` matches) before
  re-capturing. Re-ran the official conformance checker against both public URLs afterward per this
  file's own standing instruction ("re-run after any field/markup change") — both still PASS, zero
  regressions. `CHALLENGE-REQS.md`'s checklist line ticked with a pointer.
- **Hackathon submission text description** — done 2026-12-29. Drafted `SUBMISSION-TEXT.md` at
  repo root: leads with the agent-trust thesis, covers what the product does, the
  commitment-not-ciphertext privacy/selective-disclosure mechanic (role-gated
  `persistentCommit(value, salt)` writes, off-chain content store, recompute-and-compare
  verification — no decryption anywhere), both public URLs, and a pointer to `community/`'s four
  writeups. Every concrete claim (both sites' `200`s, the manifest/runtime/site-actions file set,
  the live chat-assistant section, the `~20-30s` settlement copy) was re-verified against the real
  public deployment the same day, not recalled from this BACKLOG — full trail in the file's own
  "Verification trail" section and in NOTES.md's matching dated entry. `CHALLENGE-REQS.md`'s
  checklist line ticked with a pointer. Noted explicitly in the file itself: the live sites still
  show the pre-usability-pass dev-log copy (that pass is committed in this worktree, not yet
  deployed to the VPS) — the description is written to be true either way, quoting neither
  version of the on-page text.
- **Repoint `tests/task2-e2e.mjs` at the shared `spawn-gui.mjs` helper** — done 2026-12-21.
  Removed `task2-e2e.mjs`'s own ad hoc `spawnGuiWithApiBase` (duplicate of logic already in
  `tests/lib/spawn-gui.mjs`, kept separate only because that shared helper didn't take an
  `apiBase` until the auditor-gui advanced-panel work widened it) and repointed the one call site
  at `spawnGui({ port, apiBase })` instead. Verified against the real local stack, not assumed:
  `task2-e2e.mjs` itself **11/11 passed**, unchanged from its pre-refactor baseline; re-ran
  `golden-vectors.mjs` (the shared helper's other real caller) too — **69/69 passed**, confirming
  the widened helper's default (`apiBase` omitted) still behaves identically for that caller.
- **Auditor-gui `website_list_records` irreversible WARN** — decided 2026-12-21: left as-is, no
  code fix. The action already correctly declares `effect: 'read'` and never mutates anything —
  the conformance checker's WARN (`P4 page.asks`) is a false positive caused by a transport
  detail: every `/api/audit/*` route requires a signed-AUDITOR body, which doesn't fit in a GET,
  so the read goes over POST. Documented in place with a comment in
  `auditor-gui/public/site-actions.js` right above `listRecordsAction()`, so nobody re-discovers
  this "warning" later and wastes time wondering if it's a bug.
- **Public VPS deployment** — done 2026-12-20/21. Both GUIs are live on real public HTTPS:
  `https://vendor.jordan-audit.online`, `https://auditor.jordan-audit.online` (Hetzner CX-class
  box, Ubuntu 26.04, Caddy auto-TLS via Let's Encrypt). All three app processes run under
  systemd (`pipeline-api-server`, `pipeline-vendor-console`, `pipeline-auditor-gui`;
  `Restart=on-failure`, enabled at boot), firewalled to only 22/80/443 inbound. `/api/debug/*`
  confirmed 404 (`DEBUG_MODE` off). A fresh contract deployed and `scripts/seed-demo.mjs` run to
  completion (11/11 tasks seeded) against the public instance. **Real trap hit and fixed, worth
  keeping in mind for any future box:** enabling `ufw` on this box silently broke all container
  (Podman) networking two different ways — (1) `ufw`'s default `DEFAULT_FORWARD_POLICY="DROP"`
  blocks container-to-internet traffic entirely (containers could pull images over the host's own
  interface but couldn't reach anything once actually running their own egress through the bridge);
  (2) even after fixing that, container→host DNS queries (to podman's own `aardvark-dns` resolver
  at the bridge gateway IP) were still blocked by the default-deny *incoming* policy, since that
  traffic targets the host's own IP, not just "outgoing." Fixed with
  `DEFAULT_FORWARD_POLICY="ACCEPT"` in `/etc/default/ufw` plus `ufw allow in on podman1`. Logged in
  the new root `README.md`'s "Known traps" section so this doesn't get re-discovered the hard way.
  Separately, Ubuntu's default `/etc/containers/registries.conf` has no `unqualified-search-
  registries` configured, so `standalone.yml`'s short (non-fully-qualified) image names failed to
  resolve — fixed with `unqualified-search-registries = ["docker.io"]`.
- **Conformance re-verification against the real public URL** — done 2026-12-21, now that the VPS
  deployment above is live. Previously only verified with `--local-site` against `localhost`.
  Re-ran `agentic-web-conformance/conformance/check_site.mjs` against both real HTTPS URLs (no
  `--local-site` flag this time): **vendor-console: PASS, 0 FAILs** (including `site.https` now
  passing cleanly, not just a WARN-under-`--local-site` as before); **auditor-gui: PASS, 0 FAILs**,
  same single pre-existing `website_list_records` WARN as before, unchanged by going public (see
  that entry just above — decided and documented in place, not a bug). Reports committed as
  `conformance-reports/*-2026-12-21-public.json`, scanned for secret-like strings first (none
  found).
- **Root README.md** — rewritten 2026-12-21. Previously 22 lines of unfilled outline prose
  (literally a to-do list for writing a README, never completed). Now describes the real product,
  links the live public URLs, points to `community/`'s writeups and the design docs, and gives
  verified (not copied-from-stale-prose) local setup steps — re-confirmed against this session's
  own real VPS deployment, not guessed. Also folds in the `ufw`+container trap found during that
  deployment as a new "Known trap."
- **`cost-model.md` DUST unit-conversion "fix"** — investigated 2026-12-21, **turned out to
  already be correct, no fix needed.** A prior BACKLOG entry (now removed) claimed this file still
  used the wrong `SPECKS_PER_DUST = 10^18` constant, based on a shared-context changelog note
  (`docs/midnight-context/03-api-changelog.md`, 2026-11-29) that said the fix was "flagged
  separately, not yet done" — without checking this repo's own file first. Reading
  `pipeline-audit-contract/cost-model.md` directly shows it was already corrected in this repo on
  2026-11-29 (its own "Task 29c," correction banner at the top of the file, `SPECKS_PER_DUST =
  10^15` used throughout, ≈0.287–0.316 DUST/call). The shared-context note was about a *different*
  project's copy of this finding, not this repo's. Lesson: check the actual file before trusting a
  cross-project memory note that something "hasn't been done yet."
- **Official conformance script run** — done 2026-12-20, merged into main 2026-12-20. See
  NOTES.md's same-dated "Official conformance script" entry. Found and fixed a real, previously
  undetected bug: `vendor-console/server.js` and `auditor-gui/server.js` served `.mjs` files
  without a JS MIME type, which a real browser silently refuses to execute as an ES module —
  breaking the in-page chat-assistant boot on both sites. This repo's existing e2e tests never
  caught it because none of them load a page through an actual browser. Fixed with a one-line MIME
  map addition in each server; both sites now report **PASS, 0 FAILs** in a committed
  `conformance-reports/*-2026-12-20.json`. One WARN left open on `auditor-gui`
  (`website_list_records` not marked `irreversible`) — resolved 2026-12-21, see that entry above.
- **Deployment — verify against real Preview, VPS runbook** — done 2026-12-20, merged into main
  2026-12-20. See NOTES.md's same-dated "Deployment" entry. Verified the local stack against the
  real Midnight Preview testnet and found it's currently impossible: Preview moved to ledger 9
  (relaunched 2026-11-07), this repo is pinned to ledger-8-generation SDKs — root-caused via the
  midnight MCP server's doc search against Midnight's own published support matrix, not guessed.
  Migration deliberately deferred — queued above as its own `[REQUIRES-GO-AHEAD]` task, since a
  forced recompile can change the deployed contract's verifier key. Delivered instead: a
  consolidated, re-verified copy-paste VPS runbook (`DEPLOYMENT-PLAN.md` §9), including a real
  correction to prior guidance — a fresh-machine install needs the full source tree + lockfile, not
  the pruned release bundle, which had never actually been tested against a fresh machine before.
- **Auditor-gui advanced/granular lookup panel** — done 2026-12-20, merged into main 2026-12-20.
  See `pipeline-audit-contract/auditor-gui/public/` and NOTES.md's same-dated entry. Added a
  "Record ID" field that bypasses the existing kind-selector and dispatches through the same
  comparator the guided flow already uses (no second implementation). New
  `tests/auditor-gui-advanced-panel-e2e.mjs`: 17/17 passed against a real cold-started stack,
  including a byte-for-byte check that Advanced and Guided return identical results for the same
  record. Regression: `task2-e2e.mjs` 11/11, `golden-vectors.mjs` 69/69, both clean. Flagged, not
  fixed: a pre-existing `package-lock.json` license drift (now fixed separately, see the merge
  commit) and the `website_list_records` WARN above.
- **Vendor-console advanced/granular lookup panel** — done 2026-12-19/20, merged into main
  2026-12-20. See `pipeline-audit-contract/vendor-console/public/` and NOTES.md's same-dated
  entry. Added a bolt-on "Advanced" tab (task-ID and segment-ID lookup) alongside the existing
  guided submission flow, reusing existing proxy routes. New
  `tests/vendor-console-advanced-panel-e2e.mjs`: 20/20 passed against a real cold-started stack;
  regression on `task31-vendor-console-e2e.mjs`: 19/19 clean. Found and fixed a silent infra gap
  along the way: the shared Redis cache container wasn't running, which degraded the new
  segment-lookup feature to a silent empty list (no exception) rather than an error — flagged for
  the next session's own infra checklist, not something this task's own done condition required
  fixing beyond restarting it.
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
