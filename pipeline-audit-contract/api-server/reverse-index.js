// api-server/reverse-index.js
//
// Task 19 -- the generic reverse-pointer index + lifecycle-cascade
// mechanism from BACKLOG.md's design pass, covering relationship types
// #1/#2 (declared pointer/membership fields, config-driven via
// pointer-schema.js) and #4 (lifecycle/status flags that trigger
// cascades). Driven entirely by pointer-schema.js's declarations -- NOT
// hand-coded cascade logic per relationship, per this task's explicit
// instruction.
//
// indexEntity(entityType, entityId, record) is called whenever this
// server observes a record with declared pointer fields (today: a
// successful submitTask, which hands this module {contractorId,
// segmentId}). For every declared pointer field, it records the REVERSE
// direction of the pointer as a Redis SET membership:
// `revidx:<targetEntity>:<targetId>` gains `<entityType>:<entityId>` as a
// member. The reverse direction is what a lifecycle-flag cascade actually
// needs ("identity X just changed -> which records point AT X?"), which
// is the opposite direction from how the field is stored on the record
// itself (a PublicTaskRecord points AT a contractorId, not the reverse).
//
// This index is itself just another underlying cache key as far as
// derived-cache.js is concerned: a membership SET's *contents* can change
// (a new task joins segment S) independently of any single existing
// member's own content changing. indexEntity() therefore cascades
// derived-cache dependents of the index key too, every time a new member
// is added -- a derived view that reads this index to enumerate members
// (e.g. "list every task in segment S") MUST call
// `track(indexKey('segment', segmentId))` itself, not just track() each
// member it expands, or an ADDED member would silently never invalidate
// that view. See server.js's segment-tasks endpoint for where this is
// tracked in practice.
//
// cascadeInvalidate() is the lifecycle-cascade half (relationship type
// #4): given "targetEntity:targetId just changed in a way that should be
// treated as invalidating everything that points at it," evict every
// pointing record's own cache entry PLUS every derived view that
// transitively depended on any of them (via derivedCache.invalidateAndCascade).
//
// Deliberately NOT wired to every identity-touching circuit -- see
// server.js's /api/identity-status handler for which field this is
// actually applied to (identityStatus / active-inactive) and why a role
// change is NOT treated the same way. Blast radius is a per-field
// decision, not a blanket per-entity one -- this task's own brief warns
// explicitly against assuming otherwise, and nothing here bakes in an
// assumption either way; the caller decides, per field, whether to call
// cascadeInvalidate at all.

import * as sharedCache from './shared-cache.js';
import * as derivedCache from './derived-cache.js';
import { pointerFieldsFor } from './pointer-schema.js';

export function indexKey(targetEntity, targetId) {
    return `revidx:${targetEntity}:${targetId}`;
}

// `record` is a plain object carrying at least the pointer fields declared
// for `entityType` in pointer-schema.js (e.g. { contractorId, segmentId }
// for 'task'). Idempotent to call more than once for the same entityId --
// SADD on an already-present member is a server-side no-op.
export async function indexEntity(entityType, entityId, record) {
    const memberId = `${entityType}:${entityId}`;
    for (const { field, targetEntity, cardinality } of pointerFieldsFor(entityType)) {
        const raw = record[field];
        if (raw === undefined || raw === null) continue;
        const targets = cardinality === 'many' ? (Array.isArray(raw) ? raw : [raw]) : [raw];
        for (const targetId of targets) {
            const key = indexKey(targetEntity, targetId);
            await sharedCache.sAdd(key, memberId);
            // The index's own membership just changed (a new pointer was
            // added) -- cascade to anything cached that depended on
            // enumerating it, same treatment as any other underlying-key
            // write. See module comment above.
            await derivedCache.invalidateDerivedDependents(key);
        }
    }
}

// Returns the ["task:abc", ...] members currently indexed under
// targetEntity:targetId, or [] if nothing points at it (yet).
export async function membersOf(targetEntity, targetId) {
    return sharedCache.sMembers(indexKey(targetEntity, targetId));
}

// Lifecycle cascade (relationship type #4): invalidate every record (and
// every derived view depending on any of them) that points at
// targetEntity:targetId. `toCacheKey(memberId)` maps an indexed member
// ("task:abc") to the cache key its OWN single-entity cache-aside read
// uses (e.g. server.js's taskCacheKey) -- this module only knows entity
// identity, never the caller's cache-key naming convention, so the caller
// supplies the mapping; returning a falsy value for a memberId skips it.
export async function cascadeInvalidate(targetEntity, targetId, toCacheKey) {
    const members = await membersOf(targetEntity, targetId);
    for (const memberId of members) {
        const cacheKey = toCacheKey(memberId);
        if (!cacheKey) continue;
        await derivedCache.invalidateAndCascade(cacheKey);
    }
    return members;
}
