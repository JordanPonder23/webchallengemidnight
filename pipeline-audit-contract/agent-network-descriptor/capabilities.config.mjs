// agent-network-descriptor/capabilities.config.mjs
//
// Declarative source-of-truth for BACKLOG.md's "Conforming agent-network descriptor"
// task. Lists every real agent this project publishes and, for each, the capabilities
// that are ACTUALLY wired today (a site-action name a model can call, AND the literal
// api-server route it ends up hitting) -- nothing here is aspirational. generate.mjs
// reads this file and mechanically cross-checks every entry against:
//   1. api-server/server.js's own registered Express routes (so a renamed/removed
//      route breaks the build, not silently drifts from this file),
//   2. the owning site's site-actions.js (so a renamed/removed tool breaks the build),
//   3. the owning site's agent-manifest.json actions.agentTools list (so the shipped
//      manifest and this file can never silently diverge).
//
// Scope note, read before adding anything (per PROJECTCONTEXT.md's own rule: flag a
// BACKLOG/doc disagreement, do not silently resolve it):
//
// BACKLOG.md's task text for this generator names three capabilities: "submitTask via
// signed circuit call, /api/audit/* independent on-chain re-verification,
// /api/tasks/:taskId/disclose" and an agent roster of "Vendor Agent, Auditor Agent,
// optional Orchestrator." As actually built in this repo:
//   - submitTask -> covered (Vendor Agent's submit_task).
//   - /api/audit/* -> covered (Auditor Agent's compare_record + list_records).
//   - /api/tasks/:taskId/disclose -> DELIBERATELY NOT included below. Task 29e
//     (2026-12-01, explicit human direction, see auditor-gui/server.js's header
//     comment) cut auditor-gui's scope down to "basically just a gui for auditor to
//     compare data" and explicitly did not resurrect the older disclose flow
//     (auditor-gui/public/page.js's header comment says so directly). Listing a
//     disclose_task capability here would describe a surface that was deliberately
//     removed, which is exactly the kind of drift this generator exists to prevent --
//     so it is left out, not stubbed. The route itself is still real and still live
//     (api-server/server.js's POST /api/tasks/:taskId/disclose) -- it is just not
//     exposed as an agent/site-action capability on either published network today.
//   - "optional Orchestrator" -> not built. The 2026-12-07 addendum to
//     SPEC-GAP-ANALYSIS.md §3 records that this project settled on two separate
//     single-front-man networks (one per real site) rather than one multi-agent
//     network, matching the vendored skill's own "one front agent per site" default.
//     Introducing a third, orchestrator-fronted network now would reopen that settled
//     design choice without a human conversation authorizing it -- out of scope for
//     this task, flagged here instead of silently added or silently dropped.
//
// If a human wants disclose_task and/or an Orchestrator agent built, that is a design
// conversation (per this project's "propose-don't-execute" discipline for anything
// that reopens a prior explicit decision), not something this generator should invent.

export const AGENTS = [
  {
    id: 'vendor',
    agentName: 'pipeline_vendor_assistant',
    networkName: 'pipeline_vendor',
    site: 'vendor-console',
    manifestPath: 'vendor-console/public/agent-manifest.json',
    siteActionsPath: 'vendor-console/public/site-actions.js',
    description: 'Checks contractor eligibility and submits a signed, on-chain pipeline maintenance task report.',
    capabilities: [
      {
        name: 'get_vendor_console_state',
        effect: 'read',
        description: 'Chain-connection banner, approved contractor identities, and current time.',
        httpApi: [{ method: 'GET', path: '/api/contract-status' }],
      },
      {
        name: 'check_task_eligibility',
        effect: 'read',
        description: 'Read-only pre-check: would submit_task be accepted for this party/taskId right now.',
        httpApi: [{ method: 'GET', path: '/api/tasks/:taskId' }],
      },
      {
        name: 'submit_task',
        effect: 'irreversible',
        description: 'Submit a signed, on-chain pipeline maintenance task report (submitTask circuit call).',
        httpApi: [{ method: 'POST', path: '/api/tasks' }],
      },
      {
        name: 'check_task_status',
        effect: 'read',
        description: 'Read back a previously submitted task by taskId, including settlement state.',
        httpApi: [{ method: 'GET', path: '/api/tasks/:taskId' }],
      },
    ],
  },
  {
    id: 'auditor',
    agentName: 'pipeline_auditor_assistant',
    networkName: 'pipeline_auditor',
    site: 'auditor-gui',
    manifestPath: 'auditor-gui/public/agent-manifest.json',
    siteActionsPath: 'auditor-gui/public/site-actions.js',
    description: 'Independently verifies a pipeline maintenance record against its on-chain commitment.',
    capabilities: [
      {
        name: 'get_auditor_console_state',
        effect: 'read',
        description: 'Chain-connection banner, onboarded AUDITOR identities, and comparable record kinds.',
        httpApi: [{ method: 'GET', path: '/api/contract-status' }],
      },
      {
        name: 'compare_record',
        effect: 'read',
        description: 'Independent on-chain re-verification: recompute and compare a record\'s commitment. Requires a real signed proof of Role.AUDITOR.',
        httpApi: [
          { method: 'POST', path: '/api/audit/tasks/:taskId' },
          { method: 'POST', path: '/api/audit/project/members/:identityHash' },
          { method: 'POST', path: '/api/audit/project/info' },
        ],
      },
      {
        name: 'list_records',
        effect: 'read',
        description: 'List every recordId the content store holds. Requires a real signed proof of Role.AUDITOR.',
        httpApi: [{ method: 'POST', path: '/api/audit/records' }],
      },
    ],
  },
];

// Capabilities this project's real api-server exposes but that no published network
// currently claims as an agent capability -- tracked here, not hidden, so the gap
// between "what the backend can do" and "what the descriptor claims an agent can do"
// stays visible and auditable rather than silently absent from every doc.
export const KNOWN_GAPS = [
  {
    httpApi: { method: 'POST', path: '/api/tasks/:taskId/disclose' },
    reason:
      'Real, live route (AUDITOR-role-gated discloseTaskDetails call). Not exposed as a ' +
      'site-action/agent capability on auditor-gui: Task 29e (2026-12-01, explicit human ' +
      'direction) deliberately narrowed that site to comparison only. See this file\'s own ' +
      'header comment for the full citation trail.',
  },
];
