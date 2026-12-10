#!/usr/bin/env node
// Build-time-only contract-aware site-actions generator.
//
// Usage:
//   node generate.mjs --contract-info <path/to/contract-info.json> --config <path/to/config.json> --out <dir>
//
// Reads a compiled contract's contract-info.json and a human-maintained allowlist
// config, and writes a DRAFT site-actions.js + a circuit-bridge stub + an
// agent-manifest.json actions fragment + a JSON report of what was included,
// rejected, and excluded, and why. Nothing it writes is live-wired into any running
// agentTools list -- see README.md in this directory and BACKLOG.md's "Contract-aware
// site-actions generator" task for the guardrails this enforces.
//
// Exit code is 1 only on a fatal config error (e.g. a circuit name that does not exist
// in contract-info.json). Rejected circuits (missing effect, no precheck, etc.) are
// reported but do not fail the run -- the point is that they are silently left out of
// the generated tools, not that the whole generation aborts.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { buildPlan } from './lib/guardrails.mjs';
import { renderSiteActions, renderCircuitBridge, renderManifestFragment, renderReport } from './lib/render.mjs';

function parseArgs(argv) {
    const options = { contractInfo: null, config: null, out: null };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--contract-info') options.contractInfo = argv[++i];
        else if (arg === '--config') options.config = argv[++i];
        else if (arg === '--out') options.out = argv[++i];
        else throw new Error(`Unexpected argument: ${arg}`);
    }
    if (!options.contractInfo || !options.config || !options.out) {
        throw new Error('Usage: node generate.mjs --contract-info <file> --config <file> --out <dir>');
    }
    return options;
}

export async function run(options) {
    const contractInfo = JSON.parse(await readFile(options.contractInfo, 'utf8'));
    const config = JSON.parse(await readFile(options.config, 'utf8'));
    const contractName = config.contract || path.basename(options.contractInfo);

    const plan = buildPlan(contractInfo, config);

    if (plan.fatal.length) {
        return { exitCode: 1, plan, message: plan.fatal.join('\n') };
    }

    const { code: siteActionsCode, warnings } = renderSiteActions(plan, { contractName });
    const circuitBridgeCode = renderCircuitBridge(plan, { contractName });
    const manifestFragment = renderManifestFragment(plan);
    const report = renderReport(plan, {
        contractName,
        contractInfoPath: options.contractInfo,
        configPath: options.config,
    });
    report.schemaWarnings = warnings;

    await mkdir(options.out, { recursive: true });
    await writeFile(path.join(options.out, 'site-actions.generated.js'), siteActionsCode);
    await writeFile(path.join(options.out, 'circuit-bridge.generated.js'), circuitBridgeCode);
    await writeFile(path.join(options.out, 'agent-manifest.fragment.json'), `${JSON.stringify(manifestFragment, null, 2)}\n`);
    await writeFile(path.join(options.out, 'generator-report.json'), `${JSON.stringify(report, null, 2)}\n`);

    return { exitCode: 0, plan, report };
}

async function main() {
    let options;
    try {
        options = parseArgs(process.argv.slice(2));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 2;
        return;
    }
    const result = await run(options);
    if (result.exitCode !== 0) {
        console.error(`FATAL config error(s):\n${result.message}`);
        process.exitCode = result.exitCode;
        return;
    }
    console.log(`Included ${result.plan.included.length} tool(s): ${result.plan.included.map((e) => e.toolName).join(', ') || '(none)'}`);
    if (result.plan.rejected.length) {
        console.log(`Rejected ${result.plan.rejected.length}:`);
        for (const r of result.plan.rejected) console.log(`  - ${r.circuitName}: ${r.reason}`);
    }
    console.log(`Excluded (not in allowlist): ${result.plan.excluded.length}`);
    if (result.report.schemaWarnings.length) {
        console.log('Schema warnings:');
        for (const w of result.report.schemaWarnings) console.log(`  - ${w}`);
    }
    console.log(`Wrote draft files to ${path.resolve(process.argv[process.argv.indexOf('--out') + 1])}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
    await main();
}
