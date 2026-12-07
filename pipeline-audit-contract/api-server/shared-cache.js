// api-server/shared-cache.js
//
// Task 9: read-model v1 -- a shared, write-invalidated cache layer in front
// of EVERY read, for EVERY user, across ALL api-server processes (admin,
// vendor, auditor, and whatever Task 12's HR process adds). Task 6's
// read-model.js cache is deliberately v0: in-memory, per-process, populated
// only from that process's own writes -- fine for a demo, not fine for real
// read volume, where the actual win is many readers sharing one cached copy
// of data only one of them ever had to pay to fetch.
//
// Why Redis, but no new npm dependency: a shared cache needs a process
// reachable from all server processes concurrently, which an in-memory Map
// or a sqlite file is not (see BACKLOG.md's old, narrower Task 9 scope,
// which this task explicitly supersedes). Redis is the natural fit and is
// already running as a local podman container (see
// tests/lib/orchestrate.mjs's ensureRedisUp(), same cold-start philosophy as
// the Midnight stack). This module talks to it over a hand-rolled minimal
// RESP client using only Node's built-in `net` -- NOT the `redis`/`ioredis`
// npm packages -- because /home/claudekaren/projects/CLAUDE.md's checked-in
// project rules block package.json modifications without human approval,
// and this is an unattended overnight run with no human to ask. Only four
// commands are ever needed (PING, GET, SET ... PX ..., DEL), which is a
// small enough slice of RESP to hand-roll correctly and cheaply avoids the
// conflict entirely rather than working around it.
//
// Design (cache-aside + write-invalidation + TTL backstop -- see NOTES.md,
// "Task 9" for the full writeup of the push-vs-pull design fork this picks
// between):
//   - cacheAside(key, loadFn, {ttlMs}): shared-cache GET first (instant,
//     zero DUST on a hit). Miss -> run loadFn (the caller's own fallback
//     chain -- Task 6's per-process cache, then the paid circuit call as the
//     ultimate correctness backstop, never removed) -> write whatever real
//     result that produces into the shared cache before returning, so the
//     NEXT reader (any user, any process) gets the free hit. A null/
//     undefined result (not-found) is deliberately never cached -- see the
//     comment at its call site in server.js for why caching negatives here
//     would be wrong.
//   - invalidate(key): called from a write path on success. EVICTS, does
//     NOT overwrite -- a partial-granularity disclose must not poison the
//     cache with data a different-granularity reader would wrongly receive;
//     letting the next read re-fetch the real thing is always correct,
//     merging a partial update in-place is not.
//   - writeThrough(key, value, {ttlMs}) (Task 22): the OTHER kind of write
//     path -- one that already has the complete, every-reader-valid new
//     value in hand (e.g. submitTask's own PublicTaskRecord) and would
//     otherwise be paying an invalidate() + a wasted re-fetch by the very
//     next reader for no reason. SETs directly instead of evicting. See its
//     own doc comment below for exactly when this is (and is NOT) safe.
//   - TTL (SHARED_CACHE_TTL_MS) on every SET, in addition to (not instead
//     of) invalidation -- covers a write that succeeds on-chain but whose
//     invalidation call never arrives (process crash, network blip between
//     the two).
//
// Resilience: every Redis operation is wrapped so an unreachable/slow Redis
// degrades to "treat this as a cache miss" (get) or "silently skip the
// write" (set/invalidate) rather than ever breaking the response the real
// correctness backstop (the paid circuit call) already computed. Losing the
// shared cache should only ever cost performance, never correctness.
//
// Task 30: PENDING_SETTLEMENT overlay, scoped to submitTask's own
// taskCacheKey() for v1 (see BACKLOG.md's Task 30 entry -- the resolved
// design conversation, 2026-12-06). A SEPARATE key namespace
// ("pending:<key>"), not a status wrapper bolted onto the existing
// settled value at the SAME key -- this is deliberate, for two reasons:
// (1) it means every existing reader/writer of the settled key (every
// `cacheAside`/`writeThrough`/`invalidate` call site already in this
// codebase, including every other entity this module caches) keeps
// working completely unchanged, no migration of what a settled value
// looks like; (2) the pending entry and the settled entry genuinely have
// different lifecycles and TTLs (PENDING_CACHE_TTL_MS vs
// SHARED_CACHE_TTL_MS) -- cramming both into one key's value would force
// one TTL to govern both.
//
// `cacheAside` below checks the pending overlay FIRST, transparently, for
// EVERY key -- not just task keys -- which is the literal mechanism
// behind this task's own framing: "it doesn't read straight from the db,
// it reads through the same shared-cache layer everything else does, and
// that layer now knows about pending writes too." A key that never has a
// pending write pays one extra cheap Redis GET per miss/hit (a few
// hundred microseconds locally) and is otherwise unaffected -- no new
// call site needed in server.js for a SIBLING widget/dashboard/service
// reading the SAME task key to see the pending preview; the existing GET
// /api/tasks/:taskId route becomes that second reader for free.
//
// Write-through/eviction at the two ends of the provisional write's
// lifecycle are server.js's job (setPending() at enqueue time, right
// after the fast off-chain check in api-server/fast-verify.js passes;
// clearPending() once commitFlush.enqueueAndAwaitSettlement resolves OR
// rejects, success or failure alike) -- this module only owns the
// mechanism, never decides when a write is trustworthy enough to post
// here. See server.js's submitTask handler for exactly where those calls
// happen.
//
// Last-enqueued-wins for what's DISPLAYED pending (open question 3,
// resolved 2026-12-06): a second SET to the same pending key before the
// first one clears just overwrites it, same as any other Redis SET --
// no explicit ordering/versioning needed here, because the pending entry
// is a display hint only, never a second source of truth. The real
// settlement order is commit-queue's own FIFO (enqueue id/nonce order),
// completely independent of which value happened to be visible in the
// pending slot at any given moment.
const PENDING_PREFIX = 'pending:';
function pendingKey(key) {
    return `${PENDING_PREFIX}${key}`;
}

