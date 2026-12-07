// inspect-all.js
const packages = [
  '@midnight-ntwrk/midnight-js-types',
  '@midnight-ntwrk/midnight-js-network-id',
  '@midnight-ntwrk/midnight-js-utils',
  '@midnight-ntwrk/midnight-js-indexer-public-data-provider',
  '@midnight-ntwrk/midnight-js-level-private-state-provider',
  '@midnight-ntwrk/midnight-js-http-client-proof-provider',
  '@midnight-ntwrk/midnight-js-fetch-zk-config-provider',
  '@midnight-ntwrk/wallet-sdk',
  '@midnight-ntwrk/wallet-sdk-facade',
  '@midnight-ntwrk/wallet-sdk-unshielded-wallet',
  '@midnight-ntwrk/ledger-v8',
  '@midnight-ntwrk/midnight-js-protocol',
];

for (const pkg of packages) {
  try {
    const mod = await import(pkg);
    const keys = Object.keys(mod);
    console.log(`\n=== ${pkg} ===`);
    console.log(`Exports (${keys.length}): ${keys.join(', ')}`);
    
    // Show function signatures for key exports
    for (const key of keys) {
      if (typeof mod[key] === 'function') {
        console.log(`  ${key}(): ${mod[key].length} args`);
      }
    }
  } catch (err) {
    console.log(`\n❌ ${pkg}: ${err.message}`);
  }
}
