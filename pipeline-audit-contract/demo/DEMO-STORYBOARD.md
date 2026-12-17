# DEMO-STORYBOARD.md — the two-minute video, beat by beat

BACKLOG.md's "Demo seed + storyboard — make the two-minute video trivial to
shoot" task. Scripts against the REAL browser runtime built for BACKLOG.md's
"Browser runtime" task (`agent-playground/`, NOTES.md 2026-12-16/17 entry),
not the hand-written vendor-console/auditor-gui chat assistants — this is
the one page that instantiates an **agent** identity (not a human-picked
wallet) through `identity-adapter/`, per that task's own done condition.
Every click below is a real element id in `agent-playground/public/index.html`
— see that file if a selector below looks wrong after a future UI change.

**Cast and on-chain state are deterministic** — `demo/seed-demo-cast.mjs`
reproduces the exact same two agent personas (fixed seed strings, see that
file's header) and the exact same two task records every time it's run
against a freshly-seeded stack. Re-run it before any reshoot; it is
idempotent (safe to run twice against the same stack — see its header).

## Why every beat below says "pre-run, then show" instead of "click and wait"

Every real circuit call in this contract — `submitTask`, `proposeOnboard`,
`approvePendingOnboard`, `discloseTaskDetails` (what `compare_record` calls
under the hood) — settles in ~20-30s (NOTES.md §5, "Latency reality"). A
2-minute video has no room for even one live 25-second spinner, let alone
four. So the **operator pre-run** below (do this before you start
recording, not on camera) performs every slow write/disclose once; the
**on-camera actions** are either (a) truly instant — deriving an agent's
keypair from a seed is pure client-side Web Crypto, no chain call at all —
or (b) a deliberate re-click of something already proven, framed as "watch
it confirm" while the camera holds on the result pane that was *already*
populated moments before by the operator pre-run. This is a normal demo-
video technique, not a fabrication: everything shown is a real result from
a real chain call this exact seed script + pre-run produced, just not
captured live, second-by-second, on camera.

## Operator pre-run checklist (do this before recording, not on camera)

1. Confirm the stack is up (`curl localhost:3000/health`, `localhost:9944`,
   `localhost:8088/api/v4/graphql`, `localhost:6300` per NOTES.md §2) and
   `agent-playground`/`vendor-console`/`auditor-gui` are all running
   (`:3300`/`:3200`/`:3100`).
2. Run `node demo/seed-demo-cast.mjs` to completion (several minutes —
   six real on-chain calls at ~20-30s each). Confirms/creates: ADMIN
   bootstrapped, HR onboarded, the Vendor Agent persona onboarded as
   CONTRACTOR, the Auditor Agent persona onboarded as AUDITOR, one clean
   settled task (`owac-demo-clean-01`), one settled-then-tampered task
   (`owac-demo-tampered-01`), and a forced reconciliation pass that has
   already caught the tamper. Read `demo/demo-manifest.json` afterward for
   the exact callerKeys this run produced (should always match the fixed
   seeds — confirms nothing drifted).
3. Open `http://localhost:3300/` (agent-playground) in the browser tab you
   will record. For each of the two agent personas, in order:
   a. Section 1: pick the network (**Vendor Agent** / **Auditor Agent**),
      paste the matching seed from `demo/seed-demo-cast.mjs`
      (`owac-demo-vendor-agent-v1` / `owac-demo-auditor-agent-v1`), click
      **"Generate / derive agent identity"**. Confirm the shown `callerKey`
      matches `demo/demo-manifest.json`'s value for that agent — if it
      doesn't, the seed script and this page have drifted; stop and
      re-check before filming, don't film a mismatch.
   b. Section 3: pick the right capability, paste the matching args (see
      beats below for exact JSON), click **"Invoke"**, and *wait for it to
      actually settle* (up to ~30s) before moving on. Do this once for:
      - Vendor Agent, `submit_task`, `{"taskId":"owac-demo-clean-01", ...}`
        — will report "already existed" (expected; the seed script already
        submitted it) but still exercises the real round trip.
      - Auditor Agent, `compare_record`,
        `{"kind":"task","taskId":"owac-demo-clean-01"}` — leaves the result
        pane showing `"verified": true`.
      - Auditor Agent, `compare_record`,
        `{"kind":"task","taskId":"owac-demo-tampered-01"}` — leaves the
        result pane showing `"verified": false` plus a non-empty
        `reconciliation.mismatchesForThisRecord`.
   Leave this tab open, exactly as it is, with these three result panes
   populated. Do **not** refresh it before recording.
4. Open a **second** browser tab at `http://localhost:3300/` (a second,
   independent agent-identity session in the same page — the panel's state
   is per-tab, not shared) if you want to film the Vendor Agent and Auditor
   Agent side by side instead of re-using one tab and re-deriving the
   identity on camera. Either works; the storyboard below assumes one tab,
   re-deriving each identity on camera (it's instant, so it costs no time
   and makes "two different agents, two different keys" visually explicit).

## The four beats (target: ~95s total, leaves ~25s margin under the 2:00 cap)

### Beat 1 — "An agent submits a signed task report through the browser runtime" (~0:00–0:28)

**On screen:** `agent-playground` (`:3300`), Section 1 and the already-
populated Section 3 result pane from the pre-run.

**Exact clicks (live, on camera):**
1. Section 1: Agent network select → **"Vendor Agent (pipeline_vendor_assistant)"**.
2. Seed field → type `owac-demo-vendor-agent-v1`.
3. Click **"Generate / derive agent identity"**. Instant (no chain call) —
   the result pane shows `callerKey`, `pubKeyX`, `pubKeyY`.

**Narration cue:** "This isn't a human picking a wallet from a dropdown —
an agent is deriving its own cryptographic identity, a Jubjub keypair,
entirely client-side. Its identity *is* this keypair."

**Then (no new click needed — point at the already-populated pane from the
pre-run):** scroll to Section 2's onboarding result (already shows
`✅ Onboarded as CONTRACTOR`) and Section 3's `submit_task` result for
`owac-demo-clean-01` (already shows the signature fields — `pubKeyX/Y`,
`sigRx/Ry/sigS`, `nonce` — and, after `watchTaskSettlement` polled it,
`✅ SETTLED — confirmed on-chain, read back through GET /api/tasks/:taskId`).

