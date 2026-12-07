// api-server/content-store.js
//
// Task 29a (BACKLOG.md, PRIVACY-ARCHITECTURE.md Section 3): the new durable,
// versioned, APPEND-ONLY store for real business content. This is the
// "regular database (not the chain, not Redis)" Section 3 describes as the
// real system of record going forward -- every write creates a NEW row,
// never an UPDATE in place, so "proveably unchanged at the time of audit"
// stays checkable against history, not just current state.
//
// This task does NOT touch contract/circuit code (that's 29b) and does NOT
// build the settlement queue (29c) -- this module only owns the store
// itself: schema, append, and the two read shapes (current = latest
// version; history = every version). `settlementState` starts every row at
// 'PENDING_SETTLEMENT' as a placeholder default (Section 6 point 2); 29c is
// what will ever transition a row to 'SETTLED' and fill in a real
// `settlementTxRef`. Nothing here flips that state.
//
// Why node:sqlite, not a new npm dependency: /home/claudekaren/projects/
// CLAUDE.md's checked-in project rules block package.json modifications
// without human approval, and this is an unattended overnight run with no
// human to ask -- the exact same constraint api-server/shared-cache.js's
// own module comment documents (which is why THAT module hand-rolls a RESP
// client instead of pulling in `redis`/`ioredis`). `node:sqlite` ships
// built into the Node runtime already in use here (confirmed via
// `node --version` -> v24.21.0, and `node -e "require('node:sqlite')"`
// resolving cleanly) -- zero new dependency, and it gives this module the
// thing a hand-rolled flat-file append log would not: an index-backed
// "latest version per recordId" query and a real UNIQUE(recordId, version)
// constraint enforced by the engine itself, not by application code hoping
// it never races itself.
//
// Concurrency note: every row is written by a single atomic
// `INSERT ... SELECT ... COALESCE(MAX(version), 0) + 1 ... WHERE recordId = ?`
// statement -- one SQL statement, so SQLite's own per-statement atomicity
// handles the "what's the next version number" race within a single
// connection for free, with no separate counter table to keep in sync.
// Across OS processes sharing the same on-disk file (this api-server runs
// as multiple processes in this project's three-party demo/tests), SQLite's
// file-level locking serializes concurrent writers; `busy_timeout` below
// makes a writer that loses that race wait and retry instead of throwing
// SQLITE_BUSY immediately. This is the same "small enough surface to get
// right" philosophy shared-cache.js's module comment describes for its own
// hand-rolled RESP client -- this PoC's write volume is nowhere near where
// SQLite's single-writer model would become the bottleneck.
//
// Salt discipline (Section 4): every appendVersion() call generates a FRESH
// crypto.randomBytes(32) salt, stored in that same row, never reused across
// versions and never derived from any master key or from the value itself.
// Losing a salt is equivalent in severity to losing the value it protects,
// per Section 4 -- there is deliberately no "regenerate the salt from X"
// recovery path anywhere in this module.