// New, separate env var (open question 4, resolved 2026-12-06): generic
// placeholder default, 1800000ms (30 min), per explicit instruction NOT
// to spend time tuning this now -- same "tune by testing, not armchair
// estimation" discipline as this project's flush-cadence default. This
// is a pure backstop for a missed clearPending() call (a crashed
// process between a real settlement/rejection and the clearPending()
// call that should follow it) -- clearPending() on the normal success/
// failure path is the PRIMARY mechanism, same relationship
// invalidate()/DEFAULT_TTL_MS already have above. A stuck PENDING entry
// that outlives this TTL just reverts to showing the real settled value
// (or a miss), never a wrong non-pending value.
const DEFAULT_PENDING_TTL_MS = Number(process.env.PENDING_CACHE_TTL_MS || 1800000);

import net from 'net';

const HOST = process.env.REDIS_HOST || '127.0.0.1';
const PORT = Number(process.env.REDIS_PORT || 6379);
const COMMAND_TIMEOUT_MS = Number(process.env.SHARED_CACHE_TIMEOUT_MS || 1000);

// Default TTL (2026-11-27 revision, raised from 5000ms -- see NOTES.md
// "Task 9: TTL default" for the original 3000ms-poll-cadence reasoning,
// now superseded). Write-invalidation (invalidate()/invalidateAndCascade())
// is the PRIMARY staleness defense and fires on every successful write --
// this TTL is only the backstop for a MISSED invalidation (crashed process,
// dropped Redis command between a successful on-chain write and the
// invalidate() call that should follow it). Given that, the TTL should be
// sized against "how long is an undetected miss tolerable," not against a
// UI poll cadence: the underlying reads this cache exists to avoid
// (getTaskStatus-style circuit calls) are real paid transactions
// (~20-30s latency, real DUST), so a short TTL buys very little extra
// safety against a rare missed-invalidation case while forcing a full
// paid re-fetch far more often than necessary. 300000ms (5 minutes) is
// the new default -- see NOTES.md "Task 9: TTL default" follow-up for the
// 2026-11-27 revision note.
const DEFAULT_TTL_MS = Number(process.env.SHARED_CACHE_TTL_MS || 300000);

const stats = {
    hits: 0, misses: 0, sets: 0, invalidations: 0, errors: 0, writeThroughs: 0,
    // Task 30
    pendingHits: 0, pendingWrites: 0, pendingClears: 0,
};

