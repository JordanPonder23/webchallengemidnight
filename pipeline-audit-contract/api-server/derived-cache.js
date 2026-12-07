// api-server/derived-cache.js
//
// Task 19: cache-tagging / dependency mapping for derived (aggregate)
// views -- the direct continuation of BACKLOG.md's "Derived/aggregate-view
// staleness" parked note (raised against Task 6/9's cache). Task 9's
// shared-cache.js (cache-aside + write-invalidation) is correct for
// SINGLE-key reads: ask for taskId X twice with a write in between, the
// second ask is fresh. It has no concept of a DERIVED result assembled
// from MANY underlying reads (e.g. "every task in segment S") -- if any
// ONE of the N underlying keys changes, an already-cached derived result
// is now wrong, and nothing in shared-cache.js on its own would know to
// evict it.
//
// Mechanism (surrogate-key / cache tagging -- the same idea CDNs and
// GraphQL caching layers use, e.g. Fastly surrogate keys): a derived
// result does NOT declare its dependencies up front, and the contract is
// never asked to know about this relationship either. Instead, whoever
// *assembles* the derived result calls `track(key)` for every underlying
// cache key it actually reads along the way -- it already knows this, in
// the moment, as a side effect of doing its job (reading N taskIds to
// build an admin's graph). cacheAsideDerived() records that set as a
// reverse tag: for every underlying key K touched, a Redis SET `tag:K`
// (see shared-cache.js's sAdd/sMembers) gains this derived result's own
// cache key as a member. Later, a write to K (invalidateDerivedDependents
// below, or the bundled invalidateAndCascade) evicts every derived result
// ever tagged with K -- discovered lazily, with zero advance declaration.
//
// Deliberately layered ON TOP of shared-cache.js, not merged into it -- a
// derived result is cached under its own key using the exact same
// GET/SET/TTL/invalidate primitives as any single-key entry; the only new
// behavior is the tag bookkeeping around it. shared-cache.js itself stays
// entity-agnostic and doesn't need to know "derived" results exist at all.
//
// A non-obvious subtlety (see server.js's segment-tasks endpoint for the
// concrete case): a derived view's dependency set must include any
// COLLECTION/membership key it reads to discover *which* leaf records to
// expand, not just the individual leaf records themselves -- otherwise a
// NEW member joining the collection (e.g. a task newly submitted into
// segment S) would never invalidate a view that was cached before that
// member existed, since nothing about any of the view's ALREADY-tracked
// keys actually changed. reverse-index.js's indexEntity() treats its own
// membership-set keys as "just another underlying key" for exactly this
// reason -- see its module comment.
//
// Resilience: same philosophy as shared-cache.js throughout. Losing a tag
// write (e.g. a crashed process between caching the derived result and
// recording its tags) only risks a stale derived result surviving until
// its TTL -- the same backstop shared-cache.js already relies on for a
// missed invalidate() -- never a correctness failure for the response
// being returned right now. Nothing here is ever the sole source of
// truth: recomputing a derived result always re-derives it from the real
// underlying reads.
//
// Task 22 point 3: background refresh on invalidation. Write-through
// (shared-cache.js's writeThrough(), Task 22 point 1) covers a write that
// already knows its own new value -- a derived view, by definition, has no
// single "new value" a write handler could hand over; it's an aggregate
// over N underlying reads that only this module's own loadFn knows how to
// re-assemble. So instead of a write-through, invalidateDerivedDependents
// below re-runs the SAME loadFn it was given last time, fire-and-forget,
// right after evicting -- the write's own HTTP response never waits on it,
// but the NEXT reader (if the refresh finishes first) gets an already-warm
// shared hit instead of being the one to eat the miss.
//
// `loaders`: a per-process, in-memory registry of the last loadFn/ttlMs
// cacheAsideDerived() was called with for a given derivedKey -- Redis can't
// store a function, so this has to live in process memory, which means a
// background refresh can only fire in a process that has itself, at some
// point, actually computed this derivedKey (see invalidateDerivedDependents'
// own comment below for what this means for a process that only ever
// invalidates, never reads). Grows one entry per distinct derivedKey ever
// seen by this process -- unbounded in principle, fine in practice at this
// PoC's cardinality (one entry per segmentId), not worth an eviction policy.
//
// `inFlight`: the de-dup/in-flight guard the task brief asks for, keyed by
// derivedKey -- shared by BOTH a background refresh AND a foreground
// cacheAsideDerived miss that happens to land while one is already running,
// so a burst of writes to the same underlying key (or a write racing an
// unrelated reader's miss) can never pile up multiple concurrent recomputes
// of the same derived result. Whoever asks for derivedKey while a load is
// already in flight just awaits that same promise instead of starting a
// second one.
import * as sharedCache from './shared-cache.js';

