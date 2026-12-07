// scripts/seed-demo.mjs
//
// Task 2 ("Demo-data seeding script"): populates a believable pipeline-
// maintenance world against an already-running api-server -- the
// difference between "empty dev tool" and "30-second selective-disclosure
// demo." Deploys a contract first if the target api-server doesn't have
// one yet, bootstraps ADMIN, onboards 2 auditors, approves 3 vendors as
// contractors, then submits 11 maintenance tasks spread across every
// Status this contract supports.
//
// NOTE on Status: the task brief mentions PENDING/IN_PROGRESS/COMPLETED/
// FAILED "whatever the Status enum supports." contract/src/pipeline2.compact
// defines `enum Status { PENDING, COMPLETED, FAILED }` -- there is no
// IN_PROGRESS. This script uses the three statuses that actually exist.
//
// Identities come from wallets/parties.mjs's loadParty(name) -- the same
// "one seed -> one identity" pattern Task 1's three-party wallets
// established -- just called for five names instead of three (3 vendors +
// 2 auditors), plus the existing 'admin' party. loadParty() is pure/offline
// (no chain calls), and generates+persists a fresh wallets/<name>.env the
// first time it's asked for a name that doesn't exist yet -- so this is
// safe to run standalone without anything else having touched vendor2/
// vendor3/auditor2 before.
//
// IDEMPOTENCY (no separate state file needed -- the chain IS the state):
//   - bootstrapAdmin is a one-time lock in the contract itself: a second
//     attempt fails with a clean 409 ("Admin already bootstrapped"), which
//     this script treats as "already done," not an error.
//   - onboardUser / addContractor write into Maps keyed by keyId --
//     re-inserting the same keyId with the same value is a harmless
//     overwrite, so calling them again for the same vendor/auditor is a
//     no-op in effect (still costs a transaction, but changes nothing).
//   - submitTask uses FIXED, deterministic taskIds (not Date.now()-based)
//     and the circuit itself refuses to insert over an existing taskId --
//     it returns boolean `false` (not an error) when the id is already
//     taken. Re-running this script against a contract that already has
//     some/all of these tasks just reports them "already seeded" and adds
//     whatever's still missing (growing DEMO_TASKS in a future edit tops
//     up a previously-seeded world instead of duplicating it).
//
// Usage:
//   node scripts/seed-demo.mjs                      # targets http://localhost:3000
//   API_SERVER_URL=http://localhost:3010 node scripts/seed-demo.mjs
//
// See NOTES.md ("Task 2: demo-data seeding") for a sample of the seeded
// data and a full transcript, and auditor-gui/server.js / public/app.js for
// how the GUI's "Seed demo data" button and task list consume this.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadParty } from '../wallets/parties.mjs';
import * as sig from '../api-server/signing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Overridable so tests can point this at a scratch manifest instead of
// clobbering a human's real demo manifest.
export const MANIFEST_PATH = process.env.SEED_MANIFEST_FILE || path.join(__dirname, 'seed-manifest.json');

export const DEMO_VENDORS = [
    { party: 'vendor', name: 'Ferrovia Pipeline Services' },
    { party: 'vendor2', name: 'Coastal Integrity Group' },
    { party: 'vendor3', name: 'Trans-Basin Weld & Coat' },
];

export const DEMO_AUDITORS = [
    { party: 'auditor', name: 'Priya Kapoor — Lead Auditor' },
    { party: 'auditor2', name: 'Marcus Oyelaran — Field Auditor' },
];

// Task 12: HR role, two-step pending onboarding. This identity is onboarded
// the SAME way auditors are above -- admin's pre-existing onboardUser
// circuit, which already accepted any Role value, HR included, with no
// contract change needed for this one step. (HR's own new circuits,
// proposeOnboard/approvePendingOnboard, are what THIS identity then uses to
// onboard everyone else -- but something has to grant the very first HR,
// same chicken-and-egg bootstrap problem bootstrapAdmin/onboardUser already
// solve for ADMIN/AUDITOR.)
export const DEMO_HR = { party: 'hr', name: 'Jordan Byrne — HR Onboarding Lead' };