**Narration cue:** "HR proposed this exact key for the Contractor role,
Admin approved it — the same two-step onboarding a real vendor employee
goes through, the chain cannot tell the difference. Then the agent signed
and submitted this task report itself: no human touched this step. That
signature is what's checked on-chain, in a zero-knowledge circuit — not a
username and password."

### Beat 2 — "An auditor agent independently re-verifies — ZK verification, no content exposed" (~0:28–0:56)

**On screen:** same tab, switch to the Auditor Agent persona.

**Exact clicks (live, on camera):**
1. Section 1: Agent network select → **"Auditor Agent (pipeline_auditor_assistant)"**.
2. Seed field → type `owac-demo-auditor-agent-v1`.
3. Click **"Generate / derive agent identity"**. Instant — different
   `callerKey` than Beat 1's, same mechanism.

**Then point at the already-populated `compare_record` result for
`owac-demo-clean-01` from the pre-run** (Section 3): the JSON shows
`"verified": true`, `onChainCommitment` and `recomputedCommitment` as
matching hex strings, and — only because this signature just proved the
caller holds the Auditor role — the actual disclosed content
(`current.value.measurements`, the real inspection text).

**Narration cue:** "This is a *different* agent, a different keypair, with
no prior relationship to the vendor agent. It presents its own signed
proof of the Auditor role to the chain — a real zero-knowledge circuit
call, `discloseTaskDetails` — and only after that proof checks out does it
get to see the actual report content. No content ever sits on the chain in
the clear; what's on-chain is a commitment. Anyone without a valid Auditor
signature gets a clean rejection here, not this page."

*(Optional 3-second cutaway, if time allows: briefly show what an
unapproved identity gets — a freshly-generated throwaway seed, same
capability, same args, clean `403`/`ok:false`, not a crash. Not required
for the 2-minute cut; cut it first if running over.)*

### Beat 3 — "The tamper: corruption caught by reconciliation against the on-chain commitment" (~0:56–1:24)

**On screen:** same tab, same Auditor Agent identity (still selected from
Beat 2 — no re-derivation needed).

