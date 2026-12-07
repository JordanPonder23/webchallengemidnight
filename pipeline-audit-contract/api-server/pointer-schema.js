// api-server/pointer-schema.js
//
// Task 19 -- relationship types #1 ("declared pointer fields") and #2
// ("declared membership/group fields") from BACKLOG.md's design pass.
// Config-driven declaration of which fields on which entities are
// pointers to another entity, so reverse-index.js can build/maintain a
// generic reverse-pointer index with ONE declaration per entity type --
// not hand-coded cascade logic per relationship, per this task's own
// explicit instruction.
//
// cardinality: 'one'  -- the field holds a single pointer value
//   (relationship type #1). Both of today's real contract fields are this
//   shape: PublicTaskRecord.contractorId and .segmentId
//   (contract/src/pipeline2.compact) -- one task points at exactly one
//   contractor, one segment.
// cardinality: 'many' -- the field holds a SET of pointer values
//   (relationship type #2, e.g. a future Project.members). No current
//   contract field uses this yet; included now so reverse-index.js's
//   engine doesn't need a second code path the day a Project/vendor
//   schema adds the first real one.
//
// Important scope note: this schema describes the OFF-CHAIN reverse index
// this api-server maintains from data it already observes (the fields on
// a submitTask request/response today) -- it does NOT depend on, or
// answer, the still-open question of whether/how Compact itself would
// idiomatically store a per-key SET on-chain (nested Map<K, Map<K2,
// Boolean>> vs. a flattened composite-key map). See BACKLOG.md's Task 19
// "Known open sub-question" and docs/midnight-context/05-open-questions.md
// for that separate, unresolved-on-the-real-contract question.
export const POINTER_SCHEMA = {
    task: {
        contractorId: { targetEntity: 'contractor', cardinality: 'one' },
        segmentId: { targetEntity: 'segment', cardinality: 'one' },
    },
};

// Returns [{ field, targetEntity, cardinality }, ...] for an entity type,
// or [] if that entity type has no declared pointer fields.
export function pointerFieldsFor(entityType) {
    const decl = POINTER_SCHEMA[entityType];
    if (!decl) return [];
    return Object.entries(decl).map(([field, meta]) => ({ field, ...meta }));
}
