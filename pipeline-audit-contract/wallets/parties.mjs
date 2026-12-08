// wallets/parties.mjs
//
// RECONSTRUCTED 2026-12-07 during fork-baseline validation. This file (and
// wallets/ensure-funded.mjs, not reconstructed here -- nothing in this session's
// path needs it) do not exist in this fresh checkout: the repo root .gitignore has
// `pipeline-audit-contract/wallets/` as a single blanket entry, which excludes this
// committed SOURCE module along with the generated, per-environment `<party>.env`
// seed files it's meant to gitignore. That's a real repo bug (the ignore rule is too
// broad), not a design decision -- flagged in FORK-BASELINE.md and NOTES.md for a
// human to fix properly (narrow the ignore to `wallets/*.env`, re-commit the real
// parties.mjs/ensure-funded.mjs if they differ from this reconstruction).
//
// Contract inferred from every call site across tests/*.mjs and scripts/seed-demo.mjs
// (grep for `loadParty`/`ensureSeed` usage): `ensureSeed(name)` returns a seed string,
// generating and persisting one to `wallets/<name>.env` (WALLET_SEED=<value>, the exact
// format vendor-console/server.js's and auditor-gui/server.js's readWalletSeed expect)
// the first time it's asked for a name with no existing file -- idempotent across runs.
// `loadParty(name)` derives the full identity from that seed via api-server/signing.js's
// own deriveKeypairFromSeed/keyIdFor (never a second, independently-derived keypair/
// hash implementation) and returns {party, seedHex, identity, keyId, address}.
//
// Test-wallet-only: these seeds back local-devnet identities with no real value,
// exactly like every other wallet this project generates (see checkpoint.md).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { deriveKeypairFromSeed, keyIdFor } from '../api-server/signing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function toHex(bytesOrBigint) {
    if (typeof bytesOrBigint === 'bigint') return bytesOrBigint.toString(16).padStart(64, '0');
    return Array.from(bytesOrBigint).map((b) => Number(b).toString(16).padStart(2, '0')).join('');
}

function envFile(name) {
    return path.join(__dirname, `${name}.env`);
}

/**
 * Returns the seed string for `name`, generating and persisting a fresh random one
 * to wallets/<name>.env on first use. Idempotent: a second call for the same name
 * (in this process or a later one) returns the same seed.
 */
export function ensureSeed(name) {
    const file = envFile(name);
    if (fs.existsSync(file)) {
        const content = fs.readFileSync(file, 'utf8');
        const m = content.match(/WALLET_SEED=(\S+)/);
        if (m) return m[1];
    }
    const seed = `${name}-${crypto.randomBytes(24).toString('hex')}`;
    fs.mkdirSync(__dirname, { recursive: true });
    fs.writeFileSync(file, `WALLET_SEED=${seed}\n`);
    return seed;
}

/**
 * Loads (or creates) the named test-wallet identity: the Jubjub keypair derived from
 * its seed, and the same keyId the contract itself computes (deriveKeyIdPure), as hex.
 */
export function loadParty(name) {
    const seedHex = ensureSeed(name);
    const identity = deriveKeypairFromSeed(seedHex);
    const keyId = toHex(keyIdFor(identity.pkX, identity.pkY));
    return { party: name, seedHex, identity, keyId, address: keyId };
}