// Short mnemonic -> full segment label. Both well under the 32-UTF8-byte
// limit stringToBytes32 enforces (see api-server/server.js).
export const DEMO_SEGMENTS = {
    VALLEYX: 'PL-14N-ValleyCrossing',
    RIVERTI: 'PL-14N-RiverTieIn',
    COMPSPUR: 'PL-22S-CompressorSpur',
    TANKFARM: 'PL-22S-TankFarmLateral',
    RIDGETRV: 'PL-07E-RidgeTraverse',
};

// The actual demo world: 11 tasks, 5 segments, 3 vendors, all 3 Status
// values represented (6 COMPLETED / 3 FAILED / 2 PENDING). `narrative` is
// the PRIVATE report content (what discloseTaskDetails reveals) -- realistic
// maintenance-report language (inspection findings, weld repairs, coating
// anomalies, dates, crews), per the task brief. Dates run Sept-Nov 2026,
// treating "now" as this run's real date -- COMPLETED/FAILED tasks are
// settled history, PENDING tasks are the most recent (still open).
export const DEMO_TASKS = [
    {
        id: 'VALLEYX-01', segment: 'VALLEYX', vendor: 'vendor', status: 'COMPLETED', date: '2026-09-14',
        crew: 'Crew Alpha-3 (Ferrovia)',
        narrative: 'Scheduled inline inspection (ILI) pigging run on the Valley Crossing segment. ' +
            'No active corrosion detected; wall-loss readings within tolerance (<2% nominal). Coating ' +
            'intact along the full 4.2km segment. Next inspection due 2027-09.',
    },
    {
        id: 'VALLEYX-02', segment: 'VALLEYX', vendor: 'vendor', status: 'FAILED', date: '2026-10-02',
        crew: 'Crew Alpha-3 (Ferrovia)',
        narrative: 'Attempted girth-weld repair at station 14+220 following the anomaly flagged during the ' +
            'follow-up dig for VALLEYX-01. Repair aborted mid-shift: ambient temperature dropped below the ' +
            'minimum weld-procedure spec (-5C) before preheat held. No weld completed; site stabilized and ' +
            'backfilled pending reschedule.',
    },
    {
        id: 'VALLEYX-03', segment: 'VALLEYX', vendor: 'vendor', status: 'PENDING', date: '2026-11-05',
        crew: 'Crew Alpha-3 (Ferrovia)',
        narrative: 'Rescheduled girth-weld repair at station 14+220 (see VALLEYX-02). Crew mobilized; repair ' +
            'in progress, awaiting radiographic weld inspection before closeout.',
    },
    {
        id: 'RIVERTI-01', segment: 'RIVERTI', vendor: 'vendor', status: 'COMPLETED', date: '2026-09-20',
        crew: 'Crew Bravo-1 (Ferrovia)',
        narrative: 'Annual river-crossing tie-in inspection. Cathodic protection readings nominal (-850mV). ' +
            'Minor disbonded coating (~0.3 sq m) at station 0+040 recoated with an epoxy patch on-site. No ' +
            'further action required.',
    },
    {
        id: 'COMPSPUR-01', segment: 'COMPSPUR', vendor: 'vendor2', status: 'COMPLETED', date: '2026-09-28',
        crew: 'Crew Delta-2 (Coastal Integrity)',
        narrative: 'Compressor spur tie-in inspection. Found moderate external coating disbondment ' +
            '(est. 1.1 sq m) at the 3 o\'clock position, station 2+900 -- consistent with soil-stress ' +
            'cracking. Coating anomaly logged; recoat scheduled as a separate work order.',
    },
    {
        id: 'COMPSPUR-02', segment: 'COMPSPUR', vendor: 'vendor2', status: 'COMPLETED', date: '2026-10-06',
        crew: 'Crew Delta-2 (Coastal Integrity)',
        narrative: 'Recoat of the station 2+900 anomaly logged in COMPSPUR-01. Surface prepped to SSPC-SP10, ' +
            'fusion-bonded epoxy patch applied and holiday-tested clean. Closes out the coating anomaly.',
    },
    {
        id: 'COMPSPUR-03', segment: 'COMPSPUR', vendor: 'vendor2', status: 'FAILED', date: '2026-10-18',
        crew: 'Crew Delta-2 (Coastal Integrity)',
        narrative: 'Attempted hot-tap tie-in for pressure-monitoring instrumentation. Fit-up jig was ' +
            'misaligned on arrival; hot-tap cancelled before the cut to avoid an off-spec penetration. ' +
            'Equipment recalled for recalibration.',
    },
    {
        id: 'TANKFARM-01', segment: 'TANKFARM', vendor: 'vendor2', status: 'PENDING', date: '2026-11-03',
        crew: 'Crew Echo-5 (Coastal Integrity)',
        narrative: 'Scheduled lateral valve inspection ahead of the Q1 pressure test. Valve actuator and ' +
            'seat inspection in progress; results pending lab analysis of the seat-seal wear sample.',
    },
    {
        id: 'TANKFARM-02', segment: 'TANKFARM', vendor: 'vendor2', status: 'COMPLETED', date: '2026-09-25',
        crew: 'Crew Echo-5 (Coastal Integrity)',
        narrative: 'Lateral mainline weld repair following a stress-corrosion crack detected in a prior ILI ' +
            'run. Weld ground out and re-welded per WPS-114; radiographic inspection passed with no ' +
            'indications. Segment returned to service.',
    },
    {
        id: 'RIDGETRV-01', segment: 'RIDGETRV', vendor: 'vendor3', status: 'COMPLETED', date: '2026-09-18',
        crew: 'Crew Foxtrot-4 (Trans-Basin)',
        narrative: 'Ridge-traverse right-of-way walk inspection. No exposed pipe, no erosion at crossings, ' +
            'vegetation clearance within spec. Routine, no anomalies.',
    },
    {
        id: 'RIDGETRV-02', segment: 'RIDGETRV', vendor: 'vendor3', status: 'FAILED', date: '2026-10-25',
        crew: 'Crew Foxtrot-4 (Trans-Basin)',
        narrative: 'Attempted in-line sensor retrofit at station 7+450. The sensor housing cracked during ' +
            'the installation torque sequence; install aborted, replacement part on order.',
    },
];

