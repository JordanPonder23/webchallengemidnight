# PRIVACY-ARCHITECTURE.md — The real design

**Status: design doc, 2026-11-29. Nothing in `contract/` or `api-server/`
implemented yet.** This is the write-up a human must read and sign off on
before any of Tasks 24/25/27/28 (as previously scoped in BACKLOG.md)
proceed — those tasks described an intermediate, now-superseded
understanding. This file is the current authoritative description of what
this application is actually supposed to do. If this file and BACKLOG.md
disagree, THIS FILE WINS until a human reconciles them.

Full conversational record of how this was reached: this session's
transcript, 2026-11-29 (not yet copied into NOTES.md — see "Repo cleanup"
below for why that's deliberate, not an oversight).

---

## 1. The thesis, stated once, precisely

The point of using Midnight here is **not** "store our data on a chain" —
every version of that idea (plaintext ledger fields, encrypted ciphertext
on a ledger field) was tried in this conversation and correctly rejected.
Plaintext is a confidentiality violation with no mitigation. Ciphertext on
an immutable public chain is a standing bet that an encryption algorithm
holds forever, with no way to ever retract the bet — a real, named risk
("harvest now, decrypt later") that gets worse, not better, as quantum
computing matures, and is categorically different from the risk a one-way
commitment carries (see Section 4).

The actual thesis: **consensus-enforced write-time authorization, bound to
a tamper-evident fingerprint, with zero recoverable content ever touching
the chain.** Concretely: when someone writes a business record, the write
only succeeds through a circuit that already enforces who is allowed to do
it (today's `approvedContractors`/`members`/`Role` checks). That same
circuit call deposits a commitment — a one-way hash, not the content — onto
the chain. The result is a claim nobody but the chain's own consensus could
have forged: *"a party who was genuinely authorized at that moment produced
exactly this fingerprint."* That claim is not available from a self-hosted
hash log, because whoever controls the server can rewrite their own log.
It's not available from a non-programmable chain either, because there's
no way to bind authorization into the act of anchoring. It requires exactly
what Midnight is: a consensus-replicated, circuit-programmable ledger. This
is the actual justification for using Midnight at all, and it should be
treated as a hard design requirement, not an incidental nice-to-have:

> **The commit call must go through the same access-gated circuit as the
> business write it's attesting to. A bare, ungated "anchor this hash"
> call defeats the entire purpose and should never exist.**

Real content never touches the chain, in any form, forever. This is now a
fixed architectural constant, the same category of decision as "no
plaintext ledger content" — not something to re-derive or soften the next
time a caching or cost question makes putting real data on-chain look
tempting. It will look tempting again. The answer stays no.

---

## 2. Why a commitment is safe to make permanent and public, and ciphertext is not

Worth stating precisely once, since this distinction is the thing that
resolves the apparent contradiction between "genuinely private" and "really
on the chain":

- **Encryption is reversible by construction.** There exists a key that
  turns ciphertext back into the original value. Putting ciphertext on an
  immutable, undeletable public chain means betting that no key, now or in
  any future year, with any future algorithm or hardware (including a
  large enough quantum computer, which breaks RSA/ECC-style public-key
  crypto outright via Shor's algorithm), will ever be able to produce that
  reversal. You cannot take the bet back once the ciphertext is published.
- **A commitment (`persistentCommit`/hash of value+salt) is not reversible
  by construction.** There is no key. Breaking it means brute-forcing a
  high-entropy input against a one-way function — a fundamentally
  different and much harder problem, and one that is NOT meaningfully
  weakened by anything currently known about quantum computing (Grover's
  algorithm gives only a quadratic speedup against brute-force search,
  defended against by a sufficiently large salt/output size — nothing like
  Shor's exponential break of asymmetric encryption).

**CONFIRMED, 2026-11-29 (tested + source-verified, two independent
verification agents):** `persistentHash`/`persistentCommit` compile to
**SHA-256, 256-bit (32-byte) output** — traced compiler → TS runtime →
WASM binding → Rust ground truth (`midnight-ledger`'s
`base-crypto/src/hash.rs`, branch `ledger-9`: `persistent_hash` is literally
`Sha256::digest`; `persistent_commit` is `Sha256(opening || value)`),
corroborated by Midnight's own docs and ZKIR spec. Confirmed exact
signature, also tested by execution: `persistentCommit<T>(value: T, rand:
Bytes<32>): Bytes<32>` — `rand` is a required, exactly-32-byte salt
argument, no other size accepted. `persistentHash<T>(value: T): Bytes<32>`
takes no salt at all and is fully deterministic — confirmed by execution
to always produce the identical output for the identical input, which is
exactly why it's the wrong primitive for hiding a low-entropy value and
`persistentCommit` (salted, confirmed by execution to change output when
only the salt changes) is the right one. Neither function requires
`disclose()` around its arguments or return value, even writing straight
to an `export ledger` field — confirmed by execution with a negative
control (a raw undisclosed witness value correctly still gets rejected,
proving the test harness isn't just silently permissive).

By contrast, `transientHash`/`transientCommit` use a *different* primitive
entirely (Poseidon, `Field` output, explicitly NOT guaranteed stable across
upgrades) — do not confuse the two families; `persistentCommit` is the
only one of the four actually suitable for a commitment meant to last.

**One nuance to keep straight when citing this:** the SHA-256/256-bit fact
is Midnight-sourced (confirmed from real source, cited above). The
"therefore this falls in the Grover-only, not Shor-breakable risk
category" classification is sound, standard cryptography — but it is
**not** something Midnight's own docs or source assert; no Midnight
documentation states a quantum-resistance guarantee or a minimum
recommended salt entropy for `persistentCommit` specifically. Don't blur
that line when this gets cited later — the primitive identity is verified
fact, the security-margin reasoning on top of it is correct general
cryptography we're layering on, not a Midnight claim.

---

## 3. Data model: event-sourced, append-only, versioned

The regular database (not the chain, not Redis) becomes the real system of
record for content. Its schema must be append-only:

- Every write creates a **new row/version** of a record — never an
  `UPDATE` in place. "Current" is a derived view (latest version per
  record id), computed the same way it always has been for ordinary app
  reads.
- Each version row stores, at minimum: `recordId`, `version`, `value`
  (the real content), `salt` (freshly generated per version, see Section
  4), `writerIdentity`, `writtenAt`, and the version's own commit/settlement
  state (see Section 6).
- This is required, not optional, because "proveably unchanged at the time
  of audit" is a claim about *history* — what did this record say right
  after write #4 — not just about current state. Overwriting in place
  destroys the only thing that could ever be checked against an old
  commitment.

## 4. Salt handling

Covered in full above (chat). Summary for the record: generated fresh per
version with a CSPRNG, stored in the same row as that version's value,
never reused across versions, never derived from a master key. Losing a
salt is equivalent in severity to losing the value it protects.

## 5. Scope: what actually gets committed

Only writes that already go through an access-gated circuit (`submitTask`,
`setMemberAccess`, `setProjectInfo`, future Process/Subprocess completion
calls) get a commitment. Internal/derived DB mutations (cache population,
computed aggregate views, admin housekeeping fields with no audit
significance) do **not** get individually committed — committing those
would pay chain cost for something nobody will ever need to audit, with no
offsetting benefit. If a future field's audit-worthiness is unclear, flag
it explicitly rather than default to "commit everything" or "commit
nothing."

## 6. Settlement: durable queue, DUST-budget awareness, batching

Committing is a write operation with a real resource cost (DUST). Design
requirements, in order of how load-bearing they are:

1. **The pending-commitment queue must be a durable DB table, not
   Redis-only.** If it lived only in Redis, a Redis failure would silently
   lose commitments that were never anchored — relocating, not removing,
   the "silently lost forever" risk this whole design exists to eliminate.
   The real content is already safe in the versioned DB (Section 3); the
   queue's job is only to track which versions are *pending settlement* vs
   *settled*, and that tracking itself has to survive a crash.
2. **Every version row has an explicit state**: `PENDING_SETTLEMENT` or
   `SETTLED` (plus the on-chain tx reference once settled). Nothing is
   silently un-anchored without it being visible and queryable that it's
   un-anchored.
3. **Batched flush, reusing a mechanism already proven feasible, not
   theoretical** — Task 20's research (NOTES.md "Task 20") confirmed
   `withContractScopedTransaction` bundles N circuit calls into one
   transaction with a single flat `baseline_cost`, verified against source
   AND against the actually-installed SDK version (`@midnight-ntwrk/
   midnight-js-contracts@4.1.1`). Flushing a batch of pending commitments
   through this is the direct, already-de-risked answer to "persist as
   fast as possible without burning DUST per-write."
4. **DUST-exhaustion handling**: if a flush fails or can't be submitted
   because of insufficient DUST, the queue keeps accumulating (bounded by
   whatever retention policy gets decided — not yet designed) and a
   background process retries once DUST is available again. **Not yet
   verified: DUST regeneration mechanics** — rate, whether it's tied to
   NIGHT holdings, how a process should detect "DUST is currently
   insufficient" versus "this call is just going to fail outright." This
   is foundational to sizing the queue and deciding what "catch up" really
   means operationationally, and must not be guessed. Logged as an open
   verification item (Section 9) before this part of the design is final.
5. **Striking the actual balance (persist fast vs. don't waste DUST) is
   explicitly a tune-by-testing problem, not a formula to derive up
   front** — agreed in conversation; this gets real numbers from running
   the system, not armchair estimation. Don't over-design the flush
   cadence before there's real DUST-cost and arrival-rate data to tune it
   against.

**CONFIRMED, 2026-11-29 (source-verified, `midnight-ledger` branch
`ledger-9`):** DUST generation is continuous/linear, not stepped, and
directly tied to backing NIGHT: `value(t) = min(stars × 8267 Specks/sec ×
t, stars × 5e9 Specks)` while the backing NIGHT UTXO is unspent (genesis
`INITIAL_DUST_PARAMETERS`; live network values are governance-adjustable,
always read live params, don't hardcode these). Key, non-obvious fact:
**time-to-cap is ~1 week regardless of how much NIGHT is held** — rate and
cap both scale with NIGHT amount together, so more NIGHT doesn't fill the
tank faster in relative terms, just gives a bigger tank. No NIGHT
registered for DUST ⇒ zero generation, full stop.

Concrete queue decision rule, straight from the ledger parameters:
`required_fee > cap` → **permanent failure for this identity** (needs more
NIGHT registered, not a retry — don't requeue, surface it); `required_fee
<= cap` and `current_balance < required_fee` → exact retry delay =
`ceil((required_fee - current_balance) / rate_per_sec)` seconds, a real
number, not a guess. Separately, a drafted tx whose declared `ctime` is
older than `dust_grace_period` (3h genesis default) is hard-rejected
regardless of balance — a distinct failure mode from insufficient DUST,
needs its own handling (refresh `ctime` and resubmit, don't just retry
blindly).

**Balance source of truth**: DUST UTXOs are shielded — only the wallet
holding the DUST secret key sees the real spendable balance. The indexer's
`dustGenerationStatus` query gives `generationRate`/`currentCapacity` as an
*upper-bound estimate only* (its own docs: cannot track spent DUST, since
fee payments are shielded) — use the wallet SDK's real balance as ground
truth for the queue's actual go/no-go decision; use the public-ledger-
parameter formula above only when wallet access isn't available.

**A correction to this project's own existing numbers, found along the
way:** `pipeline-audit-contract/cost-model.md`'s "≈0.0003 DUST per call"
conversions are wrong by 1000x — that doc assumed `SPECKS_PER_DUST = 10^18`
and flagged that assumption itself as unconfirmed; the real ledger constant
is `10^15` (confirmed in source, and in Midnight's own docs as an explicit
correction to older material including the tokenomics whitepaper). The real
figure is **≈0.287–0.316 DUST per contract call** (devnet-observed, still
dominated by a hardcoded client-side fee-overhead constant per that doc's
own caveat, not a verified protocol floor) — a material difference for
sizing how much backlog "normal" DUST reserves can absorb.

**Resolved, 2026-12-06:** this was already fixed, same-day as this doc, in
Task 29b/29c (`aad7837`) — `api-server/dust-policy.js`'s
`SPECKS_PER_DUST = 10n ** 15n` is the corrected constant, and
`cost-model.md`'s figures were updated in place throughout. This paragraph
originally (incorrectly) flagged the fix as outstanding; it wasn't, by the
time this doc was written.

Also confirmed: the project's existing "~5 min DUST accrual race" note is
real but mislabeled — there is no protocol-level minimum-wait floor
(accrual is nonzero from essentially the first second after confirmation).
The ~5 min is local-devnet confirmation/indexer-sync latency, which is why
it was observed to vary from under a minute to ~5 minutes across different
runs. Treat it as operational jitter to handle with retry/backoff, not a
constant to design the queue's timing around.

## 7. Reconciliation (detection)

A background job that recomputes `commit(value, salt)` for settled
versions and compares against the chain's actual commitment for that
write. This has to actually run on a schedule — a commitment nobody ever
checks is cryptographically sound and operationally meaningless. Likely
built as an extension of Task 19's existing cache-tagging/dependency
machinery (NOTES.md Part 4 already identified this as the probable right
home), not a new subsystem from scratch. Recovery procedure for a
confirmed mismatch is **explicitly a business decision, not a technical
one** (restore from backup / ask the original submitter to resupply /
accept permanent degradation of that one record) — flag to a human when it
happens, don't pre-decide it in code.

**Amendment, 2026-12-02 (human design conversation, not a correction of
the above):** as shipped (Task 29d), "the chain's actual commitment for
that write" can only ever mean the chain's CURRENT commitment slot for a
record — the ledger overwrites it on every new write, so it retains no
per-version history of its own. That makes Task 29d's pass complete for
the current version only; an older, non-current version that gets
tampered with at rest is invisible to it, even though that version
settled with a real transaction of its own (`settlementTxRef`). Approved
extension, scoped as **Task 29f** in BACKLOG.md: check every non-current
SETTLED version against ITS OWN settlement transaction (fetched by
`settlementTxRef`) rather than the live ledger slot, so a confirmed
mismatch names the exact version index that diverges, not just the
record. Do not re-litigate this design when picking up Task 29f — see
that heading for the full scope.

## 8. Auditor access — corrected model

Not a cryptographic key exchange. There is no encryption anywhere in this
design, so there is no key that "unlocks" anything on-chain. Two distinct,
separately-granted things:

1. **Content access** — a normal authenticated API/role grant to pull
   records (and their per-version salts) from our own content store. Same
   category as any other authorized API client; nothing blockchain-specific
   about it.
2. **Verification** — recomputing `commit(value, salt)` from what they
   pulled and comparing it against the chain's commitment. The chain is
   already public; this half needs no grant at all.

**Recommendation, "correct over easy" per explicit instruction**: serve
auditors through our own app/API for now (grant #1), but do not design the
record format so that only our code can interpret it. Keep the salt and
value in an openly-documented, simple shape so that a genuinely independent
auditor platform could recompute and verify directly later, without having
to trust our app's own "yes, it matches" claim. Don't build that separate
platform now — just don't foreclose it by accident.

## 9. Open / to-verify items

**Resolved by the 2026-11-29 verification pass (all four items below were
open when this doc was first written; none were guessed):**

- ~~`persistentCommit`/`persistentHash`'s actual hash primitive and output
  size~~ — **CONFIRMED, see Section 2.** SHA-256, 256-bit, source-traced
  compiler→runtime→WASM→Rust ground truth.
- ~~DUST regeneration/cost mechanics~~ — **CONFIRMED, see Section 6.**
  Continuous/linear, tied to NIGHT, ~1 week time-to-cap regardless of
  amount, concrete retry-delay formula obtained.
- ~~Exact `persistentCommit` call shape~~ — **CONFIRMED, see Section 2/4.**
  `persistentCommit<T>(value: T, rand: Bytes<32>): Bytes<32>`, tested by
  real execution including a negative control.
- **Whether an in-circuit `members.lookup(callerKey)`-style check discloses
  `callerKey` as a public ledger-operation argument — CONFIRMED YES**
  (tested, 2026-11-29): `.member()`/`.lookup()` against a witness-derived
  key requires `disclose()` to compile, identical error class to
  `.insert()`, confirmed on both exported and non-exported ledger `Map`
  fields (export status doesn't matter). This closes the flag Task 27
  left open (NOTES.md, Part 2) and has a direct design consequence: **any
  new authorization check in this architecture must keep using the
  existing off-circuit-lookup-then-pass-the-result pattern
  (`accessLevelMeetsPure`'s own shape) — a direct in-circuit lookup against
  an identity-keyed map discloses that identity, full stop.** Where this
  architecture *wants* the writer's identity to be part of the public
  record (Section 1's whole thesis — "a party who was genuinely authorized
  produced exactly this fingerprint" requires the identity to be checkable),
  that disclosure is intentional and fine; the risk this closes off is
  *accidental* identity disclosure via a convenience lookup nobody meant to
  make public.

**Still genuinely open, not touched here:**
- **Scope question for whoever reviews this**: "nightly run content" to
  review for cleanup almost certainly refers to
  `/home/claudekaren/projects/nightly` — confirmed during this same session
  to be `loop-test-v4.sh`'s own `WORKTREE_ROOT`, i.e. the disposable
  worktree staging area for every overnight run this project has ever done
  (16 `run-*` log dirs, 8 `tree-*` worktrees, 3.9GB total as of 2026-11-29),
  NOT an unrelated sibling project despite how the workspace `CLAUDE.md`
  lists it. Still not touched — old run directories may be worth pruning,
  but that's a disk-hygiene call for a human, not something this doc
  decides.
- Live network DUST parameters (governance-adjustable; the figures in
  Section 6 are genesis defaults, confirm against the actual target network
  before relying on them for a production retry/backoff formula).
- Exact current protocol-level floor fee and its live interaction with
  per-op Speck pricing on a real (non-devnet) network — not traced
  numerically, only structurally from `spec/cost-model.md`.

## 10. What survives vs. what's being replaced

**Survives as real, reusable work:**
- Access-control decisions: `Role`/`AccessLevel`, `approvedContractors`,
  the Task 26 auditor write-lockout. These keep gating the commit circuit
  calls — that's their correct job under this design, unchanged in intent.
- Task 20's batching mechanism (`withContractScopedTransaction`) — directly
  reused for settlement flush (Section 6.3).
- Task 19's dependency/invalidation-tracking machinery — likely foundation
  for reconciliation (Section 7).
- The business domain model (`PROJECTCONTEXT.md`, Task 23's Process/
  Subprocess schema thinking) — a ledger-shape question doesn't change the
  domain.

**Replaced, not ported:**
- Every content-bearing `ledger` field (`taskRecords.privData`, `members`,
  `projectName`/`Description`/`Scope`, etc.) — becomes witness + commitment,
  content moves to the new durable store.
- `shared-cache.js` as it exists today — built on "fail silent, chain is
  the refetch backstop." That assumption is gone. Whatever replaces it is
  a durable, versioned, backed-up store, not a disposable cache in the old
  sense. (Redis may still exist as a cache *in front of* the new durable
  store, same role it always played, just one layer removed from the
  chain.)
- The read API (`GET /api/project`, `getTaskStatus`, `discloseTaskDetails`)
  — rewritten to read from the new store, with app-layer authorization that
  must faithfully mirror what used to be circuit-level checks. This is new
  security-critical code, not a mechanical port, and needs its own adversarial
  review once built.
- The write path — now: write version to durable store, enqueue pending
  commitment, eventual batched settlement (Section 6).
- Three subsystems that don't exist yet in any form: the durable pending-
  commitment queue + DUST-aware flush (Section 6), the reconciliation job
  (Section 7), and the auditor-facing access/verification surface (Section 8).

## 11. Relationship to existing BACKLOG.md tasks

See the new BACKLOG.md entry (Task 29) added alongside this file. Tasks
24/25/27/28 are not deleted — they're amended to point here, same
"amendment note, not a rewrite of history" discipline this project has
used throughout (e.g. Task 21's own amendment note). They described a real
step in reaching this design (specifically Task 27's audit finding, which
is the thing that triggered this whole rewrite) and shouldn't be erased,
just marked superseded in scope.

## 12. Repo cleanup — proposed, NOT yet executed

Raised in conversation: avoid future-session confusion between
architecture history and current architecture. Proposed, pending explicit
confirmation before anything is deleted or moved:

- `NOTES.md` (602KB) describes the pre-rewrite architecture throughout
  (export-ledger era, chain-as-cache-backstop model). Proposal: archive it
  (e.g. rename to `NOTES-pre-privacy-rewrite.md`) with a one-line banner at
  the top pointing to this file, and start a fresh `NOTES.md` for work done
  under this design — rather than appending to an already-602KB file with a
  banner a future skim could miss. Not done yet — confirm before executing.
- `NOTES.md.save` (585KB, untracked) — looks like a stray editor backup.
  Flagging for a decision, not deleting unilaterally.
- Old `loop-test*.sh` scripts reference task numbering/assumptions tied to
  the pre-rewrite architecture — may need updating once real task numbers
  for this rewrite exist, not urgent now.
- The `nightly`-content question (Section 9) — unresolved, not touched.

**Nothing in this section has been executed.** This is a plan, to be run
only after explicit sign-off, same discipline as every ledger-shape change
in this project's history.
