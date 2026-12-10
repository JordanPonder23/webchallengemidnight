// Turns a guardrails.mjs `plan` into the draft output files. Nothing here is wired to a
// real API or signing path -- that is deliberate (see this directory's README.md). The
// generator's job stops at "a static, versioned, schema-correct, guardrail-compliant
// draft a human reviews," per BACKLOG.md's "build-time only" rule. A human finishes the
// wiring in circuit-bridge.generated.js, the same way they'd review any other generated
// code before it reaches agentTools.

import { argTypeToJsonSchema } from './schema.mjs';

const PARTY_SCHEMA = {
    type: 'string',
    description:
        'The wallet identity to act as, resolved through this site\'s existing identity/signing boundary (page.js resolving a known wallet party) -- never a literal key or signature. A human must populate this property\'s `enum` from the site\'s real wallet list before shipping; the generator cannot know it.',
};

function buildInputSchema(entry, warnings) {
    const properties = {};
    const required = [];
    if (entry.usesParty) {
        properties.party = { ...PARTY_SCHEMA };
        required.push('party');
    }
    for (const arg of entry.remainingArgs) {
        const { schema, warning } = argTypeToJsonSchema(arg.type, arg.name);
        properties[arg.name] = schema;
        required.push(arg.name);
        if (warning) warnings.push(`${entry.circuitName}.${arg.name}: ${warning}`);
    }
    return {
        type: 'object',
        additionalProperties: false,
        required,
        properties,
    };
}

function renderActionMethodName(toolName) {
    // submit_task -> submitTaskAction, matching the hand-written files' own convention.
    const pascal = toolName
        .split(/[_-]/)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join('');
    return `${pascal.charAt(0).toLowerCase()}${pascal.slice(1)}Action`;
}

function jsonLiteral(value) {
    return JSON.stringify(value, null, 4).replace(/\n/g, '\n            ');
}

export function renderSiteActions(plan, { contractName }) {
    const warnings = [];
    const entries = plan.included.map((entry) => {
        const inputSchema = buildInputSchema(entry, warnings);
        const methodName = renderActionMethodName(entry.toolName);
        const precheckNote = entry.precheckCircuit
            ? ` Call the "${entry.precheckCircuit}" pre-check tool first in the same turn (guardrail 4: this tool would not exist in generated output without one).`
            : '';
        return {
            entry,
            methodName,
            code: `    static ${methodName}() {
        return {
            name: '${entry.toolName}',
            description: ${JSON.stringify(entry.description + precheckNote)},
            effect: '${entry.effect}',
            inputSchema: ${jsonLiteral(inputSchema)},
            execute: (args) => CircuitBridge.${entry.circuitName}(args),
        };
    }`,
        };
    });

    const registerCalls = entries.map((e) => `        actions.register(SiteActions.${e.methodName}());`).join('\n');
    const methodBlocks = entries.map((e) => e.code).join('\n\n');

    const header = `// GENERATED DRAFT -- do not hand-edit, regenerate instead.
// Produced by site-actions-generator/generate.mjs from contract "${contractName}"'s
// contract-info.json plus a human-authored allowlist config. Review every tool below
// before adding its name to a real agent-manifest.json actions.agentTools -- this file
// alone wiring nothing into a running agentTools list is what keeps it a draft
// (BACKLOG.md: "build-time only -- the one rule that makes the other four meaningful").
//
// What this file deliberately does NOT do:
// - It never exposes identity/signature arguments (pubKeyX/Y, sigRx/Ry/sigS, nonce) as
//   literal tool arguments -- those are stripped unconditionally; signed calls take a
//   \`party\` argument instead, resolved through the site's real identity boundary.
// - It never classifies a circuit's effect (read/write/irreversible) -- every effect
//   below was typed into the generator config by a human, verbatim.
// - It never calls a generic "call any circuit" tool -- every tool here is a finite,
//   named, build-time-generated entry, exactly like the hand-written vendor-console/
//   auditor-gui site-actions.js files this generator was validated against.
//
// Execution is NOT wired: see circuit-bridge.generated.js in this same output
// directory. Every execute() below calls a stub that throws until a human implements
// the real signing + API call, following the pattern in page.js on the hand-written
// sites this was modeled on.
import { CircuitBridge } from './circuit-bridge.generated.js';

class SiteActions {
    static registerActions(actions) {
${registerCalls}
    }

${methodBlocks}
}

export const registerActions = SiteActions.registerActions;
`;

    return { code: header, warnings };
}

export function renderCircuitBridge(plan, { contractName }) {
    const methods = plan.included.map((entry) => {
        const argNames = entry.remainingArgs.map((a) => a.name);
        const precheckLine = entry.precheckCircuit
            ? `\n        // Guardrail 4: call CircuitBridge.${entry.precheckCircuit}(...) first and check its\n        // result before performing this write -- this tool would not have been\n        // generated at all without a configured read-only precheck circuit.`
            : '';
        return `    async ${entry.circuitName}(args) {${precheckLine}
        // TODO(human): wire this to the real site, following page.js's pattern:
        //   1. Resolve args.party to a known wallet identity through the site's
        //      existing identity/signing boundary (never accept a raw key here).
        //   2. Sign/call "${entry.circuitName}" with: ${argNames.length ? argNames.join(', ') : '(no non-identity arguments)'}.
        //   3. Return { ok: true, ... } or { ok: false, reason, field } -- never throw
        //      for an expected refusal (site_actions.md: "Refuse by returning, not by
        //      throwing").
        throw new Error('circuit-bridge.generated.js: "${entry.circuitName}" is not wired yet. This is a generated DRAFT stub -- see the TODO above.');
    },`;
    }).join('\n\n');

    return `// GENERATED DRAFT -- do not hand-edit, regenerate instead.
// One stub per circuit site-actions.generated.js registers as a tool, for contract
// "${contractName}". Every method here throws until a human wires it to the site's real
// identity/signing boundary and API, exactly as vendor-console/public/page.js and
// auditor-gui/public/page.js do by hand today. This file existing and unwired is the
// generator's whole "draft, not a working adapter" contract (BACKLOG.md).
export const CircuitBridge = {
${methods}
};
`;
}

export function renderManifestFragment(plan) {
    return {
        actions: {
            version: 1,
            module: './site-actions.generated.js',
            bridge: './bridge/action-bridge.html',
            agentTools: plan.included.map((e) => e.toolName),
        },
    };
}

export function renderReport(plan, { contractName, contractInfoPath, configPath }) {
    return {
        contract: contractName,
        contractInfoPath,
        configPath,
        generatedAt: new Date().toISOString(),
        included: plan.included.map((e) => ({
            circuitName: e.circuitName,
            toolName: e.toolName,
            effect: e.effect,
            precheckCircuit: e.precheckCircuit,
            usesParty: e.usesParty,
            identityArgsStripped: e.identityArgs.map((a) => a.name),
            exposedArgs: e.remainingArgs.map((a) => a.name),
        })),
        rejected: plan.rejected,
        excluded: plan.excluded,
        fatal: plan.fatal,
    };
}
