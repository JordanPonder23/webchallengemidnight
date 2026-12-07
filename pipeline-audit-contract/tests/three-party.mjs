// tests/three-party.mjs
//
// Task 1 ("Three-party reality"): regression suite extension proving the
// demo is no longer "one shared dev seed playing every role." Unlike
// tests/regression.mjs (which spawns ONE throwaway api-server against the
// shared/default dev wallet and exercises distinct Schnorr *identities*
// under it), this suite spawns THREE separate api-server PROCESSES, each
// with its OWN real WALLET_SEED from wallets/{admin,vendor,auditor}.env --
// genuinely distinct on-chain wallets (distinct unshielded addresses, each
// paying its own gas), not just distinct application-layer keys sharing one
// chain-level sender. See NOTES.md ("Task 1: three-party wallets") for the
// full design and the wallets/*.env format.
//
// admin  -> deploys the scratch contract, bootstraps itself ADMIN, onboards
//           the auditor's pubkey as AUDITOR, approves the vendor's pubkey
//           as a contractor.
// vendor -> submits a task, signed with ITS OWN key, sent through ITS OWN
//           server/wallet.
// auditor -> discloses that task's private details, signed with ITS OWN
//            key, sent through ITS OWN server/wallet.
//
// The three wallets (wallets/*.env) are long-lived and reused across runs
// (DUST registration/accrual is a one-time-per-wallet on-chain cost -- see
// NOTES.md); only the CONTRACT is fresh and scratch per run, exactly like
// tests/regression.mjs's own disposable-contract pattern.
import { spawnFreshServer } from './lib/spawn-server.mjs';
import { ensureSeed } from '../wallets/parties.mjs';
import { ensurePartiesReady } from '../wallets/ensure-funded.mjs';
import * as sig from '../api-server/signing.js';
// Task 29b: for recomputing commitments off-chain from the 29a content
// store's own (value, salt) -- same pure wrapper signing.js itself calls
// internally, never a second independently-derived hash implementation.
const { pureCircuits } = await import('../contract/src/pipeline2-out/contract/index.js');
const STATUS_TO_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };

const ADMIN_PORT = Number(process.env.THREE_PARTY_ADMIN_PORT || 4001);
const VENDOR_PORT = Number(process.env.THREE_PARTY_VENDOR_PORT || 4002);
const AUDITOR_PORT = Number(process.env.THREE_PARTY_AUDITOR_PORT || 4003);

