// tests/regression.mjs
//
// Task 3: regression suite codifying the wins from the static review + the
// three prior overnight runs, so a future night can't silently re-break
// them. Runs against a LIVE, freshly-deployed contract on a live local
// Midnight stack (see tests/run-all.mjs for the orchestration) -- nothing
// here is mocked, every call is a real proof + real chain submission.
//
// Each section names the specific historical bug it's a regression test
// for, with a pointer to where that bug/fix is documented in NOTES.md.

import * as sig from '../api-server/signing.js';
import * as rt from '@midnight-ntwrk/compact-runtime';
// Task 29b: for recomputing commitments off-chain from the 29a content
// store's own (value, salt), the same pure wrappers signing.js itself uses
// internally (contract/src/pipeline2.compact's "PURE WRAPPERS FOR
// OFF-CHAIN COMMITMENT RECOMPUTATION" section) -- never a second,
// independently-derived hash implementation.
const { pureCircuits } = await import('../contract/src/pipeline2-out/contract/index.js');
const STATUS_TO_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };

export async function runRegressionSuite(BASE) {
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

    function b(x) {
        if (typeof x === 'bigint') return x.toString();
        return x;
    }

    function sigFields(sigObj) {
        return {
            pubKeyX: b(sigObj.pubKeyX), pubKeyY: b(sigObj.pubKeyY),
            sigRx: b(sigObj.sigRx), sigRy: b(sigObj.sigRy),
            sigS: b(sigObj.sigS), nonce: b(sigObj.nonce),
            // Task 29b: carries submitTask/setMemberAccess/setProjectInfo's
            // commitment salt through, unconditionally -- `undefined` for
            // every other signed circuit, which JSON.stringify simply
            // omits, so this is a no-op for call sites that don't need it.
            rand: sigObj.rand,
        };
    }

    function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

    // Retry on a bare 500, with a short pacing delay before every call.
    // While chasing a flaky "offset is out of bounds" 500 during this
    // suite's own development, the real cause turned out to be a too-long
    // test fixture string (see taskIdBytes below) -- not chain/wallet
    // flakiness. This retry is kept anyway as cheap insurance against
    // genuine transient infra hiccups on a LIVE chain/indexer/proof-server
    // (the runbook's own documented class of wallet/UTXO-sync races: "wait
    // and retry, don't hammer"), without masking a real assertion failure
    // -- 400/403/409/200 all return on the first attempt; only a 500
    // triggers a retry.
    async function post(path, body) {
        const MAX_ATTEMPTS = 3;
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            await sleep(1500); // let the previous call's wallet/indexer state settle
            const res = await fetch(`${BASE}${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body, (k, v) => (typeof v === 'bigint' ? v.toString() : v)),
            });
            const text = await res.text();
            let json;
            let parseError = null;
            try { json = JSON.parse(text); } catch (e) { parseError = e; json = {}; }
            if (res.status === 500 && attempt < MAX_ATTEMPTS) {
                console.log(`  ...retrying after a transient 500 on ${path} (attempt ${attempt}/${MAX_ATTEMPTS}): ${text}`);
                await sleep(4000 * attempt);
                continue;
            }
            return { status: res.status, body: json, rawText: text, parseError };
        }
    }

    async function get(path) {
        const res = await fetch(`${BASE}${path}`);
        const text = await res.text();
        let json;
        try { json = JSON.parse(text); } catch { json = {}; }
        return { status: res.status, body: json, rawText: text };
    }

    // Task 22: api-server/shared-cache.js's own getStats() (hits/misses/
    // sets/invalidations/writeThroughs/errors), exposed via GET
    // /api/debug/shared-cache-stats -- the counter sections 41-45 below use
    // to observe write-through and Project-read cache-folding directly at
    // the shared-cache layer, the same call-count-instrumentation
    // methodology Task 6/9/19 already established for proving a cache hit
    // is real rather than trusting that a response merely looks right.
    async function sharedCacheStats() {
        const r = await get('/api/debug/shared-cache-stats');
        return r.body?.sharedCache ?? {};
    }

    // Mirrors server.js's stringToBytes32 exactly, INCLUDING its lack of a
    // length check: server.js does `new Uint8Array(32).set(buf)` with no
    // truncation, which throws `RangeError: offset is out of bounds` for
    // any string over 32 UTF-8 bytes. A test helper that silently
    // truncated instead would sign a *different* (truncated) value than
    // what actually gets sent to the server -- exactly the kind of mismatch
    // that turned a 37-char test fixture string into a baffling
    // "offset is out of bounds" 500 the first time this suite was written.
    // Throwing loudly here instead surfaces a too-long fixture string at
    // suite-authoring time, not as a cryptic chain-side crash.
    function taskIdBytes(str) {
        const buf = Buffer.from(str, 'utf8');
        if (buf.length > 32) {
            throw new Error(`taskIdBytes: "${str}" is ${buf.length} UTF-8 bytes, over the 32-byte Bytes<32> limit`);
        }
        const result = new Uint8Array(32);
        result.set(buf);
        return result;
    }

    let nonceCounter = BigInt(Date.now());
    function nextNonce() { nonceCounter += 1n; return nonceCounter; }

    const admin = sig.deriveKeypairFromSeed(`regress-admin-${Date.now()}-${Math.random()}`);
    const alice = sig.deriveKeypairFromSeed(`regress-alice-${Date.now()}-${Math.random()}`);
    const auditor = sig.deriveKeypairFromSeed(`regress-auditor-${Date.now()}-${Math.random()}`);
    const attacker = sig.deriveKeypairFromSeed(`regress-attacker-${Date.now()}-${Math.random()}`);
    // Task 12: HR role, two-step pending onboarding.
    const hr = sig.deriveKeypairFromSeed(`regress-hr-${Date.now()}-${Math.random()}`);
    const newContractor = sig.deriveKeypairFromSeed(`regress-newcontractor-${Date.now()}-${Math.random()}`);
    const newAuditor = sig.deriveKeypairFromSeed(`regress-newauditor-${Date.now()}-${Math.random()}`);

    // -----------------------------------------------------------------
    // 0. Health check
    // -----------------------------------------------------------------
    console.log('== 0. Health check ==');
    {
        const health = await get('/health');
        check('server healthy', health.status === 200 && health.body.status === 'ok', JSON.stringify(health.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 1. REGRESSION: POST /api/deploy returns a real contract address
    //    (historical bug: handler returned `result.address`, which was
    //    usually undefined -- JSON.stringify drops an undefined value, so
    //    the response body would have had NO "address" key at all. Fixed
    //    to read `deployTxData.public.contractAddress` first. See NOTES.md,
    //    "Prior static-review findings" / server.js /api/deploy.)
    // -----------------------------------------------------------------
    console.log('== 1. Deploy returns a real contractAddress (not undefined) ==');
    let deployedAddress;
    {
        const r = await post('/api/deploy', {});
        check('deploy -> 200', r.status === 200, JSON.stringify(r.body));
        check('deploy response has "address" key', Object.prototype.hasOwnProperty.call(r.body, 'address'), r.rawText);
        check('deploy response address is a non-empty string', typeof r.body.address === 'string' && r.body.address.length > 0, JSON.stringify(r.body));
        check('deploy response address is not the literal "undefined"', r.body.address !== 'undefined', JSON.stringify(r.body));
        check('deploy response address looks like hex', /^[0-9a-f]+$/i.test(r.body.address || ''), JSON.stringify(r.body));
        deployedAddress = r.body.address;

        const health = await get('/health');
        check('health reports the SAME address deploy returned', health.body.contractAddress === deployedAddress,
            `deploy=${deployedAddress} health=${health.body.contractAddress}`);
    }
    console.log();

    // -----------------------------------------------------------------
    // 2. Unsigned request -> rejected before any chain/proof round trip
    // -----------------------------------------------------------------
    console.log('== 2. Unsigned request rejected ==');
    {
        const r = await post('/api/admin/bootstrap', {});
        check('unsigned bootstrap -> 400', r.status === 400, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 2b. Task 17 REGRESSION: forged identity-point signature (pubKeyX=0,
    //     pubKeyY=1 -- the Jubjub identity element) rejected, for ANY
    //     scalar/challenge, with ZERO private-key knowledge. Pre-fix,
    //     ecMul(identity, c) is the identity for any c, so the Schnorr
    //     verification equation collapses to be independent of the
    //     Fiat-Shamir challenge entirely: pick any scalar s, R = s*G,
    //     sigS = s, and it verifies for ANY payload. Placed here,
    //     BEFORE the real admin bootstraps (section 3), because the most
    //     severe real-world instance of this bug was bootstrapAdmin's
    //     pre-existing permissionless "first signer wins" race -- a
    //     forgery here would, pre-fix, consume the one-time bootstrap
    //     slot and grant ADMIN to an identity nobody controls a real key
    //     for. Confirmed (via a standalone PoC against a verbatim
    //     scratch reproduction of the pre-fix circuit, run through the
    //     real @midnight-ntwrk/compact-runtime, same methodology Task 14
    //     used) that this EXACT forged call returns `true`/succeeds
    //     against the pre-fix circuit for multiple different challenge
    //     values -- i.e. this test would NOT have caught the bug before
    //     this fix. See NOTES.md "Task 14" / "Task 17".
    // -----------------------------------------------------------------
    console.log('== 2b. Task 17: forged identity-point signature rejected (bootstrapAdmin) ==');
    {
        const s = sig.randScalar();
        const R = rt.ecMulGenerator(s);
        const nonce = nextNonce();
        const r = await post('/api/admin/bootstrap', {
            pubKeyX: '0', pubKeyY: '1',
            sigRx: b(rt.jubjubPointX(R)), sigRy: b(rt.jubjubPointY(R)),
            sigS: b(s), nonce: b(nonce),
        });
        check('forged identity-point bootstrap -> 403 (not 200/500)', r.status === 403, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 3. Auth matrix, step 1/4: first bootstrap succeeds (success)
    // -----------------------------------------------------------------
    console.log('== 3. Auth matrix: bootstrap admin (valid) -> success ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signBootstrap(admin, nonce);
        const r = await post('/api/admin/bootstrap', sigFields(sigObj));
        check('valid bootstrap -> 200 (success)', r.status === 200, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 4. Auth matrix, step 2/4: duplicate bootstrap -> 409
    // -----------------------------------------------------------------
    console.log('== 4. Auth matrix: duplicate bootstrap -> 409 ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signBootstrap(admin, nonce);
        const r = await post('/api/admin/bootstrap', sigFields(sigObj));
        check('duplicate bootstrap -> 409', r.status === 409, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 5. REGRESSION: hasRole() on a key the roleRegistry has NEVER seen
    //    must cleanly return false (403 here), not crash. roleRegistry is
    //    completely empty at this point except for `admin` -- `attacker`
    //    has no entry at all. Pre-fix, hasRole called `roleRegistry.
    //    lookup()` without a `.member()` guard first, which throws
    //    ("expected a cell, received null") on an absent key instead of
    //    returning a default. See contract/src/pipeline2.compact's comment
    //    on hasRole and NOTES.md ("Map.lookup crash").
    //    Also doubles as auth-matrix step 3/4 (non-admin -> 403).
    // -----------------------------------------------------------------
    console.log('== 5. Auth matrix + Map.lookup/hasRole regression: non-admin onboard -> 403 (not 500) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signOnboard(attacker, nonce, auditor.pkX, auditor.pkY, 1 /* AUDITOR */);
        const r = await post('/api/roles', {
            ...sigFields(sigObj),
            newUserPubKeyX: b(auditor.pkX), newUserPubKeyY: b(auditor.pkY), role: 'AUDITOR',
        });
        check('non-admin onboard (attacker, never in roleRegistry) -> 403', r.status === 403, JSON.stringify(r.body));
        check('...and NOT a 500 (would indicate the Map.lookup crash regressed)', r.status !== 500, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 6. Auth matrix, step 4/4: valid onboard -> success. Admin onboards
    //    the auditor.
    // -----------------------------------------------------------------
    console.log('== 6. Auth matrix: admin onboards auditor (valid) -> success ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signOnboard(admin, nonce, auditor.pkX, auditor.pkY, 1 /* AUDITOR */);
        const r = await post('/api/roles', {
            ...sigFields(sigObj),
            newUserPubKeyX: b(auditor.pkX), newUserPubKeyY: b(auditor.pkY), role: 'AUDITOR',
        });
        check('admin onboards auditor -> 200 (success)', r.status === 200, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 7. REGRESSION: BigInt circuit-response fields serialize through
    //    res.json() (historical bug: FinalizedTxData carries blockHeight/
    //    fees/etc as native `bigint`, and `JSON.stringify` throws "Do not
    //    know how to serialize a BigInt" on those -- the whole response
    //    would 500 with no body. Fixed via `app.set('json replacer', ...)`
    //    in server.js. See NOTES.md section 7.)
    //    addContractor's result carries exactly this kind of tx data, so
    //    use it as the carrier for this check.
    // -----------------------------------------------------------------
    console.log('== 7. Add contractor (admin-signed) + BigInt serialization regression ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signAddContractor(admin, nonce, alice.pkX, alice.pkY);
        const r = await post('/api/contractors', {
            ...sigFields(sigObj),
            vendorPubKeyX: b(alice.pkX), vendorPubKeyY: b(alice.pkY),
        });
        check('admin adds contractor -> 200', r.status === 200, JSON.stringify(r.body));
        check('response body parsed as real JSON (no BigInt serialization crash)', r.parseError === null, r.rawText);
        check('response has a result.public tx receipt', !!r.body?.result?.public, JSON.stringify(r.body));

        // The actual bigint-typed fields server-side (confirmed by walking
        // a real callCircuit() result object -- see NOTES.md) live nested
        // under partitionedTranscript[0].gas.* (readTime/computeTime/
        // bytesWritten/bytesDeleted are JS `bigint` before the 'json
        // replacer' runs), not at the top level of `result.public`.
        const gas = r.body?.result?.public?.partitionedTranscript?.[0]?.gas || {};
        const gasFields = ['readTime', 'computeTime', 'bytesWritten', 'bytesDeleted'];
        check('partitionedTranscript[0].gas is present', Object.keys(gas).length > 0, JSON.stringify(r.body?.result?.public?.partitionedTranscript));
        for (const f of gasFields) {
            check(`gas.${f} (bigint server-side) serialized as a numeric string, not dropped/crashed`,
                typeof gas[f] === 'string' && /^\d+$/.test(gas[f]), `gas.${f} = ${JSON.stringify(gas[f])}`);
        }
    }
    console.log();

    // -----------------------------------------------------------------
    // 8. REGRESSION: first-ever task submit on a brand-new contract --
    //    taskRecords map is completely empty, so the "does this task
    //    already exist" check is a lookup against an EMPTY map. Pre-fix,
    //    submitTask's existence check used `.lookup()` directly (same bug
    //    pattern as hasRole above), which throws on an absent/first key
    //    instead of the `.member()`-first pattern now in place. Also
    //    exercises: submitTask's full 12-arg encoding (6 signature args +
    //    taskId/segmentId/timestamp/status/reportHash/measurements, no
    //    shift) and status passed as a plain JS number (via statusToEnum),
    //    matching the compiled circuit's `status_0: number` signature --
    //    not Bytes<16> as an earlier broken version sent. See NOTES.md,
    //    "Prior static-review findings" / /api/tasks status encoding, and
    //    contract/src/pipeline2.compact's comment on submitTask.
    // -----------------------------------------------------------------
    console.log('== 8. First-ever task submit (empty-map regression + arg/status encoding) ==');
    const taskId = `regress-task-${Date.now()}`;
    {
        const nonce = nextNonce();
        const taskIdB = taskIdBytes(taskId);
        const segmentIdB = taskIdBytes('regress-seg-1');
        const reportHashB = taskIdBytes('regress-report-hash');
        const timestamp = 1800000000n;
        const status = 1; // COMPLETED
        const measurements = 'flow=10.0L/min;vibration=ok';

        const sigObj = sig.signSubmitTask(alice, nonce, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status, reportHash: reportHashB, measurements,
        });

        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId, segmentId: 'regress-seg-1', timestamp: timestamp.toString(),
            status: 'COMPLETED', reportHash: 'regress-report-hash', detailedMeasurements: measurements,
        });
        check('first-ever task submit -> 200 (not 500 -- empty-map lookup did not crash)', r.status === 200, JSON.stringify(r.body));
        check('circuit accepted status as a plain number and returned true', r.body?.result?.private?.result === true, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 8b. Task 6: read-model cache. Immediately after the submit above,
    //     GET /api/tasks/:taskId must answer from api-server/read-model.js's
    //     in-memory cache -- instantly, zero DUST, and WITHOUT placing a
    //     new getTaskStatus circuit call. Call-count instrumentation (GET
    //     /api/debug/circuit-calls, backed by midnightClient's per-circuit
    //     counters) is what actually proves the cache path ran, rather than
    //     the paid path just happening to return the same answer.
    // -----------------------------------------------------------------
    console.log('== 8b. Read-model cache hit: GET right after submitTask skips getTaskStatus ==');
    {
        const before = await get('/api/debug/circuit-calls');
        const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

        const r = await get(`/api/tasks/${taskId}`);
        check('cached GET -> 200', r.status === 200, JSON.stringify(r.body));
        check('cached GET taskId matches', r.body?.taskId === taskId, JSON.stringify(r.body));
        check('cached GET segmentId matches what submitTask stored', r.body?.segmentId === 'regress-seg-1', JSON.stringify(r.body));
        check('cached GET status matches what submitTask stored', r.body?.status === 'COMPLETED', JSON.stringify(r.body));
        check('cached GET timestamp matches what submitTask stored', r.body?.timestamp === '1800000000', JSON.stringify(r.body));
        const expectedContractorId = Buffer.from(sig.keyIdFor(alice.pkX, alice.pkY)).toString('hex');
        check('cached GET contractorId matches the submitting signer', r.body?.contractorId === expectedContractorId,
            `got ${r.body?.contractorId} want ${expectedContractorId}`);

        const after = await get('/api/debug/circuit-calls');
        const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
        check('getTaskStatus circuit call count did NOT increase (cache hit, not a new transaction)',
            getTaskStatusAfter === getTaskStatusBefore, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);
    }
    console.log();

    // -----------------------------------------------------------------
    // 8c. Task 6: cache miss on a taskId this server never wrote must still
    //     fall back to the existing paid getTaskStatus path -- same 404
    //     translation as before this task (live assertion: a real,
    //     DUST-costing circuit call, not a mock, since this is also the
    //     "existing GET behavior unchanged" regression case).
    // -----------------------------------------------------------------
    console.log('== 8c. Read-model cache miss on an unknown taskId -> falls back, still 404 ==');
    {
        const unknownTaskId = `regress-unk-${Date.now()}`; // must stay <=32 UTF-8 bytes (Bytes<32> limit)
        const before = await get('/api/debug/circuit-calls');
        const getTaskStatusBefore = before.body?.circuitCalls?.getTaskStatus ?? 0;

        const r = await get(`/api/tasks/${unknownTaskId}`);
        check('unknown taskId -> 404 (not 500)', r.status === 404, JSON.stringify(r.body));

        const after = await get('/api/debug/circuit-calls');
        const getTaskStatusAfter = after.body?.circuitCalls?.getTaskStatus ?? 0;
        check('cache miss DID fall back to a real getTaskStatus circuit call',
            getTaskStatusAfter === getTaskStatusBefore + 1, `before=${getTaskStatusBefore} after=${getTaskStatusAfter}`);
    }
    console.log();

    // -----------------------------------------------------------------
    // 9. REGRESSION: resubmitting the SAME taskId must cleanly return
    //    false (task already exists), not crash -- the `.member()` check
    //    this time hitting a NON-empty map with the key present.
    // -----------------------------------------------------------------
    console.log('== 9. Duplicate task submit -> clean `false`, not a crash ==');
    {
        const nonce = nextNonce();
        const taskIdB = taskIdBytes(taskId);
        const segmentIdB = taskIdBytes('regress-seg-1-dup');
        const reportHashB = taskIdBytes('regress-report-hash-dup');
        const timestamp = 1800000001n;
        const status = 0; // PENDING
        const measurements = 'dup-attempt';

        const sigObj = sig.signSubmitTask(alice, nonce, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status, reportHash: reportHashB, measurements,
        });
        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId, segmentId: 'regress-seg-1-dup', timestamp: timestamp.toString(),
            status: 'PENDING', reportHash: 'regress-report-hash-dup', detailedMeasurements: measurements,
        });
        check('duplicate taskId -> 200 (not 500)', r.status === 200, JSON.stringify(r.body));
        check('circuit cleanly returned false (task already exists)', r.body?.result?.private?.result === false, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 10. REGRESSION: submit from a never-approved contractor -- the
    //     approvedContractors.member() check on a key that map has also
    //     never seen -- clean false, not a crash.
    // -----------------------------------------------------------------
    console.log('== 10. Submit from a never-approved contractor -> clean `false`, not a crash ==');
    {
        const nonce = nextNonce();
        const otherTaskId = `regress-task2-${Date.now()}`;
        const taskIdB = taskIdBytes(otherTaskId);
        const segmentIdB = taskIdBytes('regress-seg-2');
        const reportHashB = taskIdBytes('regress-report-hash-2');
        const timestamp = 1800000002n;
        const status = 2; // FAILED
        const measurements = 'unapproved-attempt';

        const sigObj = sig.signSubmitTask(attacker, nonce, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status, reportHash: reportHashB, measurements,
        });
        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId: otherTaskId, segmentId: 'regress-seg-2', timestamp: timestamp.toString(),
            status: 'FAILED', reportHash: 'regress-report-hash-2', detailedMeasurements: measurements,
        });
        check('never-approved contractor submit -> 200 (not 500)', r.status === 200, JSON.stringify(r.body));
        // Task 29b non-negotiable (PRIVACY-ARCHITECTURE.md Section 1): the
        // commit call MUST go through the same access-gated circuit logic
        // as the business write -- an unauthorized caller's call is
        // rejected BEFORE any commit happens, not after. Confirm there is
        // truly no commitment on-chain for this taskId at all (not a
        // degraded/"unavailable" response -- getTaskStatus throws on a
        // genuinely-absent map key, which GET /api/tasks/:taskId
        // translates to a clean 404).
        const noCommitCheck = await get(`/api/tasks/${otherTaskId}`);
        check('unauthorized submitTask call never reached persistentCommit -- no on-chain commitment exists for this taskId',
            noCommitCheck.status === 404, JSON.stringify(noCommitCheck.body));
        check('circuit cleanly returned false (not approved)', r.body?.result?.private?.result === false, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 11. REGRESSION: hasRole on an absent key again, this time via
    //     discloseTaskDetails (alice is in approvedContractors but has
    //     NEVER been granted any Role at all in roleRegistry) -> 403, not
    //     a crash. Also auth-matrix-style "wrong role" check.
    // -----------------------------------------------------------------
    console.log('== 11. Non-auditor disclose (contractor w/ no role at all) -> 403 (not 500) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(alice, nonce, taskIdBytes(taskId));
        const r = await post(`/api/tasks/${taskId}/disclose`, sigFields(sigObj));
        check('non-auditor (no roleRegistry entry at all) disclose -> 403', r.status === 403, JSON.stringify(r.body));
        check('...and NOT a 500', r.status !== 500, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 12. Full happy path finale: auditor discloses -> success, and
    //     records the verified signer on-chain.
    // -----------------------------------------------------------------
    // Task 29b: discloseTaskDetails no longer returns PrivateTaskDetails
    // (there is no plaintext left on-chain to return a slice of -- see
    // contract/src/pipeline2.compact's discloseTaskDetails comment) --
    // it returns the task's own commitment (Bytes<32>), same value
    // getTaskStatus/taskCommitments.lookup would. What's actually checked
    // now: (1) the commitment discloseTaskDetails returns RECOMPUTES
    // correctly from the 29a content store's own (value, salt) via the
    // real pure wrapper -- the literal "recomputed from the store matches
    // what's on-chain" property this task's own brief asks for -- and (2)
    // that holds true regardless of which `field` granularity was
    // requested, since the granularity now only affects the on-chain audit
    // log (disclosureLog/disclosedFieldLog), never the returned value.
    async function recomputeStoredTaskCommitment(recordId) {
        const historyRes = await get(`/api/debug/content-store/${recordId}/history`);
        const versions = historyRes.body?.history ?? [];
        const latest = versions[versions.length - 1];
        if (!latest) throw new Error(`no content-store history for ${recordId}`);
        const v = latest.value;
        const measurementsHash = sig.contentHash(v.measurements ?? '');
        const randBytes = Uint8Array.from(Buffer.from(latest.salt, 'hex'));
        const commitment = pureCircuits.submitTaskCommitmentPure(
            taskIdBytes(v.taskId), taskIdBytes(v.segmentId), Uint8Array.from(Buffer.from(v.contractorId, 'hex')),
            BigInt(v.timestamp), STATUS_TO_ENUM[v.status], taskIdBytes(v.reportHash), measurementsHash, randBytes,
        );
        return Buffer.from(commitment).toString('hex');
    }
    function responseCommitmentHex(r) {
        const raw = r.body?.result?.private?.result ?? r.body?.result?.public?.result;
        return raw ? Buffer.from(Object.values(raw)).toString('hex') : null;
    }

    console.log('== 12. Auditor disclose (valid) -> success, records verified signer, commitment recomputes correctly ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId));
        const r = await post(`/api/tasks/${taskId}/disclose`, sigFields(sigObj));
        const expectedKeyId = Buffer.from(sig.keyIdFor(auditor.pkX, auditor.pkY)).toString('hex');
        check('auditor disclose -> 200 (success)', r.status === 200, JSON.stringify(r.body));
        check('response records the verified signer keyId', r.body?.verifiedSignerKeyId === expectedKeyId,
            `got ${r.body?.verifiedSignerKeyId} want ${expectedKeyId}`);
        const onChainCommitment = responseCommitmentHex(r);
        const recomputed = await recomputeStoredTaskCommitment(`task:${taskId}`);
        check('disclosed commitment recomputed from the 29a store\'s value+salt matches what\'s on-chain',
            onChainCommitment === recomputed, `on-chain=${onChainCommitment} recomputed=${recomputed}`);
    }
    console.log();

    // -----------------------------------------------------------------
    // 13/14/15. Disclosure granularity v0 (contract/src/pipeline2.compact,
    //     DisclosureField): discloseTaskDetails still takes a `field`
    //     selector, still records it to disclosedFieldLog, and `field` is
    //     still bound into the signed digest (section 15 below) -- but it
    //     no longer changes the RETURNED value (there's no PrivateTaskDetails
    //     slice left to trim), since 29b's rewrite means the circuit
    //     returns the task's commitment regardless of which field was
    //     asked for. Sections 13/14 now check that invariant directly:
    //     every granularity returns the SAME commitment.
    // -----------------------------------------------------------------
    console.log('== 13. Disclosure granularity v0: REPORT_HASH selector -> same commitment as ALL, field still recorded ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.REPORT_HASH);
        const r = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj), field: 'REPORT_HASH' });
        check('granular disclose REPORT_HASH -> 200', r.status === 200, JSON.stringify(r.body));
        check('response echoes field: REPORT_HASH', r.body?.field === 'REPORT_HASH', JSON.stringify(r.body));
        const recomputed = await recomputeStoredTaskCommitment(`task:${taskId}`);
        check('REPORT_HASH-granularity disclose still returns the full task commitment (no content left to grant partial access to)',
            responseCommitmentHex(r) === recomputed, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 14. Disclosure granularity v0: MEASUREMENTS selector -> same commitment as ALL, field still recorded ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.MEASUREMENTS);
        const r = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj), field: 'MEASUREMENTS' });
        check('granular disclose MEASUREMENTS -> 200', r.status === 200, JSON.stringify(r.body));
        check('response echoes field: MEASUREMENTS', r.body?.field === 'MEASUREMENTS', JSON.stringify(r.body));
        const recomputed = await recomputeStoredTaskCommitment(`task:${taskId}`);
        check('MEASUREMENTS-granularity disclose still returns the full task commitment (no content left to grant partial access to)',
            responseCommitmentHex(r) === recomputed, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 15. Disclosure granularity v0: field is bound into the signature -- cannot widen after signing ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.REPORT_HASH);
        // Same signature + nonce the auditor produced for "REPORT_HASH only",
        // but the request now claims ALL. The signed payload digest commits
        // to the field choice, so this must fail the signature check, not
        // quietly upgrade to a broader disclosure.
        const r = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj), field: 'ALL' });
        check('signature for REPORT_HASH replayed as ALL -> 403 (invalid signature)', r.status === 403, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 16-23. Task 11: universal active/inactive status for ANY keyId.
    //     `identityStatus` is a single Map<Bytes<32>, Boolean> gate checked
    //     by every identity-bearing circuit -- not a per-role bolt-on. See
    //     contract/src/pipeline2.compact (identityStatus, isActive,
    //     setIdentityStatus) and NOTES.md ("Task 11") for the full design,
    //     in particular why submitTask's deactivated-contractor path
    //     throws (-> 403 here) instead of returning the same clean `false`
    //     the never-approved case (section 10 above) does.
    // -----------------------------------------------------------------
    function keyIdHex(pkX, pkY) {
        return Buffer.from(sig.keyIdFor(pkX, pkY)).toString('hex');
    }

    console.log('== 16. Admin deactivates a previously-working contractor (alice) -> success ==');
    {
        const nonce = nextNonce();
        const aliceKeyId = sig.keyIdFor(alice.pkX, alice.pkY);
        const sigObj = sig.signSetIdentityStatus(admin, nonce, aliceKeyId, false);
        const r = await post('/api/identity-status', {
            ...sigFields(sigObj), targetKeyId: keyIdHex(alice.pkX, alice.pkY), active: false,
        });
        check('admin deactivates alice -> 200', r.status === 200, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 17. Deactivated contractor (alice) submitTask -> 403, clearly distinct from "never approved" clean-false ==');
    {
        const nonce = nextNonce();
        const deactivatedTaskId = `regress-deact-${Date.now()}`;
        const taskIdB = taskIdBytes(deactivatedTaskId);
        const segmentIdB = taskIdBytes('regress-seg-deact');
        const reportHashB = taskIdBytes('regress-report-hash-deact');
        const timestamp = 1800000003n;
        const status = 0; // PENDING
        const measurements = 'deactivated-attempt';

        const sigObj = sig.signSubmitTask(alice, nonce, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status, reportHash: reportHashB, measurements,
        });
        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId: deactivatedTaskId, segmentId: 'regress-seg-deact', timestamp: timestamp.toString(),
            status: 'PENDING', reportHash: 'regress-report-hash-deact', detailedMeasurements: measurements,
        });
        check('deactivated contractor submit -> 403 (not 200/false, not 500)', r.status === 403, JSON.stringify(r.body));
        check('error names the deactivation, not "not approved"', /deactivated/i.test(r.body?.error || ''), JSON.stringify(r.body));
    }
    console.log();

    console.log('== 17b. Deactivating alice did NOT affect the auditor -- map, not a global flag ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.ALL);
        const r = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj), field: 'ALL' });
        check('auditor (untouched identity) disclose still succeeds after alice was deactivated', r.status === 200, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 18. Non-admin cannot call setIdentityStatus -> 403 (not 500) ==');
    {
        const nonce = nextNonce();
        const auditorKeyId = sig.keyIdFor(auditor.pkX, auditor.pkY);
        const sigObj = sig.signSetIdentityStatus(attacker, nonce, auditorKeyId, false);
        const r = await post('/api/identity-status', {
            ...sigFields(sigObj), targetKeyId: keyIdHex(auditor.pkX, auditor.pkY), active: false,
        });
        check('non-admin setIdentityStatus -> 403', r.status === 403, JSON.stringify(r.body));
        check('...and NOT a 500', r.status !== 500, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 19. Admin reactivates alice -> success ==');
    {
        const nonce = nextNonce();
        const aliceKeyId = sig.keyIdFor(alice.pkX, alice.pkY);
        const sigObj = sig.signSetIdentityStatus(admin, nonce, aliceKeyId, true);
        const r = await post('/api/identity-status', {
            ...sigFields(sigObj), targetKeyId: keyIdHex(alice.pkX, alice.pkY), active: true,
        });
        check('admin reactivates alice -> 200', r.status === 200, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 20. Reactivated contractor (alice) submitTask -> succeeds again ==');
    {
        const nonce = nextNonce();
        const reactivatedTaskId = `regress-react-${Date.now()}`;
        const taskIdB = taskIdBytes(reactivatedTaskId);
        const segmentIdB = taskIdBytes('regress-seg-react');
        const reportHashB = taskIdBytes('regress-report-hash-react');
        const timestamp = 1800000004n;
        const status = 0; // PENDING
        const measurements = 'reactivated-attempt';

        const sigObj = sig.signSubmitTask(alice, nonce, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status, reportHash: reportHashB, measurements,
        });
        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId: reactivatedTaskId, segmentId: 'regress-seg-react', timestamp: timestamp.toString(),
            status: 'PENDING', reportHash: 'regress-report-hash-react', detailedMeasurements: measurements,
        });
        check('reactivated contractor submit -> 200', r.status === 200, JSON.stringify(r.body));
        check('circuit accepted and returned true', r.body?.result?.private?.result === true, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 21. Admin deactivates the auditor -> success ==');
    {
        const nonce = nextNonce();
        const auditorKeyId = sig.keyIdFor(auditor.pkX, auditor.pkY);
        const sigObj = sig.signSetIdentityStatus(admin, nonce, auditorKeyId, false);
        const r = await post('/api/identity-status', {
            ...sigFields(sigObj), targetKeyId: keyIdHex(auditor.pkX, auditor.pkY), active: false,
        });
        check('admin deactivates auditor -> 200', r.status === 200, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 22. Deactivated auditor discloseTaskDetails -> 403, same gate "unrecognized role" already used ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.ALL);
        const r = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj), field: 'ALL' });
        check('deactivated auditor disclose -> 403 (not 500)', r.status === 403, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 22b. Deactivating the auditor did NOT affect alice -- map, not a global flag ==');
    {
        const nonce = nextNonce();
        const crossCheckTaskId = `regress-cross-${Date.now()}`;
        const taskIdB = taskIdBytes(crossCheckTaskId);
        const segmentIdB = taskIdBytes('regress-seg-cross');
        const reportHashB = taskIdBytes('regress-report-hash-cross');
        const timestamp = 1800000005n;
        const status = 0; // PENDING
        const measurements = 'cross-check';

        const sigObj = sig.signSubmitTask(alice, nonce, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status, reportHash: reportHashB, measurements,
        });
        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId: crossCheckTaskId, segmentId: 'regress-seg-cross', timestamp: timestamp.toString(),
            status: 'PENDING', reportHash: 'regress-report-hash-cross', detailedMeasurements: measurements,
        });
        check('alice (untouched identity) submit still succeeds after auditor was deactivated', r.status === 200 && r.body?.result?.private?.result === true, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 23. Admin reactivates the auditor -> disclose succeeds again ==');
    {
        const nonce1 = nextNonce();
        const auditorKeyId = sig.keyIdFor(auditor.pkX, auditor.pkY);
        const reactSig = sig.signSetIdentityStatus(admin, nonce1, auditorKeyId, true);
        const reactR = await post('/api/identity-status', {
            ...sigFields(reactSig), targetKeyId: keyIdHex(auditor.pkX, auditor.pkY), active: true,
        });
        check('admin reactivates auditor -> 200', reactR.status === 200, JSON.stringify(reactR.body));

        const nonce2 = nextNonce();
        const sigObj = sig.signDisclose(auditor, nonce2, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.ALL);
        const r = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj), field: 'ALL' });
        check('reactivated auditor disclose -> 200 (success)', r.status === 200, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 24-32. Task 12: HR role, two-step pending onboarding. HR can
    //     propose but never grant (writes ONLY pendingOnboarding); ADMIN
    //     is the only role that can turn a proposal into a real grant. See
    //     contract/src/pipeline2.compact (pendingOnboarding, proposeOnboard,
    //     approvePendingOnboard) and NOTES.md ("Task 12") for the full
    //     design.
    // -----------------------------------------------------------------
    console.log('== 24. Non-HR cannot proposeOnboard (attacker, never in roleRegistry) -> 403 (not 500) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signProposeOnboard(attacker, nonce, newContractor.pkX, newContractor.pkY, sig.ROLE.CONTRACTOR);
        const r = await post('/api/onboarding/propose', {
            ...sigFields(sigObj),
            newUserPubKeyX: b(newContractor.pkX), newUserPubKeyY: b(newContractor.pkY), requestedRole: 'CONTRACTOR',
        });
        check('non-HR proposeOnboard -> 403', r.status === 403, JSON.stringify(r.body));
        check('...and NOT a 500', r.status !== 500, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 25. Admin onboards an HR identity (valid) -> success ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signOnboard(admin, nonce, hr.pkX, hr.pkY, sig.ROLE.HR);
        const r = await post('/api/roles', {
            ...sigFields(sigObj),
            newUserPubKeyX: b(hr.pkX), newUserPubKeyY: b(hr.pkY), role: 'HR',
        });
        check('admin onboards HR -> 200 (success)', r.status === 200, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 26. HR proposes a new contractor -> success, writes ONLY pendingOnboarding ==');
    let newContractorKeyId;
    {
        const nonce = nextNonce();
        const sigObj = sig.signProposeOnboard(hr, nonce, newContractor.pkX, newContractor.pkY, sig.ROLE.CONTRACTOR);
        const r = await post('/api/onboarding/propose', {
            ...sigFields(sigObj),
            newUserPubKeyX: b(newContractor.pkX), newUserPubKeyY: b(newContractor.pkY), requestedRole: 'CONTRACTOR',
        });
        check('HR proposes new contractor -> 200 (success)', r.status === 200, JSON.stringify(r.body));
        newContractorKeyId = r.body?.targetKeyId;
        const expectedKeyId = keyIdHex(newContractor.pkX, newContractor.pkY);
        check('response targetKeyId matches the proposed pubkey\'s derived keyId', newContractorKeyId === expectedKeyId,
            `got ${newContractorKeyId} want ${expectedKeyId}`);
    }
    console.log();

    console.log('== 26b. HR proposes a new auditor -> success ==');
    let newAuditorKeyId;
    {
        const nonce = nextNonce();
        const sigObj = sig.signProposeOnboard(hr, nonce, newAuditor.pkX, newAuditor.pkY, sig.ROLE.AUDITOR);
        const r = await post('/api/onboarding/propose', {
            ...sigFields(sigObj),
            newUserPubKeyX: b(newAuditor.pkX), newUserPubKeyY: b(newAuditor.pkY), requestedRole: 'AUDITOR',
        });
        check('HR proposes new auditor -> 200 (success)', r.status === 200, JSON.stringify(r.body));
        newAuditorKeyId = r.body?.targetKeyId;
    }
    console.log();

    console.log('== 27. A not-yet-approved pending contractor cannot act yet -> clean `false`, not a crash ==');
    {
        const nonce = nextNonce();
        const pendingTaskId = `regress-pending-${Date.now()}`;
        const taskIdB = taskIdBytes(pendingTaskId);
        const segmentIdB = taskIdBytes('regress-seg-pending');
        const reportHashB = taskIdBytes('regress-report-hash-pending');
        const timestamp = 1800000006n;
        const status = 0; // PENDING
        const measurements = 'pending-identity-attempt';

        const sigObj = sig.signSubmitTask(newContractor, nonce, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status, reportHash: reportHashB, measurements,
        });
        const r = await post('/api/tasks', {
            ...sigFields(sigObj),
            taskId: pendingTaskId, segmentId: 'regress-seg-pending', timestamp: timestamp.toString(),
            status: 'PENDING', reportHash: 'regress-report-hash-pending', detailedMeasurements: measurements,
        });
        check('pending (not-yet-approved) contractor submit -> 200 (not 500)', r.status === 200, JSON.stringify(r.body));
        check('circuit cleanly returned false (not yet approved -- approvedContractors has no entry)', r.body?.result?.private?.result === false, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 27b. A not-yet-approved pending auditor cannot disclose yet -> 403 (not 500) ==');
    {
        const nonce = nextNonce();
        const sigObj = sig.signDisclose(newAuditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.ALL);
        const r = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj), field: 'ALL' });
        check('pending (not-yet-approved) auditor disclose -> 403', r.status === 403, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 28. HR cannot approve its own proposal -> 403, not Admin-equivalent ==');
    {
        const nonce = nextNonce();
        const targetKeyIdBytes = sig.keyIdFor(newContractor.pkX, newContractor.pkY);
        const sigObj = sig.signApprovePendingOnboard(hr, nonce, targetKeyIdBytes);
        const r = await post('/api/onboarding/approve', { ...sigFields(sigObj), targetKeyId: newContractorKeyId });
        check('HR cannot approvePendingOnboard -> 403', r.status === 403, JSON.stringify(r.body));
        check('...and NOT a 500', r.status !== 500, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 29. HR cannot read any task content -- same rejection a stranger would get, from every task-facing circuit ==');
    {
        // 29a. submitTask: HR was never put in approvedContractors, so this
        // is the SAME clean-`false` shape section 10's never-approved
        // stranger gets -- not a 403, and definitely not a new HR-specific
        // code path (there isn't one; contract/src/pipeline2.compact's
        // submitTask has no HR-awareness anywhere).
        const nonce1 = nextNonce();
        const hrTaskId = `regress-hrna-${Date.now()}`;
        const taskIdB = taskIdBytes(hrTaskId);
        const segmentIdB = taskIdBytes('regress-seg-hr');
        const reportHashB = taskIdBytes('regress-report-hash-hr');
        const timestamp = 1800000007n;
        const sigObj1 = sig.signSubmitTask(hr, nonce1, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status: 0, reportHash: reportHashB, measurements: 'hr-attempt',
        });
        const r1 = await post('/api/tasks', {
            ...sigFields(sigObj1),
            taskId: hrTaskId, segmentId: 'regress-seg-hr', timestamp: timestamp.toString(),
            status: 'PENDING', reportHash: 'regress-report-hash-hr', detailedMeasurements: 'hr-attempt',
        });
        check('HR submitTask -> 200, clean `false` (same shape as any never-approved stranger)', r1.status === 200 && r1.body?.result?.private?.result === false, JSON.stringify(r1.body));

        // 29b. discloseTaskDetails: HR's role is HR, not AUDITOR -- same
        // hasRole()-driven 403 section 11's no-role stranger gets.
        const nonce2 = nextNonce();
        const sigObj2 = sig.signDisclose(hr, nonce2, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.ALL);
        const r2 = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj2), field: 'ALL' });
        check('HR discloseTaskDetails -> 403 (same gate a stranger hits)', r2.status === 403, JSON.stringify(r2.body));

        // 29c. getTaskStatus (GET /api/tasks/:taskId) takes NO signature at
        // all -- it's fully public, unauthenticated, for every caller
        // including HR. There is no identity check here to reject against
        // in the first place (contract/src/pipeline2.compact's
        // getTaskStatus takes only a taskId), so "the same rejection a
        // stranger would get" is vacuously true: nobody is rejected. This
        // check only confirms this task did not accidentally ADD a gate.
        const r3 = await get(`/api/tasks/${taskId}`);
        check('getTaskStatus remains fully public (no new gate added for/against HR)', r3.status === 200, JSON.stringify(r3.body));
    }
    console.log();

    console.log('== 30. Admin approves the pending contractor -> success, then it can actually submitTask ==');
    {
        const nonce1 = nextNonce();
        const sigObj1 = sig.signApprovePendingOnboard(admin, nonce1, sig.keyIdFor(newContractor.pkX, newContractor.pkY));
        const r1 = await post('/api/onboarding/approve', { ...sigFields(sigObj1), targetKeyId: newContractorKeyId });
        check('admin approves pending contractor -> 200', r1.status === 200, JSON.stringify(r1.body));

        const nonce2 = nextNonce();
        const approvedTaskId = `regress-approved-${Date.now()}`;
        const taskIdB = taskIdBytes(approvedTaskId);
        const segmentIdB = taskIdBytes('regress-seg-approved');
        const reportHashB = taskIdBytes('regress-report-hash-approved');
        const timestamp = 1800000008n;
        const measurements = 'approved-contractor-first-submit';
        const sigObj2 = sig.signSubmitTask(newContractor, nonce2, {
            taskId: taskIdB, segmentId: segmentIdB, timestamp, status: 0, reportHash: reportHashB, measurements,
        });
        const r2 = await post('/api/tasks', {
            ...sigFields(sigObj2),
            taskId: approvedTaskId, segmentId: 'regress-seg-approved', timestamp: timestamp.toString(),
            status: 'PENDING', reportHash: 'regress-report-hash-approved', detailedMeasurements: measurements,
        });
        check('newly-approved contractor submitTask -> 200, result true', r2.status === 200 && r2.body?.result?.private?.result === true, JSON.stringify(r2.body));
    }
    console.log();

    console.log('== 31. Admin approves the pending auditor -> success, then it can actually disclose ==');
    {
        const nonce1 = nextNonce();
        const sigObj1 = sig.signApprovePendingOnboard(admin, nonce1, sig.keyIdFor(newAuditor.pkX, newAuditor.pkY));
        const r1 = await post('/api/onboarding/approve', { ...sigFields(sigObj1), targetKeyId: newAuditorKeyId });
        check('admin approves pending auditor -> 200', r1.status === 200, JSON.stringify(r1.body));

        const nonce2 = nextNonce();
        const sigObj2 = sig.signDisclose(newAuditor, nonce2, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.ALL);
        const r2 = await post(`/api/tasks/${taskId}/disclose`, { ...sigFields(sigObj2), field: 'ALL' });
        check('newly-approved auditor discloseTaskDetails -> 200 (success)', r2.status === 200, JSON.stringify(r2.body));
    }
    console.log();

    console.log('== 32. Approving an already-resolved (or never-proposed) keyId -> 404, not a crash ==');
    {
        const nonce = nextNonce();
        // newContractorKeyId was already approved in section 30 -- its
        // pendingOnboarding entry was cleared, so approving it again must
        // cleanly 404, not silently re-grant or crash.
        const sigObj = sig.signApprovePendingOnboard(admin, nonce, sig.keyIdFor(newContractor.pkX, newContractor.pkY));
        const r = await post('/api/onboarding/approve', { ...sigFields(sigObj), targetKeyId: newContractorKeyId });
        check('re-approving an already-resolved keyId -> 404 (not 500)', r.status === 404, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 33. Task 17 REGRESSION: same forged identity-point signature
    //     rejected on a SECOND, differently-shaped circuit (onboardUser,
    //     non-trivial payloadDigest vs bootstrapAdmin's fixed-0 digest) --
    //     confirms the fix is reached via verifySignedCaller for every
    //     signed circuit, not special-cased to bootstrapAdmin alone, and
    //     that a non-trivial challenge binding doesn't change the
    //     outcome (the whole point of the original bug was that the
    //     verification equation became independent of the challenge).
    // -----------------------------------------------------------------
    console.log('== 33. Task 17: forged identity-point signature rejected on a second circuit (onboardUser) ==');
    {
        const s = sig.randScalar();
        const R = rt.ecMulGenerator(s);
        const nonce = nextNonce();
        const victim = sig.deriveKeypairFromSeed(`regress-task17-victim-${Date.now()}-${Math.random()}`);
        const r = await post('/api/roles', {
            pubKeyX: '0', pubKeyY: '1',
            sigRx: b(rt.jubjubPointX(R)), sigRy: b(rt.jubjubPointY(R)),
            sigS: b(s), nonce: b(nonce),
            newUserPubKeyX: b(victim.pkX), newUserPubKeyY: b(victim.pkY), role: 'ADMIN',
        });
        check('forged identity-point onboardUser -> 403 (not 200/500)', r.status === 403, JSON.stringify(r.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 34-40. Task 21: project membership/access-level schema. `members`
    //     is the first exported ledger field in this contract -- sections
    //     36/39 are the literal "free read" proof: a GET that moves the
    //     visible answer (via the chain's own exported state) WITHOUT
    //     incrementing any circuit's call count, the same call-count-
    //     instrumentation methodology Task 6/7/19 already established for
    //     proving a cache hit is real, not just a response that looks
    //     right. See contract/src/pipeline2.compact (members/membershipLog/
    //     setMemberAccess/setProjectInfo) and NOTES.md ("Task 21").
    // -----------------------------------------------------------------
    console.log('== 34. Non-admin cannot call setMemberAccess -> 403 (not 500) ==');
    {
        const nonce = nextNonce();
        const aliceKeyId = sig.keyIdFor(alice.pkX, alice.pkY);
        const sigObj = sig.signSetMemberAccess(attacker, nonce, aliceKeyId, sig.ACCESS_LEVEL.CONTRIBUTOR);
        const r = await post('/api/project/members', {
            ...sigFields(sigObj), targetKeyId: keyIdHex(alice.pkX, alice.pkY), level: 'CONTRIBUTOR',
        });
        check('non-admin setMemberAccess -> 403', r.status === 403, JSON.stringify(r.body));
        check('...and NOT a 500', r.status !== 500, JSON.stringify(r.body));
    }
    console.log();

    console.log('== 35. Admin grants alice CONTRIBUTOR project access -> success ==');
    {
        const nonce = nextNonce();
        const aliceKeyId = sig.keyIdFor(alice.pkX, alice.pkY);
        const sigObj = sig.signSetMemberAccess(admin, nonce, aliceKeyId, sig.ACCESS_LEVEL.CONTRIBUTOR);
        const r = await post('/api/project/members', {
            ...sigFields(sigObj), targetKeyId: keyIdHex(alice.pkX, alice.pkY), level: 'CONTRIBUTOR',
        });
        check('admin grants alice CONTRIBUTOR -> 200', r.status === 200, JSON.stringify(r.body));
        check('response echoes level: CONTRIBUTOR', r.body?.level === 'CONTRIBUTOR', JSON.stringify(r.body));
    }
    console.log();

    console.log('== 36. GET /api/project/members/:identityHash reflects the grant via the FREE read -- zero new circuit calls ==');
    {
        const before = await get('/api/debug/circuit-calls');
        const r = await get(`/api/project/members/${keyIdHex(alice.pkX, alice.pkY)}`);
        const after = await get('/api/debug/circuit-calls');
        check('free member-access read -> 200', r.status === 200, JSON.stringify(r.body));
        check('free read shows CONTRIBUTOR (reflects section 35\'s grant)', r.body?.level === 'CONTRIBUTOR', JSON.stringify(r.body));
        check('free read did NOT increase any circuit\'s call count (no transaction, no proof)',
            JSON.stringify(before.body.circuitCalls) === JSON.stringify(after.body.circuitCalls),
            `before=${JSON.stringify(before.body)} after=${JSON.stringify(after.body)}`);
    }
    console.log();

    console.log('== 37. GET /api/project/members/:identityHash for a never-granted identity -> NONE, not a 404/crash ==');
    {
        const r = await get(`/api/project/members/${keyIdHex(attacker.pkX, attacker.pkY)}`);
        check('never-granted identity free read -> 200 (not 404/500)', r.status === 200, JSON.stringify(r.body));
        check('never-granted identity reads back as NONE', r.body?.level === 'NONE', JSON.stringify(r.body));
    }
    console.log();

    console.log('== 38. Admin revokes alice\'s project access (level NONE) -> the live map shows NONE again, distinct from "never granted" only in the log below ==');
    {
        const nonce = nextNonce();
        const aliceKeyId = sig.keyIdFor(alice.pkX, alice.pkY);
        const sigObj = sig.signSetMemberAccess(admin, nonce, aliceKeyId, sig.ACCESS_LEVEL.NONE);
        const r = await post('/api/project/members', {
            ...sigFields(sigObj), targetKeyId: keyIdHex(alice.pkX, alice.pkY), level: 'NONE',
        });
        check('admin revokes alice -> 200', r.status === 200, JSON.stringify(r.body));

        const readBack = await get(`/api/project/members/${keyIdHex(alice.pkX, alice.pkY)}`);
        check('free read reflects the revoke (NONE)', readBack.body?.level === 'NONE', JSON.stringify(readBack.body));
    }
    console.log();

    console.log('== 39. GET /api/project exposes membersCount/membershipLogCount via the free read (Counter/Map .read()/.size(), not a client-side scan) ==');
    {
        const r = await get('/api/project');
        check('GET /api/project -> 200', r.status === 200, JSON.stringify(r.body));
        // Sections 35/38 are the only two setMemberAccess calls so far in
        // this fresh deploy -- the append-only log must have exactly 2
        // entries (alice: CONTRIBUTOR, then alice: NONE), and the live
        // map exactly 1 entry (alice -- the only identity ever inserted,
        // last-write-wins, same entry overwritten twice, not two entries).
        check('membershipLogCount == 2 (one append per setMemberAccess call)', r.body?.membershipLogCount === '2', JSON.stringify(r.body));
        check('membersCount == 1 (one entry, overwritten, not two)', r.body?.membersCount === '1', JSON.stringify(r.body));
    }
    console.log();

    console.log('== 40. Admin sets project info; non-admin cannot ==');
    {
        const nonce1 = nextNonce();
        const sigObj1 = sig.signSetProjectInfo(attacker, nonce1, 'Attacker Project', 'nope', 'nope');
        const r1 = await post('/api/project/info', {
            ...sigFields(sigObj1), name: 'Attacker Project', description: 'nope', scope: 'nope',
        });
        check('non-admin setProjectInfo -> 403', r1.status === 403, JSON.stringify(r1.body));

        const nonce2 = nextNonce();
        const sigObj2 = sig.signSetProjectInfo(admin, nonce2, 'Valley Crossing Pipeline', 'Regression-suite demo project', 'Segments A-F');
        const r2 = await post('/api/project/info', {
            ...sigFields(sigObj2), name: 'Valley Crossing Pipeline', description: 'Regression-suite demo project', scope: 'Segments A-F',
        });
        check('admin setProjectInfo -> 200', r2.status === 200, JSON.stringify(r2.body));

        const readBack = await get('/api/project');
        check('free read reflects the new name', readBack.body?.name === 'Valley Crossing Pipeline', JSON.stringify(readBack.body));
        check('free read reflects the new description', readBack.body?.description === 'Regression-suite demo project', JSON.stringify(readBack.body));
        check('free read reflects the new scope', readBack.body?.scope === 'Segments A-F', JSON.stringify(readBack.body));
    }
    console.log();

    // -----------------------------------------------------------------
    // 41-45. Task 22: write-through cache updates (point 1) and Project
    //     reads folded into the shared cache layer (point 2). Point 3
    //     (background refresh for the segment-tasks derived view) is
    //     covered in tests/derived-cache.mjs's own live suite instead --
    //     this single-process suite can't cleanly tell "already warmed by
    //     a background refresh" apart from "this same process just loaded
    //     it a moment ago," which is exactly why Task 19 split derived-view
    //     mechanics out into their own suite in the first place.
    // -----------------------------------------------------------------
    console.log('== 41. Task 22 point 1: submitTask write-through still fires (fallback path); the GET right after is now answered by the Task 29a content store directly, never touching shared-cache at all ==');
    {
        const wtTaskId = `regress-task22-wt-${Date.now()}`;
        const before = await sharedCacheStats();

        const nonce = nextNonce();
        const sigObj = sig.signSubmitTask(alice, nonce, {
            taskId: taskIdBytes(wtTaskId), segmentId: taskIdBytes('regress-seg-wt'), timestamp: 1950000300n, status: 0,
            reportHash: taskIdBytes('wt-report-1'), measurements: 'flow=9.5L/min;vibration=ok',
        });
        const r = await post('/api/tasks', {
            ...sigFields(sigObj), taskId: wtTaskId, segmentId: 'regress-seg-wt', timestamp: '1950000300', status: 'PENDING',
            reportHash: 'wt-report-1', detailedMeasurements: 'flow=9.5L/min;vibration=ok',
        });
        check('submitTask -> 200, accepted', r.status === 200 && r.body?.result?.private?.result === true, JSON.stringify(r.body));

        const afterSubmit = await sharedCacheStats();
        check('submitTask\'s write-through registered exactly one new writeThroughs (the task\'s own key)',
            afterSubmit.writeThroughs === before.writeThroughs + 1, JSON.stringify({ before, afterSubmit }));

        const readR = await get(`/api/tasks/${wtTaskId}`);
        check('GET right after -> 200', readR.status === 200, readR.rawText);
        check('GET returns the record submitTask just wrote',
            readR.body?.status === 'PENDING' && readR.body?.segmentId === 'regress-seg-wt', JSON.stringify(readR.body));

        const afterRead = await sharedCacheStats();
        // Task 29a: this GET is now answered directly from the content
        // store (populated by submitTask's own write above, same handler,
        // right alongside the shared-cache write-through this section's
        // own write-side check already confirmed still fires) -- so
        // shared-cache's hit/miss counters both stay flat. The
        // write-through itself is NOT dead code: it's the fallback this
        // same GET route would use for a taskId the content store doesn't
        // have a row for yet (e.g. one submitted before this task
        // shipped), per this task's additive-only scope.
        check('Task 29a: that GET was answered from the content store, not the shared cache (hits/misses both flat)',
            afterRead.hits === afterSubmit.hits && afterRead.misses === afterSubmit.misses,
            JSON.stringify({ afterSubmit, afterRead }));
    }
    console.log();

    console.log('== 42. Task 22 point 1: setMemberAccess write-through -- GET /api/project/members/:id right after is a SHARED hit; project:stats is invalidated (not write-through\'d, since the new membersCount is not fully known) ==');
    {
        const attackerKeyId = keyIdHex(attacker.pkX, attacker.pkY);
        // Warm project:stats first, so this test can observe it specifically
        // getting EVICTED by the grant below, not merely "never cached yet".
        await get('/api/project');
        const beforeGrant = await sharedCacheStats();

        const nonce = nextNonce();
        const sigObj = sig.signSetMemberAccess(admin, nonce, sig.keyIdFor(attacker.pkX, attacker.pkY), sig.ACCESS_LEVEL.VIEWER);
        const r = await post('/api/project/members', { ...sigFields(sigObj), targetKeyId: attackerKeyId, level: 'VIEWER' });
        check('admin grants attacker VIEWER -> 200', r.status === 200, JSON.stringify(r.body));

        const afterGrant = await sharedCacheStats();
        check('setMemberAccess\'s write-through registered exactly one new writeThroughs (project:member:<attacker>)',
            afterGrant.writeThroughs === beforeGrant.writeThroughs + 1, JSON.stringify({ beforeGrant, afterGrant }));
        check('setMemberAccess ALSO invalidated project:stats (membersCount/membershipLogCount changed, no complete value to write through)',
            afterGrant.invalidations === beforeGrant.invalidations + 1, JSON.stringify({ beforeGrant, afterGrant }));

        const readR = await get(`/api/project/members/${attackerKeyId}`);
        check('GET member-access right after -> 200, VIEWER', readR.status === 200 && readR.body?.level === 'VIEWER', JSON.stringify(readR.body));
        const afterRead = await sharedCacheStats();
        // Task 29a: this GET is now answered directly from the new
        // append-only content store (populated by this very setMemberAccess
        // call, same handler, right alongside the shared-cache
        // write-through asserted above) BEFORE shared-cache's cacheAside
        // is ever consulted -- so hits/misses both stay flat, not "+1 hit".
        // The shared-cache write-through itself still runs unconditionally
        // (it's the fallback path for a recordId the new store doesn't
        // have yet, per this task's additive-only scope), it's just not
        // what THIS read actually used.
        check('Task 29a: GET was answered from the content store, never touching shared-cache (hits/misses both flat)',
            afterRead.hits === afterGrant.hits && afterRead.misses === afterGrant.misses, JSON.stringify({ afterGrant, afterRead }));
    }
    console.log();

    console.log('== 43. Task 22 point 1: setProjectInfo write-through -- GET /api/project right after reads project:meta from the Task 29a content store, project:stats still a SHARED hit (not migrated -- it\'s a derived counter, not Section 5 content) ==');
    {
        // Warm both halves first (project:stats was just invalidated by
        // section 42 above).
        await get('/api/project');
        const before = await sharedCacheStats();

        const nonce = nextNonce();
        const sigObj = sig.signSetProjectInfo(admin, nonce, 'Valley Crossing Pipeline II', 'Updated by Task 22 regression', 'Segments A-G');
        const r = await post('/api/project/info', {
            ...sigFields(sigObj), name: 'Valley Crossing Pipeline II', description: 'Updated by Task 22 regression', scope: 'Segments A-G',
        });
        check('admin setProjectInfo -> 200', r.status === 200, JSON.stringify(r.body));

        const afterWrite = await sharedCacheStats();
        check('setProjectInfo\'s write-through registered exactly one new writeThroughs (project:meta)',
            afterWrite.writeThroughs === before.writeThroughs + 1, JSON.stringify({ before, afterWrite }));
        check('project:stats was NOT touched by setProjectInfo (no new invalidation -- this circuit never changes members/membershipLog)',
            afterWrite.invalidations === before.invalidations, JSON.stringify({ before, afterWrite }));

        const readR = await get('/api/project');
        check('free read reflects the new name/description/scope',
            readR.body?.name === 'Valley Crossing Pipeline II' && readR.body?.description === 'Updated by Task 22 regression' &&
            readR.body?.scope === 'Segments A-G', JSON.stringify(readR.body));

        const afterRead = await sharedCacheStats();
        // Task 29a: project:meta's half is now answered directly from the
        // content store (populated by this very setProjectInfo call,
        // same as project:member:<id> above) -- only project:stats still
        // goes through shared-cache's cacheAside, so this is ONE shared
        // hit now, not two.
        check('Task 29a: ONE shared hit (project:stats only -- project:meta now comes from the content store), zero misses',
            afterRead.hits === afterWrite.hits + 1 && afterRead.misses === afterWrite.misses, JSON.stringify({ afterWrite, afterRead }));
    }
    console.log();

    console.log('== 44. Task 29a: a REPEAT GET /api/project/members/:identityHash with no write in between is answered from the content store every time -- shared-cache is never touched at all once a content-store row exists ==');
    {
        const aliceKeyId = keyIdHex(alice.pkX, alice.pkY);
        const first = await get(`/api/project/members/${aliceKeyId}`); // warm it (no-op for shared-cache, see below)
        check('first read -> 200', first.status === 200, JSON.stringify(first.body));

        const before = await sharedCacheStats();
        const second = await get(`/api/project/members/${aliceKeyId}`);
        check('second read -> 200, same level as the first', second.status === 200 && second.body?.level === first.body?.level, JSON.stringify(second.body));
        const after = await sharedCacheStats();
        check('Task 29a: the repeat call was answered from the content store, not the shared cache (hits/misses both flat)',
            after.hits === before.hits && after.misses === before.misses, JSON.stringify({ before, after }));
    }
    console.log();

    console.log('== 45. A REPEAT GET /api/project with no write in between is ONE shared-cache hit (project:stats; project:meta now comes from the Task 29a content store), zero fresh indexer round trips ==');
    {
        await get('/api/project'); // warm the remaining (project:stats) half
        const before = await sharedCacheStats();
        const r = await get('/api/project');
        check('repeat GET /api/project -> 200', r.status === 200, JSON.stringify(r.body));
        const after = await sharedCacheStats();
        check('project:stats was served from the shared cache on this repeat call; project:meta came from the content store, not shared-cache',
            after.hits === before.hits + 1 && after.misses === before.misses, JSON.stringify({ before, after }));
    }
    console.log();

    // -----------------------------------------------------------------
    // 46. Task 29a: the new append-only content store itself -- prove,
    //     against a LIVE server process (not just the isolated module
    //     unit suite in tests/content-store.mjs), that:
    //       - submitTask's real content (including the PRIVATE
    //         reportHash/measurements fields -- the actual motivating
    //         content this task moves off-chain, per
    //         PRIVACY-ARCHITECTURE.md Section 3/10) is captured, not just
    //         the public shape GET /api/tasks/:taskId returns.
    //       - repeated writes to the SAME recordId (section 35's grant,
    //         section 38's revoke -- both targeting alice's own
    //         members:<id> recordId) produced TWO distinct version rows,
    //         neither overwriting the other, each with its own unique
    //         salt -- the literal regression requirement BACKLOG.md's
    //         Task 29a heading names explicitly.
    //       - the same is true for project:info (sections 40 and 43 each
    //         called setProjectInfo once).
    // -----------------------------------------------------------------
    console.log('== 46. Task 29a: append-only content store -- live proof of multi-version history + per-version salt uniqueness ==');
    {
        const taskHistory = (await get(`/api/debug/content-store/${encodeURIComponent(`task:${taskId}`)}/history`)).body?.history ?? [];
        check('submitted task has exactly 1 content-store version', taskHistory.length === 1, JSON.stringify(taskHistory));
        check('that version carries the PRIVATE reportHash (not just the public shape)',
            taskHistory[0]?.value?.reportHash === 'regress-report-hash', JSON.stringify(taskHistory[0]));
        check('that version carries the PRIVATE measurements (not just the public shape)',
            taskHistory[0]?.value?.measurements === 'flow=10.0L/min;vibration=ok', JSON.stringify(taskHistory[0]));
        // Task 29c: this write now goes through the durable commit queue
        // (api-server/commit-flush.js) and this handler doesn't append to
        // the content store until AFTER enqueueAndAwaitSettlement() has
        // already confirmed real on-chain settlement -- so by the time
        // this GET runs, the row is correctly SETTLED, with a REAL
        // settlementTxRef, not left at its insert-time PENDING_SETTLEMENT
        // default forever (29a's own placeholder, which this task is what
        // flips it for the first time -- see 29a's own comment on
        // markSettled).
        check('that version is SETTLED with a real on-chain tx reference (Section 6 point 2 -- 29c flips this, no longer the 29a placeholder)',
            taskHistory[0]?.settlementState === 'SETTLED' && typeof taskHistory[0]?.settlementTxRef === 'string' &&
            taskHistory[0].settlementTxRef.length > 0, JSON.stringify(taskHistory[0]));

        const aliceKeyId = keyIdHex(alice.pkX, alice.pkY);
        const memberHistory = (await get(`/api/debug/content-store/${encodeURIComponent(`members:${aliceKeyId}`)}/history`)).body?.history ?? [];
        check('alice\'s members recordId has exactly 2 versions (grant in section 35, revoke in section 38)',
            memberHistory.length === 2, JSON.stringify(memberHistory.map((v) => v.version)));
        check('version 1 (the grant) is CONTRIBUTOR and was never mutated by the later revoke',
            memberHistory[0]?.version === 1 && memberHistory[0]?.value?.level === 'CONTRIBUTOR', JSON.stringify(memberHistory[0]));
        check('version 2 (the revoke) is NONE',
            memberHistory[1]?.version === 2 && memberHistory[1]?.value?.level === 'NONE', JSON.stringify(memberHistory[1]));
        check('append-only: the two versions have DIFFERENT salts (never reused across versions)',
            memberHistory[0]?.salt && memberHistory[1]?.salt && memberHistory[0].salt !== memberHistory[1].salt,
            JSON.stringify({ v1salt: memberHistory[0]?.salt, v2salt: memberHistory[1]?.salt }));

        const projectHistory = (await get(`/api/debug/content-store/${encodeURIComponent('project:info')}/history`)).body?.history ?? [];
        check('project:info has exactly 2 versions (section 40, then section 43)',
            projectHistory.length === 2, JSON.stringify(projectHistory.map((v) => v.version)));
        check('version 1 is the section-40 name, untouched by the later section-43 write',
            projectHistory[0]?.value?.name === 'Valley Crossing Pipeline', JSON.stringify(projectHistory[0]));
        check('version 2 is the section-43 name',
            projectHistory[1]?.value?.name === 'Valley Crossing Pipeline II', JSON.stringify(projectHistory[1]));
        check('append-only: project:info\'s two versions have DIFFERENT salts',
            projectHistory[0]?.salt && projectHistory[1]?.salt && projectHistory[0].salt !== projectHistory[1].salt,
            JSON.stringify({ v1salt: projectHistory[0]?.salt, v2salt: projectHistory[1]?.salt }));
    }
    console.log();

    console.log('== 47. Task 29d: reconciliation job detects a deliberately tampered record against the LIVE chain, and leaves untampered records alone ==');
    {
        const clean = await post('/api/debug/reconciliation/run-now', {});
        check('a clean pass (nothing tampered yet) checks every settled record so far (task + member + project:info) with zero mismatches',
            clean.body?.checked >= 3 && clean.body?.mismatches?.length === 0, JSON.stringify(clean.body));

        // Tamper project:info's CURRENT (latest, settled) version in place --
        // something no normal write path in this codebase can do; this is
        // server.js's own debug-only escape hatch for exactly this proof
        // (see its own comment).
        await post(`/api/debug/content-store/${encodeURIComponent('project:info')}/tamper`, {
            value: { name: 'TAMPERED NAME', description: 'TAMPERED', scope: 'TAMPERED' },
        });

        const dirty = await post('/api/debug/reconciliation/run-now', {});
        check('after tampering, exactly one mismatch is reported', dirty.body?.mismatches?.length === 1, JSON.stringify(dirty.body));
        check('the mismatch names project:info specifically', dirty.body?.mismatches?.[0]?.recordId === 'project:info', JSON.stringify(dirty.body?.mismatches));
        check('the mismatch carries a real-looking on-chain commitment (64 hex chars -- the chain itself was never touched, only the store was)',
            /^[0-9a-f]{64}$/.test(dirty.body?.mismatches?.[0]?.onChainCommitment ?? ''), JSON.stringify(dirty.body?.mismatches?.[0]));
        check('the mismatch\'s recomputed commitment differs from its on-chain commitment (that is the whole mismatch)',
            dirty.body?.mismatches?.[0]?.recomputedCommitment !== dirty.body?.mismatches?.[0]?.onChainCommitment,
            JSON.stringify(dirty.body?.mismatches?.[0]));

        const stillDirty = await get(`/api/debug/content-store/${encodeURIComponent('project:info')}/history`);
        const latest = stillDirty.body?.history?.[stillDirty.body.history.length - 1];
        check('reconciliation never silently repaired the tampered row (detection only, per Section 7)',
            latest?.value?.name === 'TAMPERED NAME', JSON.stringify(latest));

        const debugView = await get('/api/debug/reconciliation');
        check('GET /api/debug/reconciliation exposes the mismatch via lastResult (observable, not just a console.error a human would have to have been watching for)',
            debugView.body?.lastResult?.mismatches?.length === 1, JSON.stringify(debugView.body?.lastResult));
        check('GET /api/debug/reconciliation also keeps bounded pass history, including the earlier clean pass',
            Array.isArray(debugView.body?.history) && debugView.body.history.length >= 2, JSON.stringify(debugView.body?.history?.length));
    }
    console.log();

    // -----------------------------------------------------------------
    // 47b. Task 29f: full-history reconciliation -- extends section 47
    //     directly. Section 47 above tampered project:info's CURRENT
    //     (v2) version and proved 29d's pass catches that. This section
    //     tampers project:info's HISTORICAL (v1, from section 40) version
    //     instead -- the exact case 29d's own getCurrent()-only pass is
    //     structurally blind to, since it never reads v1 at all. Proves,
    //     mechanically (not just by comment) that the 29d-shaped baseline
    //     assertion from section 47 ("exactly one mismatch") would have
    //     missed this second, independent tamper.
    // -----------------------------------------------------------------
    console.log('== 47b. Task 29f: reconciliation ALSO detects a tampered HISTORICAL (non-current) version, named by its exact version number -- a case 29d\'s baseline could not see ==');
    {
        // Baseline recap: after section 47, exactly ONE mismatch exists
        // (project:info v2, the CURRENT version). This IS the 29d-shaped
        // "current-only" view -- confirm it one more time, fresh, before
        // introducing the historical tamper below, so the "before" state
        // is unambiguous.
        const beforeHistoricalTamper = await post('/api/debug/reconciliation/run-now', {});
        check('before the historical tamper: still exactly the ONE pre-existing (current-version) mismatch from section 47',
            beforeHistoricalTamper.body?.mismatches?.length === 1 &&
            beforeHistoricalTamper.body?.mismatches?.[0]?.recordId === 'project:info' &&
            beforeHistoricalTamper.body?.mismatches?.[0]?.version === 2 &&
            beforeHistoricalTamper.body?.mismatches?.[0]?.isCurrent === true,
            JSON.stringify(beforeHistoricalTamper.body));

        // Tamper project:info's version 1 specifically (the section-40
        // write, NOT the current/latest one) -- the new `version` field on
        // the debug tamper endpoint, which tamperLatestForTests itself
        // cannot target at all (it only ever touches the newest row).
        await post(`/api/debug/content-store/${encodeURIComponent('project:info')}/tamper`, {
            version: 1,
            value: { name: 'TAMPERED HISTORICAL NAME', description: 'TAMPERED HISTORICAL', scope: 'TAMPERED HISTORICAL' },
        });

        const afterHistoricalTamper = await post('/api/debug/reconciliation/run-now', {});
        check('after tampering v1, TWO mismatches now exist for project:info -- the pre-existing current-version one, plus the new historical one',
            afterHistoricalTamper.body?.mismatches?.length === 2, JSON.stringify(afterHistoricalTamper.body));

        const historicalMismatch = afterHistoricalTamper.body?.mismatches?.find((m) => m.isCurrent === false);
        const currentMismatch = afterHistoricalTamper.body?.mismatches?.find((m) => m.isCurrent === true);
        check('the historical mismatch names project:info specifically', historicalMismatch?.recordId === 'project:info', JSON.stringify(historicalMismatch));
        check('the historical mismatch names the EXACT version that diverges (version 1, not version 2) -- this task\'s whole point',
            historicalMismatch?.version === 1, JSON.stringify(historicalMismatch));
        check('the pre-existing CURRENT mismatch (version 2, from section 47) is still reported, unchanged',
            currentMismatch?.version === 2, JSON.stringify(currentMismatch));
        check('the historical mismatch carries a real-looking on-chain commitment pulled from v1\'s OWN settlement tx (64 hex chars)',
            /^[0-9a-f]{64}$/.test(historicalMismatch?.onChainCommitment ?? ''), JSON.stringify(historicalMismatch));
        check('the historical mismatch\'s recomputed commitment differs from its own on-chain commitment',
            historicalMismatch?.recomputedCommitment !== historicalMismatch?.onChainCommitment, JSON.stringify(historicalMismatch));

        check('the pass also reports at least one historical check performed (checkedHistorical > 0) -- the new code path actually ran, not just the old one',
            afterHistoricalTamper.body?.checkedHistorical > 0, JSON.stringify(afterHistoricalTamper.body));

        // Mechanical proof that the 29d BASELINE shape -- "does the
        // CURRENT version's recomputed commitment match the live ledger
        // slot" -- would have reported EXACTLY the section-47 mismatch
        // and nothing more, i.e. it structurally cannot see the v1
        // tamper this section just introduced. This is the same
        // current-only computation 29d's own pass body performed before
        // this task, re-derived here from the live, tampered server's own
        // history endpoint rather than asserted as a comment.
        const projectHistoryNow = (await get(`/api/debug/content-store/${encodeURIComponent('project:info')}/history`)).body?.history ?? [];
        check('project:info still has exactly 2 versions (tampering mutates in place, it never adds/removes rows)',
            projectHistoryNow.length === 2, JSON.stringify(projectHistoryNow.map((v) => v.version)));
        const v1NowTampered = projectHistoryNow.find((v) => v.version === 1);
        check('v1\'s row itself is visibly tampered (detection only -- this surface never hides or "fixes" content)',
            v1NowTampered?.value?.name === 'TAMPERED HISTORICAL NAME', JSON.stringify(v1NowTampered));
        check('a 29d-shaped "current version only" view of this same mismatch set would report exactly ONE mismatch (v2) -- the v1 tamper this section introduced is invisible to that narrower view, confirming it is genuinely new coverage, not a duplicate of section 47\'s finding',
            afterHistoricalTamper.body.mismatches.filter((m) => m.isCurrent).length === 1 &&
            afterHistoricalTamper.body.mismatches.filter((m) => !m.isCurrent).length === 1,
            JSON.stringify(afterHistoricalTamper.body.mismatches));
    }
    console.log();

    // -----------------------------------------------------------------
    // 48. Task 29e: auditor access surface (PRIVACY-ARCHITECTURE.md
    //     Section 8) -- content pull + independent on-chain verification,
    //     over HTTP against a LIVE server/chain, reusing the existing
    //     Role.AUDITOR gate (discloseTaskDetails's own on-chain assert),
    //     never a second off-chain permission check. Runs AFTER section
    //     47 deliberately: project:info is still TAMPERED at this point,
    //     so 48e below proves the auditor's OWN pull+recompute path
    //     catches the exact same integrity failure reconciliation did --
    //     not by trusting reconciliation's report, but by independently
    //     recomputing persistentCommit(value, salt) itself, per Section
    //     8's whole point.
    // -----------------------------------------------------------------
    console.log('== 48. Task 29e: auditor access surface -- content pull + independent on-chain verification ==');
    {
        // 48a. Non-auditor (alice -- a whitelisted contractor with no
        // roleRegistry entry at all) cannot pull task content via the new
        // surface -- same gate, same failure mode as section 11's direct
        // discloseTaskDetails check.
        {
            const nonce = nextNonce();
            const sigObj = sig.signDisclose(alice, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.ALL);
            const r = await post(`/api/audit/tasks/${taskId}`, sigFields(sigObj));
            check('non-auditor (alice) cannot pull task content via the audit surface -> 403', r.status === 403, JSON.stringify(r.body));
        }

        // 48b. Auditor pulls the main task's content: full history, raw
        // value including the PRIVATE reportHash/measurements, the
        // matching salt, and this server's own recomputed commitment
        // matching the real on-chain commitment (the task was never
        // tampered with).
        {
            const nonce = nextNonce();
            const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.ALL);
            const r = await post(`/api/audit/tasks/${taskId}`, sigFields(sigObj));
            check('auditor pulls task content via the audit surface -> 200', r.status === 200, JSON.stringify(r.body));
            check('response carries the PRIVATE reportHash (grant #1: real content, not just a commitment)',
                r.body?.current?.value?.reportHash === 'regress-report-hash', JSON.stringify(r.body?.current));
            check('response carries the PRIVATE measurements too',
                r.body?.current?.value?.measurements === 'flow=10.0L/min;vibration=ok', JSON.stringify(r.body?.current));
            check('response carries the matching per-version salt (needed to independently recompute the commitment)',
                typeof r.body?.current?.salt === 'string' && r.body.current.salt.length === 64, JSON.stringify(r.body?.current));
            check('this server\'s own recomputed commitment MATCHES the real on-chain commitment (grant #2, mechanical half)',
                r.body?.verified === true, JSON.stringify(r.body));
            check('onChainCommitment and recomputedCommitment are both present, equal, and look like a real 32-byte hash',
                r.body?.onChainCommitment === r.body?.recomputedCommitment && /^[0-9a-f]{64}$/.test(r.body?.onChainCommitment ?? ''),
                JSON.stringify(r.body));
            check('verifiedSignerKeyId matches the auditor\'s own derived keyId (audit trail, same as discloseTaskDetails\'s disclosureLog)',
                r.body?.verifiedSignerKeyId === keyIdHex(auditor.pkX, auditor.pkY), JSON.stringify(r.body));
        }
        console.log();

        // 48c. Member-access record: no native on-chain AUDITOR gate for
        // this record kind exists yet (see the route's own comment in
        // server.js), so proofTaskId anchors the proof-of-AUDITOR call to
        // this suite's main task instead. Full 2-version history (grant
        // in section 35, revoke in section 38) comes back, and the
        // CURRENT (revoked, NONE) version's commitment matches on-chain.
        {
            const aliceKeyId = keyIdHex(alice.pkX, alice.pkY);

            const missingProof = await post(`/api/audit/project/members/${aliceKeyId}`, {});
            check('missing proofTaskId -> 400 (not 500/403 -- a client error, not an auth failure)', missingProof.status === 400, JSON.stringify(missingProof.body));

            const nonceBad = nextNonce();
            const sigObjBad = sig.signDisclose(attacker, nonceBad, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.REPORT_HASH);
            const rBad = await post(`/api/audit/project/members/${aliceKeyId}`, { ...sigFields(sigObjBad), proofTaskId: taskId });
            check('non-auditor (attacker, unrecognized identity) cannot pull member content via the audit surface -> 403', rBad.status === 403, JSON.stringify(rBad.body));

            const nonce = nextNonce();
            const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.REPORT_HASH);
            const r = await post(`/api/audit/project/members/${aliceKeyId}`, { ...sigFields(sigObj), proofTaskId: taskId });
            check('auditor pulls alice\'s member-access content via the audit surface -> 200', r.status === 200, JSON.stringify(r.body));
            check('full 2-version history comes back (grant, then revoke -- same as section 46\'s direct content-store check)',
                r.body?.history?.length === 2, JSON.stringify(r.body?.history?.map((v) => v.version)));
            check('version 1 is the grant (CONTRIBUTOR), version 2 is the revoke (NONE)',
                r.body?.history?.[0]?.value?.level === 'CONTRIBUTOR' && r.body?.history?.[1]?.value?.level === 'NONE',
                JSON.stringify(r.body?.history));
            check('the CURRENT (revoked) version\'s recomputed commitment matches the real on-chain commitment',
                r.body?.verified === true, JSON.stringify(r.body));
        }
        console.log();

        // 48d. Project-info record, same proofTaskId workaround. project:
        // info is still TAMPERED from section 47 -- the auditor's OWN
        // pull+recompute path must independently report the mismatch
        // (verified: false), not just echo reconciliation's own finding.
        {
            const nonce = nextNonce();
            const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.REPORT_HASH);
            const r = await post('/api/audit/project/info', { ...sigFields(sigObj), proofTaskId: taskId });
            check('auditor pulls project:info content via the audit surface -> 200', r.status === 200, JSON.stringify(r.body));
            check('the (still-tampered) value is served as-is -- this surface never hides or "fixes" content, same as reconciliation (detect, don\'t repair)',
                r.body?.current?.value?.name === 'TAMPERED NAME', JSON.stringify(r.body?.current));
            check('the auditor\'s OWN independent recompute catches the SAME mismatch reconciliation found (verified: false)',
                r.body?.verified === false, JSON.stringify(r.body));
            check('onChainCommitment and recomputedCommitment are both present but DIFFERENT (that is the whole mismatch)',
                typeof r.body?.onChainCommitment === 'string' && typeof r.body?.recomputedCommitment === 'string' &&
                r.body.onChainCommitment !== r.body.recomputedCommitment, JSON.stringify(r.body));
            check('the response also surfaces reconciliation\'s own corroborating finding for this exact recordId (independent evidence, not just a fresh recompute)',
                r.body?.reconciliation?.mismatchesForThisRecord?.length >= 1, JSON.stringify(r.body?.reconciliation));
        }
        console.log();

        // 48e. Records enumeration -- a proven auditor can discover every
        // recordId this project has ever recorded (content-store.js's
        // listRecordIds(), added for Task 29d), not just ones they
        // already knew the exact id for.
        {
            const nonce = nextNonce();
            const sigObj = sig.signDisclose(auditor, nonce, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.REPORT_HASH);
            const r = await post('/api/audit/records', { ...sigFields(sigObj), proofTaskId: taskId });
            check('auditor lists all recordIds via the audit surface -> 200', r.status === 200, JSON.stringify(r.body));
            check('the list includes this suite\'s main task, alice\'s member record, and project:info',
                Array.isArray(r.body?.recordIds) &&
                r.body.recordIds.includes(`task:${taskId}`) &&
                r.body.recordIds.includes(`members:${keyIdHex(alice.pkX, alice.pkY)}`) &&
                r.body.recordIds.includes('project:info'),
                JSON.stringify(r.body?.recordIds));

            const nonceBad = nextNonce();
            const sigObjBad = sig.signDisclose(alice, nonceBad, taskIdBytes(taskId), sig.DISCLOSURE_FIELD.REPORT_HASH);
            const rBad = await post('/api/audit/records', { ...sigFields(sigObjBad), proofTaskId: taskId });
            check('non-auditor (alice) cannot list recordIds via the audit surface -> 403', rBad.status === 403, JSON.stringify(rBad.body));
        }
    }
    console.log();

    return { passCount, failCount, failures };
}
