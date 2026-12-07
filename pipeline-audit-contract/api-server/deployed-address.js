// api-server/deployed-address.js
//
// Persistence for the deployed pipeline-audit contract's address, so the
// api-server can reconnect to the same contract across restarts instead of
// deploying a fresh one every time. See NOTES.md ("deployed-address.json
// format") for the field reference and the behavior this implements.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEPLOYED_ADDRESS_FILE =
    process.env.DEPLOYED_ADDRESS_FILE || path.join(__dirname, '..', 'deployed-address.json');

const CONTRACT_INFO_FILE = path.join(
    __dirname, '..', 'contract/src/pipeline2-out/compiler/contract-info.json'
);

// Thrown for anything that looks like an operator-fixable problem with the
// persisted address file (corrupt JSON, missing fields, or an address that
// is no longer reachable on this chain). Never caught and silently ignored
// -- always surfaces as a loud startup failure with a fix-it hint.
export class DeployedAddressError extends Error {}

export function isRedeployRequested() {
    const env = (process.env.REDEPLOY || '').toLowerCase();
    return env === 'true' || env === '1' || env === 'yes' || process.argv.includes('--redeploy');
}

function readArtifactVersions() {
    try {
        const info = JSON.parse(fs.readFileSync(CONTRACT_INFO_FILE, 'utf8'));
        return {
            compilerVersion: info['compiler-version'] ?? null,
            languageVersion: info['language-version'] ?? null,
            runtimeVersion: info['runtime-version'] ?? null,
        };
    } catch {
        return { compilerVersion: null, languageVersion: null, runtimeVersion: null };
    }
}

// Derives an HTTP JSON-RPC URL from the ws(s):// node URL the rest of
// midnight-client.js already uses -- this node exposes plain HTTP JSON-RPC
// on the same host:port as its websocket endpoint (confirmed empirically
// against the local stack: `curl -XPOST http://localhost:9944 -d
// '{"method":"chain_getBlockHash",...}'` answers directly, no separate
// port). No new dependency needed: Node 18+ ships a global `fetch`.
function httpRpcUrl(nodeUrl) {
    return nodeUrl.replace(/^ws/, 'http');
}

// Substrate chains have no simple numeric "chain id" the way EVM chains do;
// the genesis block hash is the standard stand-in (what polkadot.js and
// friends use to distinguish chain instances) -- it is deterministic for a
// given chain's lifetime and changes the moment the chain is wiped/
// recreated with a fresh genesis, even if every config string (network
// name, RPC URL, indexer URL) stays exactly the same. That makes it the
// right signal for "is this actually the same chain state I deployed to,"
// as opposed to CONFIG.network (`chain`, below), which is just a locally
// configured label that doesn't change on a chain reset.
export async function fetchLiveGenesisHash(nodeUrl) {
    const url = httpRpcUrl(nodeUrl);
    let res;
    try {
        res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'chain_getBlockHash', params: [0] }),
        });
    } catch (e) {
        throw new Error(`could not reach node at ${url} (${e.message})`);
    }
    let body;
    try {
        body = await res.json();
    } catch (e) {
        throw new Error(`node at ${url} returned a non-JSON response (${e.message})`);
    }
    if (!res.ok || typeof body?.result !== 'string') {
        throw new Error(`node at ${url} did not return a genesis hash (${JSON.stringify(body)})`);
    }
    return body.result;
}

// Writes deployed-address.json after a successful deploy. See NOTES.md for
// the exact field list.
export function saveDeployedAddress({ address, deployTxId, deployTxHash, chain, chainGenesisHash }) {
    const record = {
        address,
        deployTxId: deployTxId ?? null,
        deployTxHash: deployTxHash ?? null,
        chain,
        chainGenesisHash: chainGenesisHash ?? null,
        deployedAt: new Date().toISOString(),
        artifacts: readArtifactVersions(),
    };
    fs.writeFileSync(DEPLOYED_ADDRESS_FILE, JSON.stringify(record, null, 2) + '\n');
    return record;
}

