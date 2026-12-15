// identity-adapter/node.mjs
//
// Node entry point for the agent identity adapter. Resolves `rt`
// (`@midnight-ntwrk/compact-runtime`) and `pureCircuits` (the compiled
// contract's own exported pure circuits) EXACTLY the way api-server/
// signing.js already does -- same bare specifier, same relative path to
// contract/src/pipeline2-out/contract/index.js -- so this module can never
// resolve a different build of either than the server-side "wallet" path
// already proven against the real chain. See lib/core.mjs's header comment
// for why the actual signing logic lives there instead of here.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { AgentIdentity, NonceTracker } from './lib/agent-identity.mjs';
import * as core from './lib/core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTRACT_INDEX = path.join(__dirname, '..', 'contract/src/pipeline2-out/contract/index.js');
const { pureCircuits } = await import(CONTRACT_INDEX);

export const deps = { rt, pureCircuits };

export function generateAgentIdentity(nonceTracker) {
    return AgentIdentity.generate(deps, nonceTracker);
}

export function agentIdentityFromSeed(seed, nonceTracker) {
    return AgentIdentity.fromSeed(seed, deps, nonceTracker);
}

export { AgentIdentity, NonceTracker, core, rt, pureCircuits };
