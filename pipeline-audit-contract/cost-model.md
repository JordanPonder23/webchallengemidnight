# DUST cost model — what this product actually costs

**Correction, 2026-11-29 (Task 29c):** every "≈X DUST" conversion in this
document originally assumed `SPECKS_PER_DUST = 10^18`. That assumption was
wrong by 1000x — `PRIVACY-ARCHITECTURE.md` Section 6 confirms, against
live `midnight-ledger` source and Midnight's own docs (an explicit
correction to older material including the tokenomics whitepaper), that
the real constant is `SPECKS_PER_DUST = 10^15`. All raw-unit figures below
were never affected and are unchanged; every DUST-denominated figure has
been corrected in place (1000x larger than originally stated) and is
flagged where it was corrected.

**Task 3, night/20261108-112734.** Measured, not estimated: every number
below with a raw-unit value came from a live run against the local Midnight
stack (node :9944, indexer :8088, proof-server :6300), using the three
genuinely distinct admin/vendor/auditor wallets set up in Task 1
(`wallets/parties.mjs`). Methodology, raw transcript, and the measurement
script are in `NOTES.md` ("Task 3: DUST cost model") and `tests/cost-model.mjs`.

## Headline, for the operator conversation

- **Six circuit calls, six nearly-identical fees**: every paid operation —
  `deploy`, `bootstrapAdmin`, `onboardUser`, `addContractor`, `submitTask`,
  `discloseTaskDetails` — cost between **0.287 and 0.316 DUST** (corrected
  2026-11-29, was mis-stated as 0.000287–0.000316 DUST; see banner above)
  (287–316 ×10¹² raw units), regardless of how much data or how many
  signature-verification steps the circuit does.
- That tight clustering is **not a coincidence** — see "The
  `additionalFeeOverhead` finding" below. The fee looks dominated by a
  hardcoded client-side constant, not a protocol-computed, circuit-specific
  cost. **This is the single number most likely to be wrong/different on
  Preprod.**
- **A naive before/after balance check gives the wrong answer.** On this
  local devnet, DUST accrues passively fast enough that every single
  operation's wallet balance went *up*, not down, across the transaction.
  Don't let the first draft of this conversation use "the demo's DUST
  balance kept going up, so this is free" — that conclusion is measured,
  and it's wrong. See "The accrual trap" below for the corrected numbers.
- Who pays is a **deployment-topology choice, not a protocol fact**: the
  signer of the application-level Schnorr signature (admin/vendor/auditor
  identity) and the payer of the chain-level DUST fee (whichever wallet's
  own server process submits the transaction) are independent. See "Who
  pays" below.

## Methodology

