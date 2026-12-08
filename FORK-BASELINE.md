# FORK-BASELINE.md — fork baseline + agentic-web scaffold build record

Covers BACKLOG.md's "Fork baseline" task AND the implementation pass that followed
SPEC-GAP-ANALYSIS.md's proposed build order (Phases 1-4: vendor the official toolchain,
identity/signing boundary, network+manifest, mount+test). Written honestly: this
session hit a real, unresolved environment blocker on the live-chain half of
verification, documented in full below rather than glossed over.

## Versions in play

- Node: v24.21.0, npm 11.19.0
- Compact compiler used for the committed `contract/src/pipeline2-out/` artifacts:
  **0.31.0** (language-version 0.23.0, runtime-version 0.16.0) — confirmed from
  `contract/src/pipeline2-out/compiler/contract-info.json`, matching NOTES.md's "pin is
  LOAD-BEARING" note. Not recompiled — no contract changes this session.
- Containers: `midnightntwrk/midnight-node:0.22.3`, `midnightntwrk/indexer-standalone:4.0.1`,
  `midnightntwrk/proof-server:8.0.3`, `redis:7-alpine`.
- Agentify-website skill vendored from `cognizant-ai-labs/agentic-web` at `main`,
  fetched 2026-12-07 (see `pipeline-audit-contract/agentify-website-skill/NOTICE.md`).

## Commands run

```
cd pipeline-audit-contract && npm install --legacy-peer-deps   # 601 packages, clean
node api-server/server.js                                       # repeated, see below
curl -X POST http://localhost:3000/api/deploy                   # attempted repeatedly
node pipeline-audit-contract/agentify-website-skill/scripts/build_network.mjs \
  vendor-console/public/pipeline_vendor.hocon --manifest vendor-console/public/agent-manifest.json
node pipeline-audit-contract/agentify-website-skill/scripts/build_network.mjs \
  auditor-gui/public/pipeline_auditor.hocon --manifest auditor-gui/public/agent-manifest.json
```

## What's verified (static/structural — all passed)

- `npm install --legacy-peer-deps` at the monorepo root: clean, 601 packages.
- Both agent networks (`pipeline_vendor`, `pipeline_auditor`) build and validate with
  **zero errors and zero warnings** against the official `build_network.mjs` validator
  — checks manifest/network consistency, unused/unlisted `website_*` tools, oversized
  instructions, missing models, bad partner URLs, and the bridge file placement.
- `agent-manifest.json`, `pipeline_vendor.network.json`/`pipeline_auditor.network.json`,
  `links.json`, `agent-mcp.json`, and the two `.well-known/nsdeploy*.json` discovery
  files all generated and confirmed served with `Access-Control-Allow-Origin: *` from
  both `vendor-console/server.js` and `auditor-gui/server.js` (curl-verified).
- All new/modified JS (`page.js`, `site-actions.js`, `site.js`, `app.js`,
  `server.js` for both GUIs) passes `node --check`.
- `vendor-console`, `auditor-gui` static servers start and serve correctly.

## What's NOT verified this session: a live on-chain agent-tool call

This is the real gap, and the reason to read this section before trusting anything
above as "done end to end." Every attempt to get a stable `api-server` instance
synced against the local devnet hit the project's own documented flakiness
(BACKLOG.md: "the local indexer sometimes crash-loops on a SQLite pool-exhaustion bug
under load"), escalated here:

1. First `api-server` start: wallet synced, `Startup complete` printed, but
   `POST /api/deploy` failed with `1010: Invalid Transaction: Custom error: 171`.
2. Retried: `Deployment error: ... ServerError: An unknown error occurred` traced to
   `wallet-sdk-indexer-client/HttpQueryClient.js` — the indexer itself.
3. Checked indexer: `curl .../api/v4/graphql` returned connection-refused (`000`)
   despite the container reporting `healthy`. Restarted it (`podman restart
   midnight-indexer`) — came back responsive immediately.
4. Restarted `api-server` fresh against the restarted indexer: same `Wallet.Sync`
   error loop (three distinct SDK sync paths — unshielded, shielded, dust — all
   failing), never reaching "wallet synced" at all this time.
5. Restarted the **entire stack** (node, indexer, proof-server, redis). Immediately
   after, `midnight-indexer` itself **exited with code 1** — the crash-loop BACKLOG.md
   warned about, caught directly. `podman start midnight-indexer` brought it back,
   stayed healthy and GraphQL-responsive for the next several minutes of checking.
6. `api-server`, restarted again against this freshly-recovered indexer: stuck at
   "Waiting for wallet sync to complete," logging the same three `Wallet.Sync` errors
   on a tight retry loop for 3.5+ minutes straight, never progressing. Killed it there
   rather than let it spin indefinitely.

`podman logs` for `midnight-indexer` produced no output at all across several attempts
(with and without `--tail`, backgrounded, with a hard kill) — could not get container-
internal logs in this sandboxed environment to diagnose further. `midnight-node` and
`midnight-proof-server` were healthy and responsive throughout (confirmed via RPC
`system_health` and `/health` respectively) — the flakiness is isolated to the indexer
and the wallet-SDK's sync against it, consistent with BACKLOG's own diagnosis, not
something introduced by the agent-scaffold work. **Distinguishing carefully, per this
task's own instruction: this is the documented environmental issue, not a code
regression in anything built this session.**

**Net effect:** `tests/agentic-web-vendor-e2e.mjs` and `tests/agentic-web-auditor-e2e.mjs`
(written this session, see below) are real, non-mocked integration tests that call the
actual `page.js`/`site-actions.js` code over HTTP against a live `api-server` — but
they were **not run to a passing result** in this session, because no `api-server`
instance stayed synced long enough to deploy+seed a contract. Re-run them once the
stack is stable:

```
node scripts/seed-demo.mjs                      # deploy + bootstrap + onboard vendor/auditor + 11 demo tasks
node vendor-console/server.js &
node auditor-gui/server.js &
node tests/agentic-web-vendor-e2e.mjs
node tests/agentic-web-auditor-e2e.mjs
```

The one end-to-end flow BACKLOG's done-condition asks to prove (deploy → addContractor
→ submitTask → disclose) was **not completed this session** for the same reason.