function encodeCommand(args) {
    const parts = [`*${args.length}\r\n`];
    for (const arg of args) {
        const s = String(arg);
        parts.push(`$${Buffer.byteLength(s, 'utf8')}\r\n${s}\r\n`);
    }
    return parts.join('');
}

// Minimal RESP2 reply parser -- PING/GET/SET/DEL only ever return the first
// four reply types (simple string, error, integer, bulk string); Task 19
// added SADD/SMEMBERS (see sAdd/sMembers below, for the derived-view
// cache-tagging mechanism in derived-cache.js), and SMEMBERS is the one
// command here that replies with a RESP array -- hence the fifth case,
// parsed recursively (an array's elements are themselves complete RESP
// replies, one after another, so each nested parseReply() call consumes
// exactly its own element and hands back the remaining buffer for the
// next one).
function parseReply(buf) {
    if (buf.length === 0) return { complete: false };
    const type = buf.toString('latin1', 0, 1);
    const nl = buf.indexOf('\r\n');
    if (nl === -1) return { complete: false };
    const line = buf.toString('latin1', 1, nl);
    const headerLen = nl + 2;
    switch (type) {
        case '+':
            return { complete: true, value: line, rest: buf.subarray(headerLen) };
        case '-':
            return { complete: true, error: line, rest: buf.subarray(headerLen) };
        case ':':
            return { complete: true, value: Number(line), rest: buf.subarray(headerLen) };
        case '$': {
            const len = Number(line);
            if (len === -1) return { complete: true, value: null, rest: buf.subarray(headerLen) };
            const total = headerLen + len + 2;
            if (buf.length < total) return { complete: false };
            return { complete: true, value: buf.toString('utf8', headerLen, headerLen + len), rest: buf.subarray(total) };
        }
        case '*': {
            const count = Number(line);
            if (count === -1) return { complete: true, value: null, rest: buf.subarray(headerLen) };
            let rest = buf.subarray(headerLen);
            const values = [];
            for (let i = 0; i < count; i++) {
                const r = parseReply(rest);
                if (!r.complete) return { complete: false };
                if (r.error) return { complete: true, error: r.error, rest: r.rest };
                values.push(r.value);
                rest = r.rest;
            }
            return { complete: true, value: values, rest };
        }
        default:
            return { complete: true, error: `unsupported RESP reply type "${type}"`, rest: buf.subarray(headerLen) };
    }
}

// One TCP connection per command, closed immediately after the reply --
// simple and correct (no request/reply correlation needed) over efficient.
// Fine at this PoC's read/write volume; a real production client would want
// a persistent, pooled connection instead.
function sendCommand(args) {
    return new Promise((resolve, reject) => {
        let buf = Buffer.alloc(0);
        let settled = false;
        const socket = net.createConnection({ host: HOST, port: PORT });
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            socket.destroy();
            reject(new Error(`redis command timed out after ${COMMAND_TIMEOUT_MS}ms (${args[0]})`));
        }, COMMAND_TIMEOUT_MS);

        socket.once('connect', () => socket.write(encodeCommand(args), 'utf8'));
        socket.on('data', (chunk) => {
            if (settled) return;
            buf = Buffer.concat([buf, chunk]);
            const r = parseReply(buf);
            if (!r.complete) return;
            settled = true;
            clearTimeout(timer);
            socket.end();
            if (r.error) reject(new Error(`redis error: ${r.error}`));
            else resolve(r.value);
        });
        socket.once('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(err);
        });
    });
}

export async function ping() {
    try {
        return (await sendCommand(['PING'])) === 'PONG';
    } catch {
        return false;
    }
}

// Returns the parsed JS value, or `null` on a genuine miss OR an infra
// failure (deliberately indistinguishable to callers -- both mean "don't
// trust the shared cache right now, go fetch the real thing").
export async function get(key) {
    try {
        const raw = await sendCommand(['GET', key]);
        if (raw === null) return null;
        return JSON.parse(raw);
    } catch (err) {
        stats.errors++;
        console.warn(`[shared-cache] GET ${key} failed, degrading to a miss: ${err.message}`);
        return null;
    }
}

