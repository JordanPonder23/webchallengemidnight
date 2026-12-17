// tests/agent-playground-e2e.mjs
//
// Proves agent-playground/public/playground.js against a REAL running
// api-server/chain -- same shape as tests/agentic-web-vendor-e2e.mjs /
// tests/agentic-web-auditor-e2e.mjs (loads the actual browser-targeted
// file unmodified, over real HTTP, via task2-import-map-loader.mjs's
// register() hook), extended to also prove this task's own new pieces: a
// freshly-generated agent identity (identity-adapter, not a pre-seeded
// human test wallet) gets onboarded live (HR proposes, ADMIN approves)
// and then drives both published networks' write/signed capabilities
// itself.
//
// Prerequisite, same as the other two agentic-web e2e suites: a running
// api-server (API_SERVER_URL, default :3000) with a deployed contract
// already seeded via scripts/seed-demo.mjs (admin/hr wallets must exist --
// onboardAgent needs both), and agent-playground (AGENT_PLAYGROUND_URL,
// default :3300) already serving against that same api-server. Run via
// `node tests/agent-playground-e2e.mjs` directly (not yet wired into
// tests/run-all.mjs -- same, already-flagged gap as the other two
// agentic-web e2e suites, see agent-network-descriptor's own 2026-12-16/17
// NOTES.md entry).
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYGROUND_BASE = process.env.AGENT_PLAYGROUND_URL || 'http://localhost:3300';

let passCount = 0;
let failCount = 0;
const failures = [];

function check(label, cond, detail = '') {
    if (cond) {
        passCount++;
        console.log(`  PASS  ${label}`);
    } else {
        failCount++;
        failures.push(label);
        console.log(`  FAIL  ${label}${detail ? `  (${detail})` : ''}`);
    }
}

