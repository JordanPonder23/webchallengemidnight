# Provenance

Vendored verbatim, 2026-12-07, from `cognizant-ai-labs/agentic-web` (`main`,
`skills/agentify-website/`) — the official reference toolchain for the Open Agentic Web
Challenge's "agentify a website" scope option. Apache License 2.0 (see
`LICENSE-agentic-web.txt`, copied from the upstream repo root; `runtime/LICENSE.txt` is
the upstream's own per-folder copy, also unchanged).

**Do not edit anything under `runtime/`, `scripts/`, or `templates/` in place.** Per the
skill's own rule ("Never change the original site or the runtime files"), this folder is
the `SKILL_DIR` referred to throughout `SKILL.md` and the files copied out of it
(`runtime/` into each site's `public/`, generated `.network.json`/`bridge/` outputs).
Site-specific work lives in `vendor-console/public/` and `auditor-gui/public/`, not here.

See `../../SPEC-GAP-ANALYSIS.md` §0 for why this was vendored instead of building a
competing scaffold, and `../../NOTES.md`'s Agent Log (2026-12-07 entries) for the build
history.
