// identity-adapter/browser.mjs
//
// Browser entry point for the agent identity adapter. Resolves `rt` and
// `pureCircuits` from ./vendor/ -- a symlink to vendor-console/public/
// vendor, the exact same browser-safe compact-runtime barrel + compiled
// contract bundle vendor-console/public/signing-browser.js already loads
// and tests/golden-vectors.mjs already proves matches the Node side
// bit-for-bit. Reusing that symlink (rather than hand-copying a third set
// of vendor files) means there is only ever one browser-safe
// compact-runtime barrel in this repo to keep in sync, not two.
//
// Deliberately RELATIVE imports, not the bare `@midnight-ntwrk/...`
// specifiers signing-browser.js uses -- those only resolve in an actual
// browser because index.html declares a <script type="importmap"> mapping
// them; this file is meant to be droppable into any page (or loaded
// directly, with no host page / import map at all, as
// identity-adapter/test/parity.mjs does) as long as the physical ./vendor/
// directory sits next to it, which this package ships.
import { pureCircuits } from './vendor/contract/index.js';
import * as rt from './vendor/compact-runtime/index.js';
import { AgentIdentity, NonceTracker } from './lib/agent-identity.mjs';
import * as core from './lib/core.mjs';

export const deps = { rt, pureCircuits };

export function generateAgentIdentity(nonceTracker) {
    return AgentIdentity.generate(deps, nonceTracker);
}

export function agentIdentityFromSeed(seed, nonceTracker) {
    return AgentIdentity.fromSeed(seed, deps, nonceTracker);
}

export { AgentIdentity, NonceTracker, core, rt, pureCircuits };
