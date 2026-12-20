# DEPLOYMENT-PLAN.md — from this worktree to a public URL

**Scope note, read first:** BACKLOG.md's task brief describes "the three frontends." As of
this writing only **two** exist and are servable: `vendor-console` and `auditor-gui`. The
third — the browser-runtime "agent playground" (BACKLOG.md task 6) — is still `[BLOCKED]`
(confirmed still true on 2026-12-15's re-check below, not just carried forward unread). This
plan covers the two real frontends in full and notes, in §1, exactly how the third slots into
the same topology once it exists. This is a documentation mismatch between the task brief and
the repo's actual state at the time this plan was written, not something silently resolved by
inventing a third site.

**2026-12-15 re-verification note:** this plan and its supporting scripts
(`scripts/build-release.mjs`, `scripts/midnight-stack-supervisor.sh`) were built and dry-run
PASSED on 2026-12-10 (original content below, unchanged except this note and §6.4). Tonight's
task re-assigned the identical "Deployment spike" brief; rather than redo the analysis from
scratch, this session re-ran the dry run against tonight's code (two real commits landed in
between: the agent identity adapter and the segment-ID autofill — see §6.4) to check for drift.
**Nothing needed fixing.** `BACKLOG.md`'s own "Deployment spike" heading is still in the active
task list, not "Done / retired" — this session left it there rather than moving it, since the
heading's own text carries no explicit "no go-ahead needed" pre-authorization clause the way the
segment-ID autofill task's did (this project's own BACKLOG/NOTES discipline: task headings only
move to Done after an explicit human go-ahead, unless the task's own text pre-authorizes it). The
same discipline evidently applied on 2026-12-10 too — not an oversight either night, on
reflection, but consistent application of the same rule both times. See NOTES.md's 2026-12-15
entry for the full re-verification trail.

**2026-12-16/17 re-verification note:** tonight's "Deployment spike" task, dispatched a third
time with the identical brief. `git diff --stat 0138e05..HEAD` (the last re-verification's
commit) showed exactly three commits since: the MCP-server wiring for nightly-loop worktrees, the
community-writeup re-verification, and the agent-network-descriptor build — the last one purely
additive under its own new `agent-network-descriptor/` directory, confirmed (`grep -n
"agent-network-descriptor" scripts/build-release.mjs` → no match) to touch nothing this plan's
bundle, routes, or proxy logic depend on. So tonight's real finding, before even re-running the
dry run, is **also a live-stack finding, not a code finding**: the known indexer-crash-loop trap
had actually recurred on this host (`podman ps -a` showed `midnight-indexer` `Exited (1)` 18
minutes prior; `podman logs midnight-indexer` showed the exact documented signature — wallet-
indexer's `pool timed out while waiting for an open connection` tearing the whole indexer process
down) — this gave §5's supervisor script a real crash to recover from instead of a synthetic one.
`scripts/midnight-stack-supervisor.sh` run cold against it recovered the indexer via the
documented step-1 plain restart in 40s, confirmed by a real GraphQL query (`{ block { height
hash } }` → a real height) immediately after — the first time this script's actual restart
branch, not just its healthy-path branch, has been exercised against a genuine crash in this
plan's re-verification history. Full re-run of §6.3's dry run (build, boot with `DEBUG_MODE`
unset, debug-lockdown check, deploy, both GUI proxies, CORS/CSP, supervisor against the bundle's
own ports, full `seed-demo.mjs`) against tonight's code: **no drift, nothing needed fixing** — see
§6.5 for the full transcript. See NOTES.md's 2026-12-16/17 entry for the complete trail.

**2026-12-19/20 re-verification note — the big one: Preview is no longer reachable with this
repo's pinned stack, and it's not a config/funding problem.** Tonight's "Deployment" task asked
for a real deploy+submitTask+audit cycle against Preview, not local devnet. §3.2's `https://`
vs `wss://` open question for `MIDNIGHT_NODE` is now **resolved** (`https://` is correct — a
real `WalletFacade` against it gets past connection and into live sync, see below). But sync
itself then fails, deterministically, on every retry, decoding a real live event
(`DustInitialUtxo`, `protocolVersion: 2001100`) from Preview's indexer — **before funding was
ever reached**, so the faucet (also manually-gated, see below) was never the real blocker.
Root cause, confirmed against Midnight's own official docs via the `midnight` MCP server, not
guessed: **Preview relaunched as a brand-new chain on 2026-11-07 and moved to ledger 9** (same
generation as Mainnet now). Midnight's own compatibility matrix states plainly: "Wallet SDK 1.x,
including 1.2.0, with Mainnet, Preview, or Preprod: Wallets on Wallet SDK 1.x can't transact on
ledger 9" and "Midnight.js 4.1.1 with Mainnet, Preview, or Preprod: Midnight.js 4.1.1 builds
ledger 8 transactions, which ledger 9 networks reject." This repo is pinned to exactly that
ledger-8 generation throughout: `@midnight-ntwrk/wallet-sdk@^1.1.0`,
`@midnight-ntwrk/midnight-js@^4.1.1`, `@midnight-ntwrk/ledger-v8@^8.1.1`, Compact toolchain
`0.31.0` (the LOAD-BEARING compiler pin, NOTES.md §6/CLAUDE.md — do not recompile against a
newer toolchain to "fix" this casually). Moving to the ledger-9-compatible stack (Compact
toolchain 0.36.1/0.37.0, Compact runtime 0.21.0/0.22.0, `@midnightntwrk/wallet-sdk@2.0.1`,
`@midnightntwrk/midnight-js@6.0.0`, `@midnightntwrk/ledger-v9`) means recompiling the contract
— which Midnight's own docs warn **can change the circuit's verifier key** — directly colliding
with NOTES.md's "never reopen the signature scheme" rule. **Not attempted tonight; this is a
deliberate, future, human-scoped task (a ledger-9 migration), not a same-night fix.** Full
transcript, exact commands, and the exact doc citations are in NOTES.md's 2026-12-20 entry.
§7 below is updated accordingly; §9 is the new consolidated copy-paste runbook this task also
asked for, re-verified against current files tonight (ports/env-vars/paths), covering the
**local-devnet-backed** deployment this stack can actually run until the ledger-9 migration
happens.

Everything in this plan was checked against the **actually running local stack** in this
worktree (node :9944, indexer :8088, proof-server :6300 — confirmed healthy before writing
a word of this plan) and, where noted, against the **real, live Midnight Preview/Preprod
network endpoints** (hit directly with `curl`, not recalled from training data or guessed —
see §3). Nothing below is a guess at a URL, port, or API shape; where something couldn't be
verified, it's in §7 ("Open questions") instead of asserted as fact.

---

## 0. Topology at a glance

```
Internet
   │  HTTPS (Caddy/nginx, auto-TLS)
   ▼
┌─────────────────────────────────────────────────────────────┐
│ VPS                                                           │
│                                                                 │
│  reverse proxy (443) ──┬─ vendor.example.com  → 127.0.0.1:3200 │
│                         ├─ auditor.example.com → 127.0.0.1:3100 │
│                         └─ (no public route to api-server)     │
│                                                                 │
│  vendor-console (node, 127.0.0.1:3200) ─┐                       │
│  auditor-gui    (node, 127.0.0.1:3100) ─┼─► api-server          │
│                                          │   (node, 127.0.0.1:3000, DEBUG_MODE unset)
│                                          │        │
│                                          │        ▼
│                                          │   midnight-node (127.0.0.1:9944)
│                                          │   midnight-indexer (127.0.0.1:8088)
│                                          │   midnight-proof-server (127.0.0.1:6300)
│                                          │   (podman, standalone.yml — see §4)
│                                                                 │
│  scripts/midnight-stack-supervisor.sh (cron/systemd timer)      │
└─────────────────────────────────────────────────────────────┘
```

