// The core decision logic: given a parsed contract-info.json and a human-authored
// config, decide which circuits become tools and why, enforcing all four guardrails
// from BACKLOG.md's "Contract-aware site-actions generator" task. This module makes
// no assumption about output format -- render.mjs turns its `plan` into files.
//
// Nothing here infers `effect` from a circuit's shape (guardrail 2): effect always
// comes verbatim from config, or the circuit is rejected for missing it.

import { isIdentityArgName, splitIdentityArgs, hasFullSignedCallShape } from './identity-args.mjs';
import { looksLikeIdentityCircuit } from './identity-circuit-heuristic.mjs';

const VALID_EFFECTS = new Set(['read', 'write', 'irreversible']);

function findCircuit(contractInfo, name) {
    return (contractInfo.circuits || []).find((c) => c.name === name) ?? null;
}

/**
 * Build the generation plan for one contract.
 *
 * :param contractInfo: Parsed contract-info.json.
 * :param config: Parsed generator config ({ contract, circuits: { <circuitName>: {...} } }).
 * :return: {
 *     included: [{ circuitName, circuit, toolName, effect, description, remainingArgs,
 *                   identityArgs, usesParty, precheckCircuit }],
 *     rejected: [{ circuitName, reason }],
 *     excluded: [{ circuitName, reason }],  // never configured at all -- not an error,
 *                                           // just "allowlist, opt-in only" at work.
 *     fatal: [string],  // config references something that cannot exist; caller should
 *                        // treat a non-empty fatal list as a hard failure.
 *   }
 */
export function buildPlan(contractInfo, config) {
    const circuitConfigs = config?.circuits ?? {};
    const included = [];
    const rejected = [];
    const fatal = [];

    // Guardrail 1, part A: allowlist, opt-in only. A circuit the config never mentions
    // simply never reaches `included` or `rejected` -- it is excluded by omission, which
    // is the entire point of an opt-in allowlist (nothing happens "by default").
    const excluded = (contractInfo.circuits || [])
        .map((c) => c.name)
        .filter((name) => !Object.hasOwn(circuitConfigs, name))
        .map((name) => ({ circuitName: name, reason: 'not present in the generator config allowlist' }));

    for (const [circuitName, entry] of Object.entries(circuitConfigs)) {
        const circuit = findCircuit(contractInfo, circuitName);
        if (!circuit) {
            fatal.push(`config names circuit "${circuitName}", which does not exist in contract-info.json. Fix the config -- refusing to guess which circuit was meant.`);
            continue;
        }

        // Guardrail 1, part B: identity/admin-shaped circuits need a second, explicit
        // confirmation beyond just appearing in the allowlist (see
        // identity-circuit-heuristic.mjs for why allowlisting alone is not trusted here).
        if (looksLikeIdentityCircuit(circuitName) && entry.confirmIdentityCircuit !== true) {
            rejected.push({
                circuitName,
                reason: `"${circuitName}" looks identity/admin/role-management-shaped. Set "confirmIdentityCircuit": true in the config to opt it in deliberately, or remove it from the allowlist. Never auto-included.`,
            });
            continue;
        }

        // Guardrail 2: effect and description are human-supplied, never inferred. Missing
        // either is a hard rejection, not a default guess.
        if (!VALID_EFFECTS.has(entry.effect)) {
            rejected.push({
                circuitName,
                reason: `config.effect is "${entry.effect ?? '(missing)'}" -- must be exactly one of ${[...VALID_EFFECTS].join('/')}, supplied by a human. Never inferred from the circuit's argument shape.`,
            });
            continue;
        }
        if (typeof entry.description !== 'string' || !entry.description.trim()) {
            rejected.push({ circuitName, reason: 'config.description is missing or empty -- a human must write what this tool does, what it returns, and when to call it.' });
            continue;
        }

        // Guardrail 4: irreversible needs a paired read-only check, or it doesn't ship.
        let precheckCircuit = null;
        if (entry.effect === 'irreversible') {
            const precheckName = entry.precheckCircuit;
            if (typeof precheckName !== 'string' || !precheckName.trim()) {
                rejected.push({ circuitName, reason: 'effect is "irreversible" but config.precheckCircuit is not set. Name a read-only circuit/query to pre-check against, or this tool is not generated.' });
                continue;
            }
            const precheckEntry = circuitConfigs[precheckName];
            if (!precheckEntry) {
                rejected.push({ circuitName, reason: `precheckCircuit "${precheckName}" is not itself in the allowlist config. The pre-check must be an allowlisted, generated tool too -- not an assumption about something that merely exists in contract-info.json.` });
                continue;
            }
            if (precheckEntry.effect !== 'read') {
                rejected.push({ circuitName, reason: `precheckCircuit "${precheckName}" has effect "${precheckEntry.effect}", not "read". An irreversible tool's pre-check must be read-only.` });
                continue;
            }
            if (!findCircuit(contractInfo, precheckName)) {
                fatal.push(`config names precheckCircuit "${precheckName}" for "${circuitName}", which does not exist in contract-info.json.`);
                continue;
            }
            precheckCircuit = precheckName;
        }

        // Guardrail 3: identity/signature arguments are stripped unconditionally, always
        // -- this is not a per-config choice, it runs on every included circuit.
        const { identityArgs, remainingArgs } = splitIdentityArgs(circuit.arguments || []);
        for (const arg of circuit.arguments || []) {
            if (isIdentityArgName(arg.name) && remainingArgs.includes(arg)) {
                // Defensive: this can only happen if splitIdentityArgs itself is broken.
                fatal.push(`internal error: identity-shaped argument "${arg.name}" on "${circuitName}" was not stripped.`);
            }
        }

        included.push({
            circuitName,
            circuit,
            toolName: entry.toolName || defaultToolName(circuitName),
            effect: entry.effect,
            description: entry.description,
            remainingArgs,
            identityArgs,
            usesParty: identityArgs.length > 0 || hasFullSignedCallShape(circuit.arguments || []),
            precheckCircuit,
        });
    }

    return { included, rejected, excluded, fatal };
}

function defaultToolName(circuitName) {
    return circuitName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}
