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
- [x] LLM/key configuration panel (optional — doing it: keys stay browser-side) — **verified
      2026-12-29, by direct code inspection plus a real network test, not just a restated
      decision.** The panel is the "⚙ AI model settings" `<details>` block the nsdeploy runtime
      renders (`vendor-console/public/runtime/ui.js:35` `AI_MODEL_SETTINGS_LABEL`, `:416`
      `<summary>⚙ ${AI_MODEL_SETTINGS_LABEL}</summary>`, `:389` the `Save and start` button),
      byte-identical on both live sites (`diff -q vendor-console/public/runtime/{llm,byok,ui,
      otari-connect,openrouter-connect}.js auditor-gui/public/runtime/{same}` → empty, confirmed
      this session). Proof the key never touches either site's own server:
      1. **Storage is local-only.** `vendor-console/public/runtime/byok.js` persists the BYOK
         profile (key/model/router) only to `localStorage`/`sessionStorage`/a `document.cookie`
         scoped to loopback hosts only (`byok.js:109-113` `canUseByokCookie()`); the file contains
         no `fetch` call at all (`grep -n "fetch(" byok.js` → no match, confirmed this session).
      2. **The key is sent only to the provider the visitor configured.** `llm.js:54-63`
         (`LlmClient` constructor) and `llm.js:119-131` (`chat()`) build one `fetch` whose target
         is `this.baseUrl` — the visitor's own "Provider URL" field — with the key as an
         `Authorization: Bearer` header (`llm.js:119-122`), never in the URL or body. `llm.js`
         itself never references `location`/this site's own origin. `ui.js:1265-1290`
         (`fetchAvailableModels`) does the same for the model-list check, and its own on-screen
         hint text says so verbatim: `ui.js:1249-1253` — *"Your browser sends your key directly to
         the Provider URL above"* / *"this site passes your key on to your AI provider"* (only
         when the Provider URL is this site's own BYOK proxy, which exists solely to reach a
         provider on the visitor's behalf, per `runtime/README.md`'s "Publisher-funded router"
         section — it still never terminates at this site's own backend code).
      3. **The OAuth "Connect with Otari"/"Connect with OpenRouter" buttons exchange the
         one-time code directly from the browser to the provider**, not through either site's
         server: `otari-connect.js:327` fetches `OtariConnect.TOKEN_URL` (otari.ai) and
         `openrouter-connect.js:305` fetches `OpenRouterConnect.KEYS_URL` (openrouter.ai), both
         with `client_id: location.origin` / `redirect_uri` built from `location.origin` — i.e.
         the code exchange never passes through `vendor-console/server.js` or `auditor-gui/
         server.js`.
      4. **Neither site's own backend has any route that could receive a key.** Full route
         enumeration, read end to end this session: `vendor-console/server.js:267-286` —
         `/api/wallets`, `/api/contract-status`, `/api/segments`, `/api/segments/:id/tasks`,
         `/api/tasks` (POST, forwards the chain-signed submitTask body verbatim per the file's own
         header comment at `server.js:23-28`), `/api/tasks/:id` GET. `auditor-gui/server.js:240,
         243` has only `/api/wallets` and `/api/contract-status` (it's read-only by design). None
         read, store, or forward an `apiKey`/BYOK field; `grep -n "apiKey\|byok" auditor-gui/
         server.js` → no match, confirmed this session.
      5. **Live network test, not just reading the source:** ran the actual, unmodified
         `vendor-console/public/runtime/llm.js` in Node against a real local mock LLM-provider
         HTTP server, with the real `vendor-console/server.js` running on `:3200` at the same
         time. Result: the mock provider received `Authorization: Bearer sk-test-DO-NOT-LEAK-
         abc123` (the exact test key) and the key appeared nowhere else in the request; the
         established-connection count to `:3200` was `0` both before and after the call (no
         request of any kind reached vendor-console's own server during the chat call). Full
         script and output logged in `NOTES.md`'s 2026-12-29 entry for this task.
      Scope note: `vendor-console/public/signing-browser.js` (also named in the task that found
      this gap) is unrelated to this panel — it signs the Midnight `submitTask` payload with the
      wallet's Schnorr/Jubjub key and contains no `apiKey`/`fetch`/LLM reference at all (`grep -n
      "apiKey\|fetch(\|LLM\|byok" signing-browser.js` → no match); it was checked and ruled out,
      not missed.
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
- [x] Community tools linked in submission — all four `community/*.md` writeups now have
      direct links in `SUBMISSION-TEXT.md`'s "Community artifacts" section (2026-12-29); each
      file's existence and title re-confirmed directly, and `git log -- community/` shows no
      drift since the last confirmed-clean re-verification (`7008efd`, 2026-12-16/17).
- [x] All code public/open source (license present — root `LICENSE` added 2026-12-20, MIT,
      matching `package.json`; repo confirmed public at
      `github.com/JordanPonder23/webchallengemidnight`)
