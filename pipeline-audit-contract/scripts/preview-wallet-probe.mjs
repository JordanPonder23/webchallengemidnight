// scripts/preview-wallet-probe.mjs
//
// One-off ops script for tonight's "Deployment: verify against real Preview
// network" task (NOTES.md 2026-12-19/20). Does NOT touch api-server/server.js
// or midnight-client.js -- this is a standalone probe, run with:
//
//   node scripts/preview-wallet-probe.mjs
//
// It does two things, deliberately NOT the full midnight-client.js
// connectAndInit() path:
//
//   1. Derives (or loads) a Preview wallet seed and prints its bech32m
//      unshielded address -- pure local crypto, no network call. This is
//      the address a human needs to send Preview tNight to via
//      https://faucet.preview.midnight.network before anything else here
//      can proceed (that faucet is gated by Cloudflare Turnstile -- see
//      NOTES.md -- cannot be automated from this script or any other).
//   2. If --sync is passed, starts a real WalletFacade against Preview
//      (node + indexer, both remote; proof server local) and waits for
//      sync, WITHOUT calling registerForDustGeneration -- midnight-
//      client.js's registerForDustGeneration has a latent bug (not fixed
//      here, flagged in NOTES.md) that hangs forever when a wallet has
//      NEVER held any NIGHT at all (state.unshielded.availableCoins is
//      empty, so the "NIGHT already registered, wait for dust" branch
//      runs instead of the "register these UTXOs" branch, and dust never
//      arrives because no NIGHT ever did). Safe to run this before
//      funding; do not run midnight-client.js's real initialize() against
//      an unfunded Preview wallet for the same reason.
//
// Seed is persisted to wallets/preview-admin.env (gitignored, matches the
// `pipeline-audit-contract/wallets/*.env` rule) so re-running this script
// reuses the same address instead of generating a new one every time.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

globalThis.WebSocket = WebSocket;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_FILE = path.join(__dirname, '..', 'wallets', 'preview-admin.env');

function loadOrCreateSeed() {
    if (fs.existsSync(SEED_FILE)) {
        const content = fs.readFileSync(SEED_FILE, 'utf8');
        const m = content.match(/WALLET_SEED=(\S+)/);
        if (m) return { seed: m[1], fresh: false };
    }
    const seed = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(SEED_FILE), { recursive: true });
    fs.writeFileSync(SEED_FILE, `WALLET_SEED=${seed}\n`);
    return { seed, fresh: true };
}

const { setNetworkId, getNetworkId } = await import('@midnight-ntwrk/midnight-js-network-id');
setNetworkId('preview');

const { HDWallet, Roles, createKeystore, PublicKey, WalletFacade, ShieldedWallet, DustWallet, UnshieldedWallet, InMemoryTransactionHistoryStorage } =
    await import('@midnight-ntwrk/wallet-sdk');
const ledger = await import('@midnight-ntwrk/ledger-v8');

const { seed, fresh } = loadOrCreateSeed();
console.log(`Seed source: ${fresh ? 'freshly generated' : 'loaded from wallets/preview-admin.env'}`);

const hdResult = HDWallet.fromSeed(Buffer.from(seed, 'hex'));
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

const shieldedSecretKeys = ledger.ZswapSecretKeys.fromSeed(keys[Roles.Zswap]);
const dustSecretKey = ledger.DustSecretKey.fromSeed(keys[Roles.Dust]);
const unshieldedKeystore = createKeystore(keys[Roles.NightExternal], getNetworkId());

console.log('');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log(`Network:            ${getNetworkId()}`);
console.log(`Unshielded address: ${unshieldedKeystore.getBech32Address()}`);
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('');
console.log('Fund this address at https://faucet.preview.midnight.network (manual,');
console.log('Cloudflare-Turnstile-gated -- cannot be automated) before running');
console.log('anything that submits a real Preview transaction.');

if (process.argv.includes('--sync')) {
    console.log('');
    console.log('--sync passed: starting WalletFacade against Preview, waiting for sync...');
    const configuration = {
        networkId: getNetworkId(),
        indexerClientConnection: {
            indexerHttpUrl: 'https://indexer.preview.midnight.network/api/v4/graphql',
            indexerWsUrl: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
        },
        provingServerUrl: new URL('http://localhost:6300'),
        relayURL: new URL(process.env.PREVIEW_NODE_URL || 'https://rpc.preview.midnight.network'),
        costParameters: {
            additionalFeeOverhead: 300_000_000_000_000n,
            feeBlocksMargin: 5,
        },
        txHistoryStorage: new InMemoryTransactionHistoryStorage(),
    };

    const wallet = await WalletFacade.init({
        configuration,
        shielded: (cfg) => ShieldedWallet(cfg).startWithSecretKeys(shieldedSecretKeys),
        unshielded: (cfg) => UnshieldedWallet(cfg).startWithPublicKey(PublicKey.fromKeyStore(unshieldedKeystore)),
        dust: (cfg) => DustWallet(cfg).startWithSecretKey(dustSecretKey, ledger.LedgerParameters.initialParameters().dust),
    });
    await wallet.start(shieldedSecretKeys, dustSecretKey);
    await wallet.waitForSyncedState();
    console.log('✅ Synced against the real Preview node + indexer.');

    const { firstValueFrom } = await import('rxjs');
    const state = await firstValueFrom(wallet.state());
    console.log(`isSynced: ${state.isSynced}`);
    console.log(`Unshielded balances: ${JSON.stringify(state.unshielded.balances, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}`);
    console.log(`Unshielded coins: ${state.unshielded.availableCoins.length}`);
    process.exit(0);
}