async function main() {
    console.log(`== Agent Playground e2e (${PLAYGROUND_BASE}) ==\n`);

    register(pathToFileURL(path.join(__dirname, 'task2-import-map-loader.mjs')), {
        parentURL: pathToFileURL(__dirname + '/'),
        data: { guiBase: PLAYGROUND_BASE },
    });

    const Playground = await import(`${PLAYGROUND_BASE}/playground.js`);
    globalThis.__PAGE_BASE_URL__ = PLAYGROUND_BASE;

    // ---- capability metadata, fetched from the real generated file ----
    const capabilities = await Playground.loadCapabilities();
    check('loadCapabilities() lists both published agents', (capabilities.agents || []).map((a) => a.id).sort().join(',') === 'auditor,vendor', JSON.stringify(capabilities.agents?.map((a) => a.id)));

    // ---- read-only state for both networks (no identity needed) ----
    const vendorState = await Playground.vendorGetConsoleState();
    check('vendorGetConsoleState() connected', vendorState.ok && vendorState.response.connected === true, JSON.stringify(vendorState));
    const auditorState = await Playground.auditorGetConsoleState();
    check('auditorGetConsoleState() connected', auditorState.ok && auditorState.response.connected === true, JSON.stringify(auditorState));

    // ================= VENDOR AGENT: fresh identity, real onboarding, real submit =================
    console.log('\n-- Vendor Agent: generate -> onboard as CONTRACTOR -> submit_task --');
    const vendorAgent = await Playground.generateAgent();
    check('generateAgent() returns a callerKeyHex', typeof vendorAgent.callerKeyHex === 'string' && vendorAgent.callerKeyHex.length === 64, vendorAgent.callerKeyHex);

    const taskId = `playground-e2e-${Date.now()}`;
    const elig = await Playground.vendorCheckTaskEligibility({ taskId });
    check('vendorCheckTaskEligibility(new taskId) ok:true', elig.ok === true, JSON.stringify(elig));

    console.log('  onboarding fresh agent identity as CONTRACTOR (HR proposes, ADMIN approves, two real on-chain writes)...');
    const onboardResult = await Playground.onboardAgent(vendorAgent, 'CONTRACTOR');
    check('onboardAgent(CONTRACTOR) ok:true', onboardResult.ok === true, JSON.stringify(onboardResult));

    console.log(`  submitting task "${taskId}" as the freshly-onboarded agent (real on-chain write, ~20-30s)...`);
    const submitResult = await Playground.vendorSubmitTask(vendorAgent, {
        taskId, segmentId: 'PL-PLAYGROUND-E2E', status: 'COMPLETED',
        reportHash: 'playground-e2e-hash', measurements: 'agent-playground e2e smoke test',
        timestamp: Math.floor(Date.now() / 1000),
    });
    check('vendorSubmitTask() ok:true', submitResult.ok === true, JSON.stringify(submitResult));
    check('vendorSubmitTask() signature carries the agent\'s own callerKey', submitResult.signature?.callerKey === vendorAgent.callerKeyHex, JSON.stringify(submitResult.signature));

    const reElig = await Playground.vendorCheckTaskEligibility({ taskId });
    check('vendorCheckTaskEligibility(duplicate taskId) ok:false', reElig.ok === false, JSON.stringify(reElig));

    const status = await Playground.vendorCheckTaskStatus({ taskId });
    check('vendorCheckTaskStatus(submitted taskId) ok:true', status.ok === true, JSON.stringify(status));

    // ---- optimistic pending->settled reconciliation: poll until settled ----
    console.log('  watching settlement via watchTaskSettlement() (tri-state pending handling)...');
    const settled = await new Promise((resolve) => {
        Playground.watchTaskSettlement(taskId, (state) => {
            if (state.settled) resolve(state);
        }, { intervalMs: 1000, timeoutMs: 45_000 });
        setTimeout(() => resolve({ settled: false, timedOut: true }), 46_000);
    });
    check('watchTaskSettlement() eventually reports settled', settled.settled === true, JSON.stringify(settled));

    // ================= AUDITOR AGENT: fresh identity, real onboarding, real compare/list =================
    console.log('\n-- Auditor Agent: generate -> onboard as AUDITOR -> compare_record / list_records --');
    const auditorAgent = await Playground.generateAgent();
    console.log('  onboarding fresh agent identity as AUDITOR (HR proposes, ADMIN approves)...');
    const auditorOnboard = await Playground.onboardAgent(auditorAgent, 'AUDITOR');
    check('onboardAgent(AUDITOR) ok:true', auditorOnboard.ok === true, JSON.stringify(auditorOnboard));

    console.log(`  comparing the just-submitted task "${taskId}" as the freshly-onboarded auditor agent...`);
    const compareResult = await Playground.auditorCompareRecord(auditorAgent, { kind: 'task', taskId });
    check('auditorCompareRecord(kind:task) ok:true', compareResult.ok === true, JSON.stringify(compareResult));

    const listResult = await Playground.auditorListRecords(auditorAgent, { proofTaskId: taskId });
    check('auditorListRecords() ok:true', listResult.ok === true, JSON.stringify(listResult));
    check('auditorListRecords() includes the submitted task', (listResult.response?.recordIds || []).includes(`task:${taskId}`), JSON.stringify(listResult.response?.recordIds));

    // A non-onboarded fresh identity must be cleanly rejected, not crash --
    // the same "unapproved signer -> clean 403" guarantee every other
    // signed-call path in this repo already proves.
    console.log('\n-- Negative case: a never-onboarded agent cannot submit --');
    const strangerAgent = await Playground.generateAgent();
    const strangerResult = await Playground.vendorSubmitTask(strangerAgent, {
        taskId: `pg-stranger-${Date.now()}`, segmentId: 'PL-PLAYGROUND-E2E', status: 'COMPLETED',
        reportHash: 'stranger-hash', measurements: '', timestamp: Math.floor(Date.now() / 1000),
    });
    check('vendorSubmitTask() from an unapproved agent is ok:false', strangerResult.ok === false, JSON.stringify(strangerResult));

    // ---- generic invoke() dispatch surface (the machine-usable entry point) ----
    console.log('\n-- Generic invoke() dispatch --');
    const invokeState = await Playground.invoke('vendor', 'check_task_status', { taskId }, null);
    check('invoke(vendor, check_task_status) matches vendorCheckTaskStatus()', invokeState.ok === true && invokeState.response?.taskId === taskId, JSON.stringify(invokeState));

    console.log(`\n${passCount} passed, ${failCount} failed.`);
    if (failCount > 0) {
        console.log('Failures:', failures.join(', '));
        process.exitCode = 1;
    }
    return { taskId, passCount, failCount };
}

main().catch((err) => {
    console.error('FATAL:', err);
    process.exitCode = 1;
});
