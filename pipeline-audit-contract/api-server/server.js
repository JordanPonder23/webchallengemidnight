// api-server/server.js
import express from 'express';
import { config } from 'dotenv';
import { midnightClient } from './midnight-client.js';
import * as readModel from './read-model.js';
import * as sharedCache from './shared-cache.js';
import * as derivedCache from './derived-cache.js';
import * as reverseIndex from './reverse-index.js';
import * as pendingOnboarding from './pending-onboarding.js';
import * as contentStore from './content-store.js';
import * as commitFlush from './commit-flush.js';
import * as reconciliation from './reconciliation.js';
import * as fastVerify from './fast-verify.js';

config();

const app = express();
app.use(express.json());
// FinalizedTxData (circuit call results) contain BigInt fields (blockHeight,
// fees, ...) that JSON.stringify can't serialize natively.
app.set('json replacer', (key, value) => (typeof value === 'bigint' ? value.toString() : value));

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// Logging middleware
app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
    next();
});

// Debug-endpoint lockdown (pre-deployment security task, fork summary §6.2):
// every /api/debug/* route -- including the tamper primitive -- is dev-only
// and gated behind DEBUG_MODE=1 (default OFF). Registered here, before any
// route is defined below, so it runs first regardless of where a given
// /api/debug/* handler is registered later in this file. Off means a bare
// 404, not 403 -- a prober can't even tell the surface exists. Never
// delete the routes or the tamper primitive themselves: the tamper-
// detection demo and the regression suite (tests/debug-lockdown.mjs,
// tests/regression.mjs) both depend on them when DEBUG_MODE=1. See
// NOTES.md for the exact env var and deployed-posture guidance.
app.use('/api/debug', (req, res, next) => {
    if (process.env.DEBUG_MODE !== '1') {
        return res.status(404).end();
    }
    next();
});

// Helpers
function stringToBytes32(str) {
    const buf = Buffer.from(str, 'utf8');
    // Uint8Array.prototype.set() throws an uncaught-looking "RangeError:
    // offset is out of bounds" if buf is longer than 32 bytes, with no
    // indication of which field or request caused it (see NOTES.md,
    // "Task 4: stringToBytes32's missing length check"). Reject cleanly
    // with a 400 instead.
    if (buf.length > 32) {
        throw new HttpError(400, `"${str}" is ${buf.length} UTF-8 bytes, over the 32-byte limit`);
    }
    const result = new Uint8Array(32);
    result.set(buf);
    return result;
}

// Bytes<32> ledger fields round-trip through stringToBytes32 as
// zero-padded UTF-8; strip the padding back off for display.
function bytes32ToString(bytesLike) {
    const arr = bytesLike instanceof Uint8Array ? bytesLike : Uint8Array.from(Object.values(bytesLike));
    let end = arr.length;
    while (end > 0 && arr[end - 1] === 0) end--;
    return Buffer.from(arr.slice(0, end)).toString('utf8');
}

function bytes32ToHex(bytesLike) {
    const arr = bytesLike instanceof Uint8Array ? bytesLike : Uint8Array.from(Object.values(bytesLike));
    return Buffer.from(arr).toString('hex');
}

const STATUS_LABEL = ['PENDING', 'COMPLETED', 'FAILED'];
const ROLE_LABEL = ['CONTRACTOR', 'AUDITOR', 'ADMIN', 'HR'];

// Task 9: shared-cache key namespace. Prefixed by entity type ("task") so
// other entities (e.g. Task 12's HR records) can share this same Redis
// instance without key collisions, without needing their own cache module.
function taskCacheKey(taskId) {
    return `task:${taskId}`;
}
const TASK_SHARED_CACHE_TTL_MS = process.env.SHARED_CACHE_TTL_MS ? Number(process.env.SHARED_CACHE_TTL_MS) : undefined; // undefined -> shared-cache.js's own default

// Task 19: the derived (aggregate) view's own cache key -- see GET
// /api/segments/:segmentId/tasks below. Distinct namespace ("derived:...")
// from a single task's own key so the two can never collide, even though
// derived-cache.js caches both through the exact same shared-cache.js
// GET/SET primitives.
function segmentTasksCacheKey(segmentId) {
    return `derived:segment:${segmentId}:tasks`;
}

// Task 22 point 2: Task 21's Project reads folded into the same shared
// cache layer. Split into two keys, not one, because the two halves of
// GET /api/project have genuinely different write-through stories (see
// that route's own comment below for why):
//   - project:meta -- name/description/scope. setProjectInfo's success
//     path knows the COMPLETE new value of exactly these three fields
//     and nothing else, so this key can be write-through'd directly.
//   - project:stats -- membersCount/membershipLogCount. setMemberAccess
//     changes both (map size can go up, down, or stay the same depending
//     on whether the target already had a non-NONE entry; the log counter
//     always goes up by exactly one) but the circuit's own return value
//     doesn't expose the resulting map size -- there is no complete,
//     every-reader-valid new value to write through here, only invalidate.
// project:member:<identityHash> is the third key -- GET
// /api/project/members/:identityHash's own per-identity entry, which
// setMemberAccess DOES fully know (the exact level it just set for that
// one identity) and write-throughs directly.
function projectMetaCacheKey() {
    return 'project:meta';
}
function projectStatsCacheKey() {
    return 'project:stats';
}
function projectMemberCacheKey(identityHashHex) {
    return `project:member:${identityHashHex}`;
}

// Task 29a: recordId namespace for the new append-only content store
// (api-server/content-store.js) -- a separate identifier space from the
// shared-cache keys above (different storage system entirely, SQLite not
// Redis), but deliberately mirroring the same per-entity naming so the two
// are easy to reason about side by side. `project:info` is a singleton
// recordId (one project per deployed contract, same assumption
// pipeline2.compact's projectName/Description/Scope fields already make).
function projectInfoRecordId() {
    return 'project:info';
}
function memberContentRecordId(identityHashHex) {
    return `members:${identityHashHex}`;
}
function taskContentRecordId(taskId) {
    return `task:${taskId}`;
}

// Maps a reverse-index member id ("task:abc") back to the cache key that
// entity's OWN single-entity cache-aside read uses. reverse-index.js only
// knows entity identity, never this server's cache-key naming convention
// -- see reverse-index.js's cascadeInvalidate() for why the caller
// supplies this mapping.
function memberIdToCacheKey(memberId) {
    // memberId is "<entityType>:<entityId>" (reverse-index.js) -- split on
    // the FIRST colon only, since entityId itself (a user-supplied taskId
    // string) is not guaranteed colon-free.
    const sep = memberId.indexOf(':');
    if (sep === -1) return null;
    const type = memberId.slice(0, sep);
    const id = memberId.slice(sep + 1);
    if (type === 'task') return taskCacheKey(id);
    return null;
}

const STATUS_ENUM = { PENDING: 0, COMPLETED: 1, FAILED: 2 };
function statusToEnum(status) {
    if (typeof status === 'number') return status;
    const key = String(status).toUpperCase();
    if (!(key in STATUS_ENUM)) {
        throw new Error(`Invalid status: ${status}. Expected one of ${Object.keys(STATUS_ENUM).join(', ')}`);
    }
    return STATUS_ENUM[key];
}

// Task 12: HR appended as ordinal 3 (see contract/src/pipeline2.compact's
// comment on Role -- appending preserves CONTRACTOR/AUDITOR/ADMIN's
// pre-existing ordinals).
const ROLE_ENUM = { CONTRACTOR: 0, AUDITOR: 1, ADMIN: 2, HR: 3 };
function roleToEnum(role) {
    if (typeof role === 'number') return role;
    const key = String(role).toUpperCase();
    if (!(key in ROLE_ENUM)) {
        throw new Error(`Invalid role: ${role}. Expected one of ${Object.keys(ROLE_ENUM).join(', ')}`);
    }
    return ROLE_ENUM[key];
}

// Disclosure granularity v0 (DisclosureField enum, contract/src/pipeline2.compact).
// ALL is the default -- a caller that never sends `field` gets exactly the
// pre-granularity behavior (full reportHash + measurements), same as every
// `/disclose` call before this task.
const DISCLOSURE_FIELD_ENUM = { REPORT_HASH: 0, MEASUREMENTS: 1, ALL: 2 };
function fieldToEnum(field) {
    if (field === undefined || field === null || field === '') return DISCLOSURE_FIELD_ENUM.ALL;
    if (typeof field === 'number') return field;
    const key = String(field).toUpperCase();
    if (!(key in DISCLOSURE_FIELD_ENUM)) {
        throw new HttpError(400, `Invalid field: ${field}. Expected one of ${Object.keys(DISCLOSURE_FIELD_ENUM).join(', ')}`);
    }
    return DISCLOSURE_FIELD_ENUM[key];
}

// ===============================
// SIGNATURE-FIELD PARSING
// ===============================
// Every identity-bearing circuit (bootstrapAdmin, onboardUser, addContractor,
// submitTask, discloseTaskDetails) now requires a caller to submit a
// Schnorr-over-Jubjub signature over the request, not just a chosen label.
// See contract/src/pipeline2.compact (verifySignedCaller) and NOTES.md
// ("Task 1: signature scheme") for the full design. This server never signs
// anything on a caller's behalf -- it only parses and forwards signature
// fields the caller already computed (e.g. via api-server/signing.js from a
// test/demo harness acting as an independent wallet). The chain, not this
// server, is what actually enforces the signature.
class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

const SIG_FIELDS = ['pubKeyX', 'pubKeyY', 'sigRx', 'sigRy', 'sigS', 'nonce'];

function parseFieldDecimal(value, name) {
    if (value === undefined || value === null || value === '') {
        throw new HttpError(400, `${name} is required`);
    }
    try {
        return BigInt(value);
    } catch {
        throw new HttpError(400, `${name} must be a decimal integer string`);
    }
}

// Pulls (pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce) out of a request body.
// Missing signature fields are rejected here, before any chain/proof round
// trip -- this *is* the "unsigned request -> REJECTED" behavior.
function parseSignatureArgs(body) {
    for (const f of SIG_FIELDS) {
        if (body[f] === undefined || body[f] === null || body[f] === '') {
            throw new HttpError(400, `Unsigned request: missing required signature field "${f}" (expected ${SIG_FIELDS.join(', ')})`);
        }
    }
    return SIG_FIELDS.map((f) => parseFieldDecimal(body[f], f));
}