function sha256Tag(s) {
    return 'sha256-' + crypto.createHash('sha256').update(s).digest('hex').slice(0, 20);
}

function pad32(str) {
    const buf = new TextEncoder().encode(str);
    if (buf.length > 32) {
        throw new Error(`"${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
    }
    const out = new Uint8Array(32);
    out.set(buf);
    return out;
}

function b(x) { return typeof x === 'bigint' ? x.toString() : x; }
function sigFields(s) {
    return { pubKeyX: b(s.pubKeyX), pubKeyY: b(s.pubKeyY), sigRx: b(s.sigRx), sigRy: b(s.sigRy), sigS: b(s.sigS), nonce: b(s.nonce), rand: s.rand };
}

async function post(baseUrl, urlPath, body) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leave {} */ }
    return { status: res.status, body: json };
}

// One shared, monotonically-increasing counter for every signer in this
// run. verifySignedCaller only requires a given signer's nonce to strictly
// increase relative to ITS OWN last-accepted value, not global uniqueness,
// so a single shared increasing sequence trivially satisfies that for every
// identity. Seeding from Date.now() means a re-run (even in a new process,
// possibly minutes/days later) always starts higher than any nonce a prior
// run could have used, with no need to remember past nonces anywhere.
let nonceCounter = BigInt(Date.now());
function nextNonce() { nonceCounter += 1n; return nonceCounter; }

// Pure helper (no network): the exact public/private fields submitTask is
// called with for one DEMO_TASKS entry. Exported so tests can independently
// recompute the expected reportHash/measurements for a disclose assertion
// without duplicating this logic (and risking it drifting from what's
// actually submitted below).
export function buildTaskPayload(t) {
    const segmentId = DEMO_SEGMENTS[t.segment];
    const timestamp = BigInt(Math.floor(Date.parse(`${t.date}T12:00:00Z`) / 1000));
    const status = { PENDING: 0, COMPLETED: 1, FAILED: 2 }[t.status];
    const reportHash = sha256Tag(`${t.id}|${t.narrative}`);
    const measurements = `${t.narrative} Crew: ${t.crew}. Date: ${t.date}.`;
    return { segmentId, timestamp, status, reportHash, measurements };
}

export async function runSeed({ baseUrl, manifestPath = MANIFEST_PATH, log = console.log } = {}) {
    baseUrl = baseUrl || process.env.API_SERVER_URL || 'http://localhost:3000';

    const admin = loadParty('admin');
    const identities = { admin };
    for (const v of DEMO_VENDORS) identities[v.party] = loadParty(v.party);
    for (const a of DEMO_AUDITORS) identities[a.party] = loadParty(a.party);
    identities[DEMO_HR.party] = loadParty(DEMO_HR.party);

    let health;
    try {
        health = await fetch(`${baseUrl}/health`).then((r) => r.json());
    } catch (e) {
        throw new Error(`api-server unreachable at ${baseUrl}: ${e.message} -- start it first (see NOTES.md).`);
    }

    // A truly fresh api-server (no deployed-address.json, or REDEPLOY=true)
    // comes up healthy but with no contract -- deploy one so this script
    // can be the whole story ("one command, a populated demo world"),
    // rather than requiring a separate manual POST /api/deploy first.
    if (!health.contractAddress || health.contractAddress === 'not deployed') {
        log(`  [deploy]    no contract deployed yet at ${baseUrl} -- deploying one now...`);
        const d = await post(baseUrl, '/api/deploy', {});
        if (d.status !== 200 || !d.body?.address) {
            throw new Error(`POST /api/deploy failed: HTTP ${d.status} ${JSON.stringify(d.body)}`);
        }
        health.contractAddress = d.body.address;
        log(`  [deploy]    deployed fresh contract at ${d.body.address}`);
    }
    log(`Target api-server: ${baseUrl}  (contract: ${health.contractAddress})`);

    const summary = { bootstrapped: false, onboarded: [], contractors: [], tasksInserted: 0, tasksSkipped: 0 };

    // 1. Bootstrap admin (idempotent: 409 means "already done, by us" --
    // see the module header's note on what happens if some OTHER key got
    // there first, which this script cannot recover from automatically).
    {
        const nonce = nextNonce();
        const s = sig.signBootstrap(admin.identity, nonce);
        const r = await post(baseUrl, '/api/admin/bootstrap', sigFields(s));
        if (r.status === 200) {
            summary.bootstrapped = true;
            log(`  [bootstrap] admin bootstrapped fresh (keyId ${admin.keyId})`);
        } else if (r.status === 409) {
            log(`  [bootstrap] already bootstrapped (ok -- idempotent no-op)`);
        } else {
            throw new Error(
                `bootstrapAdmin failed unexpectedly: HTTP ${r.status} ${JSON.stringify(r.body)}\n` +
                `If this contract was already bootstrapped by a DIFFERENT admin key than ` +
                `wallets/admin.env's, this script's admin identity can never pass the onboard/` +
                `addContractor ADMIN checks below -- deploy a fresh contract (REDEPLOY=true) to ` +
                `get a clean demo world instead.`
            );
        }
    }

    // 2. Onboard auditors.
    for (const a of DEMO_AUDITORS) {
        const id = identities[a.party];
        const nonce = nextNonce();
        const s = sig.signOnboard(admin.identity, nonce, id.identity.pkX, id.identity.pkY, 1 /* Role.AUDITOR */);
        const r = await post(baseUrl, '/api/roles', {
            ...sigFields(s),
            newUserPubKeyX: b(id.identity.pkX), newUserPubKeyY: b(id.identity.pkY), role: 'AUDITOR',
        });
        if (r.status !== 200) {
            throw new Error(`onboardUser(${a.name} as AUDITOR) failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
        }
        log(`  [auditor]   ${a.name} onboarded as AUDITOR (keyId ${id.keyId})`);
        summary.onboarded.push(a.party);
    }

    // 2b. Task 12: onboard the HR identity (Role.HR = 3 -- see
    // contract/src/pipeline2.compact's Role enum comment on why HR was
    // appended rather than inserted). Same admin-signed onboardUser call
    // every role here uses; HR's OWN propose/approve circuits are not
    // involved in creating HR itself.
    {
        const nonce = nextNonce();
        const id = identities[DEMO_HR.party];
        const s = sig.signOnboard(admin.identity, nonce, id.identity.pkX, id.identity.pkY, 3 /* Role.HR */);
        const r = await post(baseUrl, '/api/roles', {
            ...sigFields(s),
            newUserPubKeyX: b(id.identity.pkX), newUserPubKeyY: b(id.identity.pkY), role: 'HR',
        });
        if (r.status !== 200) {
            throw new Error(`onboardUser(${DEMO_HR.name} as HR) failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
        }
        log(`  [hr]        ${DEMO_HR.name} onboarded as HR (keyId ${id.keyId})`);
        summary.onboarded.push(DEMO_HR.party);
    }

    // 3. Approve vendors as contractors.
    for (const v of DEMO_VENDORS) {
        const id = identities[v.party];
        const nonce = nextNonce();
        const s = sig.signAddContractor(admin.identity, nonce, id.identity.pkX, id.identity.pkY);
        const r = await post(baseUrl, '/api/contractors', {
            ...sigFields(s),
            vendorPubKeyX: b(id.identity.pkX), vendorPubKeyY: b(id.identity.pkY),
        });
        if (r.status !== 200) {
            throw new Error(`addContractor(${v.name}) failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
        }
        log(`  [vendor]    ${v.name} approved as contractor (keyId ${id.keyId})`);
        summary.contractors.push(v.party);
    }

    // 4. Submit tasks (deterministic ids -> naturally idempotent, see header).
    for (const t of DEMO_TASKS) {
        const vendorId = identities[t.vendor];
        const { segmentId, timestamp, status, reportHash, measurements } = buildTaskPayload(t);

        const nonce = nextNonce();
        const s = sig.signSubmitTask(vendorId.identity, nonce, {
            taskId: pad32(t.id), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
        });
        const r = await post(baseUrl, '/api/tasks', {
            ...sigFields(s),
            taskId: t.id, segmentId, timestamp: timestamp.toString(), status: t.status,
            reportHash, detailedMeasurements: measurements,
        });
        if (r.status !== 200) {
            throw new Error(`submitTask(${t.id}) failed: HTTP ${r.status} ${JSON.stringify(r.body)}`);
        }
        const inserted = r.body?.result?.private?.result === true;
        if (inserted) { summary.tasksInserted++; } else { summary.tasksSkipped++; }
        log(`  [task]      ${t.id} (${t.status}, ${segmentId}): ${inserted ? 'seeded (new)' : 'already existed -- skipped'}`);
    }

    // 5. Write the GUI-facing manifest. PUBLIC fields only: taskId/
    // segmentId/status/vendor display name/date -- never reportHash,
    // measurements, or the narrative. The whole point of this demo is that
    // those stay behind a real AUDITOR disclose signature; a manifest that
    // leaked them would make the "selective disclosure" story a lie.
    const manifest = {
        generatedAt: new Date().toISOString(),
        apiServerUrl: baseUrl,
        contractAddress: health.contractAddress,
        vendors: DEMO_VENDORS.map((v) => ({ party: v.party, name: v.name, keyId: identities[v.party].keyId })),
        auditors: DEMO_AUDITORS.map((a) => ({ party: a.party, name: a.name, keyId: identities[a.party].keyId })),
        hr: [{ party: DEMO_HR.party, name: DEMO_HR.name, keyId: identities[DEMO_HR.party].keyId }],
        tasks: DEMO_TASKS.map((t) => ({
            taskId: t.id,
            segmentId: DEMO_SEGMENTS[t.segment],
            status: t.status,
            vendor: DEMO_VENDORS.find((v) => v.party === t.vendor).name,
            date: t.date,
        })),
    };
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    log(`  [manifest]  wrote ${manifestPath} (${manifest.tasks.length} tasks, ${manifest.vendors.length} vendors, ${manifest.auditors.length} auditors)`);

    return { summary, manifest, identities };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    runSeed().then((r) => {
        console.log('\nSeed complete.');
        console.log(`  tasks newly inserted: ${r.summary.tasksInserted}`);
        console.log(`  tasks already present (skipped): ${r.summary.tasksSkipped}`);
        process.exit(0);
    }).catch((err) => {
        console.error('\nSeed FAILED:', err.message);
        process.exit(1);
    });
}
