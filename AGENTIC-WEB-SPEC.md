# AGENTIC-WEB-SPEC.md — The Minimum Viable Specification (captured for offline agents)

> **Source:** `cognizant-ai-labs/agentic-web` on GitHub, file
> `docs/worldwide_agentic_web_mvp_spec.md` — retrieved 2026-12-07.
> **The upstream repo states it changes frequently. Before submitting, a human MUST re-check
> the live doc and diff it against this file.** This capture is faithful to the retrieved
> version but the verbatim upstream file is the final authority if they ever disagree.
> **Recommended:** also clone the upstream repo and commit its spec file verbatim alongside
> this one as `SPEC-UPSTREAM-VERBATIM.md`.

## 1. What the spec is

Defines the **minimum interoperable behavior** needed to publish and run **portable
multi-agent systems on the existing web**. A conforming agent site publishes a **data-only
network definition**. A standard **web browser** runtime runs that network with the site's
default inference configuration, or with a visitor-selected router and credential (BYOK).
With the visitor's approval, one agent site can **load a second site's published agents and
run them in the caller's browser** — the peer's agents execute locally, they are **not a
remote execution service**.

The stack is ordinary web technology only: HTTPS hosting, browser security boundaries, CORS,
JavaScript modules, JSON Schema, and MCP. **No new transport, no central registry, no
server-side agent runtime.** An implementation may use different internal libraries or agent
frameworks — it conforms **when it produces and consumes the same public artifacts and
observable behaviors**.

## 2. Required published resources

| Resource | Required content | Hosting rule |
|---|---|---|
| `agent-manifest.json` | One or more networks, each with `name`, `front_man`, and `hocon`; top-site LLM router metadata; peer policy; optional brand, MCP, linking, deployment, action, theme, and coded-tool metadata | Public GET from the derived site base; CORS enabled for callers |
| Network definition | Resolved document conforming to the **Neuro SAN agent-network schema**, serialized as JSON for browser loading | HTTP(S) location declared by the manifest; public GET. Cross-origin retrieval MUST be permitted via standard cross-origin controls |
| A2A Agent Card (OPTIONAL) | MAY be published at `/.well-known/agent-card.json` for A2A interoperability | Informational in this spec version — the reference `nsDeploy` loader does not consume it |

Notes:
- Networks and artifacts MAY be co-bundled under the caller's origin — cross-origin/CORS is
  only required when artifacts are actually retrieved from another origin.
- Public artifact requests MUST NOT include the caller's private credentials.

## 3. Core tenet: portable, declarative network definitions

- The minimum interoperable network definition **MUST be declarative data** (the Neuro SAN
  HOCON data model, resolved by a packaging step into a data-only JSON web artifact).
- Published instructions and schemas are a **public interoperability surface** and MUST NOT be
  treated as a confidentiality mechanism. Anything in the published network is public; treat
  reuse as governed by the publisher's license.
- HOCON includes, reusable definitions, and framework-specific config are resolved into the
  published network by an optional packaging step; coded tools may be packaged separately.
- **Confidential or server-side capabilities MAY stay outside the published network** and be
  exposed through MCP, authenticated web services, or another hosted agent protocol.
  Browser-local capabilities MAY be exposed via the coded-tool mechanism.
