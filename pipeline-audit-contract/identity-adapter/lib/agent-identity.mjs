// identity-adapter/lib/agent-identity.mjs
//
// High-level entry point tying core.mjs's functions + a NonceTracker
// together into one object a caller can hold and reuse across multiple
// signed calls. `deps` (`{ rt, pureCircuits }`) is supplied by node.mjs or
// browser.mjs -- see core.mjs's header comment for why those two resolve
// it differently but call the exact same functions here.
import * as core from './core.mjs';
import { NonceTracker } from './nonce-tracker.mjs';

function toHex(bytesLike) {
    const arr = bytesLike instanceof Uint8Array ? bytesLike : Uint8Array.from(Object.values(bytesLike));
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class AgentIdentity {
    constructor(identity, deps, nonceTracker) {
        this.identity = identity; // { sk, pkX, pkY }
        this.deps = deps;
        this.nonceTracker = nonceTracker ?? new NonceTracker();
        this.callerKey = core.keyIdFor(identity.pkX, identity.pkY, deps.pureCircuits);
        this.callerKeyHex = toHex(this.callerKey);
    }

    static async generate(deps, nonceTracker) {
        const identity = await core.generateIdentity(deps.rt);
        return new AgentIdentity(identity, deps, nonceTracker);
    }

    static async fromSeed(seed, deps, nonceTracker) {
        const identity = await core.deriveKeypairFromSeed(seed, deps.rt);
        return new AgentIdentity(identity, deps, nonceTracker);
    }

    // Raises this identity's nonce floor from a real on-chain value (e.g.
    // a fresh ledgerState.nonces.lookup(this.callerKey) read) -- see
    // NonceTracker.observe's own comment for why this matters for a
    // process that didn't mint this keypair itself.
    observeNonce(nonce) {
        this.nonceTracker.observe(this.callerKeyHex, nonce);
    }

    // Signs a submitTask payload. `nonce` is optional -- omit it to pull
    // the next strictly-increasing value from this identity's own
    // NonceTracker (the common case); pass one explicitly to control it
    // directly (e.g. a test asserting replay rejection).
    async signSubmitTask(payload, nonce) {
        const n = nonce ?? this.nonceTracker.next(this.callerKeyHex);
        return core.signSubmitTask(this.identity, n, payload, this.deps);
    }

    // Generic signer for any *DigestPure-computed payload digest -- exposed
    // for completeness/testing (e.g. signing digest=0n the way
    // bootstrapAdmin's payload works), not because this module ships a
    // convenience wrapper per circuit (see core.mjs's header comment on
    // scope).
    signDigest(payloadDigest, nonce) {
        const n = nonce ?? this.nonceTracker.next(this.callerKeyHex);
        return core.signWithDigest(this.identity, n, payloadDigest, this.deps);
    }
}

export { core, NonceTracker };
