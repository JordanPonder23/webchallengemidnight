# SPEC-GAP-ANALYSIS.md — conformance mapping + revised build plan

Status: **analysis only, no implementation code written**. Produced per BACKLOG.md's
"Spec conformance gap analysis" task, now unblocked (`AGENTIC-WEB-SPEC.md` and
`CHALLENGE-REQS.md` are committed). Supersedes that task's text where they disagree —
the task's `[BLOCKED]` tag should be removed and its done-condition is satisfied by this
file.

**Flagged gap in the task's own instructions:** it says to read
`PROJECT-SUMMARY-FOR-FORK.md` for current-state architecture — that file does not exist
in this repo. Used instead, as the closest accurate substitutes: `PRIVACY-ARCHITECTURE.md`
(authoritative design doc), `checkpoint.md` (runbook), and direct inspection of
`pipeline-audit-contract/api-server/server.js`, `vendor-console/`, `auditor-gui/`. If a
`PROJECT-SUMMARY-FOR-FORK.md` is produced later, re-check this analysis against it.

Also committed alongside this file: `SPEC-UPSTREAM-VERBATIM.md` — the real upstream spec
doc (518 lines), fetched via `gh api repos/cognizant-ai-labs/agentic-web/...` at `main`,
2026-12-07. `AGENTIC-WEB-SPEC.md` (144 lines) is a condensed paraphrase of this, not
verbatim — where the two disagree, trust `SPEC-UPSTREAM-VERBATIM.md`.

---

## 0. The one finding that reshapes everything below

Before mapping the checklist: **the spec's own repo (`cognizant-ai-labs/agentic-web`) ships
a complete, Apache-2.0, ready-to-vendor reference implementation** for exactly our scope
option ("agentify a website") — not just a schema description. Fetched and inspected
(cached locally at `/tmp/aw-research`, not yet committed into this repo — see §4 Phase 1):

- `skills/agentify-website/SKILL.md` — a full workflow: inventory the site → design a
  small Neuro SAN network → copy the site + runtime unchanged → write a thin
  `site-actions.js` wrapping the site's real functions as `website_*` tools → build with
  `scripts/build_network.mjs` (HOCON → `.network.json`, with a validator that checks the
  manifest, the bridge, partner URLs, and more) → mount `site.js` in the page → test.
- `skills/agentify-website/runtime/` (~31 files: `engine.js`, `kernel.js`, `llm.js`,
  `mcp.js`, `sandbox.js`/`sandbox-worker.js` (Web Worker isolation), `byok.js`,
  `action-bridge.js`, `cruse.js`, `trusted-types.js`, …) — a **generic, site-agnostic
  browser runtime**, copied verbatim into any site (`cp -R SKILL_DIR/runtime <out>/runtime`).
  This already implements spec checklist items 3, 5, 6, 7 (browser orchestration, BYOK
  key handling, deny-by-default, Web Worker + SRI sandboxing) as a reusable artifact —
  it is not something we need to design or build.
- `skills/agentify-website/templates/` — `agent-manifest.json`, `network.hocon`,
  `site-actions.js`, `site.js`, `assistant-section.html`, `bridge/action-bridge.html`,
  `bridge/bridge-actions.js`, `tests/` — the skeleton every agentified site fills in.
- A full worked example at `examples/guesthouse_agentified/` showing the exact shape of
  every artifact: `agent-manifest.json`, the resolved `.network.json`, the source
  `.hocon`, `.well-known/nsdeploy.json` + `.well-known/nsdeploy-agent.json` (discovery
  files), `bridge/`, and a two-site peer-linking demo (`link_labels`, `allowed_peers`,
  consent-card flow for cross-site calls).

**Consequence for "scaffoldable onto other web applications":** we do not need to invent
a generic scaffold — one already exists, is official, and is literally designed to be
dropped onto *any* website ("given a local site folder or a public URL"). Re-implementing
a second one would be redundant and a weaker "Technological Implementation" story (the
judging criterion explicitly rewards *effective use of the spec*, not reinventing it).
Our genuinely novel, shareable contribution becomes narrower and sharper: **a
`site-actions.js` pattern (plus the supporting browser-side signing module) for wrapping
a consensus-enforced, ZK-backed write-authorization system as agent tools** — something
the stock templates (written for ordinary CRUD sites like a guesthouse or pizzeria) do not
address at all. That — not a competing runtime — is the "reusable component" bonus
(CHALLENGE-REQS.md item 11) and the most honest "Quality of the Idea" claim we can make.