const loaders = new Map(); // derivedKey -> { loadFn, ttlMs }
const inFlight = new Map(); // derivedKey -> Promise<{ value, dependsOn }>
// derivedKey -> debounce timeout handle. See triggerBackgroundRefresh's own
// comment below for why this exists on top of `inFlight`: a single write
// (e.g. an identityStatus lifecycle cascade) can invalidate MULTIPLE
// underlying keys that all tag the SAME derivedKey (one per task in a
// segment) in one sequential loop (reverse-index.js's cascadeInvalidate).
// Each of those N evictions calls triggerBackgroundRefresh in turn; by the
// time the Nth one runs, the 1st one's refresh may have ALREADY completed
// (a handful of local-Redis round trips, no artificial delay) and cleared
// itself from `inFlight` -- so `inFlight.has(derivedKey)` alone does not
// catch triggers separated by a completed load, only ones that genuinely
// overlap in time. The debounce below collapses any triggers that land
// within a short window into the single scheduled refresh already pending.
const pendingRefresh = new Map(); // derivedKey -> timeout handle
const REFRESH_DEBOUNCE_MS = Number(process.env.DERIVED_CACHE_REFRESH_DEBOUNCE_MS || 50);

function tagKey(underlyingKey) {
    return `tag:${underlyingKey}`;
}

// Actually runs loadFn, writes the result + its fresh tags, and registers
// the in-progress promise under `inFlight` for the duration -- shared by
// cacheAsideDerived's own miss path and by the background-refresh path
// below, so both go through the exact same tag-writing logic and the exact
// same in-flight bookkeeping.
function startLoad(derivedKey, loadFn, ttlMs) {
    const touched = new Set();
    const track = (key) => touched.add(key);
    const promise = (async () => {
        const value = await loadFn(track);
        if (value !== null && value !== undefined) {
            await sharedCache.set(derivedKey, value, ttlMs);
            for (const underlyingKey of touched) {
                await sharedCache.sAdd(tagKey(underlyingKey), derivedKey);
            }
        }
        return { value, dependsOn: [...touched] };
    })();
    inFlight.set(derivedKey, promise);
    promise.finally(() => {
        if (inFlight.get(derivedKey) === promise) inFlight.delete(derivedKey);
    });
    return promise;
}

// A derived result's cache-aside read, plus automatic dependency tagging.
// `loadFn(track)` must call `track(underlyingKey)` for every underlying
// cache key (a single-entity key OR a collection/membership key -- see
// module comment above) it reads while assembling the derived value.
// loadFn only runs on a miss, exactly like shared-cache.cacheAside -- a
// hit never re-touches the tag sets (they were already written the last
// time this derived key was genuinely computed, and stay valid until
// something invalidates them).
export async function cacheAsideDerived(derivedKey, loadFn, { ttlMs } = {}) {
    // Registered on every call, hit or miss -- this is what lets a LATER
    // invalidation (possibly from a write this same read never sees) kick
    // off a background refresh using this exact loadFn/ttlMs.
    loaders.set(derivedKey, { loadFn, ttlMs });

    const cached = await sharedCache.get(derivedKey);
    if (cached !== null) {
        return { value: cached, source: 'shared', dependsOn: null };
    }

    // A load for this exact key is already running (either a background
    // refresh kicked off by invalidateDerivedDependents, or another
    // concurrent miss) -- join it instead of starting a redundant one.
    const already = inFlight.get(derivedKey);
    if (already) {
        const { value, dependsOn } = await already;
        return { value, source: 'loaded', dependsOn };
    }

    const { value, dependsOn } = await startLoad(derivedKey, loadFn, ttlMs);
    return { value, source: 'loaded', dependsOn };
}

