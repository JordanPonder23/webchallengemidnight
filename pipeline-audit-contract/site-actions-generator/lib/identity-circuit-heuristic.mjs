// Guardrail 1 (defense-in-depth half): identity/admin circuits are "never auto-included
// -- a human has to deliberately opt one in" (BACKLOG.md). Plain allowlisting already
// means nothing is included by default, but naming a role-management-shaped circuit in
// the allowlist by accident (e.g. a typo'd copy-paste) is exactly the mistake this task
// calls out by name (bootstrapAdmin, onboardUser, setIdentityStatus). So circuits whose
// name matches this heuristic need a second, explicit, separate confirmation flag in
// the config (`confirmIdentityCircuit: true`) before the generator will emit a tool for
// them -- being present in the allowlist is not enough by itself for these.
//
// This heuristic is intentionally broad (false positives are cheap: a human just adds
// the confirm flag; false negatives are the actual risk this guardrail exists to avoid).
const IDENTITY_SHAPED_NAME_PATTERN = /bootstrap|onboard|identity|admin|role|access|approve|propose|contractor/i;

export function looksLikeIdentityCircuit(circuitName) {
    return IDENTITY_SHAPED_NAME_PATTERN.test(circuitName);
}
