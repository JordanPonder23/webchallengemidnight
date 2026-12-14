import test from 'node:test';
import assert from 'node:assert/strict';

import { buildPlan } from '../lib/guardrails.mjs';
import { renderSiteActions, renderCircuitBridge, renderManifestFragment } from '../lib/render.mjs';
import { isIdentityArgName } from '../lib/identity-args.mjs';

// A small synthetic contract-info.json covering: a plain read circuit, a signed write
// circuit with the full identity shape, a signed irreversible circuit, and an
// identity/admin-shaped circuit -- enough to exercise all four guardrails without
// depending on the real pipeline2 contract-info.json (that happens in
// validation-run.test.mjs instead).
function sampleContractInfo() {
    return {
        circuits: [
            {
                name: 'getWidgetStatus',
                arguments: [{ name: 'widgetId', type: { 'type-name': 'Bytes', length: 32 } }],
            },
            {
                name: 'submitWidget',
                arguments: [
                    { name: 'pubKeyX', type: { 'type-name': 'Field' } },
                    { name: 'pubKeyY', type: { 'type-name': 'Field' } },
                    { name: 'sigRx', type: { 'type-name': 'Field' } },
                    { name: 'sigRy', type: { 'type-name': 'Field' } },
                    { name: 'sigS', type: { 'type-name': 'Field' } },
                    { name: 'nonce', type: { 'type-name': 'Uint', maxval: 18446744073709551615 } },
                    { name: 'widgetId', type: { 'type-name': 'Bytes', length: 32 } },
                    { name: 'status', type: { 'type-name': 'Enum', name: 'Status', elements: ['A', 'B'] } },
                ],
            },
            {
                name: 'deleteWidget',
                arguments: [
                    { name: 'pubKeyX', type: { 'type-name': 'Field' } },
                    { name: 'pubKeyY', type: { 'type-name': 'Field' } },
                    { name: 'sigRx', type: { 'type-name': 'Field' } },
                    { name: 'sigRy', type: { 'type-name': 'Field' } },
                    { name: 'sigS', type: { 'type-name': 'Field' } },
                    { name: 'nonce', type: { 'type-name': 'Uint', maxval: 18446744073709551615 } },
                    { name: 'widgetId', type: { 'type-name': 'Bytes', length: 32 } },
                ],
            },
            {
                name: 'bootstrapAdmin',
                arguments: [
                    { name: 'pubKeyX', type: { 'type-name': 'Field' } },
                    { name: 'pubKeyY', type: { 'type-name': 'Field' } },
                    { name: 'sigRx', type: { 'type-name': 'Field' } },
                    { name: 'sigRy', type: { 'type-name': 'Field' } },
                    { name: 'sigS', type: { 'type-name': 'Field' } },
                    { name: 'nonce', type: { 'type-name': 'Uint', maxval: 18446744073709551615 } },
                ],
            },
        ],
    };
}

// ---- Guardrail 1: allowlist, opt-in only -----------------------------------------

test('guardrail 1: a circuit absent from the config allowlist never appears in included or output', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            getWidgetStatus: { effect: 'read', description: 'Read widget status.' },
        },
    };
    const plan = buildPlan(contractInfo, config);
    const includedNames = plan.included.map((e) => e.circuitName);
    assert.deepEqual(includedNames, ['getWidgetStatus']);
    assert.ok(!includedNames.includes('submitWidget'));
    assert.ok(!includedNames.includes('deleteWidget'));
    assert.ok(!includedNames.includes('bootstrapAdmin'));

    const excludedNames = plan.excluded.map((e) => e.circuitName);
    assert.ok(excludedNames.includes('submitWidget'));
    assert.ok(excludedNames.includes('deleteWidget'));
    assert.ok(excludedNames.includes('bootstrapAdmin'));

    const { code } = renderSiteActions(plan, { contractName: 'sample' });
    assert.ok(!code.includes('submitWidget'), 'submitWidget must not appear anywhere in generated site-actions code');
    assert.ok(!code.includes('deleteWidget'), 'deleteWidget must not appear anywhere in generated site-actions code');
    assert.ok(!code.includes('bootstrapAdmin'), 'bootstrapAdmin must not appear anywhere in generated site-actions code');

    const manifest = renderManifestFragment(plan);
    assert.deepEqual(manifest.actions.agentTools, [plan.included[0].toolName]);
});