This replaces the answer given earlier in this conversation (generic chain-agnostic
scaffold *package* + Midnight reference app as two separable things we build). The
better-grounded version: **vendor the official scaffold as-is; our own reusable artifact
is the chain-backed identity/signing adapter used as one site's `site-actions.js`**,
written so another Midnight (or any ZK-chain) project could lift the same pattern. Net
effect on scope is the same spirit the earlier answer wanted (reusable, not hardwired)
but grounded in what actually exists upstream rather than a parallel invention.

---

## 1. Conformance checklist — spec requirement → what exists → gap

### 1.1 `agent-manifest.json` (spec §2, checklist item 1; CHALLENGE-REQS.md item 1)

**Requires** (verbatim, `SPEC-UPSTREAM-VERBATIM.md` §2/§8): public GET, CORS enabled, at
least one network with `name`, `front_man`, `hocon`; LLM router metadata; peer policy.

**Exists:** nothing yet in this repo. `vendor-console/server.js` and `auditor-gui/server.js`
are plain static/API servers with no manifest route.

**Gap, smallest honest change:** use `scripts/build_network.mjs` (vendored, §4 Phase 1) to
generate it from a `.hocon` + manifest template we write once the network is designed
(§3). Not hand-authored JSON — the generator is the validated, officially-tested path.
CORS: `scripts/serve_site.mjs` already sends the required header; our production server
(api-server or a thin static host in front of vendor-console/auditor-gui) needs the same
header on this one route at minimum.

### 1.2 Network definition JSON — Neuro SAN schema (spec §2/§3, item 2)

**Requires:** a resolved, data-only JSON network definition at the location the manifest
declares.

**Exists:** nothing. But `examples/guesthouse_agentified/tidewhistle_guesthouse.network.json`
gives the real, validated shape (fetched and inspected): `metadata`, `llm_config`,
`max_steps`, `cruse`, `link_labels`, `commondefs.replacement_strings`, `tools[]` (each
tool = one agent: `name`, `function.description`, `function.parameters`, `instructions`,
`tools` = either `website_*` action names or a peer network URL).

**Gap:** write our `.hocon` source (not the `.json` by hand — the build script compiles
it and runs the official validator, which checks far more than we could cheaply
re-implement: unused/unlisted `website_*` tools, oversized instructions, missing models,
manifest mismatches, bad partner URLs, misplaced bridge files). This directly replaces
BACKLOG's "Conforming agent-network descriptor" task's plan to write our own generator +
validator from scratch — use theirs, write only the domain content.

### 1.3 Browser runtime (spec §8 item 3; CHALLENGE-REQS.md item 2)

**Requires:** JS orchestration, tool calls, linked-site loading, in a normal browser.

**Exists:** `vendor-console/public/signing-browser.js` and `auditor-gui/public/signing-browser.js`
already prove the exact prerequisite capability the spec wants generalized — browser-side
WASM/crypto execution with keys that never leave the browser — but neither page runs an
agent network; they're plain forms wired to `app.js` → `api-server`.

**Gap:** vendor `skills/agentify-website/runtime/` unchanged (its own rule: "Never change
the original site or the runtime files") into `vendor-console/public/runtime/` (and/or a
new standalone agentified bundle — see §3 for which page(s)). This replaces BACKLOG's
"Browser runtime" task's plan to build an entry point from scratch — that task becomes
"mount the vendored runtime + our `site-actions.js`," a much smaller task.

### 1.4 Peer-site interaction (spec §4, item 4; CHALLENGE-REQS.md item 5)

**Requires:** retrieve + instantiate a peer's declarative network in the caller's
browser; caller's router/keys govern, never the peer's.

**Exists:** nothing — no peer site exists yet in this hackathon scope.