**Exact clicks (live, on camera):**
1. Section 3: Capability select → **"Auditor Agent → compare_record"**.
2. Args textarea → replace with `{"kind":"task","taskId":"owac-demo-tampered-01"}`.
3. Click **"Invoke"**.

If clicking live, this is a real ~20-30s circuit call — cut away during the
wait (narrate over a static shot of the Section-1/2 panes, or a text
overlay restating the thesis) and cut back to the result. If you'd rather
not wait at all, skip the click and point directly at this exact result
already sitting in the pane from the operator pre-run (step 3.b above) —
either is an honest representation of the same real output.

**Result on screen:** `"verified": false`, `onChainCommitment` ≠
`recomputedCommitment`, and a non-empty
`reconciliation.mismatchesForThisRecord` array — independent corroboration
from a background job that already caught this same mismatch before the
auditor even asked.

**Narration cue:** "Somewhere between submission and now, this report's
stored content was altered out-of-band — the measurement that originally
flagged a wall-loss defect was quietly changed to say nothing was wrong.
The on-chain commitment was never touched, because it can't be: it's a
cryptographic hash of the original signed content. The moment anyone
recomputes it against what's actually in storage, the mismatch is
unmissable — and a reconciliation job already caught it independently, in
the background, before any auditor had to go looking."

### Beat 4 — Close on the thesis (~1:24–1:32)

**On screen:** presenter on camera/voice, or a simple title card.

**Line (verbatim, from NOTES.md §4 — this fork's own strategic thesis):**

> "Agents on the open web can't trust each other's claims. We make agent
> identity cryptographically bound and agent claims privately verifiable —
> demonstrated on the one industry where an unverifiable claim costs
> billions: pipeline integrity."

## What this storyboard deliberately does NOT show

- **Onboarding happening live.** Both agent personas are onboarded by the
  operator pre-run; Beats 1/2 only re-derive the already-onboarded
  identity (instant) and point at the already-settled onboarding result.
  Showing the real `proposeOnboard`/`approvePendingOnboard` pair live would
  cost ~40-60s this budget doesn't have.
- **A fresh `submit_task` settling live.** The clean task is already
  settled by the seed script; Beat 1 shows the *result* of that, not a
  live write. (The optional cutaway in Beat 2 is the one place a genuinely
  fresh, never-before-run call could be shown live, cost permitting — a
  brand-new throwaway identity's rejected attempt, which is fast to narrate
  even if the underlying call itself still takes ~20-30s.)
- **vendor-console / auditor-gui.** Those are real, working, human-wallet-
  driven chat-assistant sites (each already mounts its own
  `pipeline_vendor_assistant`/`pipeline_auditor_assistant` network) but
  they are not the subject of BACKLOG.md's "Browser runtime" task this
  storyboard follows on from — see that task's own scope note on why
  `agent-playground/` is the actual runtime, not a duplicate of either
  site's chat widget. A future, separately-scoped video could show the
  chat-assistant surfaces too; this one stays on-thesis and inside the
  2-minute budget.
- **The optional BYOK/LLM-key panel (Section 4).** Real, built, works —
  just not part of this thesis-critical path; cut for time.

## If something doesn't match when you re-run the pre-run checklist

- `demo/demo-manifest.json`'s callerKeys should be byte-identical across
  every re-run of `demo/seed-demo-cast.mjs` against ANY stack (same fixed
  seeds in, same keypairs out — `identity-adapter`'s own
  `test/parity.mjs` already proves this derivation is deterministic). A
  mismatch means something changed in `identity-adapter/lib/core.mjs`'s
  key-derivation path, not this script — stop and investigate before
  filming.
- If `compare_record` for `owac-demo-tampered-01` ever comes back
  `"verified": true`, the seed script's tamper step silently failed (check
  it was run with `DEBUG_MODE=1` on the target api-server — NOTES.md §6
  rule 3) or a later `scripts/seed-demo.mjs`/reconciliation-adjacent change
  repaired the row (reconciliation is detection-only by design — see
  NOTES.md §5 — so nothing in this repo should ever do that on its own).
  Either way, re-run `demo/seed-demo-cast.mjs` and re-check before filming.
