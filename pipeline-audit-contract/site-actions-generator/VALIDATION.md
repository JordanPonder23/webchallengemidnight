# Validation run: generated draft vs. the hand-written ground truth

Per BACKLOG.md's validation plan: ran the generator against `pipeline2-out`'s own
`contract-info.json` (the contract `vendor-console/public/site-actions.js` and
`auditor-gui/public/site-actions.js` are hand-written against today) and compared the
draft output to those two trusted, hand-written files. Differences below are recorded,
not silently reconciled — some are expected and benign (the generator was never going to
reproduce app-specific business logic it has no way to see); at least one
(`disclose_task_details`) is a real finding about the limits of what these four
guardrails alone can catch, and a human reviewing draft output should not skip past it.

Command run (from `site-actions-generator/`):

```sh
node generate.mjs \
  --contract-info ../contract/src/pipeline2-out/compiler/contract-info.json \
  --config config/pipeline2.config.json \
  --out out/pipeline2
```

Output: `Included 3 tool(s): get_task_status, submit_task, disclose_task_details`,
`Excluded (not in allowlist): 24`, no schema warnings. Full detail in
`out/pipeline2/generator-report.json` (committed, as the record of this run).

## What matched expectations

- **Allowlist discipline held.** All 24 circuits not named in
  `config/pipeline2.config.json` — including every identity/admin circuit
  (`bootstrapAdmin`, `onboardUser`, `addContractor`, `setIdentityStatus`,
  `proposeOnboard`, `approvePendingOnboard`, `setMemberAccess`) and every internal
  `*Pure` digest/commitment helper — are absent from every generated output file. None of
  them needed the identity-circuit-heuristic override (guardrail 1's second check),
  because the config simply never named them; that heuristic is exercised only in the
  unit tests (`test/guardrails.test.mjs`), since this validation config is deliberately
  conservative about what it allowlists at all.
- **Identity/signature arguments never appear.** `submitTask` and `discloseTaskDetails`
  both carry the full `pubKeyX`/`pubKeyY`/`sigRx`/`sigRy`/`sigS`/`nonce` signed-call
  shape in `contract-info.json`; none of the six appear anywhere in
  `site-actions.generated.js`'s schemas, and both tools instead take a `party` argument,
  matching the hand-written `submit_task`/`compare_record` convention exactly.
- **`submit_task` is irreversible with a precheck, same as the hand-written tool.** The
  generated tool's `effect` is `"irreversible"` and it names `get_task_status` as its
  precheck, mirroring `check_task_eligibility` → `submit_task` in the hand-written
  `vendor-console/public/site-actions.js`.

## Real differences, not reconciled

**1. `disclose_task_details` should probably not exist as a directly model-callable
tool at all, even though it correctly satisfies all four guardrails.** `discloseTaskDetails`
is real, independently-signed, and irreversible in the sense that matters here (it
writes an audit-trail entry to the non-exported `disclosureLog`/`disclosedFieldLog`
ledger maps and returns the task's actual disclosed content, gated on `Role.AUDITOR`),
and the config gives it a human-written description, an `irreversible` effect, and a
valid `read`-effect precheck (`getTaskStatus`) — every guardrail is satisfied on paper.
But the hand-written `auditor-gui/public/site-actions.js` never exposes it as a
standalone tool with a model-chosen `taskId`/`field`. It *is* called, by
`api-server/server.js`'s `proveAuditorViaDisclose` (search that name), from underneath
`compare_record`/`list_records` — but only as an internal proof-of-`Role.AUDITOR` anchor,
always at the cheapest fixed granularity (`REPORT_HASH`), with its own disclosed-content
return value **discarded**, never cached, and never surfaced to the caller: the actual
content the model sees comes from a separate off-chain commitment comparison.
`server.js`'s own comment on the real `POST /api/tasks/:taskId/disclose` route says
why directly: "discloseTaskDetails's return value is AUDITOR-gated for a reason --
caching it would let the public, unauthenticated GET /api/tasks/:taskId start serving
audited-only data." A generated `disclose_task_details` tool, by contrast, hands the
model a `field` enum and lets it request `REPORT_HASH`/`MEASUREMENTS`/`ALL` for any
`taskId` directly, with the real disclosed content as the literal tool result — a
meaningfully more exposed capability than anything the hand-written surface ever
offers, built entirely from a circuit's shape plus a plausible-sounding config entry.
This worktree's own `NOTES.md` agent log (2026-12-07 entry) independently confirms a
standalone `disclose_task` tool was sketched once and deliberately dropped after
re-reading `app.js`. The generator cannot know any of this — it only sees that the
circuit exists, is writable, and can be paired with a precheck. **This is the clearest
evidence for the "build-time only, human reviews before wiring" rule**: a human filling
out the allowlist config in good faith, following only the stated guardrails, can still
produce a draft tool that reintroduces a capability a prior design conversation
explicitly removed, with a strictly larger blast radius than the circuit's own call
sites in this codebase ever use. Recorded here instead of fixed by adding a fifth
guardrail, because the whole point of the task is that this kind of judgment call is
supposed to stay with a human, not get automated into the generator.

**2. `submit_task`'s generated schema exposes `rand` and `measurementsHash` directly;
the hand-written tool exposes neither.** The hand-written `submit_task` in
`vendor-console/public/site-actions.js` takes `measurements` (free text) and lets
`page.js`'s `_signAndSubmit` hash it client-side before signing — the model never sees
`measurementsHash`. It also never asks for `rand` at all: `signSubmitTask` in
`signing-browser.js` generates it internally as part of the commitment scheme. Neither
`rand` nor `measurementsHash` matches the identity/signature name pattern guardrail 3
strips (they're not `pubKeyX`/`sigRx`/`nonce`-shaped), so the generator has no basis to
remove them — it only sees two more `Bytes<32>` circuit arguments and exposes them
as-is. This is not a bug in guardrail 3 (it does exactly what BACKLOG.md specifies: strip
the named identity/signature shape, nothing more); it is a real gap between "every
argument the circuit takes" and "every argument a model should actually be trusted to
supply directly," and it is exactly the kind of thing `README.md`'s step 4 ("decide, case
by case, whether a generated tool should ship at all") exists to catch. A human wiring
this draft would need to either (a) change `circuit-bridge.generated.js`'s `submitTask`
stub to derive `rand` and `measurementsHash` internally and drop them from the schema by
hand, or (b) decide the generated schema is fine to keep to for this circuit. Not
resolved here.

**3. `get_task_status` is not equivalent to the hand-written `check_task_status`.** The
hand-written tool reads the off-chain content store (`GET /api/tasks/:taskId`), which
returns the tri-state `pending` field and the full record. The generated tool, if wired
literally, would call the on-chain `getTaskStatus` circuit directly, which returns a bare
`Bytes<32>` (confirmed in `contract/src/pipeline2.compact`: `return
taskCommitments.lookup(disclose(taskId))` — the commitment, nothing else) with no
settlement-state information and a real ~20-30s round trip (`api-server/server.js`
calls it "the paid getTaskStatus transaction," its fallback path only after a cache
miss). Pairing it as `submit_task`'s precheck (as
this config does) means an irreversible write's precheck would itself cost a real
on-chain call, unlike the hand-written design's near-instant off-chain existence check
via the content store. The generator cannot know this distinction — it only sees that
`getTaskStatus` is a read-effect circuit a human allowlisted. Flagging it rather than
"fixing" it, because fixing it would mean teaching the generator about this contract's
specific off-chain-store architecture, which is exactly the kind of per-contract
knowledge this task is trying to avoid baking into generic tooling.

**4. The `party` argument's `enum` is empty in generated output, by design.** Both
hand-written tools populate `party`'s `enum` from the site's live wallet list
(`VendorPage.contractorParties()` / `AuditorPage.auditorParties()`) at manifest-build
time. The generator cannot know a site's wallet list (it only has `contract-info.json` +
the config), so it emits `party` with a description telling a human to fill in the real
`enum` before shipping, and no `enum` of its own. This is the intended behavior, not a
gap — recorded here for completeness since it's a visible schema difference.

## Bottom line

The generator did exactly what its guardrails promise: nothing unlisted leaked in,
nothing's effect was guessed, no identity material reached a schema, and no irreversible
tool shipped without a precheck. It did **not**, and structurally cannot, replicate the
hand-tuned business judgment baked into `page.js` on either existing site — differences
1-3 above are real content a human must resolve per contract, every time, which is the
whole reason this stays a build-time draft generator and not a shortcut past review.