**RESOLVED, 2026-12-14 (human decision, live conversation).** Re-pulled the live upstream
spec to check this against reading drift: it now frames live second-origin loading under an
explicit "MVP Interoperability Checks" section ("after user approval, load an exact named
network from a second origin and run it locally in the caller's browser") — reads as closer
to reading (b) than (a) below. **Action item, not yet done:** the upstream doc's section
numbering/terminology ("Front agent" as a defined term, a named "MVP Interoperability
Checks" section) does not match our 2026-12-07 `AGENTIC-WEB-SPEC.md`/
`SPEC-UPSTREAM-VERBATIM.md` captures — the spec has moved since capture. Re-fetch and
re-diff the full file before the browser-runtime task is called done, per this project's own
"spec changes frequently" rule; do not build against memory of this gap-analysis entry alone.

Original two readings, for context:
  - **(a) Minimal-conforming reading:** peer-loading capability only needs to exist in
    the runtime (it already does, vendored) — no live second-site demo required.
  - **(b) Stronger reading for judging:** "Quality of the Idea" rewards demonstrating the
    actual interop, and the official examples make a two-site demo (guesthouse ↔ harbor
    tours ↔ pizzeria) look like the intended showcase, not an edge case.

**Decision: build the real thing, not a stub.** `vendor-console` (port 3200) and
`auditor-gui` (port 3100) are already two separate origins, each already publishing a real
agent network (`pipeline_vendor_assistant`, `pipeline_auditor_assistant`) with CORS-enabled
manifests — there is no need for a throwaway third "stub" site. Direction: **vendor-console
is the caller, auditor-gui is the peer.** Flow: human drives vendor-console's front_man
through a signed submission, then (one consent step, per spec §6's required third-party-
origin consent mechanism) the front_man retrieves and instantiates auditor-gui's real
network live in the vendor page to get an independent on-chain re-verification — real
agent-to-agent interop, no private content crossing the boundary (already
`PRIVACY-ARCHITECTURE.md`'s deny-by-default shape; the descriptor task just needs to name
the allowed fields explicitly). The vendored runtime's `remote.js`/`mcp.js`/`engine.js`
already implement generic peer retrieval/execution — this is wiring, not new protocol code.
Symmetric (auditor-calls-vendor) explicitly deferred, not built, to keep scope to the
deadline.

### 1.5 BYOK / LLM key configuration panel (spec §5, item 5; CHALLENGE-REQS.md item 4, optional)

**Requires:** keys stay browser-side, attached only to the selected router, never leak
into manifests/prompts/actions/traces/peer requests.

**Exists:** the project's existing house rule ("no server-side keys," per
`PRIVACY-ARCHITECTURE.md` and the Jubjub signing flow) is philosophically identical, but
for an LLM router key, not a chain key — no code for it yet.

**Gap:** the vendored runtime's `byok.js`/`otari-connect.js`/`openrouter-connect.js`
already implement this; it is config, not new code, modulo picking which router(s) to
offer (see §5 open decision — Otari vs. generic OpenRouter/BYOK).

### 1.6 Deny-by-default private context (spec §6, item 6)

**Requires:** private data separate from chat; explicit allow-list for cross-site fields.

**Exists:** directly, strongly aligned already — `PRIVACY-ARCHITECTURE.md` §1/§8: real
content never touches any public artifact, only a `persistentCommit` fingerprint;
auditor access is a separate, explicitly-granted thing from verification. This is the
same *shape* of rule the spec states, just already enforced one layer deeper (at the
chain-circuit level, not just the runtime's private-context rule) — our story here is
stronger than the spec's floor, which is a genuine, citable differentiator.

**Gap:** none structurally; just needs the `website_*` action definitions (§3) to not
leak anything from `privData`/task detail fields into instructions or into what a peer
site's request could extract — a concrete review item for whoever writes
`site-actions.js`.

### 1.7 Coded-tool sandboxing (spec §6, item 7)

**Requires:** isolated Web Worker, SRI verification when a digest is supplied, never
execute undeclared peer code.

**Exists:** nothing custom — not needed. The vendored `sandbox.js`/`sandbox-worker.js`
already implement this; we are not writing coded-tool bundles for this hackathon scope
unless §3's design calls for one.

### 1.8 CHALLENGE-REQS.md items 6–8 (description, video, screenshots)

Not a code gap — production tasks, unblocked once the above exist. Carried forward as
BACKLOG's existing "Demo seed + storyboard" task, lightly amended (§4).

### 1.9 CHALLENGE-REQS.md items 9–10 (Otari)

Open decision, not yet made — see §5.

---

## 2. What "scaffoldable onto other web applications" now concretely means

Given §0's finding, "scaffoldable" has two honest, separately-claimable layers — keep
them distinct in the writeups, don't blur them:

1. **The generic layer (not ours to claim credit for building, but real and worth using
   well):** the vendored `skills/agentify-website` toolchain itself already scaffolds
   onto *any* site. Using it correctly, and documenting that we used it (with attribution
   — Apache-2.0, LICENSE.txt present in the runtime) is part of "effective use of the
   spec," not a weakness.
2. **Our layer (the actual reusable artifact to publish under BACKLOG's "community
   writeup" task):** the `site-actions.js` + browser-signing-module pattern that lets
   *any* chain-backed, circuit-gated write system plug into this toolchain without
   breaking the spec's privacy/irreversibility rules. Concretely this means documenting,
   as a standalone recipe a stranger could follow on a different Midnight project:
   - how to wrap a signed circuit call (`submitTask`-shaped) as a `website_*` action that
     respects `site_actions.md`'s "refuse by returning, not throwing" and "one read-only
     check before an irreversible action" rules (maps naturally onto: dry-run the
     DUST-fee/eligibility check read-only, then the real signed submit);
   - how an agent-held Jubjub key plugs into the runtime's BYOK slot conceptually (it's a
     *different* key than the LLM router key — the spec's BYOK is about the LLM
     credential; our chain identity key is a second, independent credential the runtime
     doesn't know about and doesn't need to — keeping these unconflated is itself a
     finding worth writing up, since it's an easy thing for an implementer to get wrong).

This is also the honest answer to "I'm not sure exactly what the use case will be" — the
use case does not need to be nailed down up front. The design decision that makes it
scaffoldable is keeping the chain-identity/signing logic in a boundary (`site-actions.js`
+ one small signing module) separate from the vendored generic runtime, so swapping it
for a different chain-backed app later means replacing that one boundary, not any of the
vendored files.

---

## 3. Network design sketch (for the human checkpoint the official skill itself requires)

The skill's own workflow (`SKILL.md` step 1) requires a human checkpoint on the inventory
and proposed design before building — flagging this now rather than deciding silently:

- **Two agents, not one**, mirroring BACKLOG's own prior "minimum viable set" language and
  the spec's natural site/role split:
  - **Vendor Agent** — tools: `website_submit_task` (irreversible: wraps the real
    Jubjub-signed `submitTask` circuit call), `website_check_task_status` (read-only).
  - **Auditor Agent** — tools: `website_audit_task` (independent on-chain re-verification
    via `/api/audit/tasks/:taskId`), `website_disclose_task` (the role-gated
    `/api/tasks/:taskId/disclose` path).
  - Matches the skill's own default rule: "one front agent... add a specialist only for
    separate knowledge, a separate system, or a separate workflow" — vendor submission and
    auditor re-verification are genuinely separate credentialed workflows per
    `PRIVACY-ARCHITECTURE.md` §8, so two agents is the honest reading, not over-design.
- **Which real page(s) host this:** recommend `vendor-console` and `auditor-gui` each get
  their own mounted assistant (two agentified sites sharing one network definition's
  intent but scoped per role), rather than inventing a third "agent playground" page from
  scratch as BACKLOG's "Browser runtime" task currently describes — reuses real pages
  that already exist and are real, credentialed surfaces instead of a new demo-only shell.
- **Irreversible-action handling for `website_submit_task`:** per `site_actions.md`'s
  pattern, needs one read-only pre-check (eligibility/whitelisted-contractor + DUST-budget
  check, both of which already exist conceptually per `dust-policy.js` and the
  `approvedContractors` check) before the signed submit — this is new glue code, not new
  business logic.

---

## 4. Proposed revised build order (propose only, per this task's own rule — human untags)

Supersedes BACKLOG.md's task shapes where noted; does not delete BACKLOG.md, matches this
project's "amendment note, not rewrite of history" convention.

**Phase 0 (unchanged):** Task 1, Fork baseline. Do this regardless, first.

**Phase 1 — vendor + inventory (new, small, mechanical):**
- Commit `skills/agentify-website/{runtime,scripts,templates,references}` verbatim
  (Apache-2.0, attribute in a NOTICE or README line) from `cognizant-ai-labs/agentic-web`.
- Run the skill's own "inventory the site" step against `vendor-console/` and
  `auditor-gui/` (§3's sketch is a draft of this, not the final checkpoint).

**Phase 2 — identity/signing boundary (replaces "Agent identity adapter" task, narrower scope):**
- Build the small signing module exactly as BACKLOG already specified (Jubjub keypair,
  `callerKey`, digest-sign-nonce, parity-tested against `fast-verify.js` and the real
  browser signing path) — but its *consumer* is now `site-actions.js`, not a bespoke
  "agent playground," which is a scope reduction, not an addition.

**Phase 3 — network + manifest (replaces "Conforming agent-network descriptor" task):**
- Write `.hocon` + manifest from the templates per §3's design, build with
  `build_network.mjs`, fix every validator error/warning (free mechanical conformance
  checking we don't have to write ourselves).

**Phase 4 — mount + test (replaces "Browser runtime" task, narrower scope):**
- Copy runtime into both pages, write `site.js`/`assistant-section.html` per page, run
  the skill's own test templates + `build_network.mjs --check`.
- §1.4 RESOLVED 2026-12-14: build the real peer-call demo, no stub. vendor-console's
  front_man retrieves + instantiates auditor-gui's real network live (consent-gated) for an
  independent re-verification step. See §1.4 for full detail and the re-diff action item.

**Phase 5 onward (unchanged in spirit):** Deployment spike, Demo seed + storyboard,
Community writeup — the writeup task gets sharper scope per §2 (publish the
identity-adapter pattern, not a redundant runtime).

**Debug endpoint lockdown task:** unaffected by any of the above, can run any night as
BACKLOG already notes.

---

## 5. Decisions needed from a human (not guessed)

1. **Otari or not** (CHALLENGE-REQS.md items 9–10, bonus but needs an early yes/no — the
   official example manifest defaults `llm_router.base_url` to Otari). Using it banks a
   bonus checklist item and (per the example) is the path with zero extra runtime code
   (`otari-connect.js` already vendored); not using it means picking/wiring a different
   default router (e.g. OpenRouter, also vendored as `openrouter-connect.js`) and losing
   items 9–10. No code blocks on this — just needs a choice before Phase 3's manifest is
   finalized.
2. **§1.4's ambiguity — RESOLVED 2026-12-14**: build the real peer-call demo using the two
   existing sites (vendor-console calls auditor-gui), not a stub. See §1.4.
3. **§3's two-agent network design** — this doc's recommendation, not yet a human
   checkpoint per the skill's own required workflow step.

---

## Addendum, 2026-12-07 (second session — live design conversation, not a correction)

§3 is superseded by what was actually built, not by a correction: each real page got
its own **single-agent** network (`pipeline_vendor_assistant` on vendor-console,
`pipeline_auditor_assistant` on auditor-gui) rather than one two-agent network — matches
the skill's own "one front agent per site" default more directly than this doc's
original sketch. Decision 3 above is resolved by this; decision 1 (Otari) was also
resolved during implementation (used as the default router in both manifests) but
should be treated as confirmed-in-practice, not a deliberate human sign-off, until the
human explicitly says otherwise. Decision 2 (peer-site stub) is still open — not built.

**New design thread, likely bigger than anything above:** a live conversation about
making the business layer (not just the scaffold layer, §2 already covered that)
industry-agnostic — swap the Compact contract, keep the agent runtime. Full design is
`graphs-diagrams/09-contract-aware-generator-proposed.html`, now a real BACKLOG task
("Contract-aware site-actions generator"), queued early per explicit human direction.
Summary for anyone reading just this file: a build-time generator reads a compiled
contract's own `contract-info.json` (every circuit's name + typed arguments — already
machine-readable today) and produces a *draft* `site-actions.js`/manifest, instead of a
human hand-writing one per contract from scratch. The explicit, non-negotiable
constraint carried over from this session's own `site-actions.js` work: this is a
build-time codegen step with four required guardrails (allowlist, human-assigned
effect/description, automatic stripping of identity/signature arguments, a mandatory
paired read-only check for anything irreversible) — never a runtime
`call_any_circuit(name, args)` dispatcher. If this gets built, it would retroactively
become the "right" way Phase 3 (§4 above) should have been done — but the hand-written
`vendor-console`/`auditor-gui` pair stays as the validation fixture (a contract whose
correct answer is already known), not something to throw away.
