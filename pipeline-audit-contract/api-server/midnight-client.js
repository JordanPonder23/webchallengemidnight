// api-server/midnight-client.js
import { config } from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { WebSocket } from 'ws';

import { firstValueFrom, filter, throttleTime } from 'rxjs';


config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTRACT_PATH = path.join(__dirname, '..', 'contract/src/pipeline2-out/contract');

// Polyfill WebSocket FIRST
globalThis.WebSocket = WebSocket;

// Local Midnight network (Docker)
/*
const CONFIG = {
    network: process.env.MIDNETWORK_NETWORK || 'undeployed',
    indexerHttpUrl: process.env.MIDNIGHT_INDEXER_HTTP || 'http://localhost:8088/api/v3/graphql/query',
    indexerWsUrl: process.env.MIDNIGHT_INDEXER_WS || 'ws://localhost:8088/api/v3/graphql/ws',
    node: process.env.MIDNIGHT_NODE || 'ws://localhost:9944',
    proofServer: process.env.MIDNIGHT_PROOF_SERVER || 'http://localhost:6300',
};
*/

const CONFIG = {
    network: process.env.MIDNETWORK_NETWORK || 'undeployed',
    indexerHttpUrl: process.env.MIDNIGHT_INDEXER_HTTP || 'http://localhost:8088/api/v4/graphql',
    indexerWsUrl: process.env.MIDNIGHT_INDEXER_WS || 'ws://localhost:8088/api/v4/graphql/ws',
    node: process.env.MIDNIGHT_NODE || 'ws://localhost:9944',
    proofServer: process.env.MIDNIGHT_PROOF_SERVER || 'http://localhost:6300',
};

