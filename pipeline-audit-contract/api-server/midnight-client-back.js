// api-server/midnight-client.js
import { config } from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { WebSocket } from 'ws';

config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTRACT_PATH = path.join(__dirname, '..', 'contract/src/dist/contract');

// Polyfill WebSocket FIRST
globalThis.WebSocket = WebSocket;

// Local Midnight network (Docker)
const CONFIG = {
    network: process.env.MIDNETWORK_NETWORK || 'undeployed',
    indexerHttpUrl: process.env.MIDNIGHT_INDEXER_HTTP || 'http://localhost:8088/api/v3/graphql/query',
    indexerWsUrl: process.env.MIDNIGHT_INDEXER_WS || 'ws://localhost:8088/api/v3/graphql/ws',
    node: process.env.MIDNIGHT_NODE || 'ws://localhost:9944',
    proofServer: process.env.MIDNIGHT_PROOF_SERVER || 'http://localhost:6300',
};

import { setNetworkId, getNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
setNetworkId(CONFIG.network);

import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { FetchZkConfigProvider } from '@midnight-ntwrk/midnight-js-fetch-zk-config-provider';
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
    NoOpTransactionHistoryStorage,
} from '@midnight-ntwrk/wallet-sdk';

import * as ledger from '@midnight-ntwrk/ledger-v8';

// ============================================================
// WALLET PROVIDER WRAPPER
// ============================================================
// Midnight-js-contracts expects these methods on walletProvider:
// - getCoinPublicKey()
// - getEncryptionPublicKey()
// - balanceTx(tx, ...)
// - submitTx(tx)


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

    getCoinPublicKey() {
        // THE ANSWER LIVES HERE: own properties, not prototype
        console.log('   [diag:keystore] own keys:', Object.keys(this.keystore || {}).join(', '));
        console.log('   [diag:rawNightKey] own keys:', Object.keys(this.rawNightKey || {}).join(', '));

        // Attempt 1: keystore getBech32PublicKey
        try {
            if (typeof this.keystore.getBech32PublicKey === 'function') {
                const pk = this.keystore.getBech32PublicKey();
                if (typeof pk === 'string') return pk;
            }
        } catch (e) { console.log('   [diag] getBech32PublicKey failed:', e.message); }

        // Attempt 2: keystore.getPublicKey() then bech32-encode via ledger
        try {
            if (typeof this.keystore.getPublicKey === 'function') {
                const vk = this.keystore.getPublicKey();
                console.log('   [diag] keystore.getPublicKey() ->', typeof vk, vk?.constructor?.name);
                if (typeof vk === 'string') return vk;
                const encoded = ledger.encodeCoinPublicKey(vk);
                if (typeof encoded === 'string' && encoded.length > 0) return encoded;
            }
        } catch (e) { console.log('   [diag] keystore.getPublicKey path failed:', e.message); }

        // Attempt 3: encode the raw HD-derived Night key
        try {
            const encoded = ledger.encodeCoinPublicKey(this.rawNightKey);
            if (typeof encoded === 'string' && encoded.length > 0) return encoded;
        } catch (e) { console.log('   [diag] rawNightKey encode failed:', e.message); }

        throw new Error('Coin public key derivation failed — paste [diag] lines to Lumo');
    }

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

        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // 2. BUILD WALLET FACADE
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        console.log('   🔧 Building wallet facade...');

        const shieldedConfig = {
            networkId: getNetworkId(),
            indexerClientConnection: {
                indexerHttpUrl: CONFIG.indexerHttpUrl,
                indexerWsUrl: CONFIG.indexerWsUrl,
            },
            provingServerUrl: new URL(CONFIG.proofServer),
            relayURL: new URL(CONFIG.node),
        };

        const unshieldedConfig = {
            networkId: getNetworkId(),
            indexerClientConnection: {
                indexerHttpUrl: CONFIG.indexerHttpUrl,
                indexerWsUrl: CONFIG.indexerWsUrl,
            },
            txHistoryStorage: new NoOpTransactionHistoryStorage(),
        };

        const dustConfig = {
            ...shieldedConfig,
            costParameters: {
                additionalFeeOverhead: 300_000_000_000_000n,
                feeBlocksMargin: 5,
            },
        };

        this.wallet = await WalletFacade.init({
            configuration: { ...shieldedConfig, ...unshieldedConfig, ...dustConfig },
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

        const zkConfigProvider = new FetchZkConfigProvider(CONFIG.proofServer);

        this.providers = {
            privateStateProvider: levelPrivateStateProvider({
                privateStoragePasswordProvider: () =>
                    process.env.PRIVATE_STATE_PASSWORD || 'dev-pass',
                accountId: typeof unshieldedAddr === 'string' ? unshieldedAddr : 'default',
            }),
            publicDataProvider: indexerPublicDataProvider(
                CONFIG.indexerHttpUrl,
                CONFIG.indexerWsUrl
            ),
            zkConfigProvider,
            proofProvider: httpClientProofProvider(
                new URL(CONFIG.proofServer),
                zkConfigProvider,
                60000
            ),
            walletProvider: this.walletProvider,  // Use wrapped provider
            midnightProvider: this.walletProvider,  // Also use wrapper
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

        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // 5. CHECK FOR EXISTING DEPLOYMENT
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        try {
            const { findDeployedContract } = await import(
                '@midnight-ntwrk/midnight-js-contracts'
            );
            const found = await findDeployedContract(this.providers, {
                contractAddress:
                    this.contractModule.contractReferenceLocations?.contractAddress,
            });
            if (found) {
                this.contractAddress = found.address;
                console.log(`   ✅ Found deployed contract: ${found.address}\n`);
            } else {
                console.log('   ℹ️  No existing deployment (normal for first run)\n');
            }
        } catch (err) {
            console.log(`   ℹ️  Contract lookup skipped: ${err.message}\n`);
        }

        this.initialized = true;
        console.log('   ✅ Midnight client ready!\n');
    }

    async deployContract() {
        await this.initialize();
        const { deployContract } = await import('@midnight-ntwrk/midnight-js-contracts');
        console.log('📦 Deploying contract...');
        const result = await deployContract(this.providers, this.contractModule);
        this.contractAddress = result.address;
        console.log(`   ✅ Contract deployed at: ${result.address}\n`);
        return result;
    }

    async callCircuit(circuitName, ...args) {
        await this.initialize();
        if (!this.contractAddress) {
            throw new Error('Contract not deployed. Call POST /api/deploy first.');
        }
        const { createCircuitCallTxInterface, submitCallTx } = await import(
            '@midnight-ntwrk/midnight-js-contracts'
        );
        const contractInstance = new this.contractModule.Contract({});
        const callInterface = createCircuitCallTxInterface(
            this.contractAddress,
            circuitName,
            args,
            contractInstance
        );
        const result = await submitCallTx(this.providers, callInterface, {
            ttl: ttlOneHour(),
        });
        return result;
    }

    async getPublicState(field, key) {
        await this.initialize();
        if (!this.contractAddress) {
            throw new Error('Contract not deployed. Call POST /api/deploy first.');
        }
        const { getPublicStates } = await import('@midnight-ntwrk/midnight-js-contracts');
        return await getPublicStates(this.contractAddress, field, key, this.providers);
    }
}

export const midnightClient = new PipelineMidnightClient();