- Capability table (from the spec): *Portable network* = Neuro SAN HOCON data model resolved
  to a data-only web artifact ("the same multi-agent graph can move between publishers and
  runtimes"); *Browser execution* = JavaScript orchestration, validation, tool calls, and
  linked-site loading ("a normal browser is the agent container").

## 4. Peer-site composition (agent-site-to-agent-site protocol)

This is the minimum protocol for one agentic site consuming another:

1. **Retrieval** — a conforming runtime MUST be able to retrieve and instantiate the
   declarative network definition identified by a peer-network URL. Conformance does NOT
   require downloading or executing publisher-supplied code.
2. **Local execution** — the caller instantiates the peer network in the caller's runtime.
   The peer uses the caller's active LLM router, model policy, and execution limits. When a
   user key is active, it goes **only to that router, never to the peer site**.
3. **Model compatibility policies** (extension) — a network MAY publish recommended or
   required model capabilities or supported-model lists; model settings in the network are
   *hints* — the caller's active router and model policy take precedence when the peer runs
   in their browser. Enforcing those declarations is optional.

## 5. Credentials and inference (BYOK rules)

- **Credential handling:** when BYOK is active, the key stays in the caller's browser and is
  attached only to model requests to the selected router. A conforming runtime MUST NOT
  place the key in URLs, manifests, the network specification, prompts, action arguments,
  traces, analytics, or peer-site requests.
- **Router-only disclosure:** the top site selects the active default or BYOK router. A
  loaded peer inherits that router; a peer manifest cannot replace the router or receive a
  user key. Router metadata in a peer manifest is informational during composition and MUST
  NOT override the caller's active inference path.

## 6. Privacy and safety rules

- **Private context:** private data is separate from chat content and **deny-by-default
  across agent-site boundaries**. A network MUST explicitly name fields that may pass
  downstream or upstream. (Note: the *published network definition* itself is public — the
  private-context rules govern runtime data flows between composed agent sites.)
- **Site actions and their authentication flows stay on their owning origin.** Cross-origin
  invocation of site-registered actions is an extension, NOT required for MVP conformance.
- **Coded-tool bundles** (optional): a runtime MAY support them; a bundle MAY be co-published
  locally or declared by a peer manifest. The runtime MUST NOT execute undeclared peer code.
  A supporting runtime MUST execute bundles only inside an **isolated Web Worker
  environment**. If the manifest supplies an SRI digest, the runtime MUST verify it before
  execution and MUST reject on failure (supplying a digest is optional in this version).

## 7. Tools and data (MCP)

- MCP is the spec's baseline for tools and data: an agent can call an MCP server, and the
  visitor approves a third-party server first.
- Direct browser access to a cross-origin MCP server requires that server (or an authorized
  proxy) to permit the required origins, methods, and headers.
- Site actions MAY use origin-validated browser messaging instead; a business request an
  action makes to its own origin needs no CORS.
- **WebMCP integration is future work** (upstream spec section 7) — sites built with the
  current skill do not support it yet.

## 8. MVP conformance boundary (the checklist that matters)

A conforming site/runtime, at minimum:

1. Publishes `agent-manifest.json` at the derived site base — public GET, CORS enabled —
   containing at least one network with `name`, `front_man`, and `hocon`, plus LLM router
   metadata and peer policy.
2. Publishes the resolved, data-only Neuro SAN JSON network definition at an HTTP(S)
   location declared by the manifest — public GET, CORS if cross-origin.
3. Runs the network **in the browser** with JavaScript orchestration, validation, tool
   calls, and linked-site loading. A normal browser is the agent container.
4. Can retrieve and **instantiate a peer site's declarative network definition** in the
   caller's browser (does not require executing publisher code).
5. Keeps BYOK keys in the browser, router-only, never leaking them into artifacts, prompts,
   actions, traces, or peer requests.
6. Enforces deny-by-default private-context flow across agent-site boundaries, with explicit
  field allowances.
7. Treats any coded-tool bundle as untrusted code: isolated Web Worker + SRI verification
   when a digest is supplied. Never executes undeclared peer code.

## 9. Orientation for THIS project (brief — the full mapping is Task 2's job, not this file's)

Rough terrain only, to be verified by the gap analysis, not relied on:

- Our `.json` deliverable is `agent-manifest.json` at the site base, and the *network
  definition* is a second JSON artifact conforming to the **Neuro SAN agent-network schema** —
  the challenge text's ".json file describing an agent network and its capabilities" maps to
  these two, and the schema/shape of Neuro SAN networks MUST be studied from the upstream
  repo before generating ours. Do not invent the schema from memory.
- Our existing browser-side WASM signing is *browser execution of cryptographic actions*, which
  aligns with the "browser is the agent container" tenet — but the spec's runtime expectation
  is declarative-network orchestration, which our current GUIs don't do yet.
- Our cryptography and private data handling align strongly with the BYOK/private-context
  rules (keys never leave the browser is already our house rule). The spec's reminder that
  published networks are public surfaces matches our commitment-only-privacy posture.
- MCP as the tools baseline is a natural fit for our API surface (audit endpoints as MCP
  tools, e.g.), to be designed in the descriptor task — not assumed.