// Best-effort. A failed write here must never fail the caller's response --
// the value being cached has already been correctly computed by the
// fallback chain (per-process cache or the paid circuit call); losing the
// shared-cache write only costs the NEXT reader a free hit, it doesn't make
// this response wrong.
export async function set(key, value, ttlMs = DEFAULT_TTL_MS) {
    try {
        await sendCommand(['SET', key, JSON.stringify(value), 'PX', String(Math.max(1, Math.floor(ttlMs)))]);
        stats.sets++;
    } catch (err) {
        stats.errors++;
        console.warn(`[shared-cache] SET ${key} failed (continuing without the shared-cache write): ${err.message}`);
    }
}

// Task 22: the write-through counterpart to invalidate() below -- SETs the
// known-good value directly instead of evicting, for the narrow set of call
// sites where the write handler that just ran already has the complete,
// correct result in hand AND that result is valid for EVERY possible future
// reader of this key (see BACKLOG.md Task 22 point 1 and its call sites in
// server.js -- submitTask's own PublicTaskRecord, setMemberAccess's new
// access level, setProjectInfo's new name/description/scope). Skips the
// round trip of "evict, then make the next reader re-pay the real backstop
// to learn the exact value this process already knows for free."
//
// Do NOT use this for a write whose result is only PARTIALLY known, or
// known at a narrower granularity than some other reader might need -- see
// discloseTaskDetails's call site in server.js for the concrete case this
// would get wrong (a VENDOR-granularity disclose writing its narrow result
// in would let a later AUDITOR-granularity reader wrongly receive it). That
// path stays on invalidate() below, on purpose.
//
// Best-effort, same philosophy as set()/invalidate(): a failed write-through
// here must never fail the caller's response. Unlike a failed set() after a
// cache-aside miss (which only costs the next reader a free hit), a failed
// write-through here degrades to the SAME state a plain invalidate() would
// have left behind (a missing entry -- the TTL backstop and the next
// reader's own cache-aside fallback chain still apply), never to a WRONG
// cached value -- there is no partial-write state between "SET succeeded"
// and "the Redis command never got through" for a single SET command.
export async function writeThrough(key, value, { ttlMs } = {}) {
    try {
        await sendCommand(['SET', key, JSON.stringify(value), 'PX', String(Math.max(1, Math.floor(ttlMs ?? DEFAULT_TTL_MS)))]);
        stats.sets++;
        stats.writeThroughs++;
    } catch (err) {
        stats.errors++;
        console.warn(`[shared-cache] writeThrough(${key}) failed -- degrading to the same state a plain invalidate() would have left (TTL/next-reader fallback still apply): ${err.message}`);
    }
}

// Evicts (does not overwrite -- see module comment on why). Best-effort for
// the same reason as set(): a write's HTTP response must not fail just
// because the cache invalidation couldn't reach Redis. The TTL backstop is
// exactly what covers this case -- a failed invalidate here just means the
// entry lives until its TTL, same as a crashed process that never got to
// call invalidate at all.
export async function invalidate(key) {
    try {
        await sendCommand(['DEL', key]);
        stats.invalidations++;
    } catch (err) {
        stats.errors++;
        console.warn(`[shared-cache] invalidate(${key}) failed -- TTL backstop will still expire it: ${err.message}`);
    }
}

// Task 30: write-through for the PENDING_SETTLEMENT overlay -- see this
// file's module comment above for the full design. Called by server.js
// right after its fast, off-chain pre-check (api-server/fast-verify.js)
// passes, BEFORE commitFlush.enqueueAndAwaitSettlement -- i.e. the
// pending entry exists for exactly the window a real write is in
// flight, never longer by construction (clearPending() always follows,
// success or failure, in a finally -- see server.js). `ttlMs` is only
// ever the backstop for a missed clearPending() call (see
// DEFAULT_PENDING_TTL_MS's own comment), not the normal removal path.
export async function setPending(key, value, ttlMs = DEFAULT_PENDING_TTL_MS) {
    await set(pendingKey(key), value, ttlMs);
    stats.pendingWrites++;
}

