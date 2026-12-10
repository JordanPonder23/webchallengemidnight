# Contract-aware site-actions generator

Build-time-only tool that reads a compiled Compact contract's `contract-info.json` and a
human-maintained allowlist config, and writes a **draft** `site-actions.js` + a circuit
bridge stub + an `agent-manifest.json` actions fragment + a JSON report — for a human to
review before any of it is wired into a real site's `agentTools`.

Background, design rationale, and the task this implements: see the worktree root
`BACKLOG.md` → "Contract-aware site-actions generator — scoped, build-time only", and
`graphs-diagrams/09-contract-aware-generator-proposed.html`. Validation run results and
honest differences from the hand-written ground truth: `VALIDATION.md` in this directory.

## What it is

A CLI (`generate.mjs`) plus a small library (`lib/`) that turns:

- a contract's `contract-info.json` (every circuit's name and typed arguments — emitted
  by the Compact compiler today, no new compiler work needed), and
- a human-authored config (`config/<contract>.config.json`) naming which circuits are
  eligible to become tools, with a human-assigned `effect`, `description`, and (for any
  `irreversible` circuit) a `precheckCircuit`,

into a draft site-actions module, a circuit-bridge stub, a manifest fragment, and a
report of what was included/rejected/excluded and why.

## What it is NOT, and never will be

There is no `website_call_circuit(name, args)` dynamic-dispatch tool anywhere in this
design, at any point, ever. The generator runs once per contract, at build time, like
`agentify-website-skill/scripts/build_network.mjs`. The live agent only ever sees the
finite, named tools that existed when a human last ran the generator and reviewed its
output. If a future change reintroduces a generic circuit-calling tool, that is a
regression of this tool's whole point, not an extension of it.

The generator also never:

- includes a circuit a human did not name in the allowlist config (guardrail 1);
- classifies a circuit's `read`/`write`/`irreversible` effect itself — that is always
  typed by a human into the config, verbatim (guardrail 2);
- exposes an identity or signature argument (`pubKeyX`, `pubKeyY`, `sigRx`, `sigRy`,
  `sigS`, `nonce`, matched by name regardless of casing/underscores, and regardless of
  whether the full six-argument shape is present) as a literal tool argument — those are
  always stripped, and a signed circuit gets a `party` argument instead (guardrail 3);
- generates an `irreversible` tool without a human-named, allowlisted, `read`-effect
  `precheckCircuit` paired to it — missing or invalid, the circuit is rejected and
  nothing is generated for it (guardrail 4).

## What it does NOT do (so nobody mistakes the draft for a finished adapter)

`circuit-bridge.generated.js`'s methods all throw `"...is not wired yet"`. The generator
has no way to know a site's real API routes, its off-chain content store, or which raw
bytes argument is actually "hash this free-text field client-side first" versus "pass
this opaque ID through unchanged" — all of that is exactly the kind of app-specific,
human-reviewed judgment call `vendor-console/public/page.js` and `auditor-gui/public/
page.js` encode today. See `VALIDATION.md` for concrete examples of where the generated
draft is a reasonable *starting point* and where it would be actively wrong if wired in
without review.

## Usage

```sh
node generate.mjs --contract-info <path/to/contract-info.json> --config <path/to/config.json> --out <dir>
```

Example (the validation run against `pipeline2`, this repo's known-correct contract):

```sh
node generate.mjs \
  --contract-info ../contract/src/pipeline2-out/compiler/contract-info.json \
  --config config/pipeline2.config.json \
  --out out/pipeline2
```

Writes `site-actions.generated.js`, `circuit-bridge.generated.js`,
`agent-manifest.fragment.json`, and `generator-report.json` into `<dir>`. Exits 1 only on
a fatal config error (e.g. the config names a circuit that does not exist in
`contract-info.json`); a rejected circuit (missing effect, no precheck, etc.) is reported
but does not fail the run — it is just left out of the generated tools.

## Writing a config for a new contract

See `config/pipeline2.config.json` for a worked, committed example. Each entry under
`circuits` needs:

- `effect`: exactly `"read"`, `"write"`, or `"irreversible"` — required, never guessed.
- `description`: what the tool does, returns, and when to call it — required.
- `toolName` (optional): defaults to the circuit's name converted to `snake_case`.
- `precheckCircuit` (required when `effect` is `"irreversible"`): the name of another
  circuit in this same config, with `effect: "read"`, to call first.
- `confirmIdentityCircuit: true` (required *in addition to* being in the allowlist, only
  for circuits whose name looks role-management-shaped per
  `lib/identity-circuit-heuristic.mjs` — e.g. anything matching `bootstrap`, `onboard`,
  `identity`, `admin`, `role`, `access`, `approve`, `propose`, `contractor`). This is a
  deliberate second confirmation, not a loophole: appearing in the allowlist alone is not
  enough for these, on purpose.

After generating, a human must still:

1. Review every included tool's schema and description.
2. Fill in `party`'s JSON Schema `enum` from the site's real wallet list.
3. Implement every `circuit-bridge.generated.js` stub, following `page.js`'s pattern on
   an existing hand-written site: resolve identity, sign/call, return `{ok: false, ...}`
   for expected refusals rather than throwing.
4. Decide, case by case, whether a generated tool should ship at all — see
   `VALIDATION.md`'s `disclose_task_details` finding for a concrete example of a tool the
   generator correctly produces under the stated guardrails, that a human should still
   likely reject for reasons the guardrails cannot see.

## Tests

```sh
node --test test/*.test.mjs
```

One test per guardrail claim (allowlist exclusion, effect/description never inferred,
identity-argument stripping — including a partial-shape case, and the irreversible/
precheck pairing, including the "precheck must itself be an allowlisted `read` tool"
rule), plus one test asserting no generated output ever contains a generic circuit-
dispatch surface.
