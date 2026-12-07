// index.js
//
// Hand-written barrel for a browser-safe subset of @midnight-ntwrk/compact-runtime.
// NOT part of the upstream package. Every *.js file it imports below
// (built-ins.js, compact-types.js, casts.js, error.js, constants.js,
// version.js) is copied byte-for-byte from
// contract/node_modules/@midnight-ntwrk/compact-runtime/dist/ (version
// 0.16.0 -- NOT the repo root's node_modules copy, which is a stale 0.15.0
// left over from some other package's dependency resolution and fails
// contract/src/pipeline2-out/contract/index.js's own
// `checkRuntimeVersion('0.16.0')` guard; this duplicated-package trap is
// the same shape as the ledger-v8 EOVERRIDE trap documented elsewhere in
// NOTES.md, just for compact-runtime instead -- confirmed which copy
// api-server/signing.js actually resolves at runtime by walking Node's own
// module resolution order from contract/src/pipeline2-out/contract/index.js's
// location before vendoring, not by assumption). See NOTES.md for the
// sha256sum proof. Only this barrel file itself is new.
//
// Why a custom barrel instead of vendoring the real dist/index.js: the real
// one also re-exports zswap.js, witness.js, proof-data.js, circuit-context.js,
// constructor-context.js, and contract-dependencies.js -- machinery for
// shielded coins, witnesses, and ledger-state querying that a *pure* circuit
// (no ledger access by definition) never touches. Pulling those in would add
// dead weight and, worse, untested surface area (zswap.js references
// Buffer, which doesn't exist in a browser -- harmless as long as it's never
// called, but there's no reason to carry that risk into this GUI when the
// six files below are the complete, provably-sufficient dependency set for
// everything contract/src/pipeline2-out/contract/index.js's pureCircuits
// actually execute -- confirmed by reading every line that runs between
// module load and a pureCircuits.*() call; see NOTES.md).
//
// The named re-export list below is copied verbatim from the *names* the
// real compact-runtime/dist/index.js re-exports directly from
// onchain-runtime-v3 (checked against contract/node_modules/@midnight-ntwrk/
// compact-runtime/dist/index.js, the 0.16.0 copy this whole vendor tree is
// sourced from -- see each sibling file's own header). Importantly, it is
// NOT `export * from '@midnight-ntwrk/onchain-runtime-v3'`: that package
// also exports its own lower-level `persistentHash`/`transientHash`/`ecAdd`/
// `ecMul`/`ecMulGenerator`/etc (operating on raw `Value`/`Alignment`, not on
// a Compact value), under the exact same names built-ins.js's wrapper
// functions use. A blanket `export *` from both sources makes every such
// name "ambiguous" per the ES module spec, which silently drops it from the
// combined namespace -- found by hand (deriveKeyIdPure failed with
// "__compactRuntime.persistentHash is not a function" the first time this
// barrel used `export *`), not assumed. Named re-export avoids the
// collision the same way the real index.js does.
export { communicationCommitmentRandomness, communicationCommitment, entryPointHash, sampleSigningKey, signingKeyFromBip340, signData, signatureVerifyingKey, verifySignature, encodeRawTokenType, decodeRawTokenType, encodeContractAddress, decodeContractAddress, encodeUserAddress, decodeUserAddress, encodeCoinPublicKey, decodeCoinPublicKey, encodeShieldedCoinInfo, encodeQualifiedShieldedCoinInfo, decodeShieldedCoinInfo, decodeQualifiedShieldedCoinInfo, rawTokenType, sampleContractAddress, sampleUserAddress, sampleRawTokenType, dummyContractAddress, dummyUserAddress, runtimeCoinCommitment, leafHash, maxAlignedSize, maxField, proofDataIntoSerializedPreimage, bigIntModFr, valueToBigInt, bigIntToValue, runProgram, ContractOperation, ContractMaintenanceAuthority, ContractState, QueryContext, CostModel, QueryResults, StateBoundedMerkleTree, StateMap, ChargedState, StateValue, VmResults, VmStack } from '@midnight-ntwrk/onchain-runtime-v3';
export * from './built-ins.js';
export * from './compact-types.js';
export * from './casts.js';
export * from './error.js';
export * from './constants.js';
export * from './version.js';
