# PROJECTCONTEXT.md — orientation for an overnight agent

Read this first, then `NOTES.md` in full (standing rules, hard constraints,
Agent Log). This file is a pointer, not a replacement — it exists only
because `loop-test-v4.sh`'s preflight requires it. Do not duplicate detail
here; update the source file instead and this file's pointer stays valid.

## What this fork is

The hackathon fork of a working PoC: a pipeline-integrity audit platform
where vendor work reports are committed to Midnight as cryptographic
commitments, authorized by in-circuit Schnorr/Jubjub signatures, selectively
disclosable to auditors. Reframed for the **Open Agentic Web Challenge**:
agent identity is a signature-bound keypair, agent claims are verifiable
attestations, not chat output.

> Agents on the open web can't trust each other's claims. We make agent
> identity cryptographically bound and agent claims privately verifiable —
> demonstrated on the one industry where an unverifiable claim costs
> billions: pipeline integrity.

## Deadline

**January 11, 2027, 16:00 UTC** — Devpost submission. Hard.

## Where everything else lives (read in this order as needed)

- `NOTES.md` — full standing rules, environment traps, build order, Agent Log.
  Required reading before any task; append-only below "Agent Log."
- `BACKLOG.md` — the task queue this loop executes. `[BLOCKED]`/
  `[REQUIRES-GO-AHEAD]` headings are skipped mechanically by the script —
  never start one anyway because the task body "seems fine."
- `CHALLENGE-REQS.md` — official submission checklist.
- `AGENTIC-WEB-SPEC.md` / `SPEC-UPSTREAM-VERBATIM.md` — the spec itself;
  trust the verbatim file if they disagree.
- `SPEC-GAP-ANALYSIS.md` — what's conforming already, what's gap, revised
  build order. Supersedes BACKLOG.md's task *shapes* where the two disagree
  (BACKLOG.md's text hasn't been fully reconciled yet — flag, don't silently
  pick one).
- `PRIVACY-ARCHITECTURE.md` — authoritative design doc for the privacy
  model. Wins over any other doc if they conflict.
- `FORK-BASELINE.md` — last known-good verification state and exactly what
  is/isn't proven end-to-end.

## Non-negotiables (full list in NOTES.md §6 — this is the short version)

- Never push/fetch/clone/pull. Local commits only.
- Never touch the signature scheme — done, verified, load-bearing.
- No real content ever touches the chain — commitments only.
- `compactc` version pin is load-bearing; do not recompile with a different
  compiler version.
- Debug endpoints stay gated behind `DEBUG_MODE` (default off).

## Current status snapshot (2026-12-09 — may drift, NOTES.md Agent Log is authoritative)

Spec research and gap analysis done. Two conforming agent networks
(`pipeline_vendor_assistant`, `pipeline_auditor_assistant`) built and
statically validated clean. Not yet proven: a live on-chain run through the
agent tools — blocked on local-indexer instability, not a code issue.
Unblocked tasks available tonight: contract-aware site-actions generator,
debug endpoint lockdown, deployment spike, community writeup.
