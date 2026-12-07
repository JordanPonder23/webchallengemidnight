// api-server/commit-queue.js
//
// Task 29c (BACKLOG.md, PRIVACY-ARCHITECTURE.md Section 6): the durable
// pending-commitment queue. Section 6 point 1 is explicit and load-bearing:
// "The pending-commitment queue must be a durable DB table, not
// Redis-only" -- a Redis failure would silently LOSE commitments that were
// never anchored, which is exactly the "silently un-anchored" risk this
// whole design exists to eliminate. Same `node:sqlite` engine and the same
// "no new npm dependency" constraint content-store.js's own header comment
// already documents (CLAUDE.md blocks package.json changes without human
// approval, and this is an unattended overnight run).
//
// What this module owns: the queue table itself (enqueue, read-pending,
// mark-settled, mark-permanently-failed, schedule-a-retry, refresh-ctime-
// for-grace-period-resubmit) and nothing about WHEN or HOW to actually call
// the chain -- that orchestration (the DUST decision rule, the batched
// `withContractScopedTransaction` flush, the shrink-on-partial-failure
// retry) lives in commit-flush.js, which is this module's only real
// caller. Same separation content-store.js (storage) / server.js
// (orchestration) already established for Task 29a/29b.
//
// Every queued row holds the FULL circuit call arguments (not just a
// recordId/version pointer into content-store.js) -- unlike a content
// version, a circuit call's signature/nonce/commitment-salt arguments
// cannot be reconstructed from the content store alone, so they have to be
// durable here too. `encodeArgs`/`decodeArgs` below round-trip the mixed
// bigint/Uint8Array/number argument lists this contract's circuits take
// through sqlite's plain-TEXT column.

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_DB_PATH = path.join(__dirname, 'data', 'commit-queue.sqlite');

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS pending_commits (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    recordId        TEXT NOT NULL,
    circuitName     TEXT NOT NULL,
    argsJson        TEXT NOT NULL,
    writerIdentity  TEXT NOT NULL,
    enqueuedAt      INTEGER NOT NULL,
    ctime           INTEGER NOT NULL,
    status          TEXT NOT NULL DEFAULT 'PENDING',
    attempts        INTEGER NOT NULL DEFAULT 0,
    nextRetryAt     INTEGER,
    settlementTxRef TEXT,
    lastError       TEXT
);
CREATE INDEX IF NOT EXISTS idx_pending_commits_status ON pending_commits(status, id);
`;

const VALID_STATUSES = new Set(['PENDING', 'SETTLED', 'FAILED_PERMANENT']);

// ---------------------------------------------------------------------
// Argument encoding -- circuit args are a mix of bigint (Field/Uint<64>),
// Uint8Array (Bytes<32>), and plain number (the Status/AccessLevel enum
// args, which api-server/server.js's statusToEnum()/levelToEnum() already
// produce as plain JS numbers, confirmed by reading those call sites).
// JSON can serialize none of bigint or Uint8Array directly, so every arg
// is tagged on the way in and untagged on the way out -- this is the ONLY
// place in this module that needs to know the shape of a circuit argument.
// ---------------------------------------------------------------------
function encodeArg(v) {
    if (typeof v === 'bigint') return { t: 'bigint', v: v.toString() };
    if (v instanceof Uint8Array) return { t: 'bytes', v: Buffer.from(v).toString('hex') };
    if (typeof v === 'number') return { t: 'num', v };
    if (typeof v === 'boolean') return { t: 'bool', v };
    throw new Error(`commit-queue: cannot serialize circuit arg of type ${typeof v} (value: ${String(v)})`);
}

function decodeArg(entry) {
    switch (entry.t) {
        case 'bigint': return BigInt(entry.v);
        case 'bytes': return new Uint8Array(Buffer.from(entry.v, 'hex'));
        case 'num': return entry.v;
        case 'bool': return entry.v;
        default: throw new Error(`commit-queue: unknown encoded arg tag "${entry.t}"`);
    }
}

export function encodeArgs(args) {
    return JSON.stringify(args.map(encodeArg));
}

export function decodeArgs(argsJson) {
    return JSON.parse(argsJson).map(decodeArg);
}

function rowToRecord(row) {
    if (!row) return null;
    return {
        id: Number(row.id),
        recordId: row.recordId,
        circuitName: row.circuitName,
        args: decodeArgs(row.argsJson),
        writerIdentity: row.writerIdentity,
        enqueuedAt: Number(row.enqueuedAt),
        ctime: Number(row.ctime),
        status: row.status,
        attempts: Number(row.attempts),
        nextRetryAt: row.nextRetryAt === null ? null : Number(row.nextRetryAt),
        settlementTxRef: row.settlementTxRef ?? null,
        lastError: row.lastError ?? null,
    };
}

export function createCommitQueue(dbPath = process.env.COMMIT_QUEUE_DB_PATH || DEFAULT_DB_PATH) {
    if (dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(SCHEMA_SQL);

    const insertStmt = db.prepare(`
        INSERT INTO pending_commits (recordId, circuitName, argsJson, writerIdentity, enqueuedAt, ctime, status)
        VALUES (?, ?, ?, ?, ?, ?, 'PENDING')
    `);
    const getByIdStmt = db.prepare(`SELECT * FROM pending_commits WHERE id = ?`);
    const pendingBatchStmt = db.prepare(`
        SELECT * FROM pending_commits
        WHERE status = 'PENDING' AND (nextRetryAt IS NULL OR nextRetryAt <= ?)
        ORDER BY id ASC
        LIMIT ?
    `);
    const settleStmt = db.prepare(`
        UPDATE pending_commits SET status = 'SETTLED', settlementTxRef = ?, lastError = NULL WHERE id = ?
    `);
    const failPermanentStmt = db.prepare(`
        UPDATE pending_commits SET status = 'FAILED_PERMANENT', lastError = ? WHERE id = ?
    `);
    const scheduleRetryStmt = db.prepare(`
        UPDATE pending_commits SET attempts = attempts + 1, nextRetryAt = ?, lastError = ? WHERE id = ?
    `);
    const refreshCtimeStmt = db.prepare(`
        UPDATE pending_commits SET ctime = ?, attempts = attempts + 1, nextRetryAt = NULL, lastError = ? WHERE id = ?
    `);
    const statsStmt = db.prepare(`SELECT status, COUNT(*) as n FROM pending_commits GROUP BY status`);

    // Enqueues one circuit call for later batched settlement. `args` is the
    // EXACT positional argument list the circuit itself takes (the same
    // list server.js used to pass straight into midnightClient.callCircuit
    // before this task) -- commit-flush.js replays these verbatim via
    // `contract.callTx[circuitName](txCtx, ...args)`. `recordId` is the
    // content-store recordId this write is FOR (e.g. `task:<taskId>`) --
    // purely informational/debuggable here (commit-flush.js is what
    // actually calls contentStore.appendVersion/markSettled once this
    // settles); this module never touches content-store.js directly, same
    // separation-of-concerns content-store.js's own header already
    // establishes for itself vs server.js.
    function enqueue(recordId, circuitName, args, writerIdentity, now = Date.now()) {
        if (!recordId || typeof recordId !== 'string') {
            throw new Error('enqueue: recordId must be a non-empty string');
        }
        if (!circuitName || typeof circuitName !== 'string') {
            throw new Error('enqueue: circuitName must be a non-empty string');
        }
        if (!writerIdentity || typeof writerIdentity !== 'string') {
            throw new Error('enqueue: writerIdentity must be a non-empty string');
        }
        const argsJson = encodeArgs(args);
        const result = insertStmt.run(recordId, circuitName, argsJson, writerIdentity, now, now);
        return rowToRecord(getByIdStmt.get(Number(result.lastInsertRowid)));
    }

    // Every PENDING row eligible to be attempted RIGHT NOW (no retry delay
    // still in effect), oldest-enqueued-first -- FIFO matters here: a
    // given signer's nonce stream is strictly increasing (Replay defense,
    // see NOTES.md "Task 1"), and this queue is the only thing deciding
    // the ORDER circuit calls actually reach the chain in, so preserving
    // enqueue order preserves nonce order automatically, with no separate
    // per-signer bookkeeping needed.
    function getPendingBatch(limit = 50, now = Date.now()) {
        return pendingBatchStmt.all(now, limit).map(rowToRecord);
    }

    function getById(id) {
        return rowToRecord(getByIdStmt.get(Number(id)));
    }

    // PERMANENT_FAIL (Section 6's decision rule) or a deterministic assert
    // failure inside a flush attempt (e.g. a forged signature, a non-admin
    // caller) -- this identity/call will never succeed as-is. Distinct
    // from scheduleRetry: this status is terminal, nothing will ever pick
    // this row up again.
    function markFailedPermanent(id, reason) {
        const result = failPermanentStmt.run(String(reason), Number(id));
        if (Number(result.changes) !== 1) throw new Error(`markFailedPermanent: no row with id ${id}`);
        return getById(id);
    }

    // The real on-chain settlement -- settlementTxRef is the real tx hash
    // from the batch's FinalizedCallTxData, same value commit-flush.js
    // will also pass to contentStore.markSettled() for this row's
    // corresponding content version. Row stays queryable (status=SETTLED)
    // rather than being deleted -- this table IS the audit trail of "what
    // got queued, when, and when it actually landed," not a disposable
    // scratch buffer.
    function markSettled(id, settlementTxRef) {
        const result = settleStmt.run(String(settlementTxRef), Number(id));
        if (Number(result.changes) !== 1) throw new Error(`markSettled: no row with id ${id}`);
        return getById(id);
    }

    // DUST-insufficient-but-recoverable (Section 6's RETRY branch): stays
    // PENDING, but ineligible for getPendingBatch() until nextRetryAt.
    function scheduleRetry(id, nextRetryAt, reason) {
        const result = scheduleRetryStmt.run(Number(nextRetryAt), String(reason), Number(id));
        if (Number(result.changes) !== 1) throw new Error(`scheduleRetry: no row with id ${id}`);
        return getById(id);
    }

    // The dust_grace_period hard-fail path (Section 6): a stale row's
    // `ctime` is advanced to `now` and it's made immediately eligible again
    // (nextRetryAt cleared) -- this is explicitly NOT scheduleRetry's
    // balance-based delay (a grace-period rejection is not a balance
    // problem; the SAME balance that just failed on an old ctime may
    // succeed instantly on a fresh one).
    function refreshCtime(id, now = Date.now(), reason = 'ctime refreshed after dust_grace_period rejection') {
        const result = refreshCtimeStmt.run(now, String(reason), Number(id));
        if (Number(result.changes) !== 1) throw new Error(`refreshCtime: no row with id ${id}`);
        return getById(id);
    }

    function getStats() {
        const stats = { PENDING: 0, SETTLED: 0, FAILED_PERMANENT: 0 };
        for (const row of statsStmt.all()) {
            stats[row.status] = Number(row.n);
        }
        return stats;
    }

    function close() {
        db.close();
    }

    return {
        enqueue, getPendingBatch, getById, markSettled, markFailedPermanent,
        scheduleRetry, refreshCtime, getStats, close, _db: db,
    };
}

// Module-level singleton, same convention as content-store.js/
// shared-cache.js/read-model.js -- server.js's route handlers and
// commit-flush.js's background loop both import these plain functions,
// never construct their own queue instance.
let singleton = null;
function queue() {
    return singleton ??= createCommitQueue();
}

export function enqueue(recordId, circuitName, args, writerIdentity, now) {
    return queue().enqueue(recordId, circuitName, args, writerIdentity, now);
}
export function getPendingBatch(limit, now) {
    return queue().getPendingBatch(limit, now);
}
export function getById(id) {
    return queue().getById(id);
}
export function markSettled(id, settlementTxRef) {
    return queue().markSettled(id, settlementTxRef);
}
export function markFailedPermanent(id, reason) {
    return queue().markFailedPermanent(id, reason);
}
export function scheduleRetry(id, nextRetryAt, reason) {
    return queue().scheduleRetry(id, nextRetryAt, reason);
}
export function refreshCtime(id, now, reason) {
    return queue().refreshCtime(id, now, reason);
}
export function getStats() {
    return queue().getStats();
}

export { VALID_STATUSES };

// Test-only: see content-store.js's _resetSingletonForTests for why this
// exists -- a test that overrides COMMIT_QUEUE_DB_PATH between cases needs
// the NEXT call to re-read the env var, not reuse the first connection.
export function _resetSingletonForTests() {
    if (singleton) singleton.close();
    singleton = null;
}