function actionableHint() {
    return `Fix or remove ${DEPLOYED_ADDRESS_FILE}, or set REDEPLOY=true (or pass --redeploy) to force a fresh deployment.`;
}

function loadRecord() {
    if (!fs.existsSync(DEPLOYED_ADDRESS_FILE)) return null;

    let raw;
    try {
        raw = fs.readFileSync(DEPLOYED_ADDRESS_FILE, 'utf8');
    } catch (e) {
        throw new DeployedAddressError(`Cannot read ${DEPLOYED_ADDRESS_FILE}: ${e.message}. ${actionableHint()}`);
    }

    let record;
    try {
        record = JSON.parse(raw);
    } catch (e) {
        throw new DeployedAddressError(`${DEPLOYED_ADDRESS_FILE} is not valid JSON (${e.message}). ${actionableHint()}`);
    }

    if (!record || typeof record.address !== 'string' || record.address.length === 0) {
        throw new DeployedAddressError(`${DEPLOYED_ADDRESS_FILE} is missing a valid "address" field. ${actionableHint()}`);
    }

    return record;
}

function isNonEmptyString(v) {
    return typeof v === 'string' && v.length > 0;
}

// Resolves the contract address to reconnect to, or null if a fresh deploy
// is required (no file present, or REDEPLOY explicitly requested). Throws
// DeployedAddressError for anything that looks like a stale/corrupt file,
// a toolchain-version mismatch, or a wrong-network mismatch -- this
// function never silently redeploys and never silently ignores a
// mismatch; the caller must either fix the file or explicitly opt into a
// fresh deployment via REDEPLOY/--redeploy.
//
// `liveCheck` carries the two things that must be checked against the
// CURRENTLY-RUNNING server/environment, as opposed to just the file's own
// internal consistency: `network` (this process's configured
// CONFIG.network) and `nodeUrl` (used to ask the live node for its genesis
// hash). Both are optional for callers that only want the file-vs-
// committed-artifacts checks (e.g. tests); omitting either skips the
// corresponding live comparison.
export async function resolveReconnectAddress(publicDataProvider, liveCheck = {}) {
    const { network, nodeUrl } = liveCheck;

    if (isRedeployRequested()) {
        if (fs.existsSync(DEPLOYED_ADDRESS_FILE)) {
            console.log(`   ⚠️  REDEPLOY requested — ignoring existing ${DEPLOYED_ADDRESS_FILE}`);
        }
        return null;
    }

    const record = loadRecord();
    if (!record) return null;

    // --- 1. Toolchain/artifact versions vs. the currently-committed
    // contract artifacts. A stale compiler/language/runtime version means
    // the on-chain deployment was built from DIFFERENT compiled
    // circuits/keys/zkir than what's on disk right now -- reconnecting
    // "successfully" would just defer the failure to the first circuit
    // call, with a much more confusing error. Missing fields (a file from
    // before this check existed, or hand-edited) are treated the same as
    // the existing stale/corrupt-file path: fail loudly, don't guess.
    const liveArtifacts = readArtifactVersions();
    const recordedArtifacts = record.artifacts;
    const artifactKeys = ['compilerVersion', 'languageVersion', 'runtimeVersion'];
    if (!recordedArtifacts || typeof recordedArtifacts !== 'object'
        || !artifactKeys.every((k) => isNonEmptyString(recordedArtifacts[k]))) {
        throw new DeployedAddressError(
            `${DEPLOYED_ADDRESS_FILE} is missing a valid "artifacts" version block ` +
            `(compilerVersion/languageVersion/runtimeVersion) -- treating it as stale. ${actionableHint()}`
        );
    }
    const versionMismatches = artifactKeys.filter((k) => recordedArtifacts[k] !== liveArtifacts[k]);
    if (versionMismatches.length > 0) {
        const detail = versionMismatches
            .map((k) => `${k}: recorded "${recordedArtifacts[k]}" vs current "${liveArtifacts[k] ?? 'unknown'}"`)
            .join(', ');
        throw new DeployedAddressError(
            `${DEPLOYED_ADDRESS_FILE} was deployed with a different Compact toolchain than the ` +
            `currently-committed contract artifacts (${detail}). This means the on-chain contract was built ` +
            `from circuit keys/zkir that no longer match contract/src/pipeline2-out -- it is NOT safe to ` +
            `reconnect, even though the address itself may still be reachable. This needs a fresh deploy, not ` +
            `a config fix: set REDEPLOY=true (or pass --redeploy) to deploy the current artifacts.`
        );
    }

    // --- 2. Chain identity vs. the live node. Checked in two layers:
    // (a) the cheap, synchronous config-label check (catches an operator
    // pointing this process at the wrong named network outright), and
    // (b) the live genesis-hash check (catches the sneakier case: same
    // network name, same indexer/node URLs, but the chain itself was
    // wiped/recreated since this address was deployed -- see NOTES.md,
    // "chain/version enforcement on reconnect"). Either layer missing from
    // the file is treated as stale, same reasoning as the artifacts check
    // above.
    if (!isNonEmptyString(record.chain)) {
        throw new DeployedAddressError(
            `${DEPLOYED_ADDRESS_FILE} is missing a valid "chain" field -- treating it as stale. ${actionableHint()}`
        );
    }
    if (isNonEmptyString(network) && record.chain !== network) {
        throw new DeployedAddressError(
            `${DEPLOYED_ADDRESS_FILE} was deployed against chain "${record.chain}", but this server is ` +
            `currently configured for chain "${network}" (MIDNETWORK_NETWORK). This is the WRONG NETWORK, ` +
            `not a stale deployment -- point this server at "${record.chain}", or set REDEPLOY=true (or pass ` +
            `--redeploy) to deploy a fresh contract on "${network}" instead.`
        );
    }

    if (!isNonEmptyString(record.chainGenesisHash)) {
        throw new DeployedAddressError(
            `${DEPLOYED_ADDRESS_FILE} is missing a valid "chainGenesisHash" field -- treating it as stale. ${actionableHint()}`
        );
    }
    if (isNonEmptyString(nodeUrl)) {
        let liveGenesisHash;
        try {
            liveGenesisHash = await fetchLiveGenesisHash(nodeUrl);
        } catch (e) {
            throw new DeployedAddressError(
                `Could not verify the live chain's identity against ${nodeUrl} (${e.message}). ` +
                `${actionableHint()}`
            );
        }
        if (liveGenesisHash !== record.chainGenesisHash) {
            throw new DeployedAddressError(
                `${DEPLOYED_ADDRESS_FILE} was deployed on a chain with genesis hash ` +
                `"${record.chainGenesisHash}", but the node at ${nodeUrl} right now reports genesis hash ` +
                `"${liveGenesisHash}" -- same network name ("${record.chain}") but a DIFFERENT chain instance, ` +
                `most likely because the chain was reset/recreated since this address was deployed. This is the ` +
                `WRONG NETWORK STATE, not something you can fix by editing this file: set REDEPLOY=true (or ` +
                `pass --redeploy) to deploy a fresh contract on the current chain.`
            );
        }
    }

    // --- 3. Reachability: does this address actually resolve to a
    // contract on the chain we just confirmed identity for.
    const { getPublicStates } = await import('@midnight-ntwrk/midnight-js-contracts');
    try {
        await getPublicStates(publicDataProvider, record.address);
    } catch (e) {
        throw new DeployedAddressError(
            `${DEPLOYED_ADDRESS_FILE} points at contract address "${record.address}" ` +
            `(deployed ${record.deployedAt || 'unknown time'}), but it is not reachable on this chain ` +
            `right now (${e.message}). The chain may have been reset, or this file is stale. ${actionableHint()}`
        );
    }

    console.log(`   🔗 Reconnected to existing contract at ${record.address} (deployed ${record.deployedAt || 'unknown time'})`);
    return record.address;
}
