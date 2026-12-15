// identity-adapter/lib/nonce-tracker.mjs
//
// `verifySignedCaller` (contract/src/pipeline2.compact) only requires a
// given signer's nonce to strictly increase relative to THAT signer's own
// last on-chain-accepted value -- every existing caller in this repo
// (scripts/seed-demo.mjs, tests/*.mjs) satisfies this with a bare
// `BigInt(Date.now())` counter and no other bookkeeping, which works fine
// as long as the caller never needs to pick up where a PRIOR process left
// off for the SAME identity. An agent identity is exactly the case where
// that can matter -- a long-running agent process restarting (or a second
// process acting as the same identity) has no in-memory counter to resume
// from, and a wall-clock nonce lower than the real on-chain value would be
// rejected as "Replay: nonce must increase". NonceTracker exists to make
// that failure mode avoidable: `observe()` lets a caller raise the floor
// from a value it already knows is real (e.g. a fresh
// `midnightClient.getLedgerState().nonces.lookup(keyId)` read), so the next
// `next()` is guaranteed to be strictly above it, same guarantee the
// contract itself enforces.
export class NonceTracker {
    #last = new Map(); // keyIdHex -> last-issued nonce (bigint)

    // Returns a nonce strictly greater than both the wall clock and this
    // tracker's own last-issued value for `keyIdHex` -- the same
    // Date.now()-based convention every other caller in this repo uses,
    // with per-identity state so two identities tracked by the same
    // NonceTracker instance never interfere with each other.
    next(keyIdHex) {
        const floor = this.#last.get(keyIdHex) ?? 0n;
        const candidate = BigInt(Date.now());
        const nonce = candidate > floor ? candidate : floor + 1n;
        this.#last.set(keyIdHex, nonce);
        return nonce;
    }

    // Raises the floor for `keyIdHex` to `nonce` if it's higher than what
    // this tracker already knows -- never lowers it. Use this to sync from
    // a real on-chain read before the first `next()` call for an identity
    // this process didn't mint the keypair in (e.g. resuming as an
    // already-onboarded agent).
    observe(keyIdHex, nonce) {
        const current = this.#last.get(keyIdHex) ?? 0n;
        if (nonce > current) this.#last.set(keyIdHex, nonce);
    }

    lastFor(keyIdHex) {
        return this.#last.get(keyIdHex) ?? 0n;
    }
}