// Evicts the pending overlay -- called once a write's real outcome
// (settled OR rejected) is known. Best-effort, same resilience
// philosophy as invalidate(): if this fails, the entry just lives until
// DEFAULT_PENDING_TTL_MS's backstop expires it, same as a crashed
// process that never got to call this at all.
export async function clearPending(key) {
    try {
        await sendCommand(['DEL', pendingKey(key)]);
        stats.pendingClears++;
    } catch (err) {
        stats.errors++;
        console.warn(`[shared-cache] clearPending(${key}) failed -- PENDING_CACHE_TTL_MS backstop will still expire it: ${err.message}`);
    }
}

// Task 30 (open question 4, resolved 2026-12-06): minimal request/
// response logging for every cacheAside read -- which layer served it
// (pending overlay / shared hit / cold loadFn fallback), how long it
// took, and which data shape (the key's own leading namespace segment,
// e.g. "task" from "task:abc123") was involved. Deliberately just a
// structured log line, not a dashboard or analysis pipeline (explicitly
// out of scope -- see BACKLOG.md's Task 30 entry) -- this exists purely
// so a FUTURE task has the real per-shape access-frequency data this
// file's own TTL defaults are explicitly NOT tuned from today.
function logCacheRead(key, source, elapsedMs) {
    const shape = key.split(':')[0] || key;
    console.log(`[cache-read-log] ${JSON.stringify({ key, shape, source, elapsedMs, ts: Date.now() })}`);
}

// The generalized cache-aside helper every read path should go through --
// not just GET /api/tasks/:taskId. `loadFn` is the caller's own fallback
// chain (process cache, then whatever paid/expensive call is the ultimate
// correctness backstop for that entity); this module only owns the shared
// layer in front of it.
//
// Task 30: checks the PENDING_SETTLEMENT overlay FIRST, transparently,
// for every key -- not just ones that ever actually get a pending write
// (see this file's module comment above for why this is deliberately
// baked into the one generic helper rather than a second function every
// call site would have to remember to use). A key with no pending entry
// just pays one extra cheap Redis GET before falling through to the
// exact same behavior this function always had.
export async function cacheAside(key, loadFn, { ttlMs } = {}) {
    const start = Date.now();
    const pending = await get(pendingKey(key));
    if (pending !== null) {
        stats.pendingHits++;
        logCacheRead(key, 'pending', Date.now() - start);
        return { value: pending, source: 'pending', status: 'PENDING_SETTLEMENT' };
    }

    const cached = await get(key);
    if (cached !== null) {
        stats.hits++;
        logCacheRead(key, 'shared', Date.now() - start);
        return { value: cached, source: 'shared', status: 'SETTLED' };
    }
    stats.misses++;
    const value = await loadFn();
    if (value !== null && value !== undefined) {
        await set(key, value, ttlMs ?? DEFAULT_TTL_MS);
    }
    logCacheRead(key, 'loaded', Date.now() - start);
    return { value, source: 'loaded', status: 'SETTLED' };
}

// Task 19: Redis SET primitives, added for derived-cache.js's surrogate-key
// tagging (a derived view tags every underlying key it reads; a write to
// any one of those keys needs to look up "which derived results were
// tagged with this key," which is exactly a Redis set membership query).
// Same best-effort philosophy as get/set/invalidate above: a failed SADD
// only risks a derived result that SHOULD be tagged not getting evicted
// promptly on the next write (same class of risk a failed invalidate()
// already has, covered by the same TTL backstop) -- never a correctness
// failure for the response actually being returned right now.
export async function sAdd(key, member) {
    try {
        const n = await sendCommand(['SADD', key, member]);
        stats.sets++;
        return n;
    } catch (err) {
        stats.errors++;
        console.warn(`[shared-cache] SADD ${key} failed (continuing without the tag write): ${err.message}`);
        return 0;
    }
}

// Degrades to an empty array on a genuine miss OR an infra failure --
// same "indistinguishable to callers" rule as get() above: either way,
// callers should treat it as "no known dependents," never throw.
export async function sMembers(key) {
    try {
        const members = await sendCommand(['SMEMBERS', key]);
        return Array.isArray(members) ? members : [];
    } catch (err) {
        stats.errors++;
        console.warn(`[shared-cache] SMEMBERS ${key} failed, degrading to empty: ${err.message}`);
        return [];
    }
}

export function getStats() {
    return { ...stats };
}

export function _resetStats() {
    for (const k of Object.keys(stats)) stats[k] = 0;
}