test('guardrail 1: an identity/admin-shaped circuit in the allowlist is rejected without an explicit confirm flag', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            bootstrapAdmin: { effect: 'write', description: 'Bootstrap the admin.' },
        },
    };
    const plan = buildPlan(contractInfo, config);
    assert.equal(plan.included.length, 0);
    assert.equal(plan.rejected.length, 1);
    assert.equal(plan.rejected[0].circuitName, 'bootstrapAdmin');
    assert.match(plan.rejected[0].reason, /confirmIdentityCircuit/);
});

test('guardrail 1: the same identity/admin-shaped circuit IS included once a human sets confirmIdentityCircuit: true', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            bootstrapAdmin: { effect: 'write', description: 'Bootstrap the admin.', confirmIdentityCircuit: true },
        },
    };
    const plan = buildPlan(contractInfo, config);
    assert.equal(plan.rejected.length, 0);
    assert.equal(plan.included.length, 1);
    assert.equal(plan.included[0].circuitName, 'bootstrapAdmin');
});

// ---- Guardrail 2: effect + description are human-supplied, never inferred --------

test('guardrail 2: a circuit with no effect in config is rejected, not defaulted to "read"', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            getWidgetStatus: { description: 'Read widget status.' },
        },
    };
    const plan = buildPlan(contractInfo, config);
    assert.equal(plan.included.length, 0);
    assert.equal(plan.rejected.length, 1);
    assert.match(plan.rejected[0].reason, /effect/i);
});

test('guardrail 2: effect is copied verbatim -- a circuit that writes stays "write" even though it could superficially look read-only', () => {
    const contractInfo = sampleContractInfo();
    // deleteWidget has no return-ish name and config explicitly calls it "write": the
    // generator must not second-guess or reclassify this -- it is not allowed to run
    // any inference heuristic over the argument shape at all.
    const config = {
        circuits: {
            deleteWidget: { effect: 'write', description: 'Deletes a widget (hypothetically undoable on-page).' },
        },
    };
    const plan = buildPlan(contractInfo, config);
    assert.equal(plan.included.length, 1);
    assert.equal(plan.included[0].effect, 'write');
});

test('guardrail 2: a circuit with no description is rejected', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            getWidgetStatus: { effect: 'read' },
        },
    };
    const plan = buildPlan(contractInfo, config);
    assert.equal(plan.included.length, 0);
    assert.match(plan.rejected[0].reason, /description/i);
});

// ---- Guardrail 3: identity/signature arguments stripped, unconditionally ---------

test('guardrail 3: pubKeyX/pubKeyY/sigRx/sigRy/sigS/nonce never appear in a generated inputSchema', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            getWidgetStatus: { effect: 'read', description: 'Read widget status.' },
            deleteWidget: {
                effect: 'irreversible',
                description: 'Delete a widget permanently.',
                precheckCircuit: 'getWidgetStatus',
            },
        },
    };
    const plan = buildPlan(contractInfo, config);
    const deleteEntry = plan.included.find((e) => e.circuitName === 'deleteWidget');
    assert.ok(deleteEntry, 'deleteWidget should be included (valid irreversible + precheck)');

    const identityNames = ['pubKeyX', 'pubKeyY', 'sigRx', 'sigRy', 'sigS', 'nonce'];
    for (const name of identityNames) {
        assert.ok(!deleteEntry.remainingArgs.some((a) => a.name === name), `${name} must not survive into remainingArgs`);
    }
    // And a sanity check on the helper itself, case/underscore-insensitively.
    for (const variant of ['pubKeyX', 'PUBKEYX', 'pub_key_x', 'nonce', 'NONCE']) {
        assert.ok(isIdentityArgName(variant), `${variant} should be recognized as an identity arg name`);
    }
    assert.ok(!isIdentityArgName('widgetId'));

    const { code } = renderSiteActions(plan, { contractName: 'sample' });
    for (const name of identityNames) {
        assert.ok(!code.includes(`'${name}'`) && !code.includes(`"${name}"`), `${name} must not appear as a literal schema key in generated code`);
    }
    // The signed call gets a `party` argument instead.
    assert.ok(deleteEntry.usesParty);
    assert.ok(code.includes("party:") || code.includes('"party"'));
});

