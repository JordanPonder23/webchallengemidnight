// tests/agentic-web-auditor-e2e.mjs
//
// Proves auditor-gui/public/page.js + site-actions.js against a REAL running
// api-server/chain. Kept in its own process from tests/agentic-web-vendor-e2e.mjs --
// see that file's header for why (task2-import-map-loader.mjs's single global
// GUI_BASE).
//
// Prerequisite: a running api-server (API_SERVER_URL, default :3000) with a deployed
// contract already seeded via scripts/seed-demo.mjs -- specifically needs the
// 'auditor' party onboarded as AUDITOR, and task "VALLEYX-01" (a fixed, deterministic
// id scripts/seed-demo.mjs always submits) to exist. auditor-gui (AUDITOR_GUI_URL,
// default :3100) must already be serving against that same api-server.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUDITOR_BASE = process.env.AUDITOR_GUI_URL || 'http://localhost:3100';
const PROOF_TASK_ID = process.env.AGENTIC_WEB_PROOF_TASK_ID || 'VALLEYX-01';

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
    console.log(`== Agentic-web auditor-gui site-actions e2e (${AUDITOR_BASE}) ==\n`);

    register(pathToFileURL(path.join(__dirname, 'task2-import-map-loader.mjs')), {
        parentURL: pathToFileURL(__dirname + '/'),
        data: { guiBase: AUDITOR_BASE },
    });

    const { AuditorPage } = await import(`${AUDITOR_BASE}/page.js`);

    const state = await AuditorPage.getState();
    console.log('state:', JSON.stringify(state));
    check('getState().connected', state.connected === true, JSON.stringify(state));
    check('getState() lists an AUDITOR party', state.auditors.some((a) => a.party === 'auditor'), JSON.stringify(state.auditors));

    const listed = await AuditorPage.listRecords({ party: 'auditor', proofTaskId: PROOF_TASK_ID });
    console.log('list_records:', JSON.stringify(listed).slice(0, 300));
    check('listRecords() ok:true', listed.ok === true, JSON.stringify(listed));
    check('listRecords() includes the proof-anchor task', listed.ok && (listed.recordIds || []).includes(`task:${PROOF_TASK_ID}`), JSON.stringify(listed.recordIds));

    const compared = await AuditorPage.compareRecord({ party: 'auditor', kind: 'task', taskId: PROOF_TASK_ID });
    console.log('compare_record:', JSON.stringify(compared).slice(0, 500));
    check('compareRecord() ok:true', compared.ok === true, JSON.stringify(compared));
    check('compareRecord() verified:true (MATCH)', compared.ok && compared.verified === true, JSON.stringify(compared));

    const badCompare = await AuditorPage.compareRecord({ party: 'vendor', kind: 'task', taskId: PROOF_TASK_ID });
    check('compareRecord(CONTRACTOR party) ok:false (role check)', badCompare.ok === false, JSON.stringify(badCompare));

    const badKind = await AuditorPage.compareRecord({ party: 'auditor', kind: 'not-a-real-kind', taskId: PROOF_TASK_ID });
    check('compareRecord(unknown kind) ok:false', badKind.ok === false, JSON.stringify(badKind));

    console.log(`\n${passCount} passed, ${failCount} failed.`);
    if (failCount > 0) {
        console.log('Failures:', failures.join(', '));
        process.exitCode = 1;
    }
}

main().catch((err) => {
    console.error('FATAL:', err);
    process.exitCode = 1;
});