import { setNetworkId, getNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
setNetworkId(CONFIG.network);

import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
//import { FetchZkConfigProvider } from '@midnight-ntwrk/midnight-js-fetch-zk-config-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';

import { ttlOneHour } from '@midnight-ntwrk/midnight-js-utils';

import {
    HDWallet,
    Roles,
    WalletFacade,
    ShieldedWallet,
    DustWallet,
    UnshieldedWallet,
    createKeystore,
    PublicKey,
    InMemoryTransactionHistoryStorage,
} from '@midnight-ntwrk/wallet-sdk';

import * as ledger from '@midnight-ntwrk/ledger-v8';

import { resolveReconnectAddress, saveDeployedAddress, fetchLiveGenesisHash, DEPLOYED_ADDRESS_FILE } from './deployed-address.js';

// ============================================================
// SIGN RECIPE WORKAROUND (ported from counter-cli/src/api.ts)
// ============================================================
// Sign all unshielded offers in a transaction's intents, using the correct
// proof marker for Intent.deserialize. See agent.md: "Bug Workaround:
// wallet-sdk-unshielded-wallet signRecipe".
function signTransactionIntents(tx, signFn, proofMarker) {
    if (!tx.intents || tx.intents.size === 0) return;

    for (const segment of tx.intents.keys()) {
        const intent = tx.intents.get(segment);
        if (!intent) continue;

        const cloned = ledger.Intent.deserialize(
            'signature',
            proofMarker,
            'pre-binding',
            intent.serialize(),
        );

        const sigData = cloned.signatureData(segment);
        const signature = signFn(sigData);

        if (cloned.fallibleUnshieldedOffer) {
            const sigs = cloned.fallibleUnshieldedOffer.inputs.map(
                (_, i) => cloned.fallibleUnshieldedOffer.signatures.at(i) ?? signature
            );
            cloned.fallibleUnshieldedOffer = cloned.fallibleUnshieldedOffer.addSignatures(sigs);
        }

        if (cloned.guaranteedUnshieldedOffer) {
            const sigs = cloned.guaranteedUnshieldedOffer.inputs.map(
                (_, i) => cloned.guaranteedUnshieldedOffer.signatures.at(i) ?? signature
            );
            cloned.guaranteedUnshieldedOffer = cloned.guaranteedUnshieldedOffer.addSignatures(sigs);
        }

        tx.intents.set(segment, cloned);
    }
}

// ============================================================
// DUST REGISTRATION (ported from counter-cli/src/api.ts registerForDustGeneration)
// ============================================================
// NIGHT UTXOs must be explicitly registered for DUST generation before DUST
// (the fee token) starts accruing. Registration itself is a plain unshielded
// transfer (no proof step), so it does not need the signRecipe workaround.
async function registerForDustGeneration(wallet, unshieldedKeystore) {
    const state = await firstValueFrom(wallet.state().pipe(
        filter((s) => s.isSynced)
    ));

    if (state.dust.availableCoins.length > 0) {
        const dustBal = state.dust.balance(new Date());
        console.log(`   ✅ Dust already available (${dustBal.toString()} DUST)`);
        return;
    }

    const nightUtxos = state.unshielded.availableCoins.filter(
        (coin) => coin.meta?.registeredForDustGeneration !== true
    );

    if (nightUtxos.length === 0) {
        console.log('   ⏳ NIGHT already registered; waiting for dust to accrue...');
        await firstValueFrom(wallet.state().pipe(
            throttleTime(5_000),
            filter((s) => s.isSynced),
            filter((s) => s.dust.balance(new Date()) > 0n)
        ));
        return;
    }

    console.log(`   🔧 Registering ${nightUtxos.length} NIGHT UTXO(s) for dust generation...`);
    const recipe = await wallet.registerNightUtxosForDustGeneration(
        nightUtxos,
        unshieldedKeystore.getPublicKey(),
        (payload) => unshieldedKeystore.signData(payload)
    );
    const finalized = await wallet.finalizeRecipe(recipe);
    await wallet.submitTransaction(finalized);

    console.log('   ⏳ Waiting for dust tokens to generate (known ~5min accrual race)...');
    await firstValueFrom(wallet.state().pipe(
        throttleTime(5_000),
        filter((s) => s.isSynced),
        filter((s) => s.dust.balance(new Date()) > 0n)
    ));
    console.log('   ✅ Dust tokens available');
}

// ============================================================
// WALLET PROVIDER WRAPPER
// ============================================================
class WrappedWalletProvider {
    constructor(wallet, keystore, rawNightKey, shieldedSecretKeys, dustSecretKey) {
        this.wallet = wallet;
        this.keystore = keystore;
        this.rawNightKey = rawNightKey;  // keys[Roles.NightExternal]
        this.shieldedSecretKeys = shieldedSecretKeys;
        this.dustSecretKey = dustSecretKey;
    }

    // NOTE: NOT async — midnight-js expects these synchronously
    getCoinPublicKey() {
        // Attempt 1: keystore getBech32PublicKey (if it exists)
        try {
            if (typeof this.keystore.getBech32PublicKey === 'function') {
                const pk = this.keystore.getBech32PublicKey();
                if (typeof pk === 'string') return pk;
            }
        } catch (e) { /* fall through */ }

        // Attempt 2: keystore.getPublicKey() — returns a bech32 string
        if (typeof this.keystore.getPublicKey === 'function') {
            const vk = this.keystore.getPublicKey();
            if (typeof vk === 'string') return vk;
        }

        // Attempt 3: ledger encode of the raw HD-derived Night key
        try {
            const encoded = ledger.encodeCoinPublicKey(this.rawNightKey);
            if (typeof encoded === 'string' && encoded.length > 0) return encoded;
        } catch (e) { /* fall through */ }

        throw new Error('Coin public key derivation failed');
    }

    // NOTE: NOT async — must return the value directly
    getEncryptionPublicKey() {
        return this.shieldedSecretKeys.encryptionPublicKey;
    }

    async balanceTx(tx, options = {}) {
        const recipe = await this.wallet.balanceUnboundTransaction(
            tx,
            {
                shieldedSecretKeys: this.shieldedSecretKeys,
                dustSecretKey: this.dustSecretKey,
            },
            { ttl: options.ttl || ttlOneHour() }
        );

        // Work around wallet-sdk-unshielded-wallet bug: signRecipe() hardcodes
        // the 'pre-proof' type marker when cloning intents via Intent.deserialize,
        // but proven (UnboundTransaction) intents carry 'proof' data, which makes
        // the WASM deserializer throw "Failed to clone intent". Ported from
        // counter-cli/src/api.ts signTransactionIntents (documented in agent.md).
        const signFn = (payload) => this.keystore.signData(payload);
        signTransactionIntents(recipe.baseTransaction, signFn, 'proof');
        if (recipe.balancingTransaction) {
            signTransactionIntents(recipe.balancingTransaction, signFn, 'pre-proof');
        }

        return await this.wallet.finalizeRecipe(recipe);
    }

    async submitTx(tx) {
        return await this.wallet.submitTransaction(tx);
    }

    async submitTransaction(tx) {
        return await this.wallet.submitTransaction(tx);
    }
}

// ============================================================
// MIDNIGHT CLIENT
// ============================================================
class PipelineMidnightClient {
    constructor() {
        this.initialized = false;
        this._initPromise = null;
        this.wallet = null;
        this.walletProvider = null;
        this.providers = null;
        this.contractModule = null;
        this.contractAddress = null;
        this.privateStateId = 'pipeline-private-state';
        // Exposed via GET /health so GUI clients can show a "connected to
        // which chain" banner without reaching into CONFIG themselves.
        this.network = CONFIG.network;
        // Per-circuit call counters (Task 6: read-model cache). Exposed via
        // GET /api/debug/circuit-calls so tests can assert a cache hit on
        // GET /api/tasks/:taskId genuinely skips the paid getTaskStatus
        // circuit call, instead of just trusting that the response happens
        // to look right.
        this.circuitCallCounts = {};
        // Task 29c: count of real on-chain transactions submitted via
        // callCircuitsBatched()'s withContractScopedTransaction scope --
        // DISTINCT from circuitCallCounts (one flush transaction can, and
        // is meant to, carry several circuit calls). Exposed via GET
        // /api/debug/circuit-calls so tests can assert "N queued writes
        // settled as FEWER than N transactions."
        this.flushTransactionCount = 0;
    }

    async initialize() {
        if (this.initialized) return;
        if (this._initPromise) return this._initPromise;
        this._initPromise = this._doInitialize();
        try {
            await this._initPromise;
        } finally {
            this._initPromise = null;
        }
    }

    async _doInitialize() {
        console.log('🚀 Initializing Midnight client...\n');
        console.log(`   Network: ${CONFIG.network}`);
        console.log(`   Node: ${CONFIG.node}`);
        console.log(`   Indexer: ${CONFIG.indexerHttpUrl}`);
        console.log(`   Proof: ${CONFIG.proofServer}\n`);

        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // 0. RECONNECT TO A PREVIOUSLY-DEPLOYED CONTRACT, IF ANY
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // Done first, before any wallet/keystore work, so a corrupt or
        // stale deployed-address.json fails fast and loudly (no multi-minute
        // wallet sync first) -- see api-server/deployed-address.js. The
        // publicDataProvider built here is reused below in the real
        // providers bag, so it's only ever constructed once.
        console.log('   🔎 Checking for a previously-deployed contract...');
        const publicDataProvider = indexerPublicDataProvider(
            CONFIG.indexerHttpUrl,
            CONFIG.indexerWsUrl
        );
        this.contractAddress = await resolveReconnectAddress(publicDataProvider, {
            network: CONFIG.network,
            nodeUrl: CONFIG.node,
        });
        if (!this.contractAddress) {
            console.log('   ℹ️  No reusable deployment found; a fresh deploy will be required.\n');
        }

        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // 1. DERIVE KEYS FROM SEED
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        console.log('   🔐 Loading wallet from seed...');

        let seedHex = process.env.WALLET_SEED;

        if (!seedHex) {
            const seedFile = process.env.WALLET_SEED_FILE;
            if (seedFile && fs.existsSync(seedFile)) {
                const walletJson = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
                seedHex = walletJson.seed;
            }
        }

        if (!seedHex) {
            seedHex = '0x0000000000000000000000000000000000000000000000000000000000000001';
        }

        const cleanSeed = seedHex.startsWith('0x') ? seedHex.slice(2) : seedHex;

        const hdResult = HDWallet.fromSeed(Buffer.from(cleanSeed, 'hex'));
        if (hdResult.type !== 'seedOk') {
            throw new Error(`HDWallet init failed: ${hdResult.type}`);
        }

        const derivationResult = hdResult.hdWallet
            .selectAccount(0)
            .selectRoles([Roles.Zswap, Roles.NightExternal, Roles.Dust])
            .deriveKeysAt(0);

        if (derivationResult.type !== 'keysDerived') {
            throw new Error(`Key derivation failed: ${derivationResult.type}`);
        }

        hdResult.hdWallet.clear();
        const keys = derivationResult.keys;
        console.log('   ✅ Keys derived from seed');

        const shieldedSecretKeys = ledger.ZswapSecretKeys.fromSeed(keys[Roles.Zswap]);
        const dustSecretKey = ledger.DustSecretKey.fromSeed(keys[Roles.Dust]);
        const unshieldedKeystore = createKeystore(keys[Roles.NightExternal], getNetworkId());
        console.log('   ✅ Secret keys prepared');

        // 2. BUILD WALLET FACADE
        console.log('   🔧 Building wallet facade...');


        // Mirrors midnight-local-dev/src/wallet.ts initWalletWithSeed exactly —
        // one flat configuration, same builders, same order. This is the
        // known-good path that successfully submits DUST-bearing transactions.
        const configuration = {
            networkId: getNetworkId(),
            indexerClientConnection: {
                indexerHttpUrl: CONFIG.indexerHttpUrl,
                indexerWsUrl: CONFIG.indexerWsUrl,
            },
            provingServerUrl: new URL(CONFIG.proofServer),
            relayURL: new URL(CONFIG.node),
            costParameters: {
                additionalFeeOverhead: 300_000_000_000_000n,
                feeBlocksMargin: 5,
            },
            txHistoryStorage: new InMemoryTransactionHistoryStorage(),
        };

        this.wallet = await WalletFacade.init({
            configuration,
            shielded: (cfg) => ShieldedWallet(cfg).startWithSecretKeys(shieldedSecretKeys),
            unshielded: (cfg) =>
                UnshieldedWallet(cfg).startWithPublicKey(
                    PublicKey.fromKeyStore(unshieldedKeystore)
                ),
            dust: (cfg) =>
                DustWallet(cfg).startWithSecretKey(
                    dustSecretKey,
                    ledger.LedgerParameters.initialParameters().dust
                ),
        });

        console.log('   ⏳ Starting wallet (syncing with local network)...');
        await this.wallet.start(shieldedSecretKeys, dustSecretKey);
        console.log('   ⏳ Waiting for wallet sync to complete...');
        await this.wallet.waitForSyncedState();
        console.log('   ✅ Wallet fully synced');

        // DUST (fee token) only accrues after NIGHT UTXOs are explicitly
        // registered for dust generation, and accrual itself is a slow,
        // known race (~5 min). Register once, then wait for a nonzero
        // balance rather than hammering retries.
        console.log('   🔧 Checking DUST registration...');
        await registerForDustGeneration(this.wallet, unshieldedKeystore);

        // Wrap the wallet to provide the expected interface
        this.walletProvider = new WrappedWalletProvider(
            this.wallet,
            unshieldedKeystore,
            keys[Roles.NightExternal],
            shieldedSecretKeys,
            dustSecretKey
        );

        // Extract address
        let unshieldedAddr;
        try {
            const addr = await this.wallet.unshielded?.getAddress?.();
            if (typeof addr === 'string') {
                unshieldedAddr = addr;
            } else if (addr instanceof Uint8Array) {
                unshieldedAddr = Buffer.from(addr).toString('utf8');
            } else if (addr && typeof addr.toString === 'function') {
                unshieldedAddr = addr.toString();
            } else {
                unshieldedAddr = 'unknown';
            }
        } catch (e) {
            unshieldedAddr = 'unknown';
        }
        console.log(`   ✅ Wallet started. Address: ${unshieldedAddr.slice(0, 25)}...\n`);

        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // 3. ASSEMBLE PROVIDERS
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        console.log('   🔧 Assembling providers...');

        const zkConfigProvider = new NodeZkConfigProvider(
                                path.join(__dirname, '..', 'contract/src/pipeline2-out')
                              );

        this.providers = {
            privateStateProvider: levelPrivateStateProvider({
                privateStoragePasswordProvider: () =>
                    process.env.PRIVATE_STATE_PASSWORD || 'dev-password-complete1',
                accountId: typeof unshieldedAddr === 'string' ? unshieldedAddr : 'default',
                // Lets multiple api-server processes running concurrently from
                // the same cwd (e.g. the three-wallet admin/vendor/auditor
                // servers in Task 1, or the regression suite's spawned server
                // alongside a human's own) use separate LevelDB directories
                // instead of racing to open/close the same one -- see
                // NOTES.md ("Task 1: three-party wallets"). Unset -> same
                // default name the provider already used before this.
                ...(process.env.MIDNIGHT_DB_NAME ? { midnightDbName: process.env.MIDNIGHT_DB_NAME } : {}),
            }),
            publicDataProvider,
            zkConfigProvider,
            proofProvider: httpClientProofProvider(
                new URL(CONFIG.proofServer),
                zkConfigProvider,
                60000
            ),
            walletProvider: this.walletProvider,
            midnightProvider: this.walletProvider,
        };

        console.log('   ✅ Providers assembled');

        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // 4. LOAD COMPILED CONTRACT
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        this.contractModule = await import(`${CONTRACT_PATH}/index.js`);
        console.log('   ✅ Contract module loaded');
        console.log(
            `   Circuits: ${Object.keys(this.contractModule.pureCircuits || {}).join(', ')}\n`
        );

        this.initialized = true;
        console.log('   ✅ Midnight client ready!\n');
    }

    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // Build a CompiledContract from the compiled module
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    async _buildCompiledContract() {
        const { CompiledContract } = await import('@midnight-ntwrk/compact-js');
        const distDir = path.join(__dirname, '..', 'contract/src/pipeline2-out');
        return CompiledContract.make('pipeline', this.contractModule.Contract).pipe(
            CompiledContract.withVacantWitnesses,
            CompiledContract.withCompiledFileAssets(distDir)
        );
    }

    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // Deploy contract to the network
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    async deployContract() {
        await this.initialize();
        const { deployContract } = await import('@midnight-ntwrk/midnight-js-contracts');
        console.log('📦 Deploying contract...');

        const compiledContract = await this._buildCompiledContract();

        const deployed = await deployContract(this.providers, {
            compiledContract,
            privateStateId: this.privateStateId,
            initialPrivateState: {},
        });

        // Documented path to the address; log the whole object if missing
        this.contractAddress =
            deployed.deployTxData?.public?.contractAddress || deployed.address;

        if (!this.contractAddress) {
            console.log('   [diag] deployed object:',
                JSON.stringify(deployed, (k, v) => typeof v === 'bigint' ? v.toString() : v, 2)
                    ?.slice(0, 2000));
        }

        console.log(`   ✅ Contract deployed at: ${this.contractAddress}\n`);

        try {
            let chainGenesisHash = null;
            try {
                chainGenesisHash = await fetchLiveGenesisHash(CONFIG.node);
            } catch (e) {
                // Don't let a genesis-hash lookup failure hide an already-
                // successful on-chain deploy -- record what we can and let
                // the next reconnect's missing-field check catch it (same
                // "treat as stale" path as any other missing field).
                console.error(`   ⚠️  Could not record live genesis hash: ${e.message}\n`);
            }
            const record = saveDeployedAddress({
                address: this.contractAddress,
                deployTxId: deployed.deployTxData?.public?.txId,
                deployTxHash: deployed.deployTxData?.public?.txHash,
                chain: CONFIG.network,
                chainGenesisHash,
            });
            console.log(`   💾 Saved ${DEPLOYED_ADDRESS_FILE} (compactc ${record.artifacts.compilerVersion})\n`);
        } catch (e) {
            // Deploy itself already succeeded on-chain; a write failure here
            // shouldn't hide that, but it does mean the next restart will
            // have to redeploy -- surface it loudly instead of swallowing it.
            console.error(`   ⚠️  Failed to persist deployed-address.json: ${e.message}\n`);
        }

        return deployed;
    }

    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // Call a circuit on the deployed contract
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    async callCircuit(circuitName, ...args) {
        await this.initialize();
        if (!this.contractAddress) {
            throw new Error('Contract not deployed. Call POST /api/deploy first.');
        }
        const { findDeployedContract } = await import('@midnight-ntwrk/midnight-js-contracts');

        const compiledContract = await this._buildCompiledContract();
        const contract = await findDeployedContract(this.providers, {
            contractAddress: this.contractAddress,
            compiledContract,
            privateStateId: this.privateStateId,
            initialPrivateState: {},
        });

        // Documented call pattern: contract.callTx.<circuit>(args)
        // Count in `finally`, not after a successful await: a lookup-on-
        // missing-key call (e.g. getTaskStatus on an unknown taskId) still
        // runs the real, paid proof+submit round trip before it throws its
        // decode error (see server.js's GET handler) -- that's the
        // expensive attempt this counter exists to catch, not just the
        // calls that happened to come back clean.
        try {
            const transaction = await contract.callTx[circuitName](...args);
            console.log(`   ✅ Circuit ${circuitName} executed. TxId: ${transaction.public?.txId}`);
            return transaction;
        } finally {
            this.circuitCallCounts[circuitName] = (this.circuitCallCounts[circuitName] || 0) + 1;
        }
    }

    // Task 6: read-model cache test instrumentation -- see GET
    // /api/debug/circuit-calls in server.js.
    getCircuitCallCounts() {
        return { ...this.circuitCallCounts };
    }

    // Task 29c: the batched-flush mechanism. `items` is
    // [{ circuitName, args }, ...], already in the exact order they must
    // reach the chain in (api-server/commit-queue.js's getPendingBatch()
    // returns FIFO -- preserving that order here is what keeps any single
    // signer's strictly-increasing nonce stream valid across a batch that
    // may interleave several different signers' calls).
    //
    // Mirrors Task 20's live-devnet-confirmed PoC (NOTES.md "Task 20
    // follow-up") exactly: one `withContractScopedTransaction` scope,
    // `contract.callTx[circuitName](txCtx, ...args)` for each item in
    // order -- produces exactly ONE transaction regardless of how many
    // items were in the batch.
    //
    // Partial-failure semantics (per @midnight-ntwrk/midnight-js-contracts'
    // own tx-interfaces.d.ts/transaction.d.ts doc comment: "If fn throws an
    // error, any unsubmitted circuit calls are discarded"): if item K
    // throws (a deterministic assert failure -- forged signature, wrong
    // role, etc. -- NOT a clean `false` return, which several of this
    // contract's circuits use deliberately for "already exists"/"not
    // approved" and does not throw), EVERY item in the scope is discarded,
    // including the ones before K that already appeared to succeed. This
    // method does not retry/shrink itself -- it reports exactly which
    // index failed (`failedIndex`) so the caller (api-server/
    // commit-flush.js) can isolate that one item and retry the rest.
    async callCircuitsBatched(items) {
        await this.initialize();
        if (!this.contractAddress) {
            throw new Error('Contract not deployed. Call POST /api/deploy first.');
        }
        if (!items || items.length === 0) {
            throw new Error('callCircuitsBatched: items must be a non-empty array');
        }
        const { findDeployedContract, withContractScopedTransaction } = await import('@midnight-ntwrk/midnight-js-contracts');

        const compiledContract = await this._buildCompiledContract();
        const contract = await findDeployedContract(this.providers, {
            contractAddress: this.contractAddress,
            compiledContract,
            privateStateId: this.privateStateId,
            initialPrivateState: {},
        });

        const perItemResults = [];
        let failedIndex = -1;
        let finalized;
        let caughtError = null;
        try {
            finalized = await withContractScopedTransaction(this.providers, async (txCtx) => {
                for (let i = 0; i < items.length; i++) {
                    failedIndex = i; // "currently attempting" -- if this throws, THIS is the culprit
                    const r = await contract.callTx[items[i].circuitName](txCtx, ...items[i].args);
                    perItemResults.push(r);
                }
                failedIndex = -1; // every item completed without throwing
            });
        } catch (error) {
            caughtError = error;
        } finally {
            // Same counting discipline callCircuit() documents for itself:
            // count every item actually ATTEMPTED (including the one that
            // threw, if any), not just the ones that cleanly finished --
            // the expensive proof+submit attempt already happened for it.
            const attemptedThrough = failedIndex === -1 ? items.length - 1 : failedIndex;
            for (let i = 0; i <= attemptedThrough; i++) {
                this.circuitCallCounts[items[i].circuitName] = (this.circuitCallCounts[items[i].circuitName] || 0) + 1;
            }
        }

        if (caughtError) {
            return { success: false, failedIndex, error: caughtError, perItemResults };
        }
        this.flushTransactionCount += 1;
        console.log(`   ✅ Batched flush: ${items.length} circuit call(s) in ONE transaction. ` +
            `TxId: ${finalized.public?.txId}`);
        return { success: true, finalized, perItemResults };
    }

    // Task 29c instrumentation -- see callCircuitsBatched's own comment.
    getFlushTransactionCount() {
        return this.flushTransactionCount;
    }

    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // Read this server's own wallet balances (Task 3: DUST cost model)
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // Reads the SAME in-memory WalletFacade `_doInitialize` already built
    // and synced for this process's WALLET_SEED -- no second wallet
    // connection, no extra indexer load. `state.dust.balance(new Date())`
    // is the fee-token balance (what circuit calls actually spend);
    // `state.unshielded.balances[nativeToken]` is the NIGHT balance (what
    // was registered for DUST generation, not itself spent on fees).
    async getBalances() {
        await this.initialize();
        const state = await firstValueFrom(this.wallet.state().pipe(filter((s) => s.isSynced)));
        return {
            dust: state.dust.balance(new Date()).toString(),
            night: (state.unshielded?.balances[ledger.nativeToken().raw] ?? 0n).toString(),
            observedAt: new Date().toISOString(),
        };
    }

    // Task 29c (PRIVACY-ARCHITECTURE.md Section 6): the public-ledger-
    // parameter formula, as a FALLBACK ONLY -- Section 6 is explicit that
    // the wallet's real DUST balance (getBalances() above) is ground truth
    // for the queue's actual go/no-go decision, this is only for deriving
    // `cap`/`ratePerSecond`, which getBalances() does not give (it reports
    // the CURRENT spendable balance, not the ceiling/accrual-rate that
    // balance is growing toward).
    //
    // `night` -> "stars" conversion AND the nightDustRatio/
    // generationDecayRate = cap-per-star/rate-per-star reading (not a
    // derivation -- see dust-policy.js's deriveCapAndRateFromStars for the
    // full citation) verified 2026-11-29 via /midnight-verify:verify
    // against the installed @midnight-ntwrk/ledger-v8 and the live
    // midnight-ledger `ledger-9` source -- see NOTES.md "Task 29c".
    // `ledger.LedgerParameters.initialParameters().dust` is the SAME
    // object this file already uses to construct the DustWallet at
    // startup (line ~369) -- per Section 6's "always read live params,
    // don't hardcode" rule, nothing here bakes in a literal constant.
    //
    // `cap` is defensively clamped to never read BELOW the wallet's own
    // currently-observed real balance -- by construction the true cap can
    // never be less than a balance that has already been observed (balance
    // only ever accrues toward the cap, never past it), so if this clamp
    // ever actually triggers it is evidence of a units/conversion mistake,
    // not a real protocol state -- it guards the live decision rule
    // against ever producing a false PERMANENT_FAIL from such a mistake.
    // Does not affect dust-policy.js's own pure unit tests, which exercise
    // decideDustAction() directly with synthetic, already-correct inputs.
    async getDustCapAndRate() {
        await this.initialize();
        const state = await firstValueFrom(this.wallet.state().pipe(filter((s) => s.isSynced)));
        const stars = state.unshielded?.balances[ledger.nativeToken().raw] ?? 0n;
        const currentBalance = state.dust.balance(new Date());
        const { deriveCapAndRateFromStars } = await import('./dust-policy.js');
        const liveDustParams = ledger.LedgerParameters.initialParameters().dust;
        const { cap, ratePerSecond } = deriveCapAndRateFromStars(stars, {
            nightDustRatio: liveDustParams.nightDustRatio,
            generationDecayRate: liveDustParams.generationDecayRate,
        });
        return {
            cap: cap < currentBalance ? currentBalance : cap,
            ratePerSecond,
        };
    }

    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // Read public state of the deployed contract
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    async getPublicState(field, key) {
        await this.initialize();
        if (!this.contractAddress) {
            throw new Error('Contract not deployed. Call POST /api/deploy first.');
        }
        const { getPublicStates } = await import('@midnight-ntwrk/midnight-js-contracts');
        return await getPublicStates(this.providers.publicDataProvider, this.contractAddress);
    }

    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // Task 21: the free, exported-ledger read path
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // `getPublicState()` above is the pre-existing dead end (returns the
    // raw `{ zswapChainState, contractState, ledgerParameters }` wrapper,
    // never decoded) -- see its call site's comment in server.js for why
    // that was never usable before this task. This method is the first
    // live use anywhere in this codebase of the compiled contract's own
    // `ledger()` decoder against a REAL indexer-fetched `ContractState`
    // (every prior use of `ledger()` in this project -- Task 16/18/20's
    // scratch PoCs -- was against a LOCAL `@midnight-ntwrk/compact-runtime`
    // simulated state, never a live-chain read; that gap is closed here).
    // `ContractState.data` is typed `ChargedState` (confirmed from
    // `@midnight-ntwrk/onchain-runtime-v3`'s own .d.ts), and the generated
    // `ledger(state: StateValue | ChargedState): Ledger` accepts that type
    // directly -- no conversion needed. Only the 6 fields this task
    // exported (`projectName`/`projectDescription`/`projectScope`/
    // `members`/`membershipLog`/`membershipLogSeq`) show up on the
    // returned object; the pre-existing 9 un-exported fields are still
    // absent, exactly as Task 16 found (not `{}` -- an object with only
    // the exported keys present).
    //
    // This performs ZERO circuit calls, ZERO proof generation, and costs
    // ZERO DUST -- it's a GraphQL read (via publicDataProvider, which the
    // indexer backs) plus pure local decoding. See NOTES.md "Task 21" for
    // the live-devnet confirmation that this actually works end-to-end,
    // not just compiles.
    async getLedgerState() {
        await this.initialize();
        if (!this.contractAddress) {
            throw new Error('Contract not deployed. Call POST /api/deploy first.');
        }
        const { getPublicStates } = await import('@midnight-ntwrk/midnight-js-contracts');
        const { contractState } = await getPublicStates(this.providers.publicDataProvider, this.contractAddress);
        return this.contractModule.ledger(contractState.data);
    }

    // Task 29f (PRIVACY-ARCHITECTURE.md Section 7's 2026-12-02 amendment):
    // the historical twin of getLedgerState() above -- decodes the
    // contract's ledger state as it stood immediately after ONE SPECIFIC
    // settled call, instead of the live/current state. This is what makes
    // "check a non-current content-store version against its OWN
    // settlement, not the live (since-overwritten) ledger slot" possible
    // at all.
    //
    // `PublicDataProvider.queryContractState()` (the typed wrapper
    // getLedgerState() uses above) only accepts a block-height/block-hash
    // config -- NOT a transaction-scoped one -- even though the indexer's
    // own GraphQL schema supports it (`ContractActionOffset.transactionOffset`).
    // Confirmed by direct introspection against the live devnet indexer
    // (2026-12-03) that `contractAction(address, offset:
    // {transactionOffset: {identifier}})` DOES exist and returns the
    // per-call `state` snapshot; also confirmed BY EXECUTION (two
    // sequential setProjectInfo writes against a fresh contract, same
    // recordId) that this snapshot reflects the FIRST write's own
    // commitment, not the second (live) one -- i.e. it is genuinely
    // historical, not an alias for "current". See
    // docs/midnight-context/03-api-changelog.md for the full writeup,
    // including the one real surprise: `settlementTxRef` (this contract's
    // own `outcome.finalized.public?.txId`) is NOT a 32-byte transaction
    // hash -- it is a 33-byte serialized call/deploy IDENTIFIER (the same
    // thing `RegularTransaction.identifiers` holds one of per contract
    // action), so it has to be passed as `transactionOffset.identifier`,
    // never `transactionOffset.hash` (that field expects exactly 32 bytes
    // and the indexer rejects anything else with a conversion error).
    //
    // This deliberately does NOT go through indexerPublicDataProvider at
    // all -- that package has no exported surface for an identifier-scoped
    // query, and forking/monkeypatching its internal Apollo client for one
    // query would be a bigger, riskier surface than one raw fetch against
    // the same indexer endpoint CONFIG.indexerHttpUrl already points at.
    // Returns null (not a throw) when the indexer has no contract action
    // for this identifier at all -- a real "uncheckable" condition the
    // caller (reconciliation.js) surfaces distinctly from a genuine
    // mismatch, never silently treated as either a pass or a fail.
    async getLedgerStateAtTx(settlementTxRef) {
        await this.initialize();
        if (!this.contractAddress) {
            throw new Error('Contract not deployed. Call POST /api/deploy first.');
        }
        if (!settlementTxRef || typeof settlementTxRef !== 'string') {
            throw new Error('getLedgerStateAtTx: settlementTxRef must be a non-empty string');
        }
        const response = await fetch(CONFIG.indexerHttpUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                query: `query($address: HexEncoded!, $offset: ContractActionOffset) {
                    contractAction(address: $address, offset: $offset) { state }
                }`,
                variables: {
                    address: this.contractAddress,
                    offset: { transactionOffset: { identifier: settlementTxRef } },
                },
            }),
        });
        const json = await response.json();
        if (json.errors) {
            throw new Error(`getLedgerStateAtTx: indexer query failed for identifier ${settlementTxRef}: ${JSON.stringify(json.errors)}`);
        }
        const stateHex = json.data?.contractAction?.state;
        if (!stateHex) return null;
        const { ContractState } = await import('@midnight-ntwrk/midnight-js-protocol/compact-runtime');
        const contractState = ContractState.deserialize(Buffer.from(stateHex, 'hex'));
        return this.contractModule.ledger(contractState.data);
    }

    // Task 29b: renamed from `getMemberAccessLevel` -- `members` (plain
    // AccessLevel content) was replaced by `memberCommitments`
    // (persistentCommit output only), so this can no longer return a
    // usable access LEVEL, only whatever the chain genuinely has: either
    // "no entry at all" (a real, honestly-answerable fact -- `.member()`
    // checked first, same "check before lookup" discipline every Map read
    // in this contract's own circuits already follows) or the opaque
    // commitment hash for whatever was last set. Recovering the real
    // level for an identity this process didn't itself write requires the
    // content store (api-server/content-store.js), per
    // PRIVACY-ARCHITECTURE.md Section 8. Returns `null` for "never
    // granted" (not 0/NONE -- 0 would wrongly suggest this read, not the
    // content store, knows the real level), or the lowercase hex
    // commitment string otherwise.
    async getMemberAccessCommitment(identityHash) {
        const ledgerState = await this.getLedgerState();
        if (!ledgerState.memberCommitments.member(identityHash)) {
            return null;
        }
        return Buffer.from(ledgerState.memberCommitments.lookup(identityHash)).toString('hex');
    }
}

export const midnightClient = new PipelineMidnightClient();