test('guardrail 3: identity args are stripped even on a circuit with only a PARTIAL signed-call shape', () => {
    const contractInfo = {
        circuits: [
            {
                name: 'oddCircuit',
                // Only "nonce" of the six -- not the full shape, but must still be stripped.
                arguments: [
                    { name: 'nonce', type: { 'type-name': 'Uint', maxval: 100 } },
                    { name: 'payload', type: { 'type-name': 'Bytes', length: 32 } },
                ],
            },
        ],
    };
    const config = { circuits: { oddCircuit: { effect: 'read', description: 'Odd read.' } } };
    const plan = buildPlan(contractInfo, config);
    const entry = plan.included[0];
    assert.ok(!entry.remainingArgs.some((a) => a.name === 'nonce'));
    assert.ok(entry.remainingArgs.some((a) => a.name === 'payload'));
});

// ---- Guardrail 4: irreversible needs a paired read-only pre-check ----------------

test('guardrail 4: an irreversible circuit with no precheckCircuit configured is rejected, not generated', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            deleteWidget: { effect: 'irreversible', description: 'Delete a widget permanently.' },
        },
    };
    const plan = buildPlan(contractInfo, config);
    assert.equal(plan.included.length, 0);
    assert.equal(plan.rejected.length, 1);
    assert.match(plan.rejected[0].reason, /precheckCircuit/);
});

test('guardrail 4: an irreversible circuit whose named precheck is not itself allowlisted is rejected', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            deleteWidget: {
                effect: 'irreversible',
                description: 'Delete a widget permanently.',
                precheckCircuit: 'getWidgetStatus',
            },
            // Note: getWidgetStatus is deliberately NOT in the allowlist here.
        },
    };
    const plan = buildPlan(contractInfo, config);
    assert.equal(plan.included.length, 0);
    assert.match(plan.rejected[0].reason, /not itself in the allowlist/);
});

test('guardrail 4: an irreversible circuit whose named precheck is allowlisted but not effect "read" is rejected', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            getWidgetStatus: { effect: 'write', description: 'Not actually read-only (for this test).' },
            deleteWidget: {
                effect: 'irreversible',
                description: 'Delete a widget permanently.',
                precheckCircuit: 'getWidgetStatus',
            },
        },
    };
    const plan = buildPlan(contractInfo, config);
    const deleteRejection = plan.rejected.find((r) => r.circuitName === 'deleteWidget');
    assert.ok(deleteRejection);
    assert.match(deleteRejection.reason, /must be read-only/);
});

test('guardrail 4: an irreversible circuit WITH a valid read-only precheck is included, and the pairing is recorded', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            getWidgetStatus: { effect: 'read', description: 'Read widget status.' },
            deleteWidget: {
                effect: 'irreversible',
                description: 'Delete a widget permanently.',
                precheckCircuit: 'getWidgetStatus',
            },
        },
    };
    const plan = buildPlan(contractInfo, config);
    const deleteEntry = plan.included.find((e) => e.circuitName === 'deleteWidget');
    assert.ok(deleteEntry);
    assert.equal(deleteEntry.precheckCircuit, 'getWidgetStatus');

    const code = renderCircuitBridge(plan, { contractName: 'sample' });
    assert.match(code, /Guardrail 4.*getWidgetStatus/s);
});

// ---- Build-time-only: no dynamic dispatch surface ever emitted -------------------

test('no generated output ever contains a generic call-any-circuit dispatch surface', () => {
    const contractInfo = sampleContractInfo();
    const config = {
        circuits: {
            getWidgetStatus: { effect: 'read', description: 'Read widget status.' },
            submitWidget: { effect: 'write', description: 'Submit a widget.' },
        },
    };
    const plan = buildPlan(contractInfo, config);
    const { code: siteActionsCode } = renderSiteActions(plan, { contractName: 'sample' });
    const bridgeCode = renderCircuitBridge(plan, { contractName: 'sample' });
    for (const code of [siteActionsCode, bridgeCode]) {
        assert.ok(!/call_circuit|callCircuit|website_call_circuit/i.test(code), 'must never emit a generic circuit-calling tool');
    }
    // Every registered tool name is one of the finite, named, build-time circuits --
    // never a parameterized "name" argument standing in for an arbitrary circuit.
    const manifest = renderManifestFragment(plan);
    assert.deepEqual(new Set(manifest.actions.agentTools), new Set(['getWidgetStatus', 'submitWidget'].map((n) => plan.included.find((e) => e.circuitName === n).toolName)));
});
