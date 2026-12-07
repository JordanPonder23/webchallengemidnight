// Task-2 diagnostic: plain NIGHT transfer, isolated from any contract/circuit
// call, to check whether tx-inclusion failure is specific to contract calls
// (balanceUnboundTransaction + the signRecipe/'pre-proof' bug, see agent.md)
// or affects the whole tx pipeline. Plain .mjs (not .mts) because
// `node --loader ts-node/esm` crashes on import of @midnight-ntwrk/ledger-v8
// under Node v24.21.0 here (opaque null-prototype WASM panic object, no
// message/stack) -- a ts-node/esm-loader-vs-Node24 problem, not an SDK
// problem: a plain `node some.mjs` import of the same ledger-v8 package
// works fine. Run directly from this directory: `node diag-transfer.mjs`.
import { Buffer } from 'buffer';
import { inspect } from 'util';
import { WebSocket } from 'ws';
globalThis.WebSocket = WebSocket;

import * as ledger from '@midnight-ntwrk/ledger-v8';
import { HDWallet, Roles } from '@midnight-ntwrk/wallet-sdk-hd';
import { WalletFacade } from '@midnight-ntwrk/wallet-sdk-facade';
import { ShieldedWallet } from '@midnight-ntwrk/wallet-sdk-shielded';
import { DustWallet } from '@midnight-ntwrk/wallet-sdk-dust-wallet';
import {
  createKeystore,
  InMemoryTransactionHistoryStorage,
  PublicKey as UnshieldedPublicKey,
  UnshieldedWallet,
} from '@midnight-ntwrk/wallet-sdk-unshielded-wallet';
import { UnshieldedAddress, MidnightBech32m } from '@midnight-ntwrk/wallet-sdk-address-format';
import { setNetworkId, getNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import * as Rx from 'rxjs';

setNetworkId('undeployed');

const CONFIG = {
  // Known trap (project runbook): indexer serves /api/v4/graphql, not /api/v3/graphql.
  indexer: 'http://127.0.0.1:8088/api/v4/graphql',
  indexerWS: 'ws://127.0.0.1:8088/api/v4/graphql/ws',
  node: 'ws://127.0.0.1:9944',
  proofServer: 'http://127.0.0.1:6300',
};

const GENESIS_MINT_WALLET_SEED = '0000000000000000000000000000000000000000000000000000000000000001';
const BOB_SEED = '61'.repeat(32);

async function initWalletWithSeed(seedHex) {
  const seed = Buffer.from(seedHex, 'hex');
  const hdResult = HDWallet.fromSeed(seed);
  if (hdResult.type !== 'seedOk') throw new Error(`HDWallet init failed: ${hdResult.type}`);

  const derivationResult = hdResult.hdWallet
    .selectAccount(0)
    .selectRoles([Roles.Zswap, Roles.NightExternal, Roles.Dust])
    .deriveKeysAt(0);
  if (derivationResult.type !== 'keysDerived') throw new Error(`Key derivation failed: ${derivationResult.type}`);
  hdResult.hdWallet.clear();
  const keys = derivationResult.keys;

  const shieldedSecretKeys = ledger.ZswapSecretKeys.fromSeed(keys[Roles.Zswap]);
  const dustSecretKey = ledger.DustSecretKey.fromSeed(keys[Roles.Dust]);
  const unshieldedKeystore = createKeystore(keys[Roles.NightExternal], getNetworkId());

  const configuration = {
    networkId: getNetworkId(),
    indexerClientConnection: { indexerHttpUrl: CONFIG.indexer, indexerWsUrl: CONFIG.indexerWS },
    provingServerUrl: new URL(CONFIG.proofServer),
    relayURL: new URL(CONFIG.node),
    costParameters: { additionalFeeOverhead: 300_000_000_000_000n, feeBlocksMargin: 5 },
    txHistoryStorage: new InMemoryTransactionHistoryStorage(),
  };

  const wallet = await WalletFacade.init({
    configuration,
    shielded: (cfg) => ShieldedWallet(cfg).startWithSecretKeys(shieldedSecretKeys),
    unshielded: (cfg) => UnshieldedWallet(cfg).startWithPublicKey(UnshieldedPublicKey.fromKeyStore(unshieldedKeystore)),
    dust: (cfg) => DustWallet(cfg).startWithSecretKey(dustSecretKey, ledger.LedgerParameters.initialParameters().dust),
  });
  await wallet.start(shieldedSecretKeys, dustSecretKey);

  return { wallet, shieldedSecretKeys, dustSecretKey, unshieldedKeystore };
}

const waitForSync = (wallet) =>
  Rx.firstValueFrom(
    wallet.state().pipe(
      Rx.throttleTime(5_000),
      Rx.tap((s) => console.log(`   sync: ${s.isSynced}`)),
      Rx.filter((s) => s.isSynced),
    ),
  );

async function registerForDust(ctx) {
  const state = await Rx.firstValueFrom(ctx.wallet.state().pipe(Rx.filter((s) => s.isSynced)));
  const dustBal = state.dust?.balance(new Date()) ?? 0n;
  if (dustBal > 0n) {
    console.log(`   dust already available: ${dustBal}`);
    return;
  }
  const unregistered = state.unshielded?.availableCoins.filter((c) => c.meta.registeredForDustGeneration === false) ?? [];
  if (unregistered.length === 0) {
    console.log('   waiting for dust to accrue...');
    await Rx.firstValueFrom(ctx.wallet.state().pipe(Rx.throttleTime(5_000), Rx.filter((s) => s.isSynced), Rx.filter((s) => s.dust.balance(new Date()) > 0n)));
    return;
  }
  const recipe = await ctx.wallet.registerNightUtxosForDustGeneration(
    unregistered,
    ctx.unshieldedKeystore.getPublicKey(),
    (p) => ctx.unshieldedKeystore.signData(p),
  );
  const finalized = await ctx.wallet.finalizeRecipe(recipe);
  await ctx.wallet.submitTransaction(finalized);
  await Rx.firstValueFrom(ctx.wallet.state().pipe(Rx.throttleTime(5_000), Rx.filter((s) => s.isSynced), Rx.filter((s) => s.dust.balance(new Date()) > 0n)));
}

async function main() {
  console.log('Building master (genesis) wallet...');
  const master = await initWalletWithSeed(GENESIS_MINT_WALLET_SEED);
  await waitForSync(master.wallet);
  console.log('Master synced.');
  await registerForDust(master);

  console.log('Building receiver wallet (throwaway seed, address only, not waiting for funds)...');
  const receiver = await initWalletWithSeed(BOB_SEED);
  const receiverAddressStr = receiver.unshieldedKeystore.getBech32Address().asString();
  console.log(`Receiver address: ${receiverAddressStr}`);

  const ttl = new Date(Date.now() + 30 * 60 * 1000);
  const amount = 1_000n * 10n ** 6n;

  console.log(`Building plain transfer of ${amount} raw NIGHT...`);
  const recipe = await master.wallet.transferTransaction(
    [{
      type: 'unshielded',
      outputs: [{
        type: ledger.nativeToken().raw,
        receiverAddress: UnshieldedAddress.codec.decode(getNetworkId(), MidnightBech32m.parse(receiverAddressStr)),
        amount,
      }],
    }],
    { shieldedSecretKeys: master.shieldedSecretKeys, dustSecretKey: master.dustSecretKey },
    { ttl },
  );
  console.log(`Recipe type: ${recipe.type}`);

  console.log("Signing via wallet.signRecipe (recipe is UNPROVEN -> hardcoded 'pre-proof' marker matches, so the known bug should not fire here)...");
  const signed = await master.wallet.signRecipe(recipe, (p) => master.unshieldedKeystore.signData(p));

  console.log('Finalizing (proving) recipe...');
  const finalized = await master.wallet.finalizeRecipe(signed);

  console.log('Submitting transaction...');
  const txId = await master.wallet.submitTransaction(finalized);
  console.log(`Submitted. txId = ${txId}`);
  console.log(`DIAG_TX_ID=${txId}`);

  process.exit(0);
}

process.on('unhandledRejection', (e) => {
  console.error('UNHANDLED REJECTION:', inspect(e, { depth: null, showHidden: true }));
  process.exit(1);
});

main().catch((e) => {
  console.error('MAIN FAILED:', inspect(e, { depth: null, showHidden: true }));
  process.exit(1);
});