// Maps a circuit assert-failure (or a raw EmbeddedFr-range throw from a
// malformed/forged scalar -- see NOTES.md on why that throws instead of
// cleanly returning false) to an HTTP status.
function mapCircuitError(error) {
    const msg = error.message || '';
    // Task 29c: commit-flush.js's Section 6 PERMANENT_FAIL case (required
    // fee exceeds this identity's DUST cap, or its generation rate is
    // zero) -- a real, surfaced failure, not a 500 ("server broke") or a
    // 403 (not an auth problem). 402 Payment Required fits: this identity
    // cannot currently afford to write, and the fix is economic (register
    // more NIGHT), not a retry or a permission grant.
    if (/^DUST permanent failure:/i.test(msg)) return 402;
    if (/already bootstrapped/i.test(msg)) return 409;
    if (/Replay: nonce must increase/i.test(msg)) return 409;
    if (/Only Admins can onboard/i.test(msg)) return 403;
    if (/Only Admins can add contractors/i.test(msg)) return 403;
    if (/Only Admins can set identity status/i.test(msg)) return 403;
    if (/Only Auditors can view private details/i.test(msg)) return 403;
    // Task 12: HR role, two-step pending onboarding.
    if (/Only HR can propose onboarding/i.test(msg)) return 403;
    if (/Only Admins can approve pending onboarding/i.test(msg)) return 403;
    // Task 21: project membership/access-level schema.
    if (/Only Admins can set project member access/i.test(msg)) return 403;
    if (/Only Admins can set project info/i.test(msg)) return 403;
    // Not an auth failure -- a legitimate "nothing to approve" outcome
    // (unknown/already-approved targetKeyId), same category as any other
    // "that record doesn't exist" 404 in this API.
    if (/No pending onboarding request for this keyId/i.test(msg)) return 404;
    // Task 11: a whitelisted-but-deactivated contractor's submitTask --
    // deliberately distinct from the clean `false` the never-approved
    // case returns (see pipeline2.compact's submitTask comment); this one
    // throws so it maps to a real 403 instead of a 200 the caller would
    // have to inspect to tell apart from "task already exists."
    if (/Contractor is deactivated/i.test(msg)) return 403;
    // Task 26: structural write-lockout -- an AUDITOR-role identity that
    // was also (mistakenly) added to approvedContractors still can't
    // submitTask. Same 403 category as every other role-gate assert above.
    if (/Auditors cannot write/i.test(msg)) return 403;
    if (/Invalid signature/i.test(msg)) return 403;
    // Task 17: verifySchnorrEq's identity-point forgery fix. Covers the
    // explicit identity-element rejection AND the general on-curve/
    // correct-subgroup check, for both the caller's own claimed pubkey (in
    // verifySchnorrEq) and any other caller-supplied Jubjub coordinate pair
    // this contract stores as a new identity's public key (newUserPubKeyX/Y
    // in onboardUser/proposeOnboard, vendorPubKeyX/Y in addContractor) --
    // every one of pipeline2.compact's new assert messages for this fix
    // starts with "Invalid public key", by construction. See NOTES.md
    // "Task 17" and pipeline2.compact's isValidJubjubPoint.
    if (/Invalid public key/i.test(msg)) return 403;
    // Forged (pubKey, sig) combinations overwhelmingly fail by producing a
    // challenge/scalar outside the embedded curve's valid range rather than
    // cleanly evaluating the Schnorr equation to false (see NOTES.md) --
    // the runtime throws "failed to decode for built-in type EmbeddedFr"
    // before the assert in verifySignedCaller is even reached. Either way,
    // the caller's signature didn't check out, so this is still a 403.
    if (/EmbeddedFr/i.test(msg)) return 403;
    // A forged (pubKey, sig) pair can also blow up *inside* ecMul/
    // ecMulGenerator before the EmbeddedFr message even surfaces --
    // midnight-js wraps that as a generic "ContractRuntimeError: Error
    // executing circuit '<name>'" with no further detail. Every circuit in
    // this contract that takes a signature calls verifySignedCaller first,
    // and nothing else in any of them can throw a non-assert runtime error
    // in normal operation, so treat any such wrapped failure from a
    // signature-bearing circuit the same way: the signature didn't check
    // out.
    const signedCircuits = ['bootstrapAdmin', 'onboardUser', 'addContractor', 'submitTask', 'discloseTaskDetails', 'setIdentityStatus', 'proposeOnboard', 'approvePendingOnboard', 'setMemberAccess', 'setProjectInfo'];
    if (/ContractRuntimeError/i.test(msg) && signedCircuits.some((c) => msg.includes(c))) return 403;
    if (error instanceof HttpError) return error.status;
    return 500;
}