import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Durable by default: a real file under this package, not an in-memory
// store that evaporates on restart (Section 3's whole point -- this is the
// system of record now, not a disposable cache). Tests/throwaway server
// instances override this via CONTENT_STORE_DB_PATH (see
// tests/lib/spawn-server.mjs) so repeated runs don't pile up into one
// ever-growing shared file, and the module-level unit suite
// (tests/content-store.mjs) uses the literal ':memory:' override for
// fully isolated, zero-filesystem-footprint runs.
const DEFAULT_DB_PATH = path.join(__dirname, 'data', 'content-store.sqlite');

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS content_versions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    recordId        TEXT NOT NULL,
    version         INTEGER NOT NULL,
    value           TEXT NOT NULL,
    salt            TEXT NOT NULL,
    writerIdentity  TEXT NOT NULL,
    writtenAt       INTEGER NOT NULL,
    settlementState TEXT NOT NULL DEFAULT 'PENDING_SETTLEMENT',
    settlementTxRef TEXT,
    UNIQUE(recordId, version)
);
CREATE INDEX IF NOT EXISTS idx_content_versions_current ON content_versions(recordId, version DESC);
`;

const VALID_SETTLEMENT_STATES = new Set(['PENDING_SETTLEMENT', 'SETTLED']);

function freshSalt() {
    // 32 bytes, CSPRNG, per Section 4 -- same primitive
    // api-server/signing.js already trusts for its own key-material
    // randomness (crypto.randomBytes), not a hand-rolled PRNG.
    return crypto.randomBytes(32).toString('hex');
}

function rowToRecord(row) {
    if (!row) return null;
    return {
        recordId: row.recordId,
        version: Number(row.version),
        value: JSON.parse(row.value),
        salt: row.salt,
        writerIdentity: row.writerIdentity,
        writtenAt: Number(row.writtenAt),
        settlementState: row.settlementState,
        settlementTxRef: row.settlementTxRef ?? null,
    };
}

// Factory, so tests can get a fully isolated store (':memory:', or their
// own scratch file) without touching the module-level singleton below --
// same "factory + convenience singleton" shape this module's callers (the
// route handlers in server.js) don't have to know about; they only ever
// import the plain functions.
export function createContentStore(dbPath = process.env.CONTENT_STORE_DB_PATH || DEFAULT_DB_PATH) {
    if (dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    const db = new DatabaseSync(dbPath);
    // WAL: readers don't block the (rare, PoC-scale) concurrent writer.
    // busy_timeout: a writer that loses the file-lock race waits and
    // retries instead of throwing SQLITE_BUSY immediately -- see this
    // module's own comment above on cross-process concurrency.
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(SCHEMA_SQL);

    const insertStmt = db.prepare(`
        INSERT INTO content_versions (recordId, version, value, salt, writerIdentity, writtenAt, settlementState)
        SELECT ?, COALESCE(MAX(version), 0) + 1, ?, ?, ?, ?, 'PENDING_SETTLEMENT'
        FROM content_versions WHERE recordId = ?
    `);
    const currentStmt = db.prepare(`
        SELECT * FROM content_versions WHERE recordId = ? ORDER BY version DESC LIMIT 1
    `);
    const versionStmt = db.prepare(`
        SELECT * FROM content_versions WHERE recordId = ? AND version = ?
    `);
    const historyStmt = db.prepare(`
        SELECT * FROM content_versions WHERE recordId = ? ORDER BY version ASC
    `);
    const recordIdsStmt = db.prepare(`
        SELECT DISTINCT recordId FROM content_versions ORDER BY recordId ASC
    `);
    const setSettlementStmt = db.prepare(`
        UPDATE content_versions SET settlementState = ?, settlementTxRef = ?
        WHERE recordId = ? AND version = ?
    `);

    // Appends a NEW version row for `recordId` -- never touches, never
    // overwrites, any prior row for that recordId. `value` is any
    // JSON-serializable business content (a plain object, per this task's
    // call sites in server.js); `writerIdentity` is the verified caller's
    // own keyId (hex), the same identity every write already authenticates
    // via verifySignedCaller on-chain -- this is NOT a caller-chosen label.
    // Returns the freshly-inserted row (i.e. the new "current").
    //
    // Task 29b: `explicitSalt` (optional, 64-char hex) lets a caller pin
    // this version's salt instead of letting this function generate its
    // own fresh one. This is NOT a weakening of Section 4's "fresh CSPRNG
    // salt per version" rule -- the salt is still a fresh CSPRNG output
    // every time, it's just generated by api-server/signing.js's
    // `resolveRand` (same crypto.randomBytes(32) primitive, same
    // never-reused-never-derived discipline) BEFORE this call, because the
    // salt now has to be the exact same value fed to
    // `persistentCommit(value, rand)` on-chain -- signing happens
    // client-side, before this server-side append, so the salt has to be
    // decided at sign time, not at store-write time. Every one of 29b's
    // three content-committing write paths (submitTask/setMemberAccess/
    // setProjectInfo) now supplies this; omitting it (every other
    // recordId namespace, and this module's own unit suite) keeps 29a's
    // original self-generated-salt behavior exactly as it was.
    function appendVersion(recordId, value, writerIdentity, writtenAt = Date.now(), explicitSalt = undefined) {
        if (!recordId || typeof recordId !== 'string') {
            throw new Error('appendVersion: recordId must be a non-empty string');
        }
        if (!writerIdentity || typeof writerIdentity !== 'string') {
            throw new Error('appendVersion: writerIdentity must be a non-empty string (the verified caller keyId)');
        }
        if (explicitSalt !== undefined && !/^[0-9a-fA-F]{64}$/.test(explicitSalt)) {
            throw new Error(`appendVersion: explicitSalt must be a 64-char hex string, got "${explicitSalt}"`);
        }
        const salt = explicitSalt !== undefined ? explicitSalt.toLowerCase() : freshSalt();
        const serializedValue = JSON.stringify(value);
        const result = insertStmt.run(recordId, serializedValue, salt, writerIdentity, writtenAt, recordId);
        if (Number(result.changes) !== 1) {
            // Should be unreachable -- the INSERT...SELECT always produces
            // exactly one computed row to insert -- but fail loudly rather
            // than silently return a stale "current" if it ever isn't.
            throw new Error(`appendVersion: expected to insert exactly 1 row for recordId "${recordId}", inserted ${result.changes}`);
        }
        return getCurrent(recordId);
    }

    // "Current" as a derived view: the latest version row for `recordId`,
    // computed the same way every time (ORDER BY version DESC LIMIT 1) --
    // never a separately-maintained "current" column that could drift from
    // the append-only log it's supposedly summarizing. Returns null if
    // `recordId` has no rows at all (the "never written under this store
    // yet" case server.js's read paths fall back on).
    function getCurrent(recordId) {
        return rowToRecord(currentStmt.get(recordId));
    }

    // A specific historical version -- the "what did this record say right
    // after write #4" query Section 3 names as the actual reason this has
    // to be append-only, not just a nice property. Returns null if that
    // exact (recordId, version) pair was never written.
    function getVersion(recordId, version) {
        return rowToRecord(versionStmt.get(recordId, Number(version)));
    }

    // Every version ever written for `recordId`, oldest first -- the full
    // audit trail. Used by tests to prove append-only behavior (a new
    // write never destroys/mutates an older row) and will be what 29d's
    // reconciliation job and 29e's auditor surface read from directly.
    function getHistory(recordId) {
        return historyStmt.all(recordId).map(rowToRecord);
    }

    // Task 29d: every distinct recordId this store has ever seen a write
    // for -- the enumeration primitive the reconciliation job needs to
    // know WHICH records to recompute/check at all (29a/29b never needed
    // this; every prior caller already knew the exact recordId it wanted).
    function listRecordIds() {
        return recordIdsStmt.all().map((row) => row.recordId);
    }

    // 29c's own job to actually CALL this (this task only populates the
    // 'PENDING_SETTLEMENT' placeholder default on every insert, per the
    // task brief) -- included now so 29c doesn't also have to touch this
    // module's schema/statement set, only wire up the caller. Exported
    // from createContentStore (not the module singleton helpers below)
    // since nothing in 29a's own scope calls it; kept here rather than
    // left for 29c to add later so the full settlement-state lifecycle
    // this column exists for is visible in one place.
    function markSettled(recordId, version, settlementTxRef) {
        const result = setSettlementStmt.run('SETTLED', settlementTxRef, recordId, Number(version));
        if (Number(result.changes) !== 1) {
            throw new Error(`markSettled: no row found for recordId "${recordId}" version ${version}`);
        }
        return getVersion(recordId, version);
    }

    // Test-only: overwrites the LATEST version's `value` column in place --
    // something no normal call site in this module can do (appendVersion
    // always inserts a NEW row; there is no UPDATE-in-place anywhere else
    // in this file). Exists to let the Task 29d regression suite simulate
    // an out-of-band corruption/tamper against a LIVE server over HTTP
    // (server.js's own debug-only POST /api/debug/content-store/:recordId/
    // tamper), the same failure mode tests/reconciliation.mjs's module
    // suite already proves detection of via direct sqlite access.
    function tamperLatestForTests(recordId, value) {
        const current = getCurrent(recordId);
        if (!current) throw new Error(`tamperLatestForTests: no row found for recordId "${recordId}"`);
        const result = db.prepare(`UPDATE content_versions SET value = ? WHERE recordId = ? AND version = ?`)
            .run(JSON.stringify(value), recordId, current.version);
        if (Number(result.changes) !== 1) throw new Error(`tamperLatestForTests: expected to update 1 row, updated ${result.changes}`);
        return getVersion(recordId, current.version);
    }

    // Task 29f: generalizes tamperLatestForTests above to an ARBITRARY
    // version, not just the current one -- needed to simulate the exact
    // failure mode this task exists to catch (a non-current,
    // already-settled row tampered at rest) and prove the new pass
    // detects it. Same "no normal write path can do this" caveat as
    // tamperLatestForTests: appendVersion never updates an existing row,
    // this function exists solely for test fixtures.
    function tamperVersionForTests(recordId, version, value) {
        const row = getVersion(recordId, version);
        if (!row) throw new Error(`tamperVersionForTests: no row found for recordId "${recordId}" version ${version}`);
        const result = db.prepare(`UPDATE content_versions SET value = ? WHERE recordId = ? AND version = ?`)
            .run(JSON.stringify(value), recordId, Number(version));
        if (Number(result.changes) !== 1) throw new Error(`tamperVersionForTests: expected to update 1 row, updated ${result.changes}`);
        return getVersion(recordId, version);
    }

    function close() {
        db.close();
    }

    return {
        appendVersion, getCurrent, getVersion, getHistory, listRecordIds, markSettled,
        tamperLatestForTests, tamperVersionForTests, close, _db: db,
    };
}

// ===========================================================================
// Module-level singleton -- same convention as shared-cache.js/read-model.js
// (plain exported functions over module-scope state, not a class instance
// every caller has to construct and pass around). server.js's route
// handlers import these directly.
// ===========================================================================
let singleton = null;
function store() {
    return singleton ??= createContentStore();
}

export function appendVersion(recordId, value, writerIdentity, writtenAt, explicitSalt) {
    return store().appendVersion(recordId, value, writerIdentity, writtenAt, explicitSalt);
}

export function getCurrent(recordId) {
    return store().getCurrent(recordId);
}

export function getVersion(recordId, version) {
    return store().getVersion(recordId, version);
}

export function getHistory(recordId) {
    return store().getHistory(recordId);
}

export function listRecordIds() {
    return store().listRecordIds();
}

export function markSettled(recordId, version, settlementTxRef) {
    return store().markSettled(recordId, version, settlementTxRef);
}

export function tamperLatestForTests(recordId, value) {
    return store().tamperLatestForTests(recordId, value);
}

export function tamperVersionForTests(recordId, version, value) {
    return store().tamperVersionForTests(recordId, version, value);
}

export { VALID_SETTLEMENT_STATES };

// Test-only: closes and drops the singleton so the NEXT call re-reads
// CONTENT_STORE_DB_PATH from the environment (e.g. a test that changes it
// between cases) instead of reusing whatever connection was opened first.
export function _resetSingletonForTests() {
    if (singleton) singleton.close();
    singleton = null;
}
