// GENERATED DRAFT -- do not hand-edit, regenerate instead.
// One stub per circuit site-actions.generated.js registers as a tool, for contract
// "pipeline2". Every method here throws until a human wires it to the site's real
// identity/signing boundary and API, exactly as vendor-console/public/page.js and
// auditor-gui/public/page.js do by hand today. This file existing and unwired is the
// generator's whole "draft, not a working adapter" contract (BACKLOG.md).
export const CircuitBridge = {
    async getTaskStatus(args) {
        // TODO(human): wire this to the real site, following page.js's pattern:
        //   1. Resolve args.party to a known wallet identity through the site's
        //      existing identity/signing boundary (never accept a raw key here).
        //   2. Sign/call "getTaskStatus" with: taskId.
        //   3. Return { ok: true, ... } or { ok: false, reason, field } -- never throw
        //      for an expected refusal (site_actions.md: "Refuse by returning, not by
        //      throwing").
        throw new Error('circuit-bridge.generated.js: "getTaskStatus" is not wired yet. This is a generated DRAFT stub -- see the TODO above.');
    },

    async submitTask(args) {
        // Guardrail 4: call CircuitBridge.getTaskStatus(...) first and check its
        // result before performing this write -- this tool would not have been
        // generated at all without a configured read-only precheck circuit.
        // TODO(human): wire this to the real site, following page.js's pattern:
        //   1. Resolve args.party to a known wallet identity through the site's
        //      existing identity/signing boundary (never accept a raw key here).
        //   2. Sign/call "submitTask" with: taskId, segmentId, timestamp, status, reportHash, measurementsHash, rand.
        //   3. Return { ok: true, ... } or { ok: false, reason, field } -- never throw
        //      for an expected refusal (site_actions.md: "Refuse by returning, not by
        //      throwing").
        throw new Error('circuit-bridge.generated.js: "submitTask" is not wired yet. This is a generated DRAFT stub -- see the TODO above.');
    },

    async discloseTaskDetails(args) {
        // Guardrail 4: call CircuitBridge.getTaskStatus(...) first and check its
        // result before performing this write -- this tool would not have been
        // generated at all without a configured read-only precheck circuit.
        // TODO(human): wire this to the real site, following page.js's pattern:
        //   1. Resolve args.party to a known wallet identity through the site's
        //      existing identity/signing boundary (never accept a raw key here).
        //   2. Sign/call "discloseTaskDetails" with: taskId, field.
        //   3. Return { ok: true, ... } or { ok: false, reason, field } -- never throw
        //      for an expected refusal (site_actions.md: "Refuse by returning, not by
        //      throwing").
        throw new Error('circuit-bridge.generated.js: "discloseTaskDetails" is not wired yet. This is a generated DRAFT stub -- see the TODO above.');
    },
};