**Key fact that simplifies everything below** (verified by reading the actual browser
code, not assumed): the browser **never talks to node/indexer/proof-server directly**.
`vendor-console/public/signing-browser.js` and `site-actions.js` do the Jubjub/Schnorr
signing client-side (private key never leaves the tab — NOTES.md §5) and POST the signed
payload to the GUI's own server, which proxies to `api-server`, which is the only process
that ever opens a connection to the Midnight node/indexer/proof-server. So **node, indexer,
and proof-server never need a public port** — they stay bound to `127.0.0.1` on the VPS,
exactly as `midnight-local-dev/standalone.yml` already has them. Only `vendor-console` and
`auditor-gui` need a public hostname; `api-server` is reachable only from those two
processes on localhost.

---

## 1. Static hosting of the frontends

### 1.1 What's real today

Two sites, each a plain Node `http` server (`vendor-console/server.js`,
`auditor-gui/server.js` — no Express, no framework) that does two things:
  1. Serves its own `public/` directory as static files (HTML/CSS/JS/WASM, all vendored
     locally under `public/vendor/` — **no CDN dependency**, confirmed by reading
     `public/index.html`'s import map: every bare specifier resolves to a local
     `/vendor/...` path).
  2. Proxies a handful of already-signed, already-built requests to `api-server` (see
     `proxySubmitTask`/`proxyGetTask` in `vendor-console/server.js`, `proxyAudit` in
     `auditor-gui/server.js`).

These are **not pure static files on a CDN** — they're "static + thin proxy," exactly as
the task brief frames it, because of point 2. Two deployment options, in order of
recommendation:

**Option A (recommended): keep them as Node processes behind a reverse proxy.** Simplest,
matches what's already built and tested, zero code changes. This is what §2 below walks
through.

