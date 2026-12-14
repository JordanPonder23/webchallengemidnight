// Guardrail 3: identity/signature arguments are stripped from the model-facing schema
// unconditionally, by name, regardless of what circuit they appear on or whether the
// full six-argument signed-call shape is present. This is a hard filter, not a
// heuristic a human config can turn off -- see BACKLOG.md's "Contract-aware
// site-actions generator" task, guardrail 3.

// Canonical names from the signed-call shape every mutating circuit in this contract
// family uses today (contract-info.json: pubKeyX, pubKeyY, sigRx, sigRy, sigS, nonce).
// Matched after stripping non-alphanumeric characters and lowercasing, so
// "pub_key_x", "PubKeyX" and "pubkeyx" all match the same canonical token.
const IDENTITY_ARG_CANONICAL_NAMES = new Set([
    'pubkeyx',
    'pubkeyy',
    'sigrx',
    'sigry',
    'sigs',
    'nonce',
]);

function canonicalize(name) {
    return String(name).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

export function isIdentityArgName(name) {
    return IDENTITY_ARG_CANONICAL_NAMES.has(canonicalize(name));
}

/**
 * Split a circuit's argument list into identity/signature args (always stripped from
 * the model-facing schema) and the remaining "real" args the tool should expose.
 *
 * :param args: contract-info.json circuits[].arguments array.
 * :return: { identityArgs, remainingArgs } -- both arrays of the original argument objects.
 */
export function splitIdentityArgs(args) {
    const identityArgs = [];
    const remainingArgs = [];
    for (const arg of args) {
        if (isIdentityArgName(arg.name)) {
            identityArgs.push(arg);
        } else {
            remainingArgs.push(arg);
        }
    }
    return { identityArgs, remainingArgs };
}

/**
 * True when a circuit's arguments contain the full six-argument signed-call shape
 * (order-independent). Used only to decide whether to inject a `party` argument in
 * place of the stripped identity args -- stripping itself (splitIdentityArgs) never
 * depends on this and always removes every matching name, even a partial match.
 */
export function hasFullSignedCallShape(args) {
    const present = new Set(args.map((a) => canonicalize(a.name)));
    for (const required of IDENTITY_ARG_CANONICAL_NAMES) {
        if (!present.has(required)) return false;
    }
    return true;
}

export const IDENTITY_ARG_NAMES = IDENTITY_ARG_CANONICAL_NAMES;