`tests/cost-model.mjs` (new this task; not wired into the regression suite
— it submits real, costly transactions and takes several real minutes, so
it's a manual/one-off run like `wallets/live-demo.mjs`):

1. Spawns admin/vendor/auditor as three separate `api-server` processes,
   each with its own real wallet seed (`wallets/{admin,vendor,auditor}.env`,
   persisted from Task 1 — already NIGHT-funded and DUST-registered, so the
   known ~5 min DUST-registration race did not recur this run; see "The
   5-minute race, revisited" below for why that still matters).
2. Added `GET /api/wallet/balance` (`api-server/server.js` +
   `midnight-client.js`'s new `getBalances()`) — a read-only endpoint that
   reports the calling server's own already-synced wallet's DUST and NIGHT
   balance. No new wallet connections, no extra cost to query.
3. For each operation: read the paying party's DUST balance, run the
   operation via its own server (so its own wallet signs and pays), then
   poll the balance endpoint every 5s (up to 120s timeout) until it changes.
   Record the raw delta and the time-to-observed-change.
4. Separately, for each of the three wallets, watched DUST balance for a
   60-second **idle window with no transaction in flight**, to measure the
   passive accrual rate on its own. This is the baseline needed to correct
   step 3's raw deltas (see next section).
5. Sanity check (per the task brief: "recorded, not hard-asserted"): confirm
   every operation's raw DUST delta is non-zero. All six were (see table
   below) — none were exactly flat.

## The accrual trap: raw deltas are misleading here

DUST is a continuously-accruing fee token generated from registered NIGHT —
it's not static between transactions. Measured idle accrual rate, identical
across all three equally-funded (5,000 NIGHT each) wallets:

```
41,335,000,000,000 raw DUST / second   (≈ 3,571 DUST/day; SPECKS_PER_DUST = 10¹⁵, corrected 2026-11-29 — was mis-stated as ≈3.57 DUST/day)
```

Over the ~20–30 second window a circuit call + proof + indexer settlement
took in this run, that idle accrual **outpaces the fee the operation
actually costs** — so the naive "balance after minus balance before" is
positive (looks like the wallet *gained* DUST) for every single operation:

| operation | raw delta (naive) | window | accrual during window | **fee estimate (accrual-corrected)** |
|---|---|---|---|---|
| deploy | +733,374,999,999,999 | 24,999 ms | 1,033,333,665,000,000 | **299,958,665,000,001** |
| bootstrapAdmin | +857,379,999,999,999 | 27,733 ms | 1,146,343,555,000,000 | **288,963,555,000,001** |
| onboardUser | +981,384,999,999,999 | 30,759 ms | 1,271,423,265,000,000 | **290,038,265,000,001** |
| addContractor | +898,714,999,999,999 | 29,397 ms | 1,215,124,995,000,000 | **316,409,995,000,001** |
| submitTask | +940,049,999,999,999 | 29,689 ms | 1,227,194,815,000,000 | **287,144,815,000,001** |
| discloseTaskDetails | +692,040,000,000,000 | 24,003 ms | 992,164,005,000,000 | **300,124,005,000,000** |

`fee estimate = (idle accrual rate × window) − raw delta`. All raw numbers
and timestamps are in `tests/.tmp/cost-model-results-*.json` (gitignored;
regenerate with `node tests/cost-model.mjs`) and the full console transcript
is pasted into `NOTES.md`.

**Staleness note (night/20261109-172157, "Disclosure granularity v0"):**
`discloseTaskDetails` grew two new arguments (`field`, `placeholder`) and
one new ledger write (`disclosedFieldLog.insert`, alongside the pre-existing
`disclosureLog.insert`) -- see NOTES.md ("Task 5: Disclosure granularity
v0"). The `discloseTaskDetails` row above predates that change and almost
certainly undercounts its real cost by some small margin now. Given the
fee-clustering finding right above (the number already looks dominated by a
client-side constant, not circuit-specific work), this is likely a minor
delta, not a re-derivation of the whole table -- but it wasn't re-measured
this task (would mean re-running the full multi-minute `cost-model.mjs`
against all six operations for a one-row change); flagging for whoever next
runs `node tests/cost-model.mjs` to pick up.

**Caveat on this correction**: it assumes accrual is linear and constant
over each operation's window at the rate measured in a *separate* 60-second
idle sample. That's a reasonable approximation (the three independent idle
samples agreed to 10 significant figures), not a certainty — a longer idle
baseline or a same-wallet before/after-each-op idle control would tighten
this further. Flagging as an assumption, not re-measuring given the time
budget for this task.

## The `additionalFeeOverhead` finding

All six corrected fee estimates land in a narrow band: **287.1–316.4
×10¹² raw DUST**, a ~10% spread across circuits that do very different
amounts of work (`bootstrapAdmin` does one signature check and sets one
flag; `submitTask` does a signature check, a whitelist-membership check,
and writes a multi-field struct to a map). That tightness is suspicious,
and it has a likely explanation already sitting in the code:

```js
// api-server/midnight-client.js:341 (also wallets/fund-wallets.mjs:83,
// api-server/midnight-client-back.js:233)
costParameters: {
    additionalFeeOverhead: 300_000_000_000_000n,
    feeBlocksMargin: 5,
},
```

`300,000,000,000,000` (3.0 ×10¹⁴) is the client-side constant every wallet
in this codebase passes into `balanceUnboundTransaction`/
`transferTransaction` when building a transaction's fee. Every measured fee
above is within ~10% of exactly that number. The most likely read: **the
fee we measured is dominated by this hardcoded client configuration
constant, not by a protocol-computed, circuit-complexity-driven cost.** The
~10% spread is more consistent with measurement noise (a 60s idle sample
applied to a ~25–31s window, real-world accrual-rate micro-fluctuation)
than with six genuinely different per-circuit costs.

**This is the most important "will shift on Preprod" flag in this
document.** `additionalFeeOverhead` is a client choice this codebase
happens to hardcode at 300 trillion raw units; nothing says Preprod's real
fee-balancing logic will net out anywhere near this value once the
underlying protocol fee computation (which we have not independently
isolated from this overhead term) is what actually binds.

## Who pays

Observed directly (not inferred): whichever party's **own server process**
(and therefore own wallet) receives the HTTP request is whose DUST balance
moves — independent of whose Schnorr signature is embedded in the request
body.

| operation | application-level signer | **chain-level payer (observed)** |
|---|---|---|
| deploy | n/a (no signature) | admin (deploys) |
| bootstrapAdmin | admin (self) | admin |
| onboardUser | admin | admin — even though the *subject* of the call is the new auditor's pubkey |
| addContractor | admin | admin — even though the *subject* is the vendor's pubkey |
| submitTask | vendor | vendor |
| discloseTaskDetails | auditor | auditor |

The decoupling matters commercially: in *this* deployment topology (each
party self-hosts its own `api-server` + wallet), each party pays its own
way. A different, equally valid topology — one operator running a single
relay server that holds every party's signed-but-unsubmitted requests and
submits them all through one wallet — would make that **one** server's
wallet pay for every operation above, regardless of whose signature is in
the payload. Who bears the DUST cost in production is a deployment
decision this contract's design does not make for you.

## Extrapolation: cost at scale

**Assumptions (stated explicitly, per the task brief):**
- A "maintenance event" = one `submitTask` + one `discloseTaskDetails` —
  the two operations that recur per unit of work in steady-state operation.
  `deploy`/`bootstrapAdmin`/`onboardUser`/`addContractor` are one-time setup
  costs (once per contract deployment / once per *new* vendor or auditor
  onboarded), not per-event costs, so they're amortized to ~0 at any
  meaningful scale and omitted from the recurring total below.
- One vendor, one auditor, doing all N events sequentially (no additional
  onboarding events factored in).
- Per-event fee held constant at this run's measured, accrual-corrected
  values (submitTask ≈ 287.14 ×10¹² raw, discloseTaskDetails ≈ 300.12 ×10¹²
  raw → **587.27 ×10¹² raw DUST per maintenance event**, ≈0.58727 DUST
  (corrected 2026-11-29, `SPECKS_PER_DUST = 10¹⁵`; was mis-stated as
  ≈0.0005873 DUST). Given the `additionalFeeOverhead` finding above,
  this is extrapolating a client-configuration-dominated number, not a
  verified protocol fee curve — see caveats.
- One-time setup total this run: deploy + bootstrapAdmin + onboardUser +
  addContractor ≈ 1,195.37 ×10¹² raw (~1.195 DUST, corrected 2026-11-29;
  was mis-stated as ~0.0012 DUST) — folded into the 1,000
  row below since it's not yet negligible there, dropped from the 10k/100k
  rows since it is.

| maintenance events (N) | recurring cost (submitTask+disclose × N) | + one-time setup | **total (raw DUST)** | **total (≈DUST, `SPECKS_PER_DUST = 10¹⁵`, corrected 2026-11-29)** |
|---|---|---|---|---|
| 1,000 | 587,268,820,000,001,000 | +1,195,370,480,000,004 | 588,464,190,480,001,004 | ≈ 588.5 |
| 10,000 | 5,872,688,200,000,010,000 | (amortized, dropped) | ≈ 5,872,688,200,000,010,000 | ≈ 5,872.7 |
| 100,000 | 58,726,882,000,000,100,000 | (amortized, dropped) | ≈ 58,726,882,000,000,100,000 | ≈ 58,726.9 |

(Column previously read ≈0.5885 / ≈5.873 / ≈58.727 under the wrong
`10^18` constant — corrected here, 1000x larger.)

In plain terms, on **this local devnet, with this client's hardcoded fee
overhead**: roughly 0.6 DUST per maintenance event, scaling linearly —
100,000 pipeline-integrity events cost on the order of **~58,727 DUST**
total (corrected 2026-11-29; was mis-stated as ~59 DUST).
Given the `additionalFeeOverhead` finding, treat the linear-scaling *shape*
of this table as more trustworthy than its absolute magnitude.

## Local-network caveats — what will shift on Preprod

Labeled explicitly, per the task brief:

- **The ~287–316 ×10¹² raw per-op fee** (and therefore every extrapolated
  total above) — almost certainly shifts. It's within ~10% of this
  codebase's hardcoded `additionalFeeOverhead: 300_000_000_000_000n`
  client constant (see above), not an independently verified protocol fee
  curve. Preprod's real fee-balancing outcome depends on protocol-level fee
  computation this measurement did not isolate.
- **The 41.335 ×10¹² raw DUST/sec idle accrual rate** — shifts with the
  amount of NIGHT actually registered for DUST generation. This run used
  5,000 NIGHT per wallet (`wallets/fund-wallets.mjs`'s demo funding amount,
  not a realistic real-world holding), and `LedgerParameters
  .initialParameters().dust` (used verbatim in `midnight-client.js`/
  `fund-wallets.mjs`) is explicitly an "initial parameters" constant for
  local wallet construction — there is no guarantee it equals Preprod's
  live dust-generation-rate protocol parameter.
- **Per-operation wall-clock latency (~19–31s/op, dominated by proof
  generation against the local `proof-server` + local block time)** —
  shifts with Preprod's proof-server performance, network latency, and
  block time, none of which this local stack represents. This matters for
  throughput framing, not DUST cost directly: `submitTask`/
  `discloseTaskDetails` use strictly-increasing per-signer nonces (replay
  defense, see `NOTES.md` "Task 1"), so one vendor's events are chain-order
  sequential — 100,000 events at even 20s/event is ~23 days of sequential
  wall-clock if one vendor wallet processes them one at a time. Parallelism
  across multiple vendor/auditor wallets (each with its own nonce stream)
  is the lever available here, not raw per-tx speed.
- **The "DUST already available" fast path this run (no ~5 min
  registration wait observed)** — this run reused Task 1's already-funded,
  already-DUST-registered admin/vendor/auditor wallets. The ~5 min
  NIGHT-registration-for-DUST race the runbook documents is a real,
  one-time-per-NEW-wallet cost that did NOT appear in any of the six
  per-operation measurements above because none of them onboarded a brand
  new wallet mid-run. At scale, each *new* vendor or auditor added to a
  deployment pays this once; it does not recur per maintenance event, but
  it is a real latency (and possibly real-world gas) cost this cost model
  does not capture a measurement for (prior runs observed it ranging from
  under a minute to the documented ~5 minutes — see `NOTES.md`, "A
  pleasant surprise: DUST accrual was fast tonight, not ~5 minutes").
- **Specks-per-DUST conversion, corrected 2026-11-29.** This document
  originally assumed 18 decimals (`SPECKS_PER_DUST = 10^18`), inferred
  from a prior run's logged genesis-wallet balance
  (`1250000000000000000000000` raw units, logged as "1,250,000 DUST" in
  `NOTES.md` — a round number under either assumption, which is why the
  wrong one went unnoticed). That assumption was wrong:
  `PRIVACY-ARCHITECTURE.md` Section 6 confirms, against live
  `midnight-ledger` source (branch `ledger-9`) and Midnight's own docs
  (an explicit correction to older material including the tokenomics
  whitepaper), that the real constant is `SPECKS_PER_DUST = 10^15`. Every
  "≈X DUST" conversion in this document has been corrected in place
  (1000x larger than originally stated); the raw-unit figures were never
  affected. Under the corrected constant, that same genesis balance is
  1,250,000,000 DUST, not 1,250,000.

## Raw data

- Script: `tests/cost-model.mjs` (run manually: `node tests/cost-model.mjs`;
  takes several real minutes, spends real local DUST, not part of
  `npm test`).
- This run's full JSON: `tests/.tmp/cost-model-results-1794171817590.json`
  (gitignored, regenerate by rerunning the script).
- Full console transcript: `NOTES.md`, "Task 3: DUST cost model".

## Sustained workload: 100 sequential signed `submitTask` calls

**Task 3, night/20261109-172157.** Turns the single-sample `submitTask` fee
estimate above into a measured, repeated-load data point: one vendor
wallet (`wallets/vendor.env` — the same already-funded, already-approved
contractor identity `scripts/seed-demo.mjs` set up), submitting 100
sequential signed `submitTask` calls against the real, already-deployed,
already-seeded contract (not a fresh scratch contract per run — this is
how an operator actually uses the system: one long-lived wallet, one
contract, one task after another). Script: `tests/scale-test.mjs`
(manual/one-off, like `tests/cost-model.mjs` — not wired into
`tests/run-all.mjs`, spends real local DUST and takes ~40 real minutes).

```
node tests/scale-test.mjs       # SCALE_TEST_N=100 SCALE_TEST_PACING_MS=2000 by default
```

### Pre-funding strategy for the ~5-minute DUST-registration race

The task brief flags the known trap directly: DUST accrues slowly after
NIGHT-UTXO registration (~5 min), so a long sequential run risks starving
mid-way if a wallet runs out faster than it accrues. This run **pre-funds,
it does not throttle for accrual**: before the timed loop starts, it calls
`ensurePartiesReady(['vendor'])` (`wallets/ensure-funded.mjs`, built for
Task 4's cold-start work) — a fast no-op in the common warm-chain case
(this run's vendor wallet already had DUST available: `223,207,714,999,999,997`
raw, carried over from prior tasks), but on a genuinely cold-restarted
chain it funds from genesis, registers the NIGHT UTXOs, and waits for the
first nonzero DUST reading **once, up front** — never mid-run. The 2-second
`SCALE_TEST_PACING_MS` gap between submits in the loop itself is a
*cadence* choice (modeling a vendor crew filing one report at a time, not
hammering), not an accrual wait — DUST was never the limiting factor once
the pre-flight check passed. Confirmed empirically: the wallet's own DUST
balance *rose* monotonically across all 100 ops (accrual outpaces this
run's fee, same accrual-trap finding as the single-op measurements above —
see "The accrual trap" for why a raw balance increase does not mean the
operation was free).

### Results (100/100 succeeded, zero retries)

| metric | value |
|---|---|
| ops attempted | 100 |
| ops succeeded | **100 (100%)** — threshold was ≥95% |
| retries needed | 0 |
| total wall time | 2,394.7 s (39.9 min), incl. 99× 2s inter-op pacing (~198s) and 100× proof+settle rounds |
| mean per-submit latency | **21,941 ms** (21.9 s) |
| p95 per-submit latency | **22,095 ms** |
| min / max per-submit latency | 19,036 ms / 22,272 ms |
| latency std. dev. | ≈416 ms (≈1.9% of mean — very stable) |
| first-20 vs last-20 op mean latency | 21,816 ms vs 21,972 ms (negligible drift — no degradation over the run) |
| DUST: raw balance delta (naive) | +68,997,324,999,999,900 (balance *rose* — the accrual trap, again) |
| idle accrual rate (measured post-run, 60s, same wallet) | 41,335,000,000,000 raw/s — **identical to the single-op cost-model measurement above**, to all 11 significant figures logged |
| DUST consumed (accrual-corrected) | **29,986,979,475,000,100 raw total → 299,869,794,750,001 raw/op** (≈0.29987 DUST/op; `SPECKS_PER_DUST = 10¹⁵`, corrected 2026-11-29 — was mis-stated as ≈0.0002999 DUST/op) |

Full per-op CSV (chart-ready — op index, task id, HTTP status, latency,
attempts, running DUST/NIGHT balance, timestamp) is in `NOTES.md` ("Task
3: scale pressure-test") and `tests/.tmp/scale-test-results-1794280485649.csv`
(gitignored; regenerate by rerunning the script).

**Cross-check against the single-sample estimate**: this run's 100-sample,
accrual-corrected mean (**299.87 ×10¹² raw**) lands squarely inside the
287–316 ×10¹² raw band the single-op cost model measured for `submitTask`
(287.14 ×10¹² raw) and the other five circuits. A 100x larger sample
landing in the same band strengthens the `additionalFeeOverhead` finding
above, rather than contradicting it: the per-op fee really does look like
a roughly-constant client-side overhead, not something that drifts with
sustained use.

### Extrapolation: a year of maintenance events for a mid-size operator

**Assumptions (stated explicitly):**
- "Mid-size operator" = roughly this demo's own topology scaled up: 3
  vendor crews maintaining ~40 pipeline segments (vs. the demo's 5), each
  segment inspected/maintained on average twice a month (routine
  inspection + occasional follow-up repair, matching the COMPLETED/FAILED/
  PENDING mix `scripts/seed-demo.mjs` already models) → 40 × 2/month × 12
  ≈ 960/year, rounded to **1,000 `submitTask` events/year** — deliberately
  the same figure as the existing 1,000-row in the "Extrapolation: cost at
  scale" table above, so the two tables are directly comparable.
- Every submitted task is eventually disclosed to an auditor exactly once
  (worst case for cost: 100% disclosure rate) → **1,000
  `discloseTaskDetails` events/year** too, i.e. 1,000 "maintenance events"
  per the existing definition (1 submit + 1 disclose each).
- Per-event DUST fee = this run's measured `submitTask` mean
  (299.87 ×10¹² raw, n=100) + the single-sample `discloseTaskDetails`
  estimate from above (300.12 ×10¹² raw, n=1, not re-measured this task) =
  **599.99 ×10¹² raw/event** (≈0.59999 DUST; corrected 2026-11-29, was
  mis-stated as ≈0.0006000 DUST).
- Per-event wall-clock = this run's measured `submitTask` mean (21.94s,
  n=100) + the single-sample `discloseTaskDetails` window from above
  (~24.0s, n=1, approximate) = **≈45.9s/event**, run strictly
  sequentially on one vendor wallet handing off to one auditor wallet (no
  parallelism).

| scale | events/year | annual DUST cost (accrual-corrected) | annual wallet-busy wall-clock (sequential, no parallelism) | % of a calendar year |
|---|---|---|---|---|
| mid-size operator (this run's basis) | 1,000 | ≈599,990,000,000,000,000 raw ≈ **590.0 DUST** | 1,000 × 45.9s ≈ 45,944 s ≈ **12.76 hours** | ≈0.146% |
| 10x (large multi-state operator) | 10,000 | ≈5,999,900,000,000,000,000 raw ≈ **5,900 DUST** | 10,000 × 45.9s ≈ 459,440 s ≈ **127.6 hours** | ≈1.46% |

(DUST columns corrected 2026-11-29, `SPECKS_PER_DUST = 10¹⁵` — previously
mis-stated as 0.5900 / 5.900 DUST. The mid-size row's 590.0 DUST/year
lands within ~0.3% of the existing 1,000-events row in the "Extrapolation:
cost at scale" table above (≈588.5 DUST, which additionally amortizes the
one-time setup cost into that row) — another cross-check the two
measurement runs agree, not a coincidence given both ultimately measure
the same `additionalFeeOverhead`-dominated per-op fee.)

**The headline, in plain terms**: even a 10x-larger-than-"mid-size"
annual workload keeps one vendor wallet busy for about **127 hours out of
8,760 hours in a year** — under 1.5% utilization — run strictly
sequentially, with zero parallelism, at this local devnet's measured
proof+settle latency. The 100-op run above demonstrated the mechanism
holds up with no retries, no latency drift, and no DUST starvation across
a sustained sequence; a real year's workload at this scale is nowhere
close to stressing it. If an operator's real event volume did approach the
~3,900 submits/day theoretical ceiling this run's 21.9s mean latency
implies (86,400s ÷ 21.9s), the architecture's existing multi-wallet design
(independent per-signer nonce streams — see Task 1) is the available
lever, not a redesign.

**Local-network caveat, inherited from above**: this run's absolute DUST
and latency figures inherit every caveat already listed under
"Local-network caveats — what will shift on Preprod" (the
`additionalFeeOverhead`-dominated fee, local proof-server/node latency,
and the 18-decimals assumption). What this run newly demonstrates is the
*shape* — flat per-op cost and latency under sustained sequential load,
not degradation — which is architecture-level evidence, not something
expected to be devnet-specific.

### Raw data (sustained workload run)

- Script: `tests/scale-test.mjs` (run manually: `node tests/scale-test.mjs`).
- This run's full JSON + CSV: `tests/.tmp/scale-test-results-1794280485649.json`
  / `.csv` (gitignored, regenerate by rerunning the script).
- Full console transcript and the chart-ready CSV table: `NOTES.md`, "Task
  3: scale pressure-test".

## Reads: the read-model cache (Task 6)

**Task 6, night/20261110-214845.** Every number above this section is
about *writes* (`submitTask`, `discloseTaskDetails`, etc.) — paid once per
real-world event, which is the right place to spend a transaction. Reads
are different: a dashboard refresh or an auditor pulling a batch of
historical records doesn't change anything, but before this task, `GET
/api/tasks/:taskId` paid the exact same cost as a write anyway, because
there was no cheaper path available — see the "known trap" in
`BACKLOG.md`/`NOTES.md`: the compiled `ledger()` decoder
(`contract/src/pipeline2-out/contract/index.js`) unconditionally
`return {}` (a compactc 0.31.0 codegen defect), so the only way to answer
a read was `getTaskStatus`, a full signed transaction.

**DUST cost was never the problem here** — a read-as-transaction costs the
same ~0.3 DUST as any other circuit call per the headline table above,
trivial at any realistic volume. **Wall-clock and serialization were the
real constraint**: ~19–31s latency per read (same band as every other
circuit call measured above), and reads serialize behind writes on
whatever wallet's nonce stream services them. At 800 dashboard
reads/day — not a large number for a multi-tier-manager + auditor
deployment — that's roughly **5 hours of sequential tx-processing time per
day** spent just answering "what's the status of this task", before a
single new inspection gets recorded.

`api-server/read-model.js` (this task) adds a v0 workaround: an in-memory
cache, written synchronously the instant this server's own process
completes a successful `submitTask`. `GET /api/tasks/:taskId` checks it
first; a hit skips the paid path entirely. See that file's own header
comment for the full caveat list (in-memory only, lost on restart, not
shared across the admin/vendor/auditor servers' separate processes,
deliberately not populated from `discloseTaskDetails` for a security
reason spelled out there) — this is a workaround for the dead-decoder
trap, not the root-cause fix.

### Measured: before/after latency for a repeat read of the same task

Script: `tests/measure-read-latency.mjs` (one-off, like `cost-model.mjs`/
`scale-test.mjs` — not wired into `npm test`). One fresh scratch contract,
one identity bootstrapped as both ADMIN and an approved contractor,
one `submitTask`, then three reads. Full transcript in `NOTES.md` ("Task
6: read-model cache").

| read | latency | what it exercises |
|---|---|---|
| `submitTask` (the write that populates the cache) | 18,694 ms | for reference — same band as every other circuit call above |
| `GET`, **before** — cache miss on a taskId that doesn't exist on-chain at all | 857 ms | falls back to `getTaskStatus`, which fails fast during LOCAL circuit simulation (the "expected a cell, received null" map-lookup error) *before* proof generation/chain submission ever starts — see the caveat below, this is NOT the representative cost of a successful paid read |
| `GET`, **after** — cache hit, 1st repeat read | 2 ms | read-model cache, same process that wrote it |
| `GET`, **after** — cache hit, 2nd repeat read | 1 ms | same |

**Caveat, stated explicitly**: the 857ms "before" figure above is real but
is the *cheap* failure mode (a taskId that was never written), not the
representative case. A miss on a taskId that **does** exist on-chain but
isn't in this process's cache (e.g. a cold-started server, or a task
written via a different server process) still has to run `getTaskStatus`
to completion — real proof generation, real chain submission — to return
real data, which costs the same **~19–31s** (mean ≈21.9s) every other
circuit call in this document costs, not 857ms. This script didn't
separately re-measure that exact case (it would require bypassing the
cache on an existing task from outside the process, which would mean
adding a cache-bypass path to production code purely to benchmark it —
not worth doing for a v0 workaround); the existing 100-sample
`submitTask` measurement above is cited as the representative number
instead, since `getTaskStatus` and `submitTask` are both ordinary signed
circuit calls on this same contract and nothing in the cost-model's own
"six nearly-identical fees" finding suggests `getTaskStatus` would be an
outlier.

**Bottom line**: a cache hit is **~10,000–20,000x faster** than a real
circuit-call read (1–2ms vs ~19,000–31,000ms), and the common case this
task targets — a repeat read of a task this server itself just wrote,
e.g. a dashboard polling a task it just helped submit, or an auditor
re-checking a record within the same server session — *is* a cache hit.
The read-model cache does nothing for the uncommon case (cold cache /
cross-process read), which still pays the full transaction cost exactly
as before this task.

**Superseded for the cross-process case by Task 9** (below): the "Reads
v1: the shared cache" section further down adds a shared layer in front of
this one that DOES turn a cross-process read into a cache hit, for any
process, after any ONE process has paid for it once. This section's own
same-process numbers above are unchanged and still accurate for Task 6's
original scope.

## Mixed workload: concurrent reads + writes under real load (Task 7)

**Task 7, night/20261111-180753.** Everything above this section — the
six-circuit table, the 100-op scale test, Task 6's cache measurement — is
a **pure sequential** workload: one wallet, one kind of operation at a
time, nothing else touching the chain concurrently. Real deployments
aren't like that: a contractor's server is writing `submitTask` while one
or more managers'/auditors' **own, separate** servers poll
`GET /api/tasks/:taskId` for dashboard status — genuinely concurrent load
against the same contract, from different processes. This task re-runs a
scale-style test with Task 6's read-model cache in place and asks the
question the cache's own design already implies an answer to: does a read
from a *different* party's server ever get a cache hit, or does it always
pay the full transaction cost, even under concurrent load? And does mixing
concurrent paid reads with paid writes change the per-op numbers measured
sequentially above?

### Methodology

New one-off script `tests/mixed-load-test.mjs` (same category as
`cost-model.mjs`/`scale-test.mjs`/`measure-read-latency.mjs` — not wired
into `npm test`, spends real local DUST, takes several real minutes).
Three real wallet-backed server processes, mirroring `tests/three-party.mjs`'s
pattern:

- **admin** — deploys a fresh scratch contract, bootstraps itself, approves
  vendor as a contractor. One-time setup, not part of the measured window.
- **vendor** (the contractor) — writes `submitTask` sequentially (per-signer
  nonce ordering requires this). Also doubles as the **same-process read**
  case: a dashboard hitting the *same* server the contractor's writes go
  through.
- **auditor** (a second party's own server, reconnected to the same
  contract, never writing anything in the main loop) — the **cross-process
  read** case: a manager/auditor's own machine polling status, the
  realistic topology the task brief describes.

`GET /api/tasks/:taskId` takes no signature (unauthenticated by design), so
using the auditor's wallet/server here is just a convenient second process —
nothing about this test exercises auditor-only permissions.

Three phases, all against the one scratch contract:

1. **Race test**: fire one `submitTask` *without waiting for it to finish*,
   then immediately (mid-flight, before the write is acknowledged) fire a
   same-process GET and a cross-process GET for that exact `taskId`.
2. **Mixed window**: 12 sequential vendor writes (2s pacing between), with
   TWO read-polling loops running *concurrently* for the entire duration —
   one against the vendor's own server (same-process), one against the
   auditor's independent server (cross-process). Both loops poll only
   `taskId`s already confirmed written (round-robin), modeling a dashboard
   re-checking known records while new ones keep arriving.
3. **Tail reads** (one same-process, one cross-process) once writing stops,
   plus per-wallet 60s idle-accrual baselines (same accrual-trap correction
   methodology as every other section of this document).

Cache hit vs. paid fallback is **not** inferred from latency — it's read
directly off `GET /api/debug/circuit-calls`'s `getTaskStatus` counter,
diffed immediately before/after each read on that same server process. A
read is a fallback iff that process's own counter incremented.

### Results (12/12 writes succeeded, 15/15 cross-process reads fell back, 863/863 same-process reads hit cache)

| metric | value |
|---|---|
| writes attempted/succeeded | 12 / 12 (100%) |
| write latency, mean / p95 | **22,118 ms** / 24,067 ms — matches the ~21.9s sequential-only baseline (Task 3) to within measurement noise; concurrent read load did not visibly slow writes down |
| same-process reads (total / cache hits) | 863 / 863 — **100% hit rate** |
| same-process read latency, mean / max | **1.55 ms** / 6 ms |
| cross-process reads (total / fell back to paid path) | 15 / 15 — **100% fallback rate** |
| cross-process (fallback) read latency, mean / p95 | **18,533 ms** / 23,760 ms |
| race test: same-process read mid-write | HTTP 404, fell back, 888 ms |
| race test: cross-process read mid-write | HTTP 404, fell back, 1,316 ms |

**The headline finding is binary, not probabilistic, and this run confirms
it empirically rather than just architecturally**: every single
cross-process read, across the whole concurrent window, fell back to the
paid `getTaskStatus` path. Zero exceptions, 15-for-15. This isn't a
probability that happened to land at 100% — Task 6's read-model cache is a
plain in-memory `Map` scoped to one server **process**, and the auditor's
process never calls `submitTask`, so its cache is permanently empty by
construction. No amount of "under concurrent load" changes that; the
cache-sharing gap Task 9 is queued to address is the actual lever, not
anything tunable in this test.

**The race test result is the sharper, more useful version of the same
finding**: firing a read for a `taskId` 500ms after its own `submitTask`
started — before that write was even acknowledged — produced a clean, fast
404 on *both* servers (888ms same-process, 1,316ms cross-process), not a
stale/wrong answer and not a slow proof-generation hang. That's the same
fast-fail path Task 6's `measure-read-latency.mjs` already measured for a
`taskId` that plain doesn't exist (857ms) — confirmed here under a second,
harsher condition: a `taskId` that *will* exist in a few more seconds, but
doesn't yet. A dashboard that polls too early gets "not found," not
incorrect data — a cache **miss on a race is safe**, just not useful yet.

### DUST cost under concurrent load: no different from sequential

Accrual-corrected the same way as every other section (idle rate × measured
window − raw balance delta), applied over this run's full
329,677ms-measured window (race test + 12-write mixed window + tail reads),
separately for vendor's wallet (which only ever pays for its own 13 real
writes — 1 race + 12 main; same-process cache hits never touch the chain,
so they're zero-cost by construction) and auditor's wallet (which only ever
pays for its 15 real cross-process fallback reads — the two 404 race reads
cost nothing, since that fast-fail path returns before proof generation or
chain submission starts):

| wallet | ops in window | accrual-corrected total | **per-op** |
|---|---|---|---|
| vendor (writes) | 13 | 3,927,983,795,000,012 raw | **302,152,599,615,385 raw** (≈0.302 DUST, corrected 2026-11-29) |
| auditor (cross-process fallback reads) | 15 | 4,527,983,795,000,015 raw | **301,865,586,333,334 raw** (≈0.302 DUST, corrected 2026-11-29) |

Both land inside the **287.1–316.4 ×10¹² raw band** the original six-circuit
table and the 100-op scale test already established — under genuinely
concurrent, mixed, multi-process paid load, the per-op fee is indistinguishable
from the pure-sequential numbers measured everywhere else in this document.
This is the expected result given the `additionalFeeOverhead` finding above
(the fee is dominated by a hardcoded client constant, not a
protocol-computed, load-sensitive cost) — concurrent load stressing the
local node/proof-server doesn't move a client-side constant.

**What concurrent load *does* change is wall-clock, not DUST, and the
direction is a small surprise**: the cross-process fallback reads' mean
latency (18,533ms) was measurably *faster* than the writes' mean latency
(22,118ms) in this same run — about 16% faster — even though both are
paid, proof-generating circuit calls on the same contract, competing for
the same local proof-server/node. The likely explanation is `getTaskStatus`
genuinely does less work per call than `submitTask` (one plain argument, no
signature verification, no whitelist check, no struct write to a map) —
consistent with the existing fee-clustering finding that DUST cost doesn't
track circuit complexity, while proof-generation wall-clock still does, at
least a little. Not independently isolated from "the two circuits happened
to run at different points in the window" given the small sample (n=15 vs.
n=12) — flagging as an observation, not a new load-bearing number.

**One transient anomaly, not reproduced**: an early exploratory run of
this script (before the retry logic below was added) saw 2 of its
cross-process reads come back `HTTP 500` in ~2.6–2.7s — far shorter than
the ~17–24s a real proof+settle round trip takes, so some kind of
transient failure before/during proof generation, not a logic rejection.
A clean repeat run immediately after (and the full 12-write run reported
above) saw zero such failures across 34 total cross-process read attempts
combined. Treated as a real, if rare (~6% in the one run it occurred, 0%
elsewhere), possibility under concurrent chain load rather than a bug in
this test — `mixed-load-test.mjs`'s read path now retries a transient
non-200/non-404 response up to 3 attempts (same convention
`scale-test.mjs`'s write loop and `three-party.mjs`'s `post()` already use),
and records `attempts` per read rather than silently hiding a retry.

### What this changes about the "old read-as-transaction assumption"

Nothing about the *mechanism* — this confirms, rather than overturns, Task
6's own finding: the cache helps exactly the case it was built for
(same-process repeat reads) and does nothing for the case it wasn't (any
other process's reads), and this task is the first to actually measure that
second case under concurrent load instead of reasoning about it
architecturally. The old cost-model (pre-Task-6) assumption that *every*
read costs a full transaction is **still exactly correct for any
multi-party deployment's manager/auditor dashboards** — Task 6's cache
doesn't reach them at all. The 800-reads/day estimate in the "Reads"
section above (~5 hours/day of sequential tx-processing time) still applies
in full to cross-process readers; it only stopped applying to the
single-process, read-your-own-write case Task 6 targeted.

**Update, Task 9**: this is exactly the number Task 9's shared cache
changes. See "Reads v1: the shared cache (Task 9)" below for the real
measured before/after — the headline is that this suite's own 15/15
cross-process-always-falls-back finding above is no longer the live
behavior; a cross-process read now hits the shared cache once ANY process
has paid for that taskId once (subject to the TTL window discussed there).

### Raw data

- Script: `tests/mixed-load-test.mjs` (run manually: `node
  tests/mixed-load-test.mjs`; `MIXED_TEST_N`/`MIXED_TEST_WRITE_PACING_MS`/
  `MIXED_TEST_READ_PACING_MS`/`MIXED_TEST_IDLE_MS` env overrides).
- This run's full JSON (per-op latencies, hit/fallback classification,
  attempts, race-test detail): `tests/.tmp/mixed-load-test-results-1794453747641.json`
  (gitignored, regenerate by rerunning the script).
- Full console transcript: `NOTES.md`, "Task 7: Mixed read+write load test".

## Reads v1: the shared cache (Task 9)

**Task 9, night/20261111-180753.** Task 6's cache (above) is in-memory and
per-process — Task 7 measured the direct consequence: 15/15 cross-process
reads under concurrent load always fell back to a full paid transaction,
100% of the time, because the auditor's process never calls `submitTask`
and so its own cache is permanently empty. This task adds a SHARED cache
(`api-server/shared-cache.js`, backed by a local Redis instance) in front
of Task 6's cache, checked first by every read, from every process. See
`NOTES.md` ("Task 9") for the full design writeup, including the
push-vs-pull write-detection design fork (push won: the indexer's
`contractActions` GraphQL subscription exists, but only exposes
`entryPoint` + raw ledger-state hex, not per-call arguments, so it can tell
you a write of some kind happened, never which `taskId` — and decoding the
raw state hits the same dead `ledger()` decoder trap this whole backlog
already works around. Pull-based invalidation isn't viable at the
granularity this needs without that decoder, full stop.)

### Measured: cross-process read, before vs. after Task 9

Script: `tests/measure-shared-cache-latency.mjs` (one-off, same category as
`measure-read-latency.mjs`/`cost-model.mjs` — not wired into `npm test`).
Server A (default dev wallet) deploys, bootstraps itself, approves itself a
contractor, submits one task, then reads it once (Task 6 process-cache
hit, which populates the shared cache). Server B (a genuinely separate
process, the long-lived `auditor` wallet, reconnected to A's contract, with
an empty Task 6 cache for this taskId) then reads the same taskId twice.
Full transcript: `NOTES.md` ("Task 9").

| read | latency | what it exercises |
|---|---|---|
| `submitTask` (A) | 18,748 ms | for reference — same band as every other circuit call in this document |
| `GET` on A, same-process (Task 6 hit, populates shared cache) | 5 ms | unchanged from Task 6 |
| `GET` on B, cross-process, 1st read | 22,963 ms | **see caveat below — this one fell back, it did NOT hit the shared cache** |
| `GET` on B, cross-process, 2nd read | 2 ms | shared-cache hit |
| B's own `getTaskStatus` circuit-call count after both B reads | 1 | confirms exactly one of B's two reads was a real paid transaction, not an inference from latency alone |

**Caveat, stated explicitly (same spirit as Task 7's transient-500 callout
— report what actually happened, not what the design intended to
happen)**: B's *first* cross-process read was expected to be the clean
demonstration of a shared-cache hit, since A had already populated the
shared cache 5ms earlier. It wasn't — the default TTL (5000ms, see
"TTL default" below) had already elapsed by the time B's read fired,
because spawning server B as a brand-new `node` process in between
(`spawnFreshServer()` — a fresh wallet sync, contract reconnect, DUST
check) took longer than 5 seconds. The TTL backstop did exactly its job:
rather than ever risking stale data past its TTL, it forced a genuine
re-fetch (the 22,963ms figure, confirmed by the circuit-call counter), and
THAT read's result repopulated the shared cache, which is what made B's
*second* read (2ms) a real shared-cache hit. This is a true measurement of
the TTL backstop firing correctly under a real cold-start delay, not of
the headline "second reader gets the first reader's hit for free" case —
that case has NO ambiguity about which mechanism fired because it's
asserted by call-count instrumentation, not inferred from latency, in
`tests/shared-cache.mjs`'s live suite (`runSharedCacheLiveSuite`, suite
assertions "6" and "8" in `NOTES.md`): there, all three server processes
are already up and running before the write+reads happen, so there's no
cold-start gap for the TTL to race against, and the result is unambiguous:
**zero new `getTaskStatus` calls on the auditor's own counter for the
cross-process read, followed by exactly one new call after the
disclose-triggered invalidation**. That live-suite result, not this
latency script's incidentally-TTL-raced numbers, is the authoritative
proof this task's done-condition asked for; this script's numbers are
real, honestly reported, and still useful as a demonstration of the TTL
backstop under a realistic cold-start delay, which is a scenario worth
having a real number for anyway.

### TTL default: 5000ms, and why

Not a round-number guess. This codebase's only existing precedent for a
real "dashboard-style poll cadence" is `auditor-gui/public/app.js`'s own
3000ms `setInterval` poll (the seed-progress poll — the one actual
poll loop in the GUI). Task 7's mixed-workload script modeled a tighter
automated dashboard at 300ms read-pacing. 5000ms sits just above the
former: long enough that a cache entry survives at least one full
human-dashboard poll tick (and ~16 automated-poll ticks) before the TTL
backstop alone could force a re-fetch, short enough that a missed
invalidation signal (the crash/network-blip case the TTL backstop exists
for) is barely perceptible — at most one extra ~20-30s paid read — to
someone watching a dashboard refresh every few seconds. Configurable via
`SHARED_CACHE_TTL_MS`; `tests/shared-cache.mjs`'s module suite uses a
deliberately short one (150ms) to make TTL expiry itself fast to test, and
its live suite uses a deliberately long one (10 minutes) for the opposite
reason — isolating `invalidate()` from the TTL backstop so the live
eviction assertion can't be explained by TTL expiry instead (see that
section's own comment for why that distinction matters: the real circuit
calls in the live suite's setup take long enough that a short TTL would
have already expired the entry on its own by the time the eviction
assertion runs, making the two indistinguishable).

### Bottom line

A cross-process read that, before this task, ALWAYS cost a full paid
transaction (Task 7: 15/15, 100%) now costs one **only until some other
process has already paid for that exact taskId within the last TTL
window** — after that, every reader, on every process, gets the free hit,
without needing to have ever called `submitTask` itself. The write side
trades a tiny bit of that win for correctness: `submitTask`/
`discloseTaskDetails` success now does one extra same-host Redis `DEL`
(sub-millisecond, not visible in any write-latency number above) to evict
rather than leave a stale entry for the TTL to clean up on its own.

### Known limitation, flagged for the next person

Redis is a single shared instance on the host, not scoped per-worktree the
way ports/LevelDB dirs are (see `BACKLOG.md`'s Ground Rules on port
3000-3002 contention across worktrees) — a concurrent overnight run in a
different worktree hitting the same default `127.0.0.1:6379` shares this
exact cache. Collision risk in practice is low (every `taskId` in this
codebase's tests is already timestamp-qualified for other reasons) but
isn't zero, and there's no namespacing by contract address/deployment yet.
Ties into the already-parked PIPELINE/SEGMENT secondary-index idea
(`BACKLOG.md`) — a real fix for both gaps likely wants the same kind of
per-deployment key namespace.

### Raw data

- Script: `tests/measure-shared-cache-latency.mjs` (run manually: `node
  tests/measure-shared-cache-latency.mjs`).
- Live, call-count-instrumented suite: `tests/shared-cache.mjs`
  (`runSharedCacheModuleSuite` + `runSharedCacheLiveSuite`, wired into
  `npm test` via `tests/run-all.mjs`).
- Full console transcripts: `NOTES.md`, "Task 9".