export async function runThreePartySuite() {
    let passCount = 0;
    let failCount = 0;
    const failures = [];

    function check(label, cond, extra = '') {
        if (cond) {
            passCount++;
            console.log(`  PASS  ${label}`);
        } else {
            failCount++;
            failures.push(label);
            console.log(`  FAIL  ${label}  ${extra}`);
        }
    }

    function b(x) { return typeof x === 'bigint' ? x.toString() : x; }
    function sigFields(s) {
        return { pubKeyX: b(s.pubKeyX), pubKeyY: b(s.pubKeyY), sigRx: b(s.sigRx), sigRy: b(s.sigRy), sigS: b(s.sigS), nonce: b(s.nonce), rand: s.rand };
    }
    function pad32(str) {
        const buf = Buffer.from(str, 'utf8');
        if (buf.length > 32) throw new Error(`pad32: "${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
        const u = new Uint8Array(32);
        u.set(buf);
        return u;
    }
    function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

    async function post(base, path, body) {
        const MAX_ATTEMPTS = 3;
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            await sleep(1500);
            const res = await fetch(`${base}${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body, (k, v) => (typeof v === 'bigint' ? v.toString() : v)),
            });
            const text = await res.text();
            let json = {};
            try { json = JSON.parse(text); } catch { /* keep {} */ }
            if (res.status === 500 && attempt < MAX_ATTEMPTS) {
                console.log(`  ...retrying after a transient 500 on ${path} (attempt ${attempt}/${MAX_ATTEMPTS}): ${text}`);
                await sleep(4000 * attempt);
                continue;
            }
            return { status: res.status, body: json, rawText: text };
        }
    }

    async function get(base, path) {
        const res = await fetch(`${base}${path}`);
        const text = await res.text();
        let json = {};
        try { json = JSON.parse(text); } catch { /* keep {} */ }
        return { status: res.status, body: json, rawText: text };
    }

    let nonceCounter = BigInt(Date.now());
    function nextNonce() { nonceCounter += 1n; return nonceCounter; }

    // Three genuinely distinct, persisted wallet seeds -- NOT the shared
    // dev seed (0x0000...0001) every other process in this repo defaults
    // to. See wallets/parties.mjs.
    const adminSeed = ensureSeed('admin');
    const vendorSeed = ensureSeed('vendor');
    const auditorSeed = ensureSeed('auditor');

    const adminIdentity = sig.deriveKeypairFromSeed(adminSeed);
    const vendorIdentity = sig.deriveKeypairFromSeed(vendorSeed);
    const auditorIdentity = sig.deriveKeypairFromSeed(auditorSeed);
    // Ephemeral, never-onboarded fourth identity -- no wallet of its own,
    // used only to prove a non-onboarded key is cleanly rejected regardless
    // of which (real, funded) wallet's process relays its signed request.
    const strangerIdentity = sig.deriveKeypairFromSeed(`three-party-stranger-${Date.now()}-${Math.random()}`);

    const adminKeyId = Buffer.from(sig.keyIdFor(adminIdentity.pkX, adminIdentity.pkY)).toString('hex');
    const vendorKeyId = Buffer.from(sig.keyIdFor(vendorIdentity.pkX, vendorIdentity.pkY)).toString('hex');
    const auditorKeyId = Buffer.from(sig.keyIdFor(auditorIdentity.pkX, auditorIdentity.pkY)).toString('hex');

    console.log(`  admin   keyId=${adminKeyId}`);
    console.log(`  vendor  keyId=${vendorKeyId}`);
    console.log(`  auditor keyId=${auditorKeyId}`);
    check('admin/vendor/auditor keyIds are pairwise distinct',
        adminKeyId !== vendorKeyId && vendorKeyId !== auditorKeyId && adminKeyId !== auditorKeyId);

    // Task 4: these three wallets are long-lived (wallets/*.env, reused
    // across runs) but their on-chain NIGHT/DUST is NOT -- a cold
    // `podman compose down` wipes the chain (no volumes in standalone.yml),
    // so a genuinely-cold run needs them funded + dust-registered again
    // before spawning servers that would otherwise hang waiting for dust
    // that will never accrue (see wallets/ensure-funded.mjs). No-ops
    // quickly if dust is already available (the common warm-stack case).
    await ensurePartiesReady(['admin', 'vendor', 'auditor']);

    console.log('\n== Spawning three separately-walleted api-server processes (admin/vendor/auditor) ==');
    const sharedAddressFile = (await import('path')).join(
        (await import('url')).fileURLToPath(new URL('.tmp', import.meta.url)),
        `deployed-address.three-party-${process.pid}-${Date.now()}.json`
    );
    (await import('fs')).mkdirSync((await import('path')).dirname(sharedAddressFile), { recursive: true });

    let adminServer, vendorServer, auditorServer;
    try {
        adminServer = await spawnFreshServer({
            port: ADMIN_PORT,
            walletSeed: adminSeed,
            dbName: `midnight-level-db-admin-test-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: true,
        });
        console.log(`  admin server up: ${adminServer.baseUrl}`);

        console.log('\n== 1. Admin deploys a fresh scratch contract (via ITS OWN wallet) ==');
        const deployR = await post(adminServer.baseUrl, '/api/deploy', {});
        check('admin deploy -> 200', deployR.status === 200, deployR.rawText);
        const contractAddress = deployR.body.address;
        check('deploy returned a real contract address', typeof contractAddress === 'string' && contractAddress.length > 0, deployR.rawText);

        // Vendor/auditor start AFTER the address file exists, so their own
        // _doInitialize() reconnect-check (api-server/deployed-address.js)
        // picks up the SAME contract instead of each deploying its own --
        // this is the crux of "three distinct wallets, one shared contract."
        vendorServer = await spawnFreshServer({
            port: VENDOR_PORT,
            walletSeed: vendorSeed,
            dbName: `midnight-level-db-vendor-test-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: false,
        });
        console.log(`  vendor server up: ${vendorServer.baseUrl}`);

        auditorServer = await spawnFreshServer({
            port: AUDITOR_PORT,
            walletSeed: auditorSeed,
            dbName: `midnight-level-db-auditor-test-${process.pid}`,
            addressFile: sharedAddressFile,
            redeploy: false,
        });
        console.log(`  auditor server up: ${auditorServer.baseUrl}`);

        console.log('\n== 2. All three reconnect to the SAME contract (distinct processes, shared target) ==');
        const h1 = await get(adminServer.baseUrl, '/health');
        const h2 = await get(vendorServer.baseUrl, '/health');
        const h3 = await get(auditorServer.baseUrl, '/health');
        check('admin/vendor/auditor servers all report the same contractAddress',
            h1.body.contractAddress === contractAddress &&
            h2.body.contractAddress === contractAddress &&
            h3.body.contractAddress === contractAddress,
            JSON.stringify({ admin: h1.body.contractAddress, vendor: h2.body.contractAddress, auditor: h3.body.contractAddress }));

        console.log('\n== 3. Admin bootstraps itself as ADMIN (admin\'s own wallet pays, admin\'s own key signs) ==');
        {
            const nonce = nextNonce();
            const s = sig.signBootstrap(adminIdentity, nonce);
            const r = await post(adminServer.baseUrl, '/api/admin/bootstrap', sigFields(s));
            check('admin bootstrap -> 200', r.status === 200, r.rawText);
        }

        console.log('\n== 4. Admin onboards AUDITOR\'s verified pubkey as AUDITOR ==');
        {
            const nonce = nextNonce();
            const s = sig.signOnboard(adminIdentity, nonce, auditorIdentity.pkX, auditorIdentity.pkY, 1 /* AUDITOR */);
            const r = await post(adminServer.baseUrl, '/api/roles', {
                ...sigFields(s),
                newUserPubKeyX: b(auditorIdentity.pkX), newUserPubKeyY: b(auditorIdentity.pkY), role: 'AUDITOR',
            });
            check('admin onboards auditor -> 200', r.status === 200, r.rawText);
        }

        console.log('\n== 5. Admin approves VENDOR\'s verified pubkey as a contractor ==');
        {
            const nonce = nextNonce();
            const s = sig.signAddContractor(adminIdentity, nonce, vendorIdentity.pkX, vendorIdentity.pkY);
            const r = await post(adminServer.baseUrl, '/api/contractors', {
                ...sigFields(s),
                vendorPubKeyX: b(vendorIdentity.pkX), vendorPubKeyY: b(vendorIdentity.pkY),
            });
            check('admin approves vendor -> 200', r.status === 200, r.rawText);
            check('server-computed vendorKeyId matches vendor\'s own keyId', r.body.vendorKeyId === vendorKeyId,
                `got ${r.body.vendorKeyId} want ${vendorKeyId}`);
        }

        const taskId = `three-party-task-${Date.now()}`;
        console.log(`\n== 6. VENDOR submits a task with ITS OWN key, through ITS OWN server/wallet (taskId=${taskId}) ==`);
        {
            const nonce = nextNonce();
            const timestamp = 1900000100n;
            const status = 1; // COMPLETED
            const measurements = 'flow=9.9L/min;vibration=ok';
            const reportHash = 'tp-report-hash-1';
            const segmentId = 'tp-seg-1';
            const s = sig.signSubmitTask(vendorIdentity, nonce, {
                taskId: pad32(taskId), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
            });
            const r = await post(vendorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId, segmentId, timestamp: timestamp.toString(), status: 'COMPLETED', reportHash, detailedMeasurements: measurements,
            });
            check('vendor-signed submit (via vendor\'s own server) -> 200', r.status === 200, r.rawText);
            check('circuit accepted and stored the task (result:true)', r.body?.result?.private?.result === true, JSON.stringify(r.body));
        }

        console.log('\n== 7. REGRESSION TARGET: submitTask records the VENDOR\'s verified pubkey, not a label ==');
        {
            // Task 29b: the chain no longer holds contractorId (or any
            // other task field) in plaintext -- only a commitment
            // (contract/src/pipeline2.compact's taskCommitments). "Records
            // the vendor's verified pubkey, not a label" is still true and
            // still checked, just at the layer where that fact now
            // genuinely lives: the 29a content store on whichever process
            // actually handled the submission (vendor's own server) --
            // written by server.js from the SAME verified `callerKey` the
            // chain's `verifySignedCaller` produced, never a caller-chosen
            // label, same as before this task.
            const vendorOwnRead = await get(vendorServer.baseUrl, `/api/debug/content-store/task:${taskId}/history`);
            const storedContractorId = vendorOwnRead.body?.history?.at(-1)?.value?.contractorId;
            check('content store (on the process that actually submitted it) records the VENDOR\'s own verified keyId, not a label',
                storedContractorId === vendorKeyId, `got ${storedContractorId} want ${vendorKeyId}`);

            // NOT a case of the degraded chain-only fallback, on reflection:
            // admin's own per-process content store has no row for this
            // taskId (vendor submitted it, not admin), but submitTask's
            // handler ALSO write-throughs the real PublicTaskRecord shape
            // into the SHARED Redis cache (api-server/shared-cache.js,
            // Task 9) -- a genuinely cross-process channel that predates
            // and is untouched by this task, and is still live here since
            // nothing has evicted it yet. So admin's GET below is expected
            // to see the real public fields, served from Redis, same as
            // before 29b -- the architecture's "no plaintext left on the
            // CHAIN" guarantee is about the chain specifically, not about
            // every caching layer in front of it. tests/shared-cache.mjs
            // section 8 is where the GENUINELY chain-only degraded path
            // (after that shared-cache entry is evicted) gets exercised.
            const adminCrossRead = await get(adminServer.baseUrl, `/api/tasks/${taskId}`);
            check('admin\'s cross-process GET -> 200 (task genuinely exists on-chain)', adminCrossRead.status === 200, adminCrossRead.rawText);
            check('admin\'s cross-process GET sees the real contractorId, served from the shared Redis cache (not the chain)',
                adminCrossRead.body?.contractorId === vendorKeyId, JSON.stringify(adminCrossRead.body));
        }

        const strangerTaskId = `tp-s-${Date.now()}`;
        console.log(`\n== 8. Same payload shape signed with a NON-onboarded key, relayed through vendor's server -> rejected ==`);
        {
            const nonce = nextNonce();
            const timestamp = 1900000200n;
            const status = 0;
            const measurements = 'stranger-attempt';
            const reportHash = 'tp-report-hash-stranger';
            const segmentId = 'tp-seg-stranger';
            const s = sig.signSubmitTask(strangerIdentity, nonce, {
                taskId: pad32(strangerTaskId), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
            });
            const r = await post(vendorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId: strangerTaskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
            });
            check('non-onboarded key -> 200 (not 500 -- clean rejection, not a crash)', r.status === 200, r.rawText);
            check('circuit cleanly returned false (never-approved contractor)', r.body?.result?.private?.result === false, JSON.stringify(r.body));
        }

        console.log('\n== 9. AUDITOR discloses the task\'s private details with ITS OWN key, through ITS OWN server/wallet ==');
        {
            const nonce = nextNonce();
            const s = sig.signDisclose(auditorIdentity, nonce, pad32(taskId));
            const r = await post(auditorServer.baseUrl, `/api/tasks/${taskId}/disclose`, sigFields(s));
            check('auditor-signed disclose (via auditor\'s own server) -> 200', r.status === 200, r.rawText);
            check('REGRESSION TARGET: disclosureLog entry cites the AUDITOR\'s verified keyId',
                r.body.verifiedSignerKeyId === auditorKeyId, `got ${r.body.verifiedSignerKeyId} want ${auditorKeyId}`);
            check('...and NOT the vendor\'s keyId (distinct identities, provably)',
                r.body.verifiedSignerKeyId !== vendorKeyId);
            // Task 29b: discloseTaskDetails returns the task's commitment,
            // not PrivateTaskDetails content -- confirm it recomputes
            // correctly from the content that actually exists, pulled from
            // the ONE process that has it (vendor, who submitted it), even
            // though the auditor's OWN process (which answered this
            // disclose call) never saw that content itself. This is the
            // real cross-process shape PRIVACY-ARCHITECTURE.md Section 8
            // describes: content access from whoever has it, verification
            // by recompute, independent of which process answers the
            // disclose call.
            const vendorOwnRead = await get(vendorServer.baseUrl, `/api/debug/content-store/task:${taskId}/history`);
            const stored = vendorOwnRead.body?.history?.at(-1);
            check('vendor\'s own content store still holds this task\'s real content', !!stored, JSON.stringify(vendorOwnRead.body));
            const measurementsHash = sig.contentHash(stored.value.measurements ?? '');
            const randBytes = Uint8Array.from(Buffer.from(stored.salt, 'hex'));
            const recomputed = pureCircuits.submitTaskCommitmentPure(
                pad32(stored.value.taskId), pad32(stored.value.segmentId), Uint8Array.from(Buffer.from(stored.value.contractorId, 'hex')),
                BigInt(stored.value.timestamp), STATUS_TO_ENUM[stored.value.status], pad32(stored.value.reportHash), measurementsHash, randBytes,
            );
            const onChainRaw = r.body?.result?.private?.result ?? r.body?.result?.public?.result;
            const onChainHex = onChainRaw ? Buffer.from(Object.values(onChainRaw)).toString('hex') : null;
            check('auditor-process disclosed commitment recomputed from the VENDOR-process store\'s value+salt matches what\'s on-chain',
                onChainHex === Buffer.from(recomputed).toString('hex'), `on-chain=${onChainHex} recomputed=${Buffer.from(recomputed).toString('hex')}`);
        }

        console.log('\n== 10. ROLE CROSSING: VENDOR attempts disclose (via vendor\'s own server/key) -> 403 ==');
        {
            const nonce = nextNonce();
            const s = sig.signDisclose(vendorIdentity, nonce, pad32(taskId));
            const r = await post(vendorServer.baseUrl, `/api/tasks/${taskId}/disclose`, sigFields(s));
            check('vendor (approved contractor, no AUDITOR role) disclose -> 403', r.status === 403, r.rawText);
            check('...and NOT a 500', r.status !== 500, r.rawText);
        }

        console.log('\n== 11. ROLE CROSSING: AUDITOR attempts submitTask (via auditor\'s own server/key) ==');
        {
            // NOTE: the task brief's wording ("auditor attempting submit ->
            // 403") doesn't match this contract's actual, intentional
            // design: submitTask's contractor-whitelist check
            // (approvedContractors.member(callerKey)) returns a clean
            // Boolean `false` rather than asserting -- the same "don't
            // crash/don't assert-fail on an unapproved caller" design this
            // repo's regression.mjs already locks in (its own scenario 10,
            // "never-approved contractor submit -> clean false"). Changing
            // submitTask to assert-fail instead would contradict that
            // existing, deliberately-tested behavior and is out of this
            // task's scope. See NOTES.md ("Task 1: three-party wallets",
            // "Deviation from the task brief's literal wording") for the
            // full rationale. What IS asserted here: the auditor is
            // genuinely rejected (false, not stored), it just surfaces as
            // 200/{result:false} rather than 403, exactly like any other
            // never-approved caller.
            const nonce = nextNonce();
            const auditorTaskId = `tp-a-${Date.now()}`;
            const timestamp = 1900000300n;
            const status = 0;
            const measurements = 'auditor-attempt';
            const reportHash = 'tp-report-hash-auditor';
            const segmentId = 'tp-seg-auditor';
            const s = sig.signSubmitTask(auditorIdentity, nonce, {
                taskId: pad32(auditorTaskId), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
            });
            const r = await post(auditorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId: auditorTaskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
            });
            check('auditor (AUDITOR role, not an approved contractor) submit -> 200 (not 500)', r.status === 200, r.rawText);
            check('circuit cleanly returned false -- auditor is genuinely rejected as a submitter',
                r.body?.result?.private?.result === false, JSON.stringify(r.body));
        }

        console.log('\n== 12. TASK 26: AUDITOR mistakenly added to approvedContractors still cannot submitTask ==');
        {
            // Simulates the exact gap Task 26 closes: an ADMIN mistake (or
            // malice) that whitelists an AUDITOR-role identity as a
            // contractor too. Before Task 26's structural guard, this would
            // have let the auditor pass the whitelist check in scenario 11
            // above and actually write a commitment. Use the admin's own
            // addContractor call with the AUDITOR's pubkey -- same route
            // scenario 2 above used for the vendor, just a different target.
            const addNonce = nextNonce();
            const addS = sig.signAddContractor(adminIdentity, addNonce, auditorIdentity.pkX, auditorIdentity.pkY);
            const addR = await post(adminServer.baseUrl, '/api/contractors', {
                ...sigFields(addS),
                vendorPubKeyX: b(auditorIdentity.pkX), vendorPubKeyY: b(auditorIdentity.pkY),
            });
            check('admin mistakenly whitelists the AUDITOR identity as a contractor -> 200', addR.status === 200, addR.rawText);

            const nonce = nextNonce();
            const mistakeTaskId = `tp-a-mistake-${Date.now()}`;
            const timestamp = 1900000400n;
            const status = 0;
            const measurements = 'auditor-mistake-attempt';
            const reportHash = 'tp-report-hash-auditor-mistake';
            const segmentId = 'tp-seg-auditor-mistake';
            const s = sig.signSubmitTask(auditorIdentity, nonce, {
                taskId: pad32(mistakeTaskId), segmentId: pad32(segmentId), timestamp, status, reportHash: pad32(reportHash), measurements,
            });
            const r = await post(auditorServer.baseUrl, '/api/tasks', {
                ...sigFields(s),
                taskId: mistakeTaskId, segmentId, timestamp: timestamp.toString(), status: 'PENDING', reportHash, detailedMeasurements: measurements,
            });
            check('auditor (AUDITOR role, now ALSO an approved contractor) submit -> 403, not 200', r.status === 403, r.rawText);
            check('rejection is the Task 26 write-lockout, not some other 403', /Auditors cannot write/i.test(r.rawText), r.rawText);

            const statusR = await get(adminServer.baseUrl, `/api/tasks/${mistakeTaskId}`);
            check('the rejected task never actually got a commitment stored (404, not found)', statusR.status === 404, JSON.stringify(statusR.body));
        }
    } finally {
        console.log('\n== Tearing down all three servers ==');
        if (auditorServer) await auditorServer.stop();
        if (vendorServer) await vendorServer.stop();
        if (adminServer) await adminServer.stop();
        try { (await import('fs')).unlinkSync(sharedAddressFile); } catch { /* already cleaned up by a server.stop() */ }
    }

    return { passCount, failCount, failures };
}