// ===============================
// HEALTH CHECK
// ===============================
app.get('/health', async (req, res) => {
    try {
        await midnightClient.initialize();
        res.json({
            status: 'ok',
            timestamp: new Date().toISOString(),
            contractAddress: midnightClient.contractAddress || 'not deployed',
            // GUI demo polish: "we're on a real chain" banner needs the
            // network label alongside the address -- see NOTES.md.
            network: midnightClient.network,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ===============================
// WALLET BALANCE (Task 3: DUST cost model)
// GET /api/wallet/balance
// ===============================
// Read-only: this server's own DUST (fee token) + NIGHT balance, straight
// from its already-synced in-memory wallet. No tx, no cost. Used by
// tests/cost-model.mjs to measure per-operation DUST deltas by polling
// this endpoint on whichever party's server (admin/vendor/auditor) is
// about to pay for a given circuit call.
app.get('/api/wallet/balance', async (req, res) => {
    try {
        const balances = await midnightClient.getBalances();
        res.json({ success: true, ...balances });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// ===============================
// DEPLOY CONTRACT
// POST /api/deploy
// ===============================
app.post('/api/deploy', async (req, res) => {
    try {
        const result = await midnightClient.deployContract();
        const address = result.deployTxData?.public?.contractAddress || result.address;
        res.json({ success: true, address });
    } catch (error) {
        console.error('Deployment error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ===============================
// ACCESS-TIER / SELECTIVE DISCLOSURE
// ===============================

// One-time: grant ADMIN to whoever can produce a valid signature for the
// given pubkey first. Locked by the on-chain `adminBootstrapped` flag after
// the first successful call -- every call after that (including retries,
// including from the same key) fails the circuit's assert with a 409.
// POST /api/admin/bootstrap  { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce }
// (all six as decimal-integer strings; see api-server/signing.js for how to
// produce them from a keypair.)
app.post('/api/admin/bootstrap', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const result = await midnightClient.callCircuit(
            'bootstrapAdmin', pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce
        );
        res.json({ success: true, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// Grant a role to a new user's pubkey. Caller must already hold ADMIN
// (enforced on-chain by onboardUser's assert; fails with a 403 here if the
// verified caller isn't ADMIN).
// POST /api/roles
//   { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,   -- caller's signature
//     newUserPubKeyX, newUserPubKeyY, role }          -- payload
app.post('/api/roles', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const { newUserPubKeyX, newUserPubKeyY, role } = req.body;

        const roleEnum = roleToEnum(role);
        const newUserX = parseFieldDecimal(newUserPubKeyX, 'newUserPubKeyX');
        const newUserY = parseFieldDecimal(newUserPubKeyY, 'newUserPubKeyY');

        const result = await midnightClient.callCircuit(
            'onboardUser', pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, newUserX, newUserY, roleEnum
        );
        res.json({ success: true, role, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// Task 11: universal active/inactive status for ANY keyId (admin,
// contractor, auditor alike). Caller must already hold ADMIN (enforced
// on-chain by setIdentityStatus's assert; 403 here if the verified caller
// isn't ADMIN, same as /api/roles and /api/contractors above).
// POST /api/identity-status
//   { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,   -- admin's signature
//     targetKeyId,                                    -- hex-encoded Bytes<32> keyId
//     active }                                         -- boolean
app.post('/api/identity-status', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const { active } = req.body;
        if (typeof req.body.targetKeyId !== 'string' || !/^[0-9a-fA-F]{64}$/.test(req.body.targetKeyId)) {
            throw new HttpError(400, 'targetKeyId must be a 64-char hex string (a Bytes<32> keyId)');
        }
        // Task 19: normalize to lowercase BEFORE using it as a
        // reverse-index key below -- contractorId everywhere else in this
        // file is always produced via Buffer.toString('hex') (always
        // lowercase, e.g. the `contractorId` indexEntity() stores in
        // submitTask's handler), but this regex accepts mixed-case input.
        // Without normalizing, an admin submitting uppercase hex here
        // would silently find zero reverse-index members (a soft miss,
        // not a crash) instead of cascading to the real matching tasks.
        const targetKeyId = req.body.targetKeyId.toLowerCase();
        if (typeof active !== 'boolean') {
            throw new HttpError(400, 'active must be a boolean');
        }
        const targetKeyIdBytes = Uint8Array.from(Buffer.from(targetKeyId, 'hex'));

        const result = await midnightClient.callCircuit(
            'setIdentityStatus', pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, targetKeyIdBytes, active
        );

        // Task 19, relationship type #4 (lifecycle/status flags that
        // trigger cascades): identityStatus flipping for a keyId that is
        // ALSO a contractorId some cached task points at (relationship
        // type #1's declared pointer field) means every one of that
        // contractor's cached tasks -- and every derived view that reads
        // any of them -- is now showing data for a contractor whose
        // active/inactive state just changed underneath it. Cascade via
        // the generic reverse-pointer index (api-server/reverse-index.js),
        // config-driven by pointer-schema.js -- no per-relationship
        // hand-coded invalidation here.
        //
        // Deliberately scoped to THIS field only, not every identity-
        // bearing circuit (onboardUser/addContractor/approvePendingOnboard
        // never reach this cascade) -- per this task's own brief ("decide
        // blast radius per-field, not blanket per-entity"): a brand-new
        // grant has no pre-existing cached tasks to invalidate (nothing
        // could have pointed at a contractorId that didn't exist yet), and
        // a role change (e.g. AUDITOR->ADMIN) doesn't change anything a
        // cached PublicTaskRecord's shape reflects -- only active/inactive
        // does (submitTask's own isActive() assert gates on it). Toggling
        // `active` either direction cascades the same way: both a
        // deactivation AND a later reactivation are real changes to
        // "is this contractor's work currently trustworthy," which is
        // exactly the kind of thing a stale cached/derived view should
        // not keep silently showing the old answer for.
        await reverseIndex.cascadeInvalidate('contractor', targetKeyId, memberIdToCacheKey);

        res.json({ success: true, targetKeyId, active, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// Task 12: HR role, two-step pending onboarding -- maker half. Caller must
// hold HR (enforced on-chain by proposeOnboard's assert; 403 here
// otherwise). Writes ONLY the chain's `pendingOnboarding` map -- HR has no
// path from here to roleRegistry/approvedContractors/identityStatus, by
// construction (see contract/src/pipeline2.compact's proposeOnboard
// comment). This is the server-side convenience half: it ALSO records the
// proposal into pending-onboarding.js's in-memory index purely so GET
// /api/onboarding/pending has something to list (BACKLOG.md's standing
// "no bulk ledger read path" trap -- same reason read-model.js exists for
// tasks) -- the on-chain call above is what actually matters; this index
// is never consulted by approvePendingOnboard itself.
// POST /api/onboarding/propose
//   { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,   -- HR's signature
//     newUserPubKeyX, newUserPubKeyY, requestedRole }  -- payload
app.post('/api/onboarding/propose', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const { newUserPubKeyX, newUserPubKeyY, requestedRole } = req.body;

        const roleEnum = roleToEnum(requestedRole);
        const newUserX = parseFieldDecimal(newUserPubKeyX, 'newUserPubKeyX');
        const newUserY = parseFieldDecimal(newUserPubKeyY, 'newUserPubKeyY');

        const result = await midnightClient.callCircuit(
            'proposeOnboard', pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, newUserX, newUserY, roleEnum
        );
        const { keyIdFor } = await import('./signing.js');
        const targetKeyId = Buffer.from(keyIdFor(newUserX, newUserY)).toString('hex');
        pendingOnboarding.recordPropose(targetKeyId, {
            newUserPubKeyX: String(newUserX), newUserPubKeyY: String(newUserY),
            requestedRole: ROLE_LABEL[roleEnum] ?? requestedRole,
            proposedAt: new Date().toISOString(),
        });
        res.json({ success: true, targetKeyId, requestedRole: ROLE_LABEL[roleEnum] ?? requestedRole, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// Task 12: checker half. Caller must hold ADMIN (enforced on-chain by
// approvePendingOnboard's assert; 403 here otherwise). The circuit itself
// re-reads the chain's `pendingOnboarding` map and 404s
// ("No pending onboarding request for this keyId", mapped above) if
// there's nothing there -- this endpoint never trusts the local index to
// decide that; it only uses it, on success, to stop listing an entry
// that's now resolved.
// POST /api/onboarding/approve
//   { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,   -- admin's signature
//     targetKeyId }                                   -- hex-encoded Bytes<32> keyId
app.post('/api/onboarding/approve', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const { targetKeyId } = req.body;
        if (typeof targetKeyId !== 'string' || !/^[0-9a-fA-F]{64}$/.test(targetKeyId)) {
            throw new HttpError(400, 'targetKeyId must be a 64-char hex string (a Bytes<32> keyId)');
        }
        const targetKeyIdBytes = Uint8Array.from(Buffer.from(targetKeyId, 'hex'));

        const result = await midnightClient.callCircuit(
            'approvePendingOnboard', pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, targetKeyIdBytes
        );
        pendingOnboarding.removePending(targetKeyId);
        res.json({ success: true, targetKeyId, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// Task 12: local convenience index, not a chain read (see proposeOnboard's
// comment above on why this exists and what it does/doesn't guarantee).
// GET /api/onboarding/pending
app.get('/api/onboarding/pending', (req, res) => {
    res.json({ pending: pendingOnboarding.listPending() });
});

// ===============================
// Task 21: PROJECT MEMBERSHIP / ACCESS-LEVEL
// ===============================
// `members`/`membershipLog`/`membershipLogSeq`/`projectName`/
// `projectDescription`/`projectScope` are the first `export`ed ledger
// fields in this contract (see pipeline2.compact's comment on why the
// pre-existing 9 fields stay un-exported). The two read routes below
// (`GET /api/project`, `GET /api/project/members/:identityHash`) are the
// literal point of this task: zero circuit calls, zero proof, zero DUST
// -- see midnightClient.getLedgerState()/getMemberAccessCommitment().
const ACCESS_LEVEL_LABEL = ['NONE', 'VIEWER', 'CONTRIBUTOR'];

function parseIdentityHashParam(value) {
    if (typeof value !== 'string' || !/^[0-9a-fA-F]{64}$/.test(value)) {
        throw new HttpError(400, 'identityHash must be a 64-char hex string (a Bytes<32> keyId)');
    }
    return Uint8Array.from(Buffer.from(value.toLowerCase(), 'hex'));
}

// Task 29b: the commitment salt for submitTask/setMemberAccess/
// setProjectInfo (contract/src/pipeline2.compact's `rand: Bytes<32>`
// parameter) -- caller-generated (api-server/signing.js's `resolveRand`),
// bound into the request's signature, and required on every call to these
// three circuits now; there is no server-side fallback generation, since
// a salt chosen after signing couldn't be the one the signature actually
// committed to. Returns both the raw bytes (for the circuit call) and the
// lowercased hex (for the content-store append, which must use this exact
// value -- see content-store.js's `appendVersion` `explicitSalt` param).
function parseRandParam(value) {
    if (typeof value !== 'string' || !/^[0-9a-fA-F]{64}$/.test(value)) {
        throw new HttpError(400, 'rand must be a 64-char hex string (a Bytes<32> commitment salt)');
    }
    const hex = value.toLowerCase();
    return { randBytes: Uint8Array.from(Buffer.from(hex, 'hex')), randHex: hex };
}

// ADMIN-gated (enforced on-chain by setProjectInfo's assert; 403 here
// otherwise). Not sealed/constructor-driven -- see pipeline2.compact's
// setProjectInfo comment for why.
// POST /api/project/info
//   { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,   -- admin's signature
//     name, description, scope,                        -- plain strings
//     rand }                                            -- 64-char hex commitment salt (Task 29b)
app.post('/api/project/info', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const { name, description, scope } = req.body;
        for (const [k, v] of [['name', name], ['description', description], ['scope', scope]]) {
            if (typeof v !== 'string') throw new HttpError(400, `${k} must be a string`);
        }
        const { randBytes, randHex } = parseRandParam(req.body.rand);

        // Task 29b: `persistentCommit`/`persistentHash` both reject any
        // type containing `Opaque<"string">` (contract/src/pipeline2.compact's
        // ProjectInfoCommitValue comment has the confirmed-by-compile
        // detail) -- the raw strings can never reach the circuit's own
        // cryptography, so this server hashes them the exact same way the
        // caller's own signing step did (api-server/signing.js's
        // `contentHash`, imported from the one place both sides use it so
        // they can't drift), and only the hashes + the caller's `rand`
        // cross into the circuit call.
        const { contentHash } = await import('./signing.js');
        const nameHash = contentHash(name);
        const descriptionHash = contentHash(description);
        const scopeHash = contentHash(scope);

        // Task 29c: enqueue + await settlement via the durable commit
        // queue, instead of a direct midnightClient.callCircuit() call --
        // see /api/tasks's own handler (and commit-flush.js) for the full
        // rationale; `result` keeps the same `{private, public}` shape.
        const { keyIdFor } = await import('./signing.js');
        const adminKeyId = Buffer.from(keyIdFor(pubKeyX, pubKeyY)).toString('hex');
        const { result, settlementTxRef } = await commitFlush.enqueueAndAwaitSettlement({
            recordId: projectInfoRecordId(),
            circuitName: 'setProjectInfo',
            args: [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, nameHash, descriptionHash, scopeHash, randBytes],
            writerIdentity: adminKeyId,
        });
        // Task 29a/29b: append the real content as a NEW version in the
        // durable store, in the SAME logical write path as the circuit
        // call above. `explicitSalt: randHex` pins this version's salt to
        // the EXACT value just fed to `persistentCommit` on-chain -- the
        // whole point of threading `rand` through at all is so this store
        // row and the chain's commitment can be recomputed-and-compared
        // later (Section 7/8). The writer identity is this admin's own
        // verified keyId, the same identity the chain itself just
        // authenticated via verifySignedCaller/hasRole(ADMIN) -- never a
        // caller-chosen label.
        {
            const newVersion = contentStore.appendVersion(projectInfoRecordId(), { name, description, scope }, adminKeyId, Date.now(), randHex);
            // Task 29c: real settlement already confirmed above -- see
            // /api/tasks's own handler comment on why this transition
            // happens immediately, with the real tx reference.
            contentStore.markSettled(projectInfoRecordId(), newVersion.version, settlementTxRef);
        }
        // Task 22 point 1: write-through, not invalidate-then-re-fetch --
        // this handler already has the COMPLETE, every-reader-valid new
        // value of exactly project:meta's three fields (name/description/
        // scope) in hand, straight from the request it just validated and
        // the circuit just accepted. project:stats (membersCount/
        // membershipLogCount) is untouched by this circuit -- see
        // projectStatsCacheKey's own comment -- so it's deliberately left
        // alone here, not invalidated.
        await sharedCache.writeThrough(projectMetaCacheKey(), { name, description, scope }, { ttlMs: TASK_SHARED_CACHE_TTL_MS });
        res.json({ success: true, name, description, scope, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// ADMIN-gated grant/revoke/change of one identity's project access level
// (enforced on-chain by setMemberAccess's assert; 403 here otherwise).
// `level` 0=NONE (revoke), 1=VIEWER, 2=CONTRIBUTOR, or the matching label.
// This single circuit call atomically updates the live `members` map AND
// appends to the append-only `membershipLog` -- see pipeline2.compact's
// setMemberAccess comment on why that needs no multi-call bundling.
// POST /api/project/members
//   { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,   -- admin's signature
//     targetKeyId,                                    -- hex-encoded Bytes<32> keyId
//     level,                                           -- 0/1/2 or NONE/VIEWER/CONTRIBUTOR
//     rand }                                           -- 64-char hex commitment salt (Task 29b)
const ACCESS_LEVEL_ENUM = { NONE: 0, VIEWER: 1, CONTRIBUTOR: 2 };
function levelToEnum(level) {
    if (typeof level === 'number') return level;
    const key = String(level).toUpperCase();
    if (!(key in ACCESS_LEVEL_ENUM)) {
        throw new HttpError(400, `Invalid level: ${level}. Expected one of ${Object.keys(ACCESS_LEVEL_ENUM).join(', ')}`);
    }
    return ACCESS_LEVEL_ENUM[key];
}
app.post('/api/project/members', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const targetKeyIdBytes = parseIdentityHashParam(req.body.targetKeyId);
        const levelEnum = levelToEnum(req.body.level);
        const targetKeyIdHex = req.body.targetKeyId.toLowerCase();
        const { randBytes, randHex } = parseRandParam(req.body.rand);

        // Task 29c: enqueue + await settlement via the durable commit
        // queue -- see /api/tasks's own handler (and commit-flush.js) for
        // the full rationale.
        const { keyIdFor } = await import('./signing.js');
        const adminKeyId = Buffer.from(keyIdFor(pubKeyX, pubKeyY)).toString('hex');
        const { result, settlementTxRef } = await commitFlush.enqueueAndAwaitSettlement({
            recordId: memberContentRecordId(targetKeyIdHex),
            circuitName: 'setMemberAccess',
            args: [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, targetKeyIdBytes, levelEnum, randBytes],
            writerIdentity: adminKeyId,
        });
        // Task 29a/29b: append the new access level as a NEW version in
        // the durable store, keyed by the TARGET identity (whose access
        // this is), written by the ADMIN who set it -- same "writer
        // identity is the verified caller, never a label" discipline as
        // setProjectInfo above. `explicitSalt: randHex` pins this
        // version's salt to the exact value just committed on-chain, same
        // reasoning as setProjectInfo's own write-side comment above.
        {
            const newVersion = contentStore.appendVersion(
                memberContentRecordId(targetKeyIdHex), { level: ACCESS_LEVEL_LABEL[levelEnum] }, adminKeyId, Date.now(), randHex
            );
            // Task 29c: real settlement already confirmed above.
            contentStore.markSettled(memberContentRecordId(targetKeyIdHex), newVersion.version, settlementTxRef);
        }
        // Task 22 point 1: write-through this ONE identity's own cache
        // entry -- this handler fully knows the new level it just set for
        // targetKeyIdHex, and that value is correct for every possible
        // future reader of THIS SAME identity's key (no granularity/
        // partial-data risk -- contrast discloseTaskDetails, which stays
        // invalidate-only).
        await sharedCache.writeThrough(
            projectMemberCacheKey(targetKeyIdHex), { level: ACCESS_LEVEL_LABEL[levelEnum] }, { ttlMs: TASK_SHARED_CACHE_TTL_MS }
        );
        // project:stats (membersCount/membershipLogCount) DID just change
        // -- this circuit updates the live members map AND appends to
        // membershipLog -- but the circuit's return value doesn't expose
        // the resulting map size, so there's no complete value to write
        // through here, only evict (see projectStatsCacheKey's comment).
        await sharedCache.invalidate(projectStatsCacheKey());
        res.json({ success: true, targetKeyId: targetKeyIdHex, level: ACCESS_LEVEL_LABEL[levelEnum], result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// The free read: project metadata + membership-log cursor position, via
// midnightClient.getLedgerState() -- a GraphQL read + local decode, no
// circuit call. `membersCount` comes from the Map ADT's own `.size()`,
// not a client-side scan. `membershipLogSeq` is a `Counter` ledger field,
// but the generated TypeScript `Ledger` type decodes it as a plain
// `bigint`, NOT an object with a circuit-side `.read()`/`.increment()`
// method (confirmed against contract/src/pipeline2-out/contract/index.d.ts
// and by a live mismatch this task's own manual verification caught --
// `Counter`'s in-circuit ADT methods are circuit-context-only; the free
// TypeScript read side just gets the stored value directly, same as any
// other scalar ledger field like `adminBootstrapped: boolean`).
// Task 22 point 2: both halves below go through shared-cache.js's
// cacheAside, same as task:X has since Task 9 -- a repeat GET /api/project
// now serves from the shared cache (zero indexer round trips) instead of
// paying midnightClient.getLedgerState()'s real GraphQL call every single
// time, even though that call was already zero-DUST/zero-circuit-call.
// `getLedger()` below memoizes the (at most one) real fetch THIS request
// needs within itself -- if both project:meta and project:stats are
// misses at once (e.g. right after a cold start, before anything has
// warmed either key), that's one shared getLedgerState() call feeding
// both loadFns, not two.
// GET /api/project
app.get('/api/project', async (req, res) => {
    try {
        let ledgerStatePromise;
        const getLedger = () => (ledgerStatePromise ??= midnightClient.getLedgerState());

        // Task 29a: "current" project info is now a derived view (latest
        // version for recordId 'project:info') over the new append-only
        // content store -- read THAT first; it's a local SQLite read, no
        // Redis round trip, no chain read at all. Only fall back to the
        // old chain-backed shared-cache path below when the store has no
        // row yet for this recordId (e.g. this deployment predates this
        // task, or setProjectInfo has never been called under the new
        // write path) -- per this task's own "additive, don't remove the
        // old read path" scope, the old path stays fully intact as that
        // fallback, not deleted.
        const storedMeta = contentStore.getCurrent(projectInfoRecordId());
        let meta;
        if (storedMeta) {
            meta = { name: storedMeta.value.name, description: storedMeta.value.description, scope: storedMeta.value.scope, contentUnavailable: false };
        } else {
            // Task 29b: the chain no longer holds plaintext name/
            // description/scope at all -- `projectName`/`projectDescription`/
            // `projectScope` were replaced by a single `projectInfoCommitment:
            // Bytes<32>`, per PRIVACY-ARCHITECTURE.md Section 1/10. A process
            // whose content store has no row for this recordId (e.g. it
            // never saw the original setProjectInfo write -- the per-process
            // store limitation Task 29a's own writeup already flagged,
            // Section 3 open point 2) genuinely CANNOT reconstruct the real
            // strings from the chain anymore; the old fallback's whole
            // premise (read it back from a plain ledger field) is gone.
            // Report that honestly instead of fabricating empty-string
            // content -- rebuilding a real cross-process content-serving
            // surface (Section 10's own deferred "read API" rewrite) is
            // explicitly NOT this task's job.
            ({ value: meta } = await sharedCache.cacheAside(projectMetaCacheKey(), async () => {
                const ledgerState = await getLedger();
                return {
                    name: null, description: null, scope: null,
                    contentUnavailable: true,
                    projectInfoCommitment: Buffer.from(ledgerState.projectInfoCommitment).toString('hex'),
                };
            }, { ttlMs: TASK_SHARED_CACHE_TTL_MS }));
        }

        const { value: stats } = await sharedCache.cacheAside(projectStatsCacheKey(), async () => {
            const ledgerState = await getLedger();
            return { membersCount: ledgerState.memberCommitments.size().toString(), membershipLogCount: ledgerState.membershipLogSeq.toString() };
        }, { ttlMs: TASK_SHARED_CACHE_TTL_MS });

        res.json({ success: true, ...meta, ...stats });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// The free per-identity read this task's brief is actually about:
// `ledger(state).members.lookup(identityHash)`, parameterized, always
// live, zero DUST -- see midnightClient.getMemberAccessCommitment(). No
// signature required to READ this (same as GET /api/tasks/:taskId) --
// only WRITING access levels is ADMIN-gated.
//
// Task 22 point 2 design decision: per-identity lookup only, no "list
// everyone with access" derived view. The task brief asks this question
// explicitly -- answer is NO, don't build one: the only current API
// surface for `members` is this single-identity GET, there is no existing
// caller anywhere in server.js/auditor-gui that ever needs "enumerate
// every member," and `members` has no secondary index (unlike segmentId/
// contractorId on a task) that would make assembling such a list cheap --
// it would need either an in-circuit scan (the open
// `compact-circuit-costs` question Task 21 already flagged, still
// unresolved) or a parallel off-chain membership log the server would
// have to maintain itself, which is real new machinery with no real
// caller to justify it yet. If a future task adds a "list members" UI/API
// need, THAT task should build the derived view (reverse-index.js-style,
// same cache-tagging mechanism segment-tasks already uses) -- revisit
// this decision then, don't speculatively build it now.
// GET /api/project/members/:identityHash
app.get('/api/project/members/:identityHash', async (req, res) => {
    try {
        const identityHashBytes = parseIdentityHashParam(req.params.identityHash);
        const identityHashHex = req.params.identityHash.toLowerCase();

        // Task 29a: same "derived view over the new store first, old
        // chain-backed cacheAside as the fallback" shape as GET
        // /api/project above.
        const storedMember = contentStore.getCurrent(memberContentRecordId(identityHashHex));
        let level;
        let contentUnavailable = false;
        let commitment;
        if (storedMember) {
            level = storedMember.value.level;
        } else {
            // Task 29b: `members: Map<Bytes<32>, AccessLevel>` is gone --
            // the chain only has `memberCommitments`, so a process without
            // this identity's own content-store row can confirm WHETHER a
            // level was ever set (the map has/hasn't an entry) but cannot
            // recover WHAT it was. "Never granted" (no map entry at all)
            // is still a real, honestly-answerable fact straight from the
            // chain -- report it as NONE, same as before. Anything else
            // is reported as unavailable-from-this-process, not guessed.
            const { value } = await sharedCache.cacheAside(projectMemberCacheKey(identityHashHex), async () => {
                const commitmentHex = await midnightClient.getMemberAccessCommitment(identityHashBytes);
                return commitmentHex === null
                    ? { level: 'NONE', contentUnavailable: false }
                    : { level: null, contentUnavailable: true, commitment: commitmentHex };
            }, { ttlMs: TASK_SHARED_CACHE_TTL_MS });
            level = value.level;
            contentUnavailable = value.contentUnavailable;
            commitment = value.commitment;
        }
        res.json({ success: true, identityHash: identityHashHex, level, ...(contentUnavailable ? { contentUnavailable, commitment } : {}) });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// Reveal a task's private details (reportHash/measurements). Caller must
// hold AUDITOR (enforced on-chain by discloseTaskDetails's assert; fails
// with a 403 here otherwise). This is the actual "selective disclosure"
// gate: PENDING/COMPLETED/FAILED status and task metadata are visible to
// everyone via getTaskStatus, but the private report contents are gated
// behind this role check -- and, as of this task, behind a real signature
// check too. The contract records the verified signer in its on-chain
// disclosureLog map (taskId -> discloser keyId); this response echoes the
// same keyId computed the identical way, so the two can be cross-checked.
//
// Disclosure granularity v0: optional `field` ("REPORT_HASH"|"MEASUREMENTS"|
// "ALL", or 0/1/2 -- defaults to "ALL") picks which slice of the private
// struct the circuit actually returns; the non-requested slice comes back
// zeroed (reportHash) or as this server's placeholder (measurements) --
// enforced in-circuit (discloseTaskDetails), not just trimmed from the HTTP
// response after the fact. `field` is bound into the signed payload digest
// (contract/src/pipeline2.compact's discloseDigest), so a signature for one
// granularity can't be reused to request a broader one.
// POST /api/tasks/:taskId/disclose  { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, field? }
app.post('/api/tasks/:taskId/disclose', async (req, res) => {
    try {
        const { taskId } = req.params;
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const fieldEnum = fieldToEnum(req.body.field);

        // Task 29b: `placeholder` is gone -- there is no `PrivateTaskDetails`
        // left to fill a slice of (contract/src/pipeline2.compact's
        // discloseTaskDetails comment has the detail). The circuit now
        // returns the task's own commitment, not a content struct;
        // verifying what that commitment attests to means separately
        // pulling (value, salt) from the content store and recomputing
        // `commit(value, salt)` (PRIVACY-ARCHITECTURE.md Section 8) --
        // building that retrieval/verification surface is explicitly
        // future work (Section 8/10), not done here. What's preserved:
        // the AUDITOR gate and the on-chain audit trail of who looked at
        // which field, when (disclosureLog/disclosedFieldLog).
        const result = await midnightClient.callCircuit(
            'discloseTaskDetails', pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,
            stringToBytes32(taskId), fieldEnum
        );
        // Task 6 (read-model cache, api-server/read-model.js): deliberately
        // NOT writing anything to the cache here. discloseTaskDetails's
        // return value is AUDITOR-gated for a reason -- caching it would
        // let the public, unauthenticated GET /api/tasks/:taskId start
        // serving audited-only data. It also doesn't teach the server any
        // new public-shape field, so there's nothing safe to add anyway.
        //
        // Task 9: DOES still invalidate the shared cache's entry for this
        // taskId, even though this contract's discloseTaskDetails never
        // actually mutates taskCommitments (confirmed in
        // contract/src/pipeline2.compact -- only submitTask inserts into
        // it), so there is currently nothing for GET /api/tasks/:taskId's
        // shape to go stale ON. This is a deliberate, uniform write-
        // detection hook rather than a no-op left out: a disclose at
        // REPORT_HASH-only granularity returning a different slice of
        // PrivateTaskDetails than a prior ALL-granularity disclose is
        // exactly the "partial data a different-granularity reader would
        // wrongly receive" scenario the cache-aside design (see
        // shared-cache.js's module comment) exists to never let an
        // overwrite poison -- if a future task adds a cached read path over
        // disclosed fields sharing this same taskId key, this invalidation
        // already being wired in is what keeps that safe by construction,
        // instead of being a second thing someone has to remember to add
        // later.
        //
        // Task 19: invalidateAndCascade (not plain sharedCache.invalidate)
        // -- also evicts any derived view tagged with this taskId (see
        // derived-cache.js). Harmless today (nothing currently builds a
        // derived view from disclosed data), but keeps every write path
        // that touches a taskId key uniformly cascade-safe, the same
        // "don't make the next task remember a second hook" reasoning the
        // comment above already gives for the plain invalidate.
        await derivedCache.invalidateAndCascade(taskCacheKey(taskId));
        const { keyIdFor } = await import('./signing.js');
        const verifiedSignerKeyId = Buffer.from(keyIdFor(pubKeyX, pubKeyY)).toString('hex');
        res.json({ success: true, taskId, field: Object.keys(DISCLOSURE_FIELD_ENUM)[fieldEnum], verifiedSignerKeyId, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// ===============================
// AUDITOR ACCESS SURFACE (Task 29e, PRIVACY-ARCHITECTURE.md Section 8)
// POST /api/audit/tasks/:taskId
// POST /api/audit/project/members/:identityHash
// POST /api/audit/project/info
// POST /api/audit/records
// ===============================
// Section 8's "corrected model" names TWO separately-granted things:
//   1. Content access -- "a normal authenticated API/role grant to pull
//      records (and their per-version salts) from our own content store.
//      Same category as any other authorized API client; nothing
//      blockchain-specific about it." NOT a cryptographic key -- there is
//      no encryption anywhere in this design (Section 1).
//   2. Verification -- recomputing commit(value, salt) from what they
//      pulled and comparing it against the chain's commitment. "The chain
//      is already public; this half needs no grant at all."
// Every response below carries BOTH: the raw (value, salt) pulled from
// api-server/content-store.js (grant #1), AND this server's own
// convenience computation of onChainCommitment/recomputedCommitment/
// verified (grant #2's mechanical half) -- in a plain, openly-documented
// JSON shape, per Section 8's explicit recommendation: "do not design the
// record format so that only our code can interpret it... so that a
// genuinely independent auditor platform could recompute and verify
// directly later, without having to trust our app's own 'yes, it
// matches' claim." recomputedCommitment is computed via the SAME pure
// wrapper circuits (pureCircuits.*CommitmentPure, via
// reconciliation.js's own `_internals`) Task 29b/29d already established
// for this -- never a second, independently-derived hash implementation.
//
// Authorization: there is no off-chain re-implementation of
// verifySchnorrEq/verifySignedCaller here. This project's standing rule
// (signing.js's header; every *Pure wrapper in pipeline2.compact) is that
// cryptographic verification logic lives in exactly one place, the
// circuit itself -- never duplicated into a second JS implementation
// that could silently drift from what the chain actually enforces. So
// "prove this caller holds Role.AUDITOR right now" is done by actually
// calling the ALREADY-SHIPPED on-chain gate for it --
// discloseTaskDetails's own `assert(hasRole(callerKey, Role.AUDITOR),
// ...)` (contract/src/pipeline2.compact, ~line 1197) -- as a real signed
// transaction, exactly the call POST /api/tasks/:taskId/disclose above
// already makes. This IS "the existing Role.AUDITOR gate," reused, not a
// second parallel permission check invented for this task.
//
// Dependency gap, flagged per this task's own instruction rather than
// silently worked around (see NOTES.md, "Task 29e"): BACKLOG.md's Task 26
// ("Auditor role -- unconditional full read, hard write lockout") is
// listed "queue, ready" as of this run, NOT landed -- confirmed by direct
// inspection of contract/src/pipeline2.compact: submitTask has no
// `assert(!hasRole(callerKey, Role.AUDITOR), ...)` write-lockout guard
// yet. That write-lockout is this task's read surface's SIBLING concern
// (it protects against an auditor writing, not reading) and doesn't
// block what's below, but it's a real gap worth a human's attention: an
// ADMIN could today add an AUDITOR-role identity to approvedContractors
// and that identity could call submitTask despite holding AUDITOR.
//
// A second, separate gap this task's own routes below have to work
// around: discloseTaskDetails is the ONLY circuit in this contract that
// checks hasRole(_, Role.AUDITOR) -- it is inherently task-shaped (takes
// a taskId, logs to disclosureLog/disclosedFieldLog keyed by that
// taskId). There is no equivalent on-chain AUDITOR-gated circuit for
// member-access or project-info records; building one would be exactly
// the shape of work Task 25 (tiered view permissions,
// [REQUIRES-GO-AHEAD], NOT landed) or a landed Task 26 point 2 ("wiring
// the hasRole(AUDITOR) short-circuit into whatever tier-resolution helper
// Task 25 introduces") would cover. Rather than add a new circuit or a
// parallel off-chain role check under this task's own steam, the
// member/project-info/records routes below require the caller to
// additionally supply `proofTaskId`: any taskId that already exists
// on-chain, used ONLY to run the real discloseTaskDetails proof-of-
// AUDITOR call (at the cheapest granularity, REPORT_HASH) before serving
// the UNRELATED record the caller actually asked for. Role.AUDITOR is a
// per-identity, not per-task, fact (pipeline2.compact's roleRegistry), so
// this is a faithful (if indirect) reuse of the real on-chain gate, not a
// guess about what a not-yet-built one would say -- but it IS a genuine
// workaround, not the final design: it costs a real on-chain tx + DUST
// per read (expensive for "pull many records" bulk use) and requires at
// least one task to already exist in the project. The real fix is either
// Task 26 landing with its point 2 extended this way, or a small
// dedicated `proveAuditor`-style circuit with no taskId dependency at
// all. Noting this explicitly per the standing "say so, don't silently
// pick a side" instruction.
async function proveAuditorViaDisclose(sigArgs, proofTaskId, fieldEnum) {
    return midnightClient.callCircuit(
        'discloseTaskDetails', ...sigArgs, stringToBytes32(proofTaskId), fieldEnum
    );
}

// Shared response-building half of every /api/audit/* route: pulls every
// version this recordId has (so "per-version salts" in this task's own
// brief is literal, not just the latest), then computes the free,
// zero-DUST on-chain comparison for the CURRENT version only -- a
// settled older version has no on-chain commitment left to compare
// against (the ledger maps get overwritten on every write, same limit
// Task 29d's reconciliation job already documents), and a row still at
// PENDING_SETTLEMENT has no on-chain commitment YET (mirrors
// reconciliation.js's own skip-pending behavior, so `verified` here never
// reports a false "mismatch" for an in-flight write).
async function auditorVerificationPayload(recordId) {
    const current = contentStore.getCurrent(recordId);
    const history = contentStore.getHistory(recordId);
    let onChainCommitment = null;
    let recomputedCommitment = null;
    let verified = null;
    if (current && current.settlementState === 'SETTLED') {
        const ledgerState = await midnightClient.getLedgerState();
        onChainCommitment = reconciliation._internals.onChainCommitment(recordId, ledgerState);
        recomputedCommitment = reconciliation._internals.recomputeCommitment(recordId, current.value, current.salt);
        verified = onChainCommitment !== null && recomputedCommitment === onChainCommitment;
    }
    const lastPass = reconciliation.getLastResult();
    const mismatchesForThisRecord = (lastPass?.mismatches ?? []).filter((m) => m.recordId === recordId);
    return {
        recordId,
        history,
        current,
        onChainCommitment,
        recomputedCommitment,
        verified,
        // Section 8 + 29d's own handoff note: independent evidence this
        // isn't just "matches right now because I just recomputed it on
        // the spot" -- a background job has been continuously checking
        // this very recordId too. Empty array is a normal, honest outcome
        // (nothing has ever mismatched for this recordId), not an error.
        reconciliation: { lastPassFinishedAt: lastPass?.finishedAt ?? null, mismatchesForThisRecord },
    };
}

app.post('/api/audit/tasks/:taskId', async (req, res) => {
    try {
        const { taskId } = req.params;
        const sigArgs = parseSignatureArgs(req.body);
        await proveAuditorViaDisclose(sigArgs, taskId, DISCLOSURE_FIELD_ENUM.ALL);
        const { keyIdFor } = await import('./signing.js');
        const verifiedSignerKeyId = Buffer.from(keyIdFor(sigArgs[0], sigArgs[1])).toString('hex');
        const payload = await auditorVerificationPayload(taskContentRecordId(taskId));
        res.json({ success: true, verifiedSignerKeyId, ...payload });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

app.post('/api/audit/project/members/:identityHash', async (req, res) => {
    try {
        const { identityHash } = req.params;
        const { proofTaskId } = req.body;
        if (!proofTaskId) {
            throw new HttpError(400, 'proofTaskId is required -- see this route\'s own comment above (no on-chain AUDITOR gate exists yet for member-access records, so an existing taskId is used to prove Role.AUDITOR instead)');
        }
        const sigArgs = parseSignatureArgs(req.body);
        await proveAuditorViaDisclose(sigArgs, proofTaskId, DISCLOSURE_FIELD_ENUM.REPORT_HASH);
        const { keyIdFor } = await import('./signing.js');
        const verifiedSignerKeyId = Buffer.from(keyIdFor(sigArgs[0], sigArgs[1])).toString('hex');
        const payload = await auditorVerificationPayload(memberContentRecordId(identityHash.toLowerCase()));
        res.json({ success: true, verifiedSignerKeyId, ...payload });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

app.post('/api/audit/project/info', async (req, res) => {
    try {
        const { proofTaskId } = req.body;
        if (!proofTaskId) {
            throw new HttpError(400, 'proofTaskId is required -- see POST /api/audit/project/members/:identityHash\'s comment above');
        }
        const sigArgs = parseSignatureArgs(req.body);
        await proveAuditorViaDisclose(sigArgs, proofTaskId, DISCLOSURE_FIELD_ENUM.REPORT_HASH);
        const { keyIdFor } = await import('./signing.js');
        const verifiedSignerKeyId = Buffer.from(keyIdFor(sigArgs[0], sigArgs[1])).toString('hex');
        const payload = await auditorVerificationPayload(projectInfoRecordId());
        res.json({ success: true, verifiedSignerKeyId, ...payload });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// Enumeration primitive (content-store.listRecordIds(), added for Task
// 29d's reconciliation job) exposed to a PROVEN auditor -- so an
// independent party doesn't have to already know every recordId up front
// to start pulling+verifying everything this project has ever recorded.
app.post('/api/audit/records', async (req, res) => {
    try {
        const { proofTaskId } = req.body;
        if (!proofTaskId) {
            throw new HttpError(400, 'proofTaskId is required -- see POST /api/audit/project/members/:identityHash\'s comment above');
        }
        const sigArgs = parseSignatureArgs(req.body);
        await proveAuditorViaDisclose(sigArgs, proofTaskId, DISCLOSURE_FIELD_ENUM.REPORT_HASH);
        const { keyIdFor } = await import('./signing.js');
        const verifiedSignerKeyId = Buffer.from(keyIdFor(sigArgs[0], sigArgs[1])).toString('hex');
        res.json({ success: true, verifiedSignerKeyId, recordIds: contentStore.listRecordIds() });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// ===============================
// ADD CONTRACTOR
// POST /api/contractors
// ===============================
// Now ADMIN-gated and signature-verified (previously: callable by anyone,
// with no caller identity at all, and the "contractor" was just a free-form
// name string). The vendor being whitelisted is identified by their own
// pubkey, not a chosen label -- their keyId is persistentHash(pubkey), the
// same derivation the submitTask caller-check uses.
// POST /api/contractors
//   { pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,   -- admin's signature
//     vendorPubKeyX, vendorPubKeyY }                  -- vendor being added
app.post('/api/contractors', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);
        const { vendorPubKeyX, vendorPubKeyY } = req.body;
        const vendorX = parseFieldDecimal(vendorPubKeyX, 'vendorPubKeyX');
        const vendorY = parseFieldDecimal(vendorPubKeyY, 'vendorPubKeyY');

        const result = await midnightClient.callCircuit(
            'addContractor', pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce, vendorX, vendorY
        );
        const { keyIdFor } = await import('./signing.js');
        const vendorKeyId = Buffer.from(keyIdFor(vendorX, vendorY)).toString('hex');
        res.json({ success: true, vendorKeyId, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// ===============================
// SUBMIT TASK
// POST /api/tasks
// ===============================
app.post('/api/tasks', async (req, res) => {
    try {
        const [pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce] = parseSignatureArgs(req.body);

        const taskData = req.body;
        // `!taskData[field]` would reject `status: 0` (PENDING, the status
        // most newly-submitted tasks actually have) as "missing" since 0 is
        // falsy -- check for presence, not truthiness.
        const requiredFields = ['taskId', 'segmentId', 'timestamp', 'status', 'reportHash'];
        for (const field of requiredFields) {
            if (taskData[field] === undefined || taskData[field] === null || taskData[field] === '') {
                throw new HttpError(400, `${field} is required`);
            }
        }

        const { randBytes, randHex } = parseRandParam(req.body.rand);

        // Circuit signature: submitTask(pubKeyX, pubKeyY, sigRx, sigRy, sigS,
        // nonce, taskId, segmentId, timestamp, status, reportHash,
        // measurementsHash, rand). The submitter's identity (callerKey) is
        // derived in-circuit from the verified pubkey, then checked against
        // approvedContractors -- there is no separate "contractorName" field
        // to pass anymore; whoever signs the request *is* the contractor
        // being checked.
        //
        // Task 29b: `measurementsHash` replaces the raw `measurements`
        // circuit argument -- `persistentCommit`/`persistentHash` both
        // reject any type containing `Opaque<"string">` (confirmed via a
        // real scratch compile, see contract/src/pipeline2.compact's
        // TaskCommitValue comment), so the raw string can never reach the
        // circuit's cryptography. Hashed here with the exact same
        // `contentHash` the caller's own signing step used (imported from
        // the one shared place, so the two can't drift) -- the raw string
        // itself still goes to the content store below, just never into
        // the circuit call.
        const { contentHash } = await import('./signing.js');
        const measurementsHash = contentHash(taskData.detailedMeasurements || '');

        const args = [
            pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce,
            stringToBytes32(taskData.taskId),
            stringToBytes32(taskData.segmentId),
            BigInt(taskData.timestamp),
            statusToEnum(taskData.status),
            stringToBytes32(taskData.reportHash),
            measurementsHash,
            randBytes,
        ];

        // Task 29c: instead of a direct, immediate midnightClient.
        // callCircuit() call, this enqueues into the durable commit queue
        // and awaits THIS write's own settlement -- which may batch with
        // any other writes that land in the same short debounce window
        // (commit-flush.js). Still resolves with the SAME `{private,
        // public}`-shaped CallResult a direct call would have returned
        // (confirmed structurally identical whether or not the call went
        // through a txCtx-scoped batch -- see commit-flush.js's own doc
        // comment), so every check below is unchanged from the direct-call
        // version of this handler.
        const { keyIdFor } = await import('./signing.js');
        const contractorId = Buffer.from(keyIdFor(pubKeyX, pubKeyY)).toString('hex');

        // Task 30: fast, off-chain pre-check -- before this write joins the
        // commit queue, re-run the SAME Schnorr-over-Jubjub signature+role
        // verification math contract/src/pipeline2.compact's submitTask
        // circuit runs on-chain, off-circuit (api-server/fast-verify.js) --
        // no proof, no chain round trip, just EC math plus a FRESH (not
        // shared-cache-TTL'd) ledger read. This ONLY gates whether the
        // PENDING_SETTLEMENT entry below is trustworthy enough to post --
        // every outcome, pass or fail, still proceeds to the real
        // enqueueAndAwaitSettlement call exactly as it did before this
        // task. See fast-verify.js's own module comment for why this
        // deliberately does NOT adopt the stronger "skip the real call on
        // a predicted failure" reading of the design conversation: that
        // would risk a false rejection for a legitimate caller whose
        // approval/role grant hasn't yet reached this fresh ledger read,
        // and would require fabricating a synthetic CallResult shape this
        // task never specified. A failure to even RUN the fast check
        // (no contract deployed yet, a transient indexer blip) degrades
        // the exact same way: no pending preview this time, nothing else
        // changes.
        let fastCheck;
        try {
            const ledgerState = await midnightClient.getLedgerState();
            fastCheck = fastVerify.fastCheckSubmitTask(args, ledgerState);
        } catch (err) {
            fastCheck = { outcome: 'unknown', reason: err.message };
        }

        const publicRecord = {
            taskId: taskData.taskId,
            segmentId: taskData.segmentId,
            contractorId,
            timestamp: String(taskData.timestamp),
            status: STATUS_LABEL[statusToEnum(taskData.status)] ?? taskData.status,
        };
        if (fastCheck.outcome === 'ok') {
            await sharedCache.setPending(taskCacheKey(taskData.taskId), publicRecord);
        }

        try {
            const { result, settlementTxRef } = await commitFlush.enqueueAndAwaitSettlement({
                recordId: taskContentRecordId(taskData.taskId),
                circuitName: 'submitTask',
                args,
                writerIdentity: contractorId,
            });

            // Task 6 (read-model cache, api-server/read-model.js): the
            // circuit cleanly returns `false` (not thrown) for "already
            // exists" and "caller not approved" -- only cache on an actual
            // `true`, or a rejected submit would poison the cache with a
            // task that was never really stored on-chain.
            const submitted = result.private?.result ?? result.public?.result;
            if (submitted === true) {
                readModel.recordSubmit(taskData.taskId, publicRecord);
                // Task 29a: append the FULL task content (public shape fields
                // + the private reportHash/measurements) as a NEW version in
                // the durable store. Unlike the shared-cache write-through
                // below (which only ever needs PublicTaskRecord's shape --
                // GET /api/tasks/:taskId's own response), this is the real
                // "move all content off the chain" store per
                // PRIVACY-ARCHITECTURE.md Section 3/10 -- it has to hold
                // everything that's business content today, including the
                // private fields, since 29b's eventual rewrite stops writing
                // any of this to the chain in plaintext at all. writerIdentity
                // is the submitting contractor's own verified keyId
                // (contractorId), the same identity approvedContractors.member()
                // just checked on-chain.
                // Task 29b: `explicitSalt: randHex` pins this version's salt
                // to the EXACT value just fed to `persistentCommit` on-chain
                // (`randBytes` above) -- without this, the store and the
                // chain would each hold a different, independently-generated
                // salt for the "same" write, and no later recompute could
                // ever match (Section 7/8).
                const newVersion = contentStore.appendVersion(taskContentRecordId(taskData.taskId), {
                    taskId: taskData.taskId,
                    segmentId: taskData.segmentId,
                    contractorId,
                    timestamp: String(taskData.timestamp),
                    status: STATUS_LABEL[statusToEnum(taskData.status)] ?? taskData.status,
                    reportHash: taskData.reportHash,
                    measurements: taskData.detailedMeasurements || '',
                }, contractorId, Date.now(), randHex);
                // Task 29c: the write above only ever runs once
                // enqueueAndAwaitSettlement() has already confirmed this exact
                // circuit call settled on-chain (settlementTxRef is real, not
                // a placeholder) -- so this content version's explicit
                // PENDING_SETTLEMENT -> SETTLED transition (29a's column,
                // Section 6 point 2) happens immediately, with the real tx
                // reference, rather than being left at its insert-time default
                // for anyone to later mistake for "still genuinely pending."
                contentStore.markSettled(taskContentRecordId(taskData.taskId), newVersion.version, settlementTxRef);
                // Task 22 point 1: write-through, not evict-then-re-fetch.
                // `publicRecord` above IS the complete PublicTaskRecord every
                // future reader of this taskId's own key will ever need --
                // this handler already paid the one real circuit call that
                // produced it, so SET it directly instead of DELeting the
                // entry and making the next reader (possibly a different
                // process with no local read-model entry at all) pay for a
                // real getTaskStatus call just to re-learn what this process
                // already knows. Replaces this call site's old
                // `derivedCache.invalidateAndCascade(taskCacheKey(...))` for
                // the task's OWN key -- see below for the part of that call
                // which still has to run.
                await sharedCache.writeThrough(taskCacheKey(taskData.taskId), publicRecord, { ttlMs: TASK_SHARED_CACHE_TTL_MS });
                // The derived-view cascade half of the old invalidateAndCascade
                // call still has to run on its own (point 1's write-through has
                // no equivalent for an AGGREGATE view -- see derived-cache.js's
                // Task 22 point 3 comment for why that's a background refresh,
                // not a write-through) -- then index this task's declared
                // pointer fields (contractorId/segmentId) into the generic
                // reverse-pointer index, config-driven by pointer-schema.js.
                // indexEntity() itself cascades anything cached that depended
                // on enumerating the relevant segment/contractor membership
                // set, so a derived view built BEFORE this task existed
                // correctly goes stale the moment a new task joins its segment
                // -- not just when an existing member's own content changes.
                // See derived-cache.js and reverse-index.js module comments for
                // the full mechanism.
                await derivedCache.invalidateDerivedDependents(taskCacheKey(taskData.taskId));
                await reverseIndex.indexEntity('task', taskData.taskId, { contractorId, segmentId: taskData.segmentId });
            }

            res.json({ success: true, result });
        } finally {
            // Task 30: clear the pending overlay once the real outcome is
            // known -- success (where writeThrough above already replaced
            // it with the real settled value, so this is strictly about
            // removing the now-redundant pending entry, not about
            // reverting to stale data) OR failure (where there is no
            // writeThrough, so this is the actual rollback: the pending
            // entry is simply gone and a passive reader's next cacheAside
            // call falls straight through to the real, unchanged settled
            // value or a miss -- see shared-cache.js's module comment for
            // why no separate "it failed" signal is needed). No-op (a
            // cheap DEL on an absent key) when the fast check above never
            // wrote a pending entry in the first place.
            await sharedCache.clearPending(taskCacheKey(taskData.taskId));
        }
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});

// ===============================
// GET TASK STATUS
// GET /api/tasks/:taskId
// ===============================
// NOTE: midnightClient.getPublicState() ignores its (field, key) args and
// just returns the raw ContractState wrapper -- useless for reading a
// specific task (see NOTES.md, "Task 4: GET /api/tasks/:taskId was
// unusable"). The compiled ledger() decoder in contract/src/pipeline2-out
// also returns `{}` unconditionally (a compiler-artifact gap, not
// something fixable here), so there's no cheap off-chain ledger read
// available either. Calling the contract's own getTaskStatus(taskId)
// circuit -- the same callCircuit() path every write endpoint already
// uses -- is the one path confirmed to work, at the cost of a real
// transaction (proof + block) just to do a read.
//
// Task 9: before any of that, check the SHARED cache (api-server/
// shared-cache.js) -- the first point of contact for every read, from every
// user, across every server process. A hit here is instant, zero DUST, and
// didn't require THIS process to have ever seen this taskId before (unlike
// Task 6's cache below it). A miss falls through to Task 6's existing
// per-process read-model cache (api-server/read-model.js) -- populated
// synchronously by this same server's own successful submitTask calls --
// and only then to the paid getTaskStatus transaction below, the ultimate
// correctness backstop this task deliberately never removes. Whichever of
// those two produces the real result gets written into the shared cache
// before responding, so the NEXT reader -- any user, any process -- gets
// the free hit. See shared-cache.js's module comment for the full
// cache-aside + write-invalidation + TTL design and NOTES.md ("Task 9") for
// the push-vs-pull write-detection design fork this chose between.
//
// `cacheAside`'s loadFn returns `null` for a genuine "not found" (translated
// from the generic decode error below) rather than throwing, specifically
// so cacheAside's "never cache a null" rule applies -- caching a 404 here
// would be wrong twice over: it would let a task that gets submitted a
// moment later keep 404ing until the TTL backstop happens to expire, and it
// would need its own separate invalidation-on-submit hook to not do that.
//
// Task 19: pulled out of the route handler as `loadTaskUncached` so the
// new derived-view endpoint below (GET /api/segments/:segmentId/tasks) can
// read individual tasks through the EXACT SAME per-task cache-aside path
// (readModel -> paid getTaskStatus fallback) instead of duplicating it --
// a derived view is "N of these single-task reads, assembled," not a
// different read primitive.
// Task 29b: `getTaskStatus` no longer returns `PublicTaskRecord` -- it
// returns the task's raw commitment (`Bytes<32>`), since the chain holds
// no plaintext at all anymore (contract/src/pipeline2.compact's
// getTaskStatus comment). This fallback can therefore no longer
// reconstruct segmentId/contractorId/timestamp/status for a taskId this
// process's own content store never saw (the per-process content-store
// limitation Task 29a's writeup flagged, Section 3 open point 2, now has
// a real, visible consequence instead of a theoretical one). Reports that
// honestly -- `contentUnavailable: true` plus the raw commitment hex --
// instead of fabricating field values or silently 404ing a task that
// genuinely exists on-chain. Rebuilding a real cross-process content-
// serving read API is Section 10's own explicitly deferred future work.
async function loadTaskUncached(taskId) {
    const cached = readModel.get(taskId);
    if (cached) return cached;

    try {
        const transaction = await midnightClient.callCircuit('getTaskStatus', stringToBytes32(taskId));
        // Where the circuit's return value actually lands has moved
        // around across SDK versions in this repo (see
        // api-server/server-backup.js for a prior, different shape)
        // -- check both known spots rather than assume.
        const commitment = transaction.private?.result ?? transaction.public?.result;
        if (!commitment) {
            throw new Error(`getTaskStatus returned no decodable result (keys: ${Object.keys(transaction).join(', ')})`);
        }
        return {
            taskId,
            segmentId: null,
            contractorId: null,
            timestamp: null,
            status: null,
            contentUnavailable: true,
            commitment: bytes32ToHex(commitment),
        };
    } catch (error) {
        // The map-lookup-on-missing-key failure surfaces as a
        // generic compact-runtime decode error ("expected a cell,
        // received null"), not a clean "not found" -- translate it
        // here so GUI/API callers get a normal 404 instead of a
        // scary 500, and so it's a return (not-cached), not a throw
        // (which would skip the shared-cache write for a result
        // that's never actually wrong to retry).
        if (/expected a cell, received null/i.test(error.message || '')) {
            return null;
        }
        throw error;
    }
}

// Task 19: the single-task cache-aside read, shared by GET
// /api/tasks/:taskId and by the derived segment view below. `track`, when
// supplied, is derived-cache.js's dependency-tagging callback -- the
// derived view passes it so this taskId's cache key gets tagged as a
// dependency of whatever derived result is being assembled; a plain
// single-task read passes nothing, since there's no derived result to tag.
async function readTaskCached(taskId, track) {
    if (track) track(taskCacheKey(taskId));
    return sharedCache.cacheAside(taskCacheKey(taskId), () => loadTaskUncached(taskId), { ttlMs: TASK_SHARED_CACHE_TTL_MS });
}

app.get('/api/tasks/:taskId', async (req, res) => {
    const { taskId } = req.params;
    try {
        // Task 29a: "current" is now a derived view (latest version) over
        // the new append-only content store -- read it first. This
        // returns ONLY the public shape (taskId/segmentId/contractorId/
        // timestamp/status), same as the old path below -- the stored
        // record also holds reportHash/measurements (see submitTask's
        // write-side comment), but this is the public, unauthenticated GET
        // every caller has always been able to reach, so the private
        // fields are deliberately never included here, same privacy
        // boundary the old getTaskStatus circuit (which only ever returned
        // pubData) already enforced.
        const stored = contentStore.getCurrent(taskContentRecordId(taskId));
        if (stored) {
            const { taskId: t, segmentId, contractorId, timestamp, status } = stored.value;
            return res.json({ taskId: t, segmentId, contractorId, timestamp, status });
        }

        // Fallback: no row in the new store yet for this taskId (e.g.
        // submitted before this task shipped) -- the old chain-backed
        // read path (shared cache -> read-model -> paid getTaskStatus
        // circuit call) stays fully intact, per this task's additive-only
        // scope.
        const { value: record, status: cacheStatus } = await readTaskCached(taskId);
        if (!record) {
            return res.status(404).json({ error: `Task "${taskId}" not found` });
        }
        // Task 30: surfaces whether this exact response came from the
        // PENDING_SETTLEMENT overlay -- a GUI or any other consumer needs
        // this to render its own "pending..." treatment, not just infer
        // it from timing. `undefined` (an absent `pending` key once
        // JSON-serialized) for the content-store-served branch above,
        // since that path only ever returns an already-SETTLED row by
        // construction (appendVersion only runs after real settlement).
        res.json({ ...record, pending: cacheStatus === 'PENDING_SETTLEMENT' });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// ===============================
// GET: every distinct segmentId ever used
// GET /api/segments
// ===============================
// Segment-ID autofill task (BACKLOG.md, confirmed 2026-12-14): `segmentId`
// has no existence check anywhere in pipeline2.compact -- there is no
// `Segment` ledger entity, so "every segment" is only ever discoverable by
// looking at what submitTask calls have actually used. This is a pure
// convenience list for a <datalist> suggestion, NOT a whitelist -- the
// contract still accepts any brand-new segmentId exactly as before (see
// vendor-console/public/page.js's _signAndSubmit, untouched by this task).
//
// Scans the content store directly rather than adding a new reverse-index
// Redis set: content-store is SQLite, append-only, and is this repo's own
// documented read source of truth (NOTES.md Section 5), so this list
// survives a Redis flush/restart the same way every other task record
// does, which a Redis-only set would not. Scale is a non-issue at this
// project's size (a handful of recordIds); no caching layer added.
app.get('/api/segments', (req, res) => {
    try {
        const segmentIds = new Set();
        for (const recordId of contentStore.listRecordIds()) {
            if (!recordId.startsWith('task:')) continue;
            const current = contentStore.getCurrent(recordId);
            if (current?.value?.segmentId) segmentIds.add(current.value.segmentId);
        }
        res.json({ segmentIds: [...segmentIds].sort() });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// ===============================
// GET DERIVED VIEW: every task in a segment
// GET /api/segments/:segmentId/tasks
// ===============================
// Task 19's concrete demonstration of cache-tagging for a derived
// (aggregate) view -- exactly the "admin graph built from N taskId reads"
// case BACKLOG.md's parked note and this task's brief describe. There is
// no on-chain or off-chain "list of taskIds in segment S" primitive to
// read directly; this assembles the view by (1) enumerating which taskIds
// are known to belong to segmentId via the generic reverse-pointer index
// (api-server/reverse-index.js, populated from submitTask's own
// segmentId field -- relationship type #1, a declared pointer field) and
// (2) reading each of those through the exact same per-task cache-aside
// path GET /api/tasks/:taskId uses.
//
// Both the membership-index key AND every individual taskId key are
// `track()`ed as this derived result's dependencies (see derived-cache.js
// module comment for why the membership key itself must be tracked too,
// not just the leaf records) -- so a later write to EITHER kind of key
// (a new task joining the segment, or an existing task's own cache entry
// being invalidated/cascaded, e.g. via its contractor's identityStatus
// flipping) correctly evicts this cached derived result, discovered
// lazily via the tags recorded the last time it was genuinely computed.
app.get('/api/segments/:segmentId/tasks', async (req, res) => {
    const { segmentId } = req.params;
    try {
        const { value: tasks, source } = await derivedCache.cacheAsideDerived(segmentTasksCacheKey(segmentId), async (track) => {
            track(reverseIndex.indexKey('segment', segmentId));
            const memberIds = await reverseIndex.membersOf('segment', segmentId);
            const taskIds = memberIds
                .filter((m) => m.startsWith('task:'))
                .map((m) => m.slice('task:'.length));

            const records = [];
            for (const taskId of taskIds) {
                const { value: record } = await readTaskCached(taskId, track);
                if (record) records.push(record);
            }
            return records;
        }, { ttlMs: TASK_SHARED_CACHE_TTL_MS });

        res.json({ segmentId, tasks: tasks ?? [], cacheSource: source });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// ===============================
// DEBUG: circuit call counts (Task 6 test instrumentation)
// GET /api/debug/circuit-calls
// ===============================
// How many times each circuit has actually been executed via
// midnightClient.callCircuit() on this process since startup. Lets the
// regression suite assert a read-model cache hit on GET /api/tasks/:taskId
// genuinely skipped a new getTaskStatus transaction, instead of just
// trusting that the response happened to look right.
app.get('/api/debug/circuit-calls', (req, res) => {
    res.json({
        circuitCalls: midnightClient.getCircuitCallCounts(),
        // Task 29c: count of real on-chain transactions submitted via the
        // batched flush mechanism -- DISTINCT from circuitCalls (one
        // flush transaction can carry several circuit calls). The "N
        // queued writes settled as fewer than N transactions" regression
        // check reads this field.
        flushTransactionCount: midnightClient.getFlushTransactionCount(),
    });
});

// ===============================
// DEBUG: commit-queue stats (Task 29c test instrumentation)
// GET /api/debug/commit-queue
// ===============================
// Counts by status (PENDING/SETTLED/FAILED_PERMANENT) in THIS process's
// own durable queue table -- lets the regression suite observe the
// PENDING_SETTLEMENT-style lifecycle (api-server/commit-queue.js's own
// status column) without reaching into the sqlite file directly, same
// debug-endpoint convention as /api/debug/content-store/:recordId/history.
app.get('/api/debug/commit-queue', (req, res) => {
    res.json({ commitQueue: commitFlush.getQueueStats() });
});

// ===============================
// DEBUG: shared-cache stats (Task 9 test instrumentation)
// GET /api/debug/shared-cache-stats
// ===============================
app.get('/api/debug/shared-cache-stats', (req, res) => {
    res.json({ sharedCache: sharedCache.getStats() });
});

// ===============================
// DEBUG: content-store version history (Task 29a test instrumentation)
// GET /api/debug/content-store/:recordId/history
// ===============================
// Deliberately a debug-only endpoint, NOT the real auditor access surface
// Section 8/Task 29e will build -- this exists so the regression suite can
// prove append-only behavior (every write adds a row, never destroys an
// earlier one; every version has its own unique salt) against a LIVE
// server process, without the test process needing direct access to that
// process's own sqlite file. `recordId` is taken as a literal path segment
// (e.g. "task:<taskId>", "project:info", "members:<identityHash>") -- same
// recordId values server.js's own write/read handlers use.
app.get('/api/debug/content-store/:recordId/history', (req, res) => {
    res.json({ recordId: req.params.recordId, history: contentStore.getHistory(req.params.recordId) });
});

// ===============================
// DEBUG: reconciliation job (Task 29d test instrumentation)
// GET  /api/debug/reconciliation           -- last pass + bounded history
// POST /api/debug/reconciliation/run-now   -- trigger an immediate pass and
//                                              return ITS result, rather than
//                                              making a test wait on the
//                                              scheduler's own interval.
// ===============================
app.get('/api/debug/reconciliation', (req, res) => {
    res.json({ lastResult: reconciliation.getLastResult(), history: reconciliation.getHistory() });
});
app.post('/api/debug/reconciliation/run-now', async (req, res) => {
    try {
        res.json(await reconciliation.runReconciliationPass());
    } catch (error) {
        console.error('Error:', error.message);
        res.status(mapCircuitError(error)).json({ error: error.message });
    }
});
// Test-only: simulates an out-of-band content-store corruption/tamper of a
// recordId's LATEST version, in place -- something no normal write path in
// this codebase can do (appendVersion always inserts a new row). Exists
// purely so the regression suite can prove the Task 29d reconciliation job
// actually detects this failure mode against a LIVE server, the same
// unauthenticated-debug-route convention every other /api/debug/* route
// here already uses (never a real production surface).
// Task 29f: optional `version` in the body targets a SPECIFIC historical
// version instead of the latest one (contentStore.tamperVersionForTests) --
// omitting it keeps this endpoint's original behavior (tamper the current/
// latest version) exactly as section 47 of the regression suite already
// exercises, unchanged.
app.post('/api/debug/content-store/:recordId/tamper', (req, res) => {
    if (req.body.version !== undefined) {
        res.json(contentStore.tamperVersionForTests(req.params.recordId, req.body.version, req.body.value));
    } else {
        res.json(contentStore.tamperLatestForTests(req.params.recordId, req.body.value));
    }
});

// Start server
//
// Initialization (including the deployed-address.json reconnect check --
// see api-server/deployed-address.js) runs to completion BEFORE the server
// starts accepting connections, so a stale/corrupt deployed-address.json
// (or any other startup problem) fails loudly and the process exits instead
// of silently coming up in a broken state. See NOTES.md ("Task 2:
// persisted contract address") for the full behavior and how to recover
// (REDEPLOY=true / --redeploy).
async function start() {
    try {
        await midnightClient.initialize();
    } catch (err) {
        console.error(`\n❌ Startup failed: ${err.message}\n`);
        process.exit(1);
    }

    // Task 29c: wire the durable commit queue's flush orchestration to
    // THIS process's own already-initialized wallet/contract connection --
    // see commit-flush.js's own header comment for why this is dependency
    // injection (tests/commit-queue.mjs exercises the orchestration logic
    // against a fake chain backend) rather than commit-flush.js importing
    // midnightClient directly.
    commitFlush.configureCommitFlush({
        callCircuitsBatched: (items) => midnightClient.callCircuitsBatched(items),
        getBalances: () => midnightClient.getBalances(),
        getDustCapAndRate: () => midnightClient.getDustCapAndRate(),
    });

    // Task 29d: same dependency-injection shape as commitFlush.configureCommitFlush
    // above. Starts immediately (its own first tick is a no-op when the
    // content store is still empty / no contract deployed yet -- see
    // reconciliation.js's own guard) and keeps running on a schedule for
    // the lifetime of this process, per Section 7's "has to actually run
    // on a schedule" requirement.
    reconciliation.configureReconciliation({
        getLedgerState: () => midnightClient.getLedgerState(),
        // Task 29f: full-history reconciliation -- every non-current
        // SETTLED version gets checked against ITS OWN settlement
        // transaction instead of the live ledger slot.
        getLedgerStateAtTx: (settlementTxRef) => midnightClient.getLedgerStateAtTx(settlementTxRef),
    });
    reconciliation.startReconciliationScheduler();

    app.listen(PORT, HOST, () => {
        console.log(`🚀 Pipeline Audit API listening on http://${HOST}:${PORT}`);
        console.log(`   POST /api/deploy to deploy contract`);
        console.log(`   POST /api/contractors to add a vendor to the whitelist (ADMIN-signed)`);
        console.log(`   POST /api/tasks to submit task (contractor-signed)`);
        console.log(`   GET  /api/tasks/:taskId to read status`);
        console.log(`   POST /api/admin/bootstrap to grant the first ADMIN (one-time, self-signed)`);
        console.log(`   POST /api/roles to onboard a user with a role (ADMIN-signed)`);
        console.log(`   POST /api/tasks/:taskId/disclose to view private task details (AUDITOR-signed)`);
        console.log(`   POST /api/audit/tasks/:taskId | /api/audit/project/members/:identityHash | /api/audit/project/info | /api/audit/records`);
        console.log(`        -- auditor content-access + independent-verification surface (AUDITOR-signed; Task 29e, PRIVACY-ARCHITECTURE.md Section 8)`);
        console.log(`   POST /api/onboarding/propose to propose a new user (HR-signed); POST /api/onboarding/approve to grant it (ADMIN-signed)`);
        console.log(`   All identity-bearing endpoints require a Schnorr-over-Jubjub signature --`);
        console.log(`   see api-server/signing.js and NOTES.md ("Task 1: signature scheme").`);
        console.log(`   DEBUG_MODE=${process.env.DEBUG_MODE === '1' ? '1 -- /api/debug/* routes ENABLED (dev/demo only)' : 'unset -- /api/debug/* routes 404 (deployed-safe default)'}`);
        if (midnightClient.contractAddress) {
            console.log(`   🔗 Using contract: ${midnightClient.contractAddress}`);
        } else {
            console.log(`   ℹ️  No deployed contract yet -- call POST /api/deploy first.`);
        }
        console.log(`✅ Startup complete.`);
    });
}

start();
