// inspect-sdk.js
import * as sdk from '@midnight-ntwrk/midnight-js';

console.log('=== midnight-js SDK Exports ===\n');

for (const [key, val] of Object.entries(sdk)) {
    console.log(`${key}: ${typeof val}`);
    if (typeof val === 'object' && val !== null) {
        console.log(`  Sub-keys: ${Object.keys(val).join(', ')}`);
    }
    if (typeof val === 'function') {
        console.log(`  Function name: ${val.name}`);
        console.log(`  Length (arg count): ${val.length}`);
    }
}

// Also check the types export specifically
if (sdk.types) {
    console.log('\n=== Types ===');
    for (const [key, val] of Object.entries(sdk.types)) {
        console.log(`  ${key}: ${typeof val}`);
    }
}

// Check utils
if (sdk.utils) {
    console.log('\n=== Utils ===');
    for (const [key, val] of Object.entries(sdk.utils)) {
        console.log(`  ${key}: ${typeof val}`);
        if (typeof val === 'function') {
            console.log(`    args: ${val.length}`);
        }
    }
}

// Check contracts
if (sdk.contracts) {
    console.log('\n=== Contracts ===');
    for (const [key, val] of Object.entries(sdk.contracts)) {
        console.log(`  ${key}: ${typeof val}`);
        if (typeof val === 'function') {
            console.log(`    args: ${val.length}`);
        }
    }
}

// Check networkId
if (sdk.networkId) {
    console.log('\n=== NetworkId ===');
    console.log(`  ${JSON.stringify(sdk.networkId)}`);
}