// Fire-and-forget: re-runs derivedKey's last-known loadFn so the NEXT
// reader finds an already-warm cache. Never awaited by its caller -- see
// invalidateDerivedDependents below. A no-op if this process has never
// itself computed derivedKey (no entry in `loaders` -- e.g. the admin
// process that triggers a lifecycle cascade but never served
// GET /api/segments/:segmentId/tasks itself has nothing to refresh with;
// the cache stays evicted and the next genuine reader, in ANY process,
// pays for one real miss, same as before this task -- background refresh
// is a best-effort latency win, never a correctness requirement) or if a
// load for it is already in flight OR already scheduled (the de-dup guard
// -- that in-flight/scheduled load, whichever triggered it, will warm the
// cache for everyone anyway). Debounced (REFRESH_DEBOUNCE_MS) rather than
// fired immediately so a multi-key cascade that evicts the SAME derivedKey
// several times in a row (see `pendingRefresh`'s own comment above) only
// ever schedules ONE refresh, not one per evicted underlying key -- and the
// debounced refresh itself re-checks the cache right before loading, so a
// foreground reader that already re-warmed the key in the meantime makes
// it a no-op instead of a redundant extra load.
function triggerBackgroundRefresh(derivedKey) {
    if (inFlight.has(derivedKey) || pendingRefresh.has(derivedKey)) return;
    const handle = setTimeout(async () => {
        pendingRefresh.delete(derivedKey);
        if (inFlight.has(derivedKey)) return;
        const entry = loaders.get(derivedKey);
        if (!entry) return;
        const alreadyWarm = await sharedCache.get(derivedKey);
        if (alreadyWarm !== null) return;
        startLoad(derivedKey, entry.loadFn, entry.ttlMs).catch((err) => {
            console.warn(`[derived-cache] background refresh of ${derivedKey} failed -- next reader will pay for a genuine miss instead: ${err.message}`);
        });
    }, REFRESH_DEBOUNCE_MS);
    pendingRefresh.set(derivedKey, handle);
}

// The other half of the mechanism: called wherever an underlying key is
// invalidated (right next to every existing sharedCache.invalidate() call
// site -- see server.js). Evicts every derived result tagged with
// `underlyingKey`, then clears the (now-stale) tag set itself, then (Task
// 22 point 3) kicks off a fire-and-forget background refresh for each
// evicted derivedKey -- NOT awaited here, so this function (and therefore
// invalidateAndCascade, and therefore every write handler that calls it)
// returns exactly as fast as it did before this task; the refresh keeps
// running after the write's own HTTP response has already gone out.
export async function invalidateDerivedDependents(underlyingKey) {
    const tKey = tagKey(underlyingKey);
    const derivedKeys = await sharedCache.sMembers(tKey);
    for (const derivedKey of derivedKeys) {
        await sharedCache.invalidate(derivedKey);
    }
    if (derivedKeys.length > 0) {
        await sharedCache.invalidate(tKey);
    }
    for (const derivedKey of derivedKeys) {
        triggerBackgroundRefresh(derivedKey);
    }
    return derivedKeys;
}

// Convenience for the common write call-site shape: "evict this key's own
// cache entry AND every derived result that depended on it." Bundles both
// so a call site can't forget the second half -- see server.js's
// submitTask/disclose/segment-index call sites, all of which now go
// through this instead of calling sharedCache.invalidate() directly.
export async function invalidateAndCascade(underlyingKey) {
    await sharedCache.invalidate(underlyingKey);
    return invalidateDerivedDependents(underlyingKey);
}
