# CHALLENGE-REQS.md — Open Agentic Web Challenge: Official Requirements

> **Source:** the challenge's Devpost page (cognizant-agenticweb.devpost.com), as pasted by
> the entrant on 2026-12-07. Reproduce verbatim from Devpost if anything here is doubted.
> The authoritative spec repo is `cognizant-ai-labs/agentic-web` on GitHub (see
> AGENTIC-WEB-SPEC.md).

## The challenge

The Open Agentic Web Challenge, hosted by **Cognizant** with technology contributions from
**Cognizant AI Lab, MIT Lab's NANDA program, Mozilla Otari, and AWS**, invites developers
everywhere to build the open-source building blocks of an agentic web: agents that run in the
browser on the web technology that already exists, so that agents can discover and connect
with other agents, and work across platforms.

Scope options: **agentify a website**, create a **tool that helps agents find or trust each
other**, or a **reusable component** the whole community can leverage. Everything built is
open source — the best ideas become part of the foundation everyone builds on next.

## Timeline and logistics

- **Submit on Devpost before January 11, 2027 at 16:00 UTC.**
- Register for the hackathon on the challenge page first. **Status 2026-12-20: not yet
  registered** — do this before anything else, it's free and blocks submission.
- Cash prizes: $10,000 total pool ($5,000 first, $3,000 second, $2,000 third per public
  announcements), plus Mozilla Otari credits/swag/promotion.
- First 100 hackathon registrants reportedly get free Otari credits; Otari devs answer in
  `#otari-ai` on the Mozilla OSAI Discord.

## What to Build

Entrants must create a **working open agentic website** built with **standard open web
technologies** that **conforms to the open agentic web specification** (published at
`cognizant-ai-labs/agentic-web`; minimum viable spec in
`docs/worldwide_agentic_web_mvp_spec.md`).

## What to Submit (verbatim checklist)

Provide the URL to the (public) open agentic web site. It must contain:

1. a publicly accessible **conforming `.json` file** that describes an agent network and its
   capabilities;
2. a **`runtime` file** that can run the agent network in the browser;
3. an **interface that allows users or agents to interact with the agent network**;
4. an **optional interface** that allows users to configure LLMs and keys to be used by the
   agents;
5. the agent network should be able to **interact with the website, optionally with other
   agentic websites, and/or be called by other agentic websites**.

Also include:

6. a **text description** explaining the features and functionality of the Project;
7. a **video** of the Project demonstrated in a browser. The video:
   - must be **less than two (2) minutes** — judges are not required to watch beyond that;
   - must include footage of the Project **running in a web browser**;
   - must include **the Entrant explaining the Project (not AI generated)**;
   - must be uploaded to and publicly visible on **YouTube**, with the link on the submission
     form;
   - must not include third-party trademarks, or copyrighted music/material without
     permission;
8. one or more **screenshots** of the website.

**If the project uses Mozilla Otari:**

9. provide the **email on the Otari account** so the submission can be matched to usage;
10. in a sentence or two, include **a problem faced when using Otari** and how it could
    improve.

**Optional but encouraged:**

11. Entrants who build **additional tools or services** and share them with the community
    may describe and link them in the Submission — considered under Potential Impact.

## Judging criteria (verbatim)

**Technological Implementation** — How well is the project built, and how effectively does it
use the open agentic web specification?

**Design** — Does the project deliver a complete, coherent product experience, not just a
technical proof of concept?

**Potential Impact** — Does the project make a credible, specific case for solving a real
problem for a real audience, and does the solution actually address it based on what's
demonstrated? Does it include any tools or services the Entrant built and shared with the
community?

**Quality of the Idea** — Is this a creative, non-obvious use of an open agentic website, and
does the team show genuine understanding of the problem space?

## Submission-readiness checklist (ours — tick before Jan 4, 2027)

- [x] Public URL live, HTTPS, stable — **done 2026-12-21**:
      `https://vendor.jordan-audit.online`, `https://auditor.jordan-audit.online` (Hetzner VPS,
      Caddy auto-TLS, systemd-managed processes with auto-restart; see BACKLOG.md "Done" section)
- [x] `agent-manifest.json` public GET, CORS enabled, spec-conforming — re-verified 2026-12-21
      against the real public URLs (not just localhost) via the official conformance checker:
      both sites PASS (`conformance-reports/*-2026-12-21-public.json`)
- [x] Network definition JSON, Neuro SAN schema, public GET — same re-verification as above
- [x] Browser runtime file runs the network in-browser — same re-verification as above
- [x] User/agent interaction interface working — same re-verification as above
- [ ] LLM/key configuration panel (optional — doing it: keys stay browser-side)
- [x] Text description written (lead with the thesis) — **done 2026-12-29**: drafted in
      `SUBMISSION-TEXT.md` (repo root), every URL/feature/mechanic claim re-verified live
      against the real public deployment the same day (see that file's own "Verification
      trail" section)
- [ ] Video <2 min, YouTube public, human-explained, browser footage, no copyrighted audio
- [x] Screenshots taken — **done 2026-12-29**: six PNGs under `screenshots/` (`vendor-simple.png`,
      `vendor-verify.png`, `vendor-assistant.png`, `auditor-simple.png`, `auditor-verify.png`,
      `auditor-assistant.png`), captured with headless Chromium via CDP against the live public
      URLs **after** syncing the GUI usability-pass files (which hadn't reached the VPS yet — see
      NOTES.md's matching dated entry) so they show the final Simple/Verify copy, not stale
      "Task 31" text. Conformance re-checked clean against both public URLs post-sync.
- [ ] Otari used? → account email + one problem/improvement sentence. **Decided 2026-12-20: yes,
      demo the real "Connect with Otari" sign-in in the video** (already wired, see
      `vendor-console/public/runtime/otari-connect.js`) — items 9-10 DO apply; have the account
      email and the problem-sentence ready before filling the submission form.
- [ ] Community tools linked in submission (see BACKLOG task: community writeups)
- [x] All code public/open source (license present — root `LICENSE` added 2026-12-20, MIT,
      matching `package.json`; repo confirmed public at
      `github.com/JordanPonder23/webchallengemidnight`)
