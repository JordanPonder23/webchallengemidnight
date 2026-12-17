# agent-network-descriptor

BACKLOG.md's "Conforming agent-network descriptor — emit the .json capabilities
file" task. This directory is NOT where the spec-required public artifacts live --
those already exist and are unchanged: `vendor-console/public/agent-manifest.json` +
`pipeline_vendor.network.json`, and `auditor-gui/public/agent-manifest.json` +
`pipeline_auditor.network.json`, each built from its own `.hocon` via the vendored
`agentify-website-skill/scripts/build_network.mjs` and served with CORS by that
site's own `server.js` (see `SPEC-GAP-ANALYSIS.md` §1.1/§1.2 for why that generator
is reused rather than re-invented).

What lives here instead is the thing that was actually missing: a **declarative
source-of-truth config that names every real agent capability mapped to the real
API route it hits**, a **generator that mechanically cross-checks that config
against the live code** (so the two published manifests can't silently drift from
what `api-server/server.js`, each site's own `server.js`, and each site's
`site-actions.js` actually do), and a **test that validates both published
manifests against AGENTIC-WEB-SPEC.md's structural requirements**
(`tests/agent-network-descriptor-spec.mjs`).

## Files

- `capabilities.config.mjs` — the declarative source of truth. One entry per real
  agent (Vendor Agent, Auditor Agent), each with its capabilities and the exact
  HTTP route each one calls. Read this file's own header comment first: it records,
  explicitly, why `/api/tasks/:taskId/disclose` and an "Orchestrator" agent are
  named in BACKLOG.md's task text but NOT included below — both are real,
  deliberate prior decisions (Task 29e's human-directed scope cut; the 2026-12-07
  addendum settling on two single-front-man networks), not oversights, and
  reopening either is a human design conversation, not something this generator
  should invent silently.
- `generate.mjs` — reads the config above, cross-checks every capability against
  (1) `api-server/server.js`'s and each site's own `server.js`'s actually-registered
  routes, (2) each site's `site-actions.js` tool registrations, (3) each site's
  shipped `agent-manifest.json` `actions.agentTools` list (both directions — a
  capability missing from either side fails the build) — then writes
  `agent-capabilities.json`. Run `node generate.mjs` to regenerate, or
  `node generate.mjs --check` to verify it's already up to date (CI-style, same
  convention as `build_network.mjs --check`).
- `agent-capabilities.json` — generated output. A cross-cutting, human- and
  machine-readable index of every real agent capability across both published
  networks. **Not** itself one of the two spec-required public files (see its own
  `note` field) — internal documentation/tooling output, committed for
  transparency, re-verified by the test below.

## Validating

`node ../tests/agent-network-descriptor-spec.mjs` (or via the repo's test runner)
re-runs the drift check above AND statically + live-checks both published
`agent-manifest.json`/`*.network.json` pairs against every structural requirement
traceable to AGENTIC-WEB-SPEC.md §2/§2.1/§3.1/§3.3/§3.4 — see that file's own header
comment for the full list and spec citations. Live checks (public GET + CORS) are
best-effort: they SKIP, not silently pass, when vendor-console/auditor-gui aren't
running.