## Second finding: a real pre-existing repo bug, fixed

`wallets/parties.mjs` and `wallets/ensure-funded.mjs` — committed source modules
imported by `scripts/seed-demo.mjs` and most of `tests/*.mjs` — did not exist in this
fresh checkout. Root cause: the repo-root `.gitignore` had a single blanket entry,
`pipeline-audit-contract/wallets/`, which excludes this committed source alongside the
generated per-environment `<party>.env` seed files it was actually meant to ignore.

Fixed: narrowed the `.gitignore` entry to `pipeline-audit-contract/wallets/*.env`, and
reconstructed `wallets/parties.mjs` (`loadParty`/`ensureSeed`) from its exact call-site
contract across every test file that imports it — see that file's own header for the
full reasoning and what was NOT reconstructed (`ensure-funded.mjs`, not needed by
anything this session's path touches). This is a reconstruction, clearly labeled as
such, not a recovered original — a human should diff it against whatever the real
original contained, if that's recoverable from somewhere else, and verify
`ensure-funded.mjs` is reconstructed too before relying on `tests/three-party.mjs`,
`tests/scale-test.mjs`, or `tests/queue-batch-test.mjs`.

## Full regression suite (`npm test`)

**Not run this session.** Given the live-chain instability documented above, most of
the 176-check suite (which spawns its own chain-dependent server instances) would have
hit the same blocker repeatedly for no new information. Deferred rather than reported
with a fabricated result.

## What this session actually built (the real deliverable)

See `SPEC-GAP-ANALYSIS.md` for the design rationale. Summary of what's new:

- `pipeline-audit-contract/agentify-website-skill/` — vendored verbatim (Apache-2.0)
  from `cognizant-ai-labs/agentic-web`.
- `vendor-console/public/{page.js,site-actions.js,pipeline_vendor.hocon,
  agent-manifest.json,links.json,site.js,runtime/}` — a conforming agent network
  (`pipeline_vendor_assistant`) wrapping the real signed `submitTask` flow. `app.js`
  refactored to call the same `VendorPage` functions instead of duplicating the
  sign/submit/interpret logic.
- `auditor-gui/public/{page.js,site-actions.js,pipeline_auditor.hocon,
  agent-manifest.json,links.json,site.js,runtime/}` — a conforming agent network
  (`pipeline_auditor_assistant`) wrapping the real `compare_record`/`list_records`
  flow. `app.js` refactored the same way.
- CORS + sandbox-worker CSP headers added to both hand-rolled `server.js` files for
  the public agent-network files, matching the spec's requirement and the official
  skill's own `serve_site.mjs` policy.
- `tests/agentic-web-vendor-e2e.mjs`, `tests/agentic-web-auditor-e2e.mjs` — real
  (non-mocked) integration tests, written but not yet run to completion (see above).

Not built this session (explicit scope cut, not an oversight): a second stub agentic
site to demonstrate live peer-to-peer linking (SPEC-GAP-ANALYSIS.md §1.4's "stronger
reading" — the capability is present structurally via the vendored runtime/bridge
files, just not demonstrated live); BACKLOG's Deployment spike, Demo seed/storyboard,
and Community writeup tasks (unchanged by this session, still open).