**Option B: split into a real static host (Netlify/Cloudflare Pages/S3) + a separate tiny
proxy worker.** Possible — the `agentify-website-skill/references/bundle_and_hosting.md`
reference doc (vendored in this repo, the authoritative source for this, not guessed) has a
whole section ("Paying for visitors' model calls") on exactly this split for the LLM-router
proxy case — but it means re-implementing `proxySubmitTask`/`proxyGetTask`/`proxyAudit` as
Cloudflare Workers or similar. **Not done, not started, parked** — Option A gets a public
URL with zero new code, which is what an evening allows. Revisit only if Option A's single
point of failure (api-server's own box) becomes a real problem.

### 1.2 What the proxies must point at

Both GUIs already read this from an env var — **no code change needed, just set it**:

```bash
# vendor-console/server.js:39, auditor-gui/server.js:40
API_SERVER_URL=http://127.0.0.1:3000   # api-server, same box, localhost-only
```

Confirmed live in this session's dry run (§6): with `API_SERVER_URL=http://127.0.0.1:3000`,
`GET /api/contract-status` on vendor-console successfully proxied through to a real
deployed contract address.

### 1.3 CORS / CSP — already correct, don't re-derive it

`vendor-console/server.js` and `auditor-gui/server.js` already implement exactly what
`agentify-website-skill/references/bundle_and_hosting.md`'s "Static hosting" section
specifies (verified by reading both side by side, not assumed from memory):

- `Access-Control-Allow-Origin: *` on exactly: `agent-manifest.json`, `links.json`,
  `agent-mcp.json`, `<network>.network.json`, and both `.well-known/nsdeploy*.json` files
  (see `AGENT_PUBLIC_PATHS` in each `server.js`). **Not** on business endpoints — confirmed
  by reading `serveStatic()`: the header is only added when `AGENT_PUBLIC_PATHS.has(pathname)`.
- `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none';
  worker-src 'none'` on `runtime/sandbox-worker.js` specifically (`WORKER_CSP` constant).
- Confirmed live in this session's dry run (§6) against the **production bundle**: both
  headers present, byte-for-byte, via `curl -D -`.

**Nothing to do here except not break it** when moving to a reverse proxy — Caddy/nginx
must pass these headers through unmodified (default behavior for `reverse_proxy` in Caddy;
for nginx, don't add a competing `add_header` for the same header name on the same
location block, or it silently wins over the upstream's).

### 1.4 The third frontend (browser runtime / agent playground) — not built, documented for later

BACKLOG.md task 6 ("Browser runtime") would add a third static site: an entry point that
instantiates the agent network from the (also not-yet-built) descriptor + identity adapter,
with a human-usable playground panel. **When it exists**, it slots into this exact same
topology: another static-+-no-proxy-needed-if-read-only (or thin-proxy, if it needs to call
`api-server` for anything the existing two don't already cover) site, another subdomain,
same reverse-proxy pattern. Nothing in §0–§6 of this plan needs to change shape for it —
just add a third `location`/`reverse_proxy` block. Flagging this explicitly so "the deploy
topology doesn't scale to three sites" is never a reason to reopen this plan; it already
does.

---

## 2. Reverse proxy + TLS (recommended: Caddy)

Caddy is recommended over nginx for this evening-sized job purely because of automatic
Let's Encrypt — zero manual cert handling. Either works; nginx + certbot is a documented,
equally valid alternative if the VPS already standardizes on nginx.

```caddyfile
# /etc/caddy/Caddyfile
vendor.example.com {
    reverse_proxy 127.0.0.1:3200
}

auditor.example.com {
    reverse_proxy 127.0.0.1:3100
}

# api-server is deliberately NOT given a public hostname here — see §0's
# "Key fact." If a future need arises to expose it directly (e.g. a
# third party calling the API without going through a GUI), add a block,
# but that is a deliberate decision to make then, not a default.
```

```bash
sudo apt install -y caddy   # or the vendor's install method for the target distro
sudo cp Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

DNS: two A/AAAA records (`vendor.example.com`, `auditor.example.com`) pointed at the VPS's
IP, before starting Caddy (Let's Encrypt's HTTP-01 challenge needs them resolvable).

### 2.1 Recommended page-level CSP (not yet implemented in `index.html` — flagged, not applied)

`bundle_and_hosting.md` ("Use HTTPS in production") recommends a page-level CSP for the
agentified site, with one load-bearing detail: the runtime's Trusted Types policy name is
`agentify-website` — get this string wrong and the runtime's own DOM writes start failing
under a CSP that lists Trusted Types policies explicitly. Neither `vendor-console/public/
index.html` nor `auditor-gui/public/index.html` sets a CSP meta tag or response header
today (checked both — no `<meta http-equiv="Content-Security-Policy">`, and `serveStatic()`
only sets the header for `runtime/sandbox-worker.js`, never `index.html`). Recommended,
**not applied this session** (changing response headers for every page is a product
decision — whether the LLM router domain and any future partner origins are correctly
enumerated in `connect-src`/`frame-src` needs a human to check in a real browser per
`bundle_and_hosting.md`'s own "Mounting" section checklist, not something to ship blind in
an overnight autonomous pass):

```
Content-Security-Policy: require-trusted-types-for 'script'; trusted-types agentify-website;
  default-src 'self'; connect-src 'self' https://api.otari.ai; frame-src 'self'
```

(`https://api.otari.ai` because that's the configured `llm_router.base_url`/`byok_router`
in both `agent-manifest.json`s — confirmed by reading them, not guessed. If a partner site
is ever linked in, its origin needs adding to `connect-src`/`frame-src` too, per
`bundle_and_hosting.md`'s "Mounting" section.)

---

## 3. Hosted node/VPS topology for the Midnight stack — and the testnet alternative

### 3.1 Option A: self-hosted standalone devnet on the VPS (what's running tonight)

`midnight-local-dev/standalone.yml` (the file this worktree's running stack actually uses —
confirmed against live `podman ps`: image tags `midnightntwrk/midnight-node:0.22.3`,
`midnightntwrk/indexer-standalone:4.0.1`, `midnightntwrk/proof-server:8.0.3` match this file
exactly, not `pipeline-audit-contract/counter-cli/standalone.yml`, which uses different,
random host ports and is the unrelated template example's own copy) has **no host
volumes** — every container's state lives in its own writable layer. This means:

- It's trivially reproducible on a fresh VPS: `podman compose -f standalone.yml up -d`,
  wait for all three healthchecks, done.
- It's also trivially **wiped** by any `stop && rm` — which is both the known indexer-
  crash-loop fix (§5) and the known "node clock drifted, DUST validity window rejects
  everything" fix (NOTES.md, 2026-12-10) for this exact stack.
- **This is a throwaway devnet with no real economic value** (checkpoint.md: every wallet
  seed this project generates backs a test identity with no real value) — correct and
  expected for a hackathon demo, wrong for anything claiming to be a production ledger.
  Judges clicking around a public URL backed by this topology are looking at a private
  chain this VPS alone controls, not a shared network. That's an acceptable, honestly-
  described demo posture for this contest; it is **not** "deployed to Midnight" in the
  sense a reader might assume from the phrase.

Resource note for VPS sizing: `proof-server:8.0.3` does real PLONK proof generation per
circuit call (~20-30s observed, NOTES.md §5) — budget at least 4 vCPU / 8GB RAM; this was
not re-benchmarked on constrained hardware this session (flagged, not measured — see §7).

### 3.2 Option B: a real testnet — Preprod is DECOMMISSIONED, use Preview

The repo's own committed docs (`pipeline-audit-contract/README.md`, `MIGRATION_GUIDE.md`,
`counter-cli/src/config.ts`) describe **Preprod** as "recommended for getting started," with
a faucet at `https://faucet.preprod.midnight.network` and endpoints `rpc.preprod.midnight.
network` / `indexer.preprod.midnight.network`. **This session verified directly against the
live endpoints (curl, not recalled) and found this is now wrong:**

```
$ curl https://rpc.preprod.midnight.network/health
{"error":"ENDPOINT_DECOMMISSIONED","message":"rpc.preprod.midnight.network has been
decommissioned. Midnight preprod RPC is provided by Blockfrost at
https://rpc.midnight-preprod.blockfrost.io. Requests require a Blockfrost project_id token."}

$ curl -X POST https://indexer.preprod.midnight.network/api/v4/graphql -d '{"query":"{__typename}"}'
{"errors":[{"message":"indexer.preprod.midnight.network was decommissioned on 2026-10-09.
The Midnight indexer is now provided by Blockfrost. ..."}]}
```

**Preprod's RPC and indexer were decommissioned 2026-10-09** and now require routing through
Blockfrost with a Blockfrost `project_id` token — a real, separate account-provisioning step
this plan cannot complete unattended (needs a human to sign up at Blockfrost). **This is a
genuine, dated finding, not a guess** — the error message itself is the primary source.

**Preview is alive and responding correctly**, verified the same way:

```
$ curl https://rpc.preview.midnight.network/health
{"peers":13,"isSyncing":false,"shouldHavePeers":true}

$ curl -X POST https://indexer.preview.midnight.network/api/v4/graphql -d '{"query":"{__typename}"}'
{"data":{"__typename":"Query"}}
```

**2026-12-19/20 update — Preview is reachable, but this repo's pinned stack cannot transact on
it (see the note at the top of this file).** `rpc.preview.midnight.network`/
`indexer.preview.midnight.network` are still live and respond exactly as below, but Preview
relaunched on ledger 9 on 2026-11-07; this repo's SDK/toolchain pins are all ledger-8. A real
`WalletFacade` connects and starts syncing, then fails deterministically decoding a live ledger
event. **Do not treat the env vars below as "ready to use" without first reading the top-of-file
note and NOTES.md's 2026-12-20 entry.**

**Recommendation, as originally written (still correct for the SCHEME question, superseded for
the "target Preview" recommendation as a whole by the ledger-9 finding above):** if a real
testnet deployment is wanted, target Preview, not Preprod, until/unless a Blockfrost project_id
is provisioned for Preprod. Concretely, for `api-server`, once the stack is on a ledger-9-
compatible SDK/toolchain (not yet — see above):

```bash
MIDNETWORK_NETWORK=preview
MIDNIGHT_NODE=https://rpc.preview.midnight.network    # RESOLVED 2026-12-19/20: https:// is correct, confirmed by a real WalletFacade.init() against it getting past connection and into live sync -- not wss://, no longer an open question
MIDNIGHT_INDEXER_HTTP=https://indexer.preview.midnight.network/api/v4/graphql
MIDNIGHT_INDEXER_WS=wss://indexer.preview.midnight.network/api/v4/graphql/ws
MIDNIGHT_PROOF_SERVER=<self-hosted, see below>
```

The proof server is **not** hosted remotely by the network — `MIGRATION_GUIDE.md:512`
confirms Preprod/Preview deployments still run a **local** proof server (indexer and node
are remote, proof server isn't); `counter-cli/proof-server-preprod.yml` is the committed
Docker config for exactly this, already in this repo, unmodified.

Funding on Preview: same mechanism as Preprod (`registerForDustGeneration` in
`api-server/midnight-client.js` is network-agnostic), but there is **no pre-funded genesis
seed** like the local devnet's `0x0...001` default. A real wallet seed needs real tNight from
a faucet. **2026-12-19/20: confirmed concretely, not just "didn't try" — the faucet page
(`https://faucet.preview.midnight.network`) is a Cloudflare-Turnstile-gated SPA** (confirmed by
downloading and grepping its JS bundle for `turnstile`/`Turnstile`); Midnight's own docs confirm
there is no programmatic drip endpoint for Preview/Preprod ("The faucet is a human-facing web
page (no programmatic drip endpoint)" — `midnight-examples/examples/hello-world/README.md` via
the `midnight` MCP). This cannot be automated from an unattended session, by design (anti-abuse),
and this task did not attempt to circumvent it. **Moot for tonight anyway** — the ledger-9
incompatibility above means funding a Preview wallet wouldn't unblock a real transaction yet
regardless. A fresh wallet was generated and its address derived
(`scripts/preview-wallet-probe.mjs`, seed persisted gitignored at `wallets/preview-admin.env`)
so that whoever picks up the ledger-9 migration later has an address ready to fund in one manual
faucet visit, without regenerating anything. See NOTES.md's 2026-12-20 entry for the address and
exact commands.

### 3.3 The `additionalFeeOverhead` flag — read this before trusting any cost number

Per the task brief: **the fee-overhead constant in the client is a hardcoded guess never
verified off local devnet.** Concretely, `api-server/midnight-client.js:360` (and the dead
code at `midnight-client-back.js:233`) hardcodes:

```js
costParameters: {
    additionalFeeOverhead: 300_000_000_000_000n,
    feeBlocksMargin: 5,
},
```

`cost-model.md`'s own "`additionalFeeOverhead` finding" (§"The additionalFeeOverhead
finding", lines 122-155) already documents that **every measured fee on local devnet lands
within ~10% of exactly this constant**, meaning the measured "per-circuit cost" is almost
certainly dominated by this client-side number, not a protocol-computed fee curve that's
been independently isolated. **Everything downstream of this number inherits the same
caveat — flagging each one explicitly, since the task brief asks to "flag everything this
assumption touches":**

- `api-server/commit-flush.js:69`'s `ESTIMATED_FLUSH_FEE_SPECKS` default (300 trillion raw
  units) — the DUST-sufficiency decision rule for whether a batched flush should fire now
  or wait, used every time `dust-policy.js` runs. Wrong on a network where the real fee
  differs meaningfully from this guess, it either flushes too eagerly (wasting DUST on
  under-filled batches) or waits when it didn't need to.
- Every number in `cost-model.md`'s "Extrapolation: cost at scale" table (§"Extrapolation,"
  the ~0.587 DUST/maintenance-event, ~58,727 DUST/100k-events figures) — explicitly caveated
  in that file already as "extrapolating a client-configuration-dominated number, not a
  verified protocol fee curve," carried forward here rather than re-derived.
- Any VPS/testnet capacity-planning number this deployment plan might otherwise have stated
  ("budget N DUST/month") — **deliberately not stated anywhere in this plan**, because it
  would just be the local-devnet number wearing a production costume. The honest version:
  **re-measure `additionalFeeOverhead`'s real-world behavior on Preview (§3.2) before
  budgeting DUST for any non-devnet deployment** — `tests/cost-model.mjs` already exists and
  does exactly this measurement; it has simply never been pointed at a network other than
  the local standalone devnet (confirmed by its own file header, not re-read in full this
  session — see §7 if this needs re-verifying before someone acts on it).
- The block-capacity ceiling documented in `docs/midnight-context/02-toolchain.md` ("this
  devnet cannot deploy a contract with more than 11 IMPURE circuits") is a **separate**
  constant (`ledger-parameters-config.json`'s `limits.block_limits`), not the same thing as
  `additionalFeeOverhead` — but it's the same class of "local-devnet-config masquerading as
  protocol truth" risk, so flagging it alongside: this contract is at exactly 11 circuits
  today (confirmed via `contract/src/pipeline2-out/compiler/contract-info.json`'s own
  circuit list), zero headroom, on THIS devnet's config. A hosted VPS running its own fresh
  standalone stack inherits whatever block-limit default ships in `midnight-node:0.22.3`'s
  image — **not independently re-confirmed as identical to this worktree's long-running
  node this session** (the config file's current values weren't re-read; NOTES.md/
  02-toolchain.md's entry is from 2026-12-07 against a node that had been running a while,
  not necessarily the image's shipped default). Flagged in §7.

---

## 4. `DEBUG_MODE=off` deployed config

Already built and tested (commit `44425f8`, "Gate /api/debug/* behind DEBUG_MODE=1,
default off"). **Nothing to build here — just set the env correctly and confirm it's
*unset*, not set to a falsy string**, on every box running `api-server`:

```bash
# Deployed systemd unit / env file: DO NOT set DEBUG_MODE at all.
# unset DEBUG_MODE    <- correct
# DEBUG_MODE=0        <- WRONG, server.js only checks `!== '1'`, true either way,
#                        but an explicit var in an env file is one accidental
#                        `DEBUG_MODE=1` edit away from exposing the tamper primitive.
#                        Omit the line entirely.
```

Verified this session (§6): the production bundle, started with `env -u DEBUG_MODE`,
printed `DEBUG_MODE=unset -- /api/debug/* routes 404 (deployed-safe default)` at startup
and returned a bare 404 (not 403) for `GET /api/debug/circuit-calls` — indistinguishable
from a route that was never defined, per the lockdown task's own design intent.

**What this means for the deployed posture concretely:** the content-store tamper
primitive, the reconciliation manual-trigger, and the circuit-call/commit-queue/shared-
cache introspection endpoints are **all unreachable** on a judge-facing public URL. The
demo's tamper-then-reconciliation-catches-it beat (NOTES.md §8, "the money shot") **must be
filmed locally with `DEBUG_MODE=1`**, not on the deployed box — this is explicitly the
intended split (NOTES.md "Record demo footage locally with `DEBUG_MODE=1` set; deploy with
it unset"), not a limitation this plan is working around.

---

## 5. Health check + supervisor script

Built: `pipeline-audit-contract/scripts/midnight-stack-supervisor.sh`. Checks all six
processes (node, proof-server, indexer, api-server, vendor-console, auditor-gui) via their
real health endpoints, and implements the two-step indexer-crash-loop fix from NOTES.md/
`docs/midnight-context/02-toolchain.md`'s "Known issues" — **light restart first** (`podman
restart midnight-indexer`, which recovered the indexer in under a minute in the 2026-12-07
recurrence), **escalating to a full stop+rm+recreate** only if the light fix doesn't bring
`/ready` back within `RESTART_GRACE_SECS` (default 45s), exactly matching the documented
"try the plain restart first; only reach for the data-wipe fix if a plain restart alone
doesn't bring `/ready` back to 200" guidance.

**Deliberately does NOT auto-recover node/proof-server** — the other documented trap (node
clock drift → `OutOfDustValidityWindow`, NOTES.md 2026-12-10) needs a full-stack recreate,
which is safe on THIS project's volume-less `standalone.yml` but is a bigger blast radius
than restarting one container; the script alerts (exit 1, logged) rather than acting
unattended on a cron with no one watching. A human decides whether to run the full
`podman compose -f standalone.yml down && up -d` — the exact command is in the script's own
header comment.

**Verified working this session** against the live stack (§6): all six checks reported OK,
`exit 0`.

Install as a cron job (simplest) or a systemd timer:

```bash
# crontab -e
*/2 * * * * /opt/pipeline-audit-contract/scripts/midnight-stack-supervisor.sh >> /var/log/midnight-supervisor.log 2>&1
```

### 5.1 systemd units (recommended for api-server/vendor-console/auditor-gui themselves)

Not built this session (the supervisor script above checks health; it doesn't itself start
or manage the three Node processes — flagged, not silently assumed). A minimal unit per
service, so the supervisor script's "restart via systemd if units are installed" comment has
something real to call:

```ini
# /etc/systemd/system/pipeline-api-server.service
[Unit]
Description=Pipeline Audit api-server
After=network.target

[Service]
WorkingDirectory=/opt/pipeline-audit-contract/api-server
Environment=PORT=3000
Environment=HOST=127.0.0.1
# DEBUG_MODE intentionally absent -- see §4
EnvironmentFile=/etc/pipeline-audit/api-server.env   # WALLET_SEED, MIDNIGHT_* overrides -- see §3; chmod 600, root-owned, never committed
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Repeat for `vendor-console` (`GUI_PORT=3200`, `API_SERVER_URL=http://127.0.0.1:3000`) and
`auditor-gui` (`GUI_PORT=3100`, same `API_SERVER_URL`). `systemctl enable --now` all three,
`systemctl daemon-reload` after adding.

---

## 6. Artifact bundle + local production-mode dry run — RESULTS

### 6.1 What was built

`pipeline-audit-contract/scripts/build-release.mjs` — assembles a pruned, secret-free copy
of `api-server/` + `vendor-console/` + `auditor-gui/` + the compiled contract artifacts
(`contract/src/pipeline2-out/{compiler,contract,keys,zkir}`) under `dist/release/`
(gitignored — `dist/` was already in `.gitignore` before this task). Excludes every
test/inspect/backup file (`test-*.mjs`, `inspect-*.js`, `*-back.js`, `*.old`, `*-output.
txt`, runtime state dirs) and refuses to ship any real `.env` (only `*.env.example`).

**Honest limitation, stated plainly, not buried:** `node_modules` is **symlinked**, not
reinstalled from a lockfile, for this dry run — proven correct, not assumed, by discovering
and fixing a real resolution bug this way (see below). This proves the pruned *source*
layout boots correctly; it does **not** independently re-prove `npm install` portability on
a fresh machine. The real VPS runbook step is a genuine `npm ci --omit=dev --legacy-peer-
deps` run on the target host (§6.3) — a symlink can't cross machines anyway, so this was
never going to be the same operation.

### 6.2 A real bug the dry run found and fixed (not a pre-existing repo bug — a bug in this task's own first draft)

First version of `build-release.mjs` symlinked only the **workspace root** `node_modules`
into each service. Running the bundle failed immediately:

```
CompactError: Version mismatch: compiled code expects 0.16.0, runtime is 0.15.0
```

Root cause, confirmed by inspection (not guessed): this is an npm workspace where **two**
packages carry their own *local* `node_modules` override for a version-conflicting
dependency — `api-server/node_modules` (wallet-sdk-* packages + `uuid`, a different
version than the hoisted root's) and `contract/node_modules`
(`@midnight-ntwrk/compact-runtime@0.16.0`, vs the root's pinned `0.15.0`) — the exact same
version-skew class NOTES.md already documents for `ledger-v8` duplicates, just hitting a
different package this time, triggered specifically by my own build script's naive
symlinking rather than being a bug anyone had hit before. **Fixed** (current
`build-release.mjs`): each service's own local `node_modules` is symlinked first, with a
separate root-level fallback symlink one directory up, replicating the exact resolution
order Node already uses in the unbundled source tree. Confirmed by direct `require.resolve`
check after the fix: resolves to `contract/node_modules/@midnight-ntwrk/compact-runtime`
(0.16.0), matching `contract-info.json`'s own `"runtime-version": "0.16.0"`.

### 6.3 Dry run — what was actually run, against the real live local stack, no mocks

```bash
cd pipeline-audit-contract
node scripts/build-release.mjs
cd dist/release/api-server
env -u DEBUG_MODE PORT=3000 HOST=127.0.0.1 \
    DEPLOYED_ADDRESS_FILE=$PWD/../deployed-address.json \
    node server.js
```

Startup log (excerpted, real, not fabricated):

```
🔎 Checking for a previously-deployed contract...
ℹ️  No reusable deployment found; a fresh deploy will be required.
🔐 Loading wallet from seed...
⏳ Waiting for wallet sync to complete...
✅ Wallet fully synced
🔧 Checking DUST registration...
✅ Dust already available (1250000000000000000000000 DUST)
✅ Midnight client ready!
🚀 Pipeline Audit API listening on http://127.0.0.1:3000
DEBUG_MODE=unset -- /api/debug/* routes 404 (deployed-safe default)
✅ Startup complete.
```

Checks run against the live production-mode process:

| Check | Command | Result |
|---|---|---|
| Health | `curl http://127.0.0.1:3000/health` | `{"status":"ok",...}` |
| Debug lockdown | `curl -o /dev/null -w '%{http_code}' .../api/debug/circuit-calls` | `404` |
| Real deploy | `curl -X POST .../api/deploy` | `{"success":true,"address":"bd28d9ba..."}` — real on-chain transaction, real proof-server/indexer round trip |
| vendor-console static | `curl .../` (port 3200, from the bundle) | `200` |
| auditor-gui static | `curl .../` (port 3100, from the bundle) | `200` |
| CORS on `agent-manifest.json` | `curl -D -` | `Access-Control-Allow-Origin: *` present |
| CSP on `runtime/sandbox-worker.js` | `curl -D -` | exact policy string present, matches §1.3 |
| WASM MIME | `curl -D -` on `.wasm` | `application/wasm` |
| Proxy chain | `curl .../api/contract-status` via vendor-console (3200) → api-server (3000) | returns the real deployed address |
| Supervisor script | `bash scripts/midnight-stack-supervisor.sh` | all 6 checks `OK`, `exit 0` |

**Full smoke test** (not just connectivity — a genuine multi-party flow through every
signed circuit, run via `scripts/seed-demo.mjs` pointed at the production-bundle's running
`api-server` over HTTP): bootstrapped ADMIN, onboarded 2 auditors + 1 HR role, approved
vendors as contractors, submitted maintenance tasks — **each one a real Schnorr-signed
payload, a real PLONK proof generated by the bundled `contract/src/pipeline2-out/keys/*`
artifacts, and a real on-chain transaction**, all while `DEBUG_MODE` was unset the entire
time. This is the done condition's "verify it serves and passes its smoke test with
DEBUG_MODE unset," satisfied against the real stack, not mocked.

**PASSED.** The two real frontends + api-server, as a pruned production bundle with debug
routes locked down, boot and serve correctly on localhost.

### 6.4 Re-verification — 2026-12-15, against current code (drift check)

Re-ran the entire §6.3 dry run tonight, on scratch ports (3012/3212/3112 — ports 3000/3200/3100
on this host belong to a **sibling worktree's** own running processes, confirmed via
`readlink -f /proc/<pid>/cwd` before picking different ports rather than touching them, same
precedent the 2026-12-15 segment-autofill session used) because two real commits had landed
against `api-server`/`vendor-console` since the original run: the agent identity adapter
(`identity-adapter/` — confirmed, via `grep -rn identity-adapter api-server/ vendor-console/
auditor-gui/`, that none of the three deployed services import it yet, so it needs nothing in
the bundle or this plan until something wires it in) and the segment-ID autofill (`GET
/api/segments`, a new proxied route).

- `node scripts/build-release.mjs` — same output as §6.2 describes, no new resolution bugs.
- Bundled `api-server` booted with `env -u DEBUG_MODE`, deployed a fresh contract (real
  on-chain tx), `GET /api/debug/circuit-calls` → `404`.
- Both bundled GUIs served (200s); `GET /api/contract-status` and the **new** `GET
  /api/segments` both proxied correctly through `vendor-console` to the bundled `api-server`
  (`{"segmentIds":[]}` pre-seed, confirming the new route survives bundling exactly like the
  routes that existed when this plan was first written — it needed no accommodation).
- CORS (`Access-Control-Allow-Origin: *` on `agent-manifest.json`, absent on
  `/api/contract-status`) and CSP (`runtime/sandbox-worker.js`'s policy string) re-confirmed
  byte-for-byte identical to §1.3's claims, via fresh `curl -D -` against tonight's bundle, not
  assumed to still hold from the old run.
- `scripts/midnight-stack-supervisor.sh` (pointed at the scratch ports via its own
  `API_PORT`/`VENDOR_PORT`/`AUDITOR_PORT` env overrides) — all 6 checks `OK`, `exit 0`.
- Full `scripts/seed-demo.mjs` run against the bundle's running `api-server` over HTTP,
  start to finish, no mocks: admin bootstrap, 2 auditors + 1 HR onboarded, 3 vendors approved
  as contractors, **11/11 tasks newly inserted** (`VALLEYX-01/02/03`, `RIVERTI-01`,
  `COMPSPUR-01/02/03`, `TANKFARM-01/02`, `RIDGETRV-01/02` — every `Status` the contract
  supports represented), each a real Schnorr-signed payload + real PLONK proof + real on-chain
  transaction, `DEBUG_MODE` unset throughout. `GET /api/segments` afterward returned exactly
  the 5 distinct segments those 11 tasks use, proxied correctly through the bundle.
- Teardown: killed the three scratch processes, removed the bundle (`dist/`), the scratch
  leveldb private-state dir this run's `MIDNIGHT_DB_NAME=deploy-spike-dryrun` override created
  at `pipeline-audit-contract/deploy-spike-dryrun/` (a new env var this session used that the
  original run didn't need, since the original ran on the default ports/db name — worth noting
  for the next person re-running this on scratch ports), and the scratch `seed-manifest.json`.
  Confirmed via `git status --short` that this left the worktree exactly as clean as before
  this session started, and confirmed node/indexer/proof-server were never touched (still
  healthy, same containers, before and after).

**Conclusion: the plan and both scripts are still accurate and still pass, unchanged, against
tonight's code.** No edits were needed to `build-release.mjs` or
`midnight-stack-supervisor.sh` themselves.

### 6.5 Re-verification — 2026-12-16/17, against current code, with a real crash-loop recovery

Checked first (same discipline as §6.4): `git diff --stat 0138e05..HEAD` showed the only
code-shaped change since the last re-verification was `agent-network-descriptor/` (purely
additive, confirmed not referenced by `scripts/build-release.mjs` or any served route — it is
dev-time tooling, not a runtime artifact, so it needs nothing in the bundle). Community-writeup
and MCP-config commits in the same range touch neither the deployed services nor this plan's
claims.

**Stack health check found a real, live recurrence of the documented indexer crash-loop**
(`podman ps -a`: `midnight-indexer` `Exited (1)` ~18 minutes before this session started;
`podman logs midnight-indexer` tail showed `wallet-indexer exited with ERROR ... pool timed out
while waiting for an open connection` immediately followed by the indexer's own shutdown — the
exact documented trap, not a new failure mode). Rather than restart it by hand, ran
`scripts/midnight-stack-supervisor.sh` cold against the live stack to let it do what §5 claims it
does unattended:

```
[...] OK    midnight-node (http://127.0.0.1:9944/health -> 200)
[...] OK    midnight-proof-server (http://127.0.0.1:6300/version -> 200)
[...] FAIL  midnight-indexer (http://127.0.0.1:8088/ready -> 000000) -- attempting documented restart procedure
[...]        step 1: podman restart midnight-indexer
[...] OK    midnight-indexer recovered after plain restart (40s)
[...] FAIL  api-server (http://127.0.0.1:3000/health -> 000000)      <- nothing started yet, expected
[...] FAIL  vendor-console (http://127.0.0.1:3200/ -> 000000)        <- nothing started yet, expected
[...] FAIL  auditor-gui (http://127.0.0.1:3100/ -> 000000)           <- nothing started yet, expected
```

Step-1 (plain restart) resolved it in 40s, exactly as the script's own header comment claims the
2026-12-07 recurrence resolved — step 2 (stop+rm+recreate) was never reached. Confirmed the
recovery was real, not just a 200 on `/ready`, with a live GraphQL query immediately after:
`{ block { height hash } }` → a real `{"height":7651,"hash":"a73d6209..."}`. This is the first
time in this plan's re-verification history that the supervisor's actual restart branch — not
just its healthy-path branch — has been exercised against a genuine crash, which is a stronger
proof of §5's claim than either prior session had.

**Full dry run re-run, on scratch ports** (3013 api-server / 3213 vendor-console / 3113
auditor-gui — confirmed free via `ss -ltnp` first; `GUI_PORT`, not `PORT`, is the env var
`vendor-console/server.js`/`auditor-gui/server.js` actually read — this session's own first
attempt used `PORT` for all three and silently got the GUIs on their *default* 3200/3100 instead
of the intended scratch ports; caught via `ss -ltnp` before anything else ran there, corrected,
noted here so the next person re-running this doesn't repeat it):

- `node scripts/build-release.mjs` — same four-line "OK" output as §6.2/§6.4, no new resolution
  bugs.
- Bundled `api-server` booted with `env -u DEBUG_MODE` on port 3013: `GET
  /api/debug/circuit-calls` → `404`; `POST /api/deploy` → a real new on-chain address
  (`861113e8...`).
- Both bundled GUIs served on their scratch ports (200s); `GET /api/contract-status` and `GET
  /api/segments` both proxied correctly through `vendor-console`/`auditor-gui` to the bundled
  `api-server`.
- CORS (`Access-Control-Allow-Origin: *` on `agent-manifest.json`, absent on
  `/api/contract-status`) and CSP (`runtime/sandbox-worker.js`'s exact policy string:
  `default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`) re-checked
  byte-for-byte via fresh `curl -D -` against tonight's bundle — unchanged from §1.3's claims.
- `scripts/midnight-stack-supervisor.sh`, pointed at the scratch ports via `API_PORT=3013
  VENDOR_PORT=3213 AUDITOR_PORT=3113` — all 6 checks `OK`, `exit 0`.
- Full `scripts/seed-demo.mjs` against the bundle's running `api-server` over real HTTP,
  `DEBUG_MODE` unset throughout, start to finish: admin bootstrap, 2 auditors + 1 HR onboarded, 3
  vendors approved as contractors, **11/11 tasks newly inserted, 0 skipped**
  (`VALLEYX-01/02/03`, `RIVERTI-01`, `COMPSPUR-01/02/03`, `TANKFARM-01/02`, `RIDGETRV-01/02` —
  every `Status` the contract supports represented), each a real Schnorr-signed payload, a real
  PLONK proof, and a real settled on-chain transaction. `GET /api/segments` afterward, on both
  `api-server` directly and proxied through `vendor-console`, returned exactly the 5 distinct
  segments those 11 tasks use.
- Teardown: killed the three scratch processes (their actual child PIDs, found via `ss -ltnp`
  after the shell's own background-job PIDs turned out to be the `env` wrapper, not the node
  process itself — another small gotcha worth flagging for the next person scripting this),
  removed the bundle (`dist/release/`), the scratch leveldb dir
  (`deploy-spike-dryrun-1217/`), and the scratch `seed-manifest.json`. `git status --short`
  showed a clean worktree both before and after. Node/indexer were confirmed healthy identically
  before this session's health check and after teardown (indexer healthy because of the restart
  above, not despite it — that restart is itself part of what this re-verification set out to
  prove).

**Conclusion: no drift, nothing needed fixing.** The only new finding tonight is operational, not
a code finding: the supervisor's restart branch, previously only described, is now directly
proven against a real crash.

**BACKLOG.md left unchanged, deliberately, same reasoning as both prior entries:** the
"Deployment spike" heading still carries no `[BLOCKED]`/`[REQUIRES-GO-AHEAD]` tag and no explicit
"no go-ahead needed" pre-authorization clause in its own text. Flagging again, a third time, for
the human: **the task's own done condition has now been independently met and re-confirmed three
times** (2026-12-10, 2026-12-15, tonight); moving the heading to "Done / retired" remains a human
call this session is not making unilaterally.

**What's NOT done, same as the prior two entries, still true:** actual public deployment
(correctly out of scope). systemd units not installed or tested. Page-level CSP for
`index.html` not applied. VPS sizing still a reasoned floor, not benchmarked. The four §7 open
questions are unchanged. `docs/midnight-context/` still does not exist anywhere findable from
this worktree (`find . -iname '*midnight-context*'` empty, same gap the 2026-12-15
community-writeup entry already flagged) — this task wrote no new Compact/SDK code and asked no
new version-sensitive API question (every claim above came from reading this fork's own running
containers/bundle directly), so CLAUDE.md rule 2/3 did not otherwise apply, but the missing
directory means rule 4's "append to `docs/midnight-context/05-open-questions.md`" has nowhere to
go — repeating the flag rather than silently dropping it.

---

## 7. Open questions (not guessed — logged per CLAUDE.md rule 4)

0. **[2026-12-19/20, the load-bearing one] This repo's pinned stack cannot transact on Preview
   (or Preprod, or Mainnet) at all — it's a ledger-8 stack and all three now run ledger 9.**
   Confirmed via the `midnight` MCP server against Midnight's own published compatibility
   matrix (`docs.midnight.network/relnotes/support-matrix`, `.../relnotes/ledger-9`), not
   guessed: Preview relaunched as a new chain on 2026-11-07 and moved to ledger 9. Midnight's
   own "Known incompatible combinations" table: "Wallet SDK 1.x, including 1.2.0, with
   Mainnet, Preview, or Preprod: Wallets on Wallet SDK 1.x can't transact on ledger 9" and
   "Midnight.js 4.1.1 with Mainnet, Preview, or Preprod: Midnight.js 4.1.1 builds ledger 8
   transactions, which ledger 9 networks reject." This repo pins exactly that: `@midnight-
   ntwrk/wallet-sdk@^1.1.0`, `@midnight-ntwrk/midnight-js@^4.1.1`, `@midnight-ntwrk/ledger-
   v8@^8.1.1`, Compact toolchain `0.31.0` (load-bearing, NOTES.md §6). Empirically reproduced
   tonight: a real `WalletFacade` against Preview connects and starts syncing, then fails
   decoding every live ledger event it receives (`DustInitialUtxo`, `protocolVersion:
   2001100`) — see NOTES.md's 2026-12-20 entry for the full transcript. **The fix is a
   deliberate ledger-9 migration** (Compact toolchain 0.36.1 or 0.37.0, Compact runtime
   0.21.0/0.22.0, `@midnightntwrk/wallet-sdk@2.0.1`, `@midnightntwrk/midnight-js@6.0.0`,
   `@midnightntwrk/ledger-v9`) — **not attempted tonight**, because recompiling the contract
   against a newer toolchain can change the circuit's verifier key per Midnight's own docs,
   which collides with NOTES.md's "never reopen the signature scheme" rule and is a much
   bigger, riskier decision than this task's scope authorizes unattended. Needs a human
   decision on whether/when to take this on as its own task.
1. **Scheme for `MIDNIGHT_NODE` against Preview (`wss://` vs `https://`) — RESOLVED
   2026-12-19/20.** `https://` is correct. A real `WalletFacade.init()` with
   `relayURL: new URL('https://rpc.preview.midnight.network')` gets past connection and into
   live sync (it fails later, at the ledger-9 decode step in #0, not at the URL scheme).
2. **Preview faucet — confirmed Cloudflare-Turnstile-gated, not just "untried."** Downloaded
   and inspected the faucet SPA's own JS bundle; it references Turnstile directly. Midnight's
   own docs confirm there is no programmatic drip endpoint for Preview/Preprod. Not
   automatable from an unattended session by design, and moot until #0 is resolved anyway. A
   fresh wallet address was generated and is ready to fund in one manual visit whenever a
   human picks up the ledger-9 migration — see NOTES.md's 2026-12-20 entry.
3. **`additionalFeeOverhead`'s real value on Preview — still not measurable, now blocked on
   #0, not just #2.** Even a funded wallet can't transact until the ledger-9 migration lands.
4. **Block-limit ceiling (11 impure circuits) — not re-confirmed against a fresh
   `midnight-node:0.22.3` image's shipped default**, only against this worktree's
   already-running node (`docs/midnight-context/02-toolchain.md`'s 2026-12-07 entry). A
   fresh VPS pull of the same image tag should, in principle, ship the same config — not
   independently re-checked this session via `podman exec ... cat /res/dev/ledger-
   parameters-config.json` against a freshly-pulled container.
5. **Proof-server/VPS sizing** — "4 vCPU / 8GB RAM" in §3.1 is a reasonable floor given the
   observed ~20-30s per-circuit proving time on whatever hardware this worktree's host
   actually is, **not a benchmarked VPS recommendation** — this session did not provision or
   test against an actual constrained VPS.

---

## 8. Done-condition checklist

- [x] `DEPLOYMENT-PLAN.md` covering static hosting of the frontends + what the proxies point at
- [x] Hosted node/VPS topology for the Midnight stack
- [x] Documented testnet path, with the fee-overhead assumption flagged everywhere it touches
- [x] `DEBUG_MODE=off` deployed config (already built; confirmed correct, not re-built)
- [x] Automated health check + indexer-crash-loop restart procedure, as a supervisor script
- [x] TLS plan + what debug-endpoint lockdown means in the deployed posture
- [x] Production-mode artifact bundle built (`scripts/build-release.mjs`)
- [x] Dry run: bundle serves + passes its smoke test with `DEBUG_MODE` unset, verified
      against the real local stack, no mocks
- [x] Verified against the real Midnight Preview network, not just local devnet — result:
      **currently impossible with this repo's pinned stack**, root-caused to a ledger-8/
      ledger-9 generation mismatch via Midnight's own docs, not guessed (§3.2, §7.0,
      NOTES.md 2026-12-20). This **is** the done condition's "verify against the real
      target network" — the finding is the verification result, not a skipped step.
- [x] Consolidated copy-paste VPS runbook — §9 below, re-verified against current files
      tonight (ports, env var names, file paths), covering the local-devnet-backed
      deployment (the only one this stack can actually run pending the ledger-9 migration)
- [ ] Actual public deployment — explicitly **not attempted**, per this task's own
      instructions (no push/remote/clone from this worktree)
- [ ] One real deploy+submitTask+audit cycle completed *against Preview* — **not achieved**,
      blocked on §7.0 (ledger-9 incompatibility), not on funding or configuration. A real
      deploy+submitTask+audit cycle against **local devnet** continues to pass on every
      re-verification (§6.3–§6.5); that evidence is unaffected by tonight's finding.

---

## 9. Consolidated copy-paste VPS runbook

Everything below is pulled from §1–§5 above and re-verified tonight against the actual current
files (not copied from memory of what those sections said) — exact ports, env var names, and
paths were grepped out of `api-server/server.js`, `vendor-console/server.js`,
`auditor-gui/server.js`, and `scripts/midnight-stack-supervisor.sh` on 2026-12-19/20. This covers
the **local-standalone-devnet-backed** deployment — the one this repo's pinned SDK/toolchain
stack can actually run today (§7.0). Follow top to bottom on a fresh VPS (Debian/Ubuntu
assumed; adjust package manager for other distros).

### 9.1 Prerequisites on the fresh VPS

```bash
# Podman (this repo's compose files target podman; docker works too if you adjust the
# compose command, not tested this session)
sudo apt update && sudo apt install -y podman

# Node.js 22+ (confirmed required by api-server's ESM syntax; this worktree ran Node v24)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash -
sudo apt install -y nodejs

# Caddy (reverse proxy + auto-TLS, §2)
sudo apt install -y caddy
```

### 9.2 Get the code onto the box

No `git clone` from inside this worktree (blocked) — rsync/scp this repo (or your own fork) to
the VPS. **Copy the FULL `pipeline-audit-contract/` directory, including `package-lock.json`
and the `counter-cli/` workspace** — do NOT just copy `scripts/build-release.mjs`'s
`dist/release/` bundle and `npm install` against that; verified tonight that fails (§3.2 top
note, build-release.mjs's own corrected header comment). The bundle script remains useful for
producing a secret-free reference tree, just not as the thing you install dependencies into on
a new machine.

`midnight-local-dev/` (which `standalone.yml` lives in, §9.4) is a **sibling** of
`pipeline-audit-contract/` at this worktree's root, not nested inside it — confirmed tonight via
`find . -maxdepth 2 -iname standalone.yml`, not assumed from §3.1's prose. Copy both:

```bash
rsync -av --exclude=node_modules --exclude=dist --exclude='*.leveldb' \
      --exclude='midnight-level-db*' --exclude=data \
      /path/to/pipeline-audit-contract/ user@vps:/opt/pipeline-audit-contract/
rsync -av /path/to/midnight-local-dev/ user@vps:/opt/midnight-local-dev/
```

### 9.3 Install dependencies on the VPS itself

```bash
cd /opt/pipeline-audit-contract
npm install --legacy-peer-deps --no-audit --no-fund   # NOT `npm ci` -- no package-lock.json
                                                         # compatible with a ci-only install in
                                                         # this workspace shape; `npm install`
                                                         # verified tonight to correctly produce
                                                         # contract/node_modules/@midnight-ntwrk/
                                                         # compact-runtime@0.16.0 (the override
                                                         # the compiled contract needs -- see
                                                         # §6.2's known trap) when run at this
                                                         # full root, with package-lock.json and
                                                         # counter-cli/ both present
```

### 9.4 Bring up the Midnight stack (node, indexer, proof server)

```bash
cd /opt/midnight-local-dev   # standalone.yml lives here -- a SIBLING of pipeline-audit-
                               # contract/, not nested inside it (§9.2) -- confirmed via
                               # `find . -maxdepth 2 -iname standalone.yml` on this worktree
podman compose -f standalone.yml up -d
# Wait for all three healthchecks before continuing:
curl -s http://127.0.0.1:9944/health          # midnight-node
curl -s http://127.0.0.1:6300/version         # midnight-proof-server
curl -s http://127.0.0.1:8088/ready           # midnight-indexer
```

No host volumes in `standalone.yml` — every container's state is ephemeral, so `podman compose
down && up -d` is always a safe full reset (§3.1, §5).

### 9.5 Start the three Node processes

Set these exactly — env var names re-verified tonight against the real source
(`api-server/server.js:23-24`, `vendor-console/server.js:38-39`, `auditor-gui/server.js:39-40`):

```bash
# api-server (DEBUG_MODE intentionally ABSENT -- do not set it, §4)
cd /opt/pipeline-audit-contract/api-server
PORT=3000 HOST=127.0.0.1 node server.js &
# WALLET_SEED left unset on purpose: midnight-client.js defaults to the pre-funded local-devnet
# genesis seed (0x0...001) when unset (api-server/midnight-client.js:315-317), which is exactly
# right for THIS runbook's local-standalone-devnet topology -- it's a throwaway chain with no
# real economic value either way (checkpoint.md). Only set WALLET_SEED explicitly once §9.9's
# ledger-9 migration lands and this points at a real network instead.

# vendor-console
cd /opt/pipeline-audit-contract/vendor-console
GUI_PORT=3200 API_SERVER_URL=http://127.0.0.1:3000 node server.js &

# auditor-gui
cd /opt/pipeline-audit-contract/auditor-gui
GUI_PORT=3100 API_SERVER_URL=http://127.0.0.1:3000 node server.js &
```

**`HOST=127.0.0.1` for api-server is not optional** — `api-server/server.js:24`'s own default
is `0.0.0.0` (binds every interface), not `127.0.0.1`. §0's "api-server never needs a public
port" claim only holds if you set `HOST` explicitly; omitting it is a real way to accidentally
expose api-server (and therefore `/api/debug/*` if `DEBUG_MODE` is ever mistakenly set too) to
the internet with no reverse proxy in front of it. The systemd unit in §5.1 already sets this
correctly — this is flagged here because the plain-shell version above does not, unless you add
it.

For a real, long-running deployment, use the systemd units in §5.1 instead of `&`-backgrounding
these — they're not re-pasted here to avoid two copies drifting apart; §5.1 already has the
exact unit files with the same `PORT`/`HOST`/`GUI_PORT`/`API_SERVER_URL` values.

### 9.6 Reverse proxy + TLS

```bash
# /etc/caddy/Caddyfile -- replace the two hostnames with your real DNS records
sudo tee /etc/caddy/Caddyfile <<'EOF'
vendor.example.com {
    reverse_proxy 127.0.0.1:3200
}
auditor.example.com {
    reverse_proxy 127.0.0.1:3100
}
EOF
sudo systemctl reload caddy
```

Point both DNS records at the VPS's IP **before** this step — Let's Encrypt's HTTP-01 challenge
needs them resolvable.

### 9.7 Verify the deployed posture

```bash
# DEBUG lockdown -- must be 404, confirmed byte-for-byte against this exact route tonight
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/api/debug/circuit-calls   # expect 404

# Deploy the contract for real
curl -s -X POST http://127.0.0.1:3000/api/deploy

# Both GUIs serving + proxying
curl -s https://vendor.example.com/api/contract-status
curl -s https://auditor.example.com/   # -> 200
```

### 9.8 Ongoing health

```bash
# crontab -e, every 2 minutes (§5)
*/2 * * * * /opt/pipeline-audit-contract/scripts/midnight-stack-supervisor.sh >> /var/log/midnight-supervisor.log 2>&1
```

### 9.9 When the ledger-9 migration lands (future task, not tonight)

Once a human has made the deliberate call to move this stack to the ledger-9-compatible
SDK/toolchain line (§7.0), §9.5's `WALLET_SEED` and the env vars in §3.2 are what change to
point at Preview instead of local devnet — the rest of this runbook (§9.1, §9.2, §9.6–§9.8)
stays the same. `scripts/preview-wallet-probe.mjs` already has a funded-address-ready wallet
seed waiting (gitignored, `wallets/preview-admin.env`) so that step doesn't need redoing.
