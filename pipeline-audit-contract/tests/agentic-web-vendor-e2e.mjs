// tests/agentic-web-vendor-e2e.mjs
//
// Proves vendor-console/public/page.js + site-actions.js against a REAL running
// api-server/chain. See tests/agentic-web-auditor-e2e.mjs for the auditor half --
// kept in a SEPARATE process deliberately: task2-import-map-loader.mjs's register()
// hook has no unregister API and keeps one global GUI_BASE, so two different GUI
// origins in one process is the exact footgun task2-e2e.mjs's own header warns
// about. Run both via `node tests/agentic-web-vendor-e2e.mjs` directly, or through
// tests/run-all.mjs.
//
// Prerequisite: a running api-server (API_SERVER_URL, default :3000) with a deployed
// contract already seeded via scripts/seed-demo.mjs (so the 'vendor' party exists
// and is an approved contractor), and vendor-console (VENDOR_CONSOLE_URL, default
// :3200) already serving against that same api-server.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VENDOR_BASE = process.env.VENDOR_CONSOLE_URL || 'http://localhost:3200';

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
    console.log(`== Agentic-web vendor-console site-actions e2e (${VENDOR_BASE}) ==\n`);

    register(pathToFileURL(path.join(__dirname, 'task2-import-map-loader.mjs')), {
        parentURL: pathToFileURL(__dirname + '/'),
        data: { guiBase: VENDOR_BASE },
    });

    const { VendorPage } = await import(`${VENDOR_BASE}/page.js`);

    const state = await VendorPage.getState();
    console.log('state:', JSON.stringify(state));
    check('getState().connected', state.connected === true, JSON.stringify(state));
    check('getState() lists a CONTRACTOR party', state.contractors.some((c) => c.party === 'vendor'), JSON.stringify(state.contractors));

    const taskId = `agentic-web-e2e-${Date.now()}`;
    const elig = await VendorPage.checkTaskEligibility({ party: 'vendor', taskId });
    console.log('eligibility:', JSON.stringify(elig));
    check('checkTaskEligibility(new taskId) ok:true', elig.ok === true, JSON.stringify(elig));

    console.log(`submitting task "${taskId}" as contractor "vendor" (real on-chain write, ~20-30s)...`);
    const receipt = await VendorPage.submitTask({
        party: 'vendor',
        taskId,
        segmentId: 'PL-AGENTIC-WEB-E2E',
        status: 'COMPLETED',
        reportHash: 'agentic-web-e2e-hash',
        measurements: 'agentic-web e2e smoke test',
        timestamp: Math.floor(Date.now() / 1000),
    });
    console.log('submit receipt:', JSON.stringify(receipt));
    check('submitTask() ok:true', receipt.ok === true, JSON.stringify(receipt));
    check('submitTask() settlementState settled or pending', receipt.ok && ['SETTLED', 'PENDING_SETTLEMENT'].includes(receipt.settlementState), JSON.stringify(receipt));

    const reElig = await VendorPage.checkTaskEligibility({ party: 'vendor', taskId });
    check('checkTaskEligibility(duplicate taskId) ok:false', reElig.ok === false, JSON.stringify(reElig));

    const status = await VendorPage.checkTaskStatus({ taskId });
    check('checkTaskStatus(submitted taskId) ok:true', status.ok === true, JSON.stringify(status));

    const badElig = await VendorPage.checkTaskEligibility({ party: 'auditor', taskId: `${taskId}-wrong-role` });
    check('checkTaskEligibility(AUDITOR party) ok:false (role check)', badElig.ok === false, JSON.stringify(badElig));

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
