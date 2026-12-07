// index.js
//
// Minimal browser stub for the 'object-inspect' npm package. The real
// package is CommonJS (`require('./util.inspect')` etc) and can't be
// statically imported as a browser ESM module without a bundler's CJS
// interop shim.
//
// error.js (vendored verbatim from @midnight-ntwrk/compact-runtime, see
// NOTES.md) uses this only to format the *message* of a CompactError thrown
// when a caller passes a malformed argument to a pure circuit -- e.g. a
// non-bigint where a Field is expected. It is never on the signing happy
// path and never affects any cryptographic computation; it only changes how
// an already-invalid-input error reads. JSON.stringify (falling back to
// String() for values JSON can't represent, like BigInt) is a fine
// approximation for that purpose.
export default function inspect(value) {
    try {
        return JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? `${v}n` : v));
    } catch {
        return String(value);
    }
}
