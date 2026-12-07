// browser-loader.js
//
// Hand-written browser entry point for @midnight-ntwrk/onchain-runtime-v3.
// NOT part of the upstream package -- the package only ships a Node loader
// (midnight_onchain_runtime_wasm_fs.js, reads the .wasm via fs.readFileSync)
// and a "browser" loader (midnight_onchain_runtime_wasm.js) that does
// `import * as wasm from "./...wasm"` -- syntax no browser implements
// natively; it only works behind a bundler with WASM/ESM integration
// (webpack 5 asyncWebAssembly, vite-plugin-wasm, etc).
//
// This GUI deliberately ships no bundler (see auditor-gui/server.js's own
// top-of-file comment). This file is the bundler-free equivalent: fetch the
// *exact same* .wasm binary vendored alongside it (see NOTES.md for the
// sha256 proving it's byte-identical to node_modules) and instantiate it
// with the standard WebAssembly API, which every evergreen browser supports
// natively. The generated glue (midnight_onchain_runtime_wasm_bg.js) is
// itself unmodified and environment-agnostic -- confirmed by inspection, it
// touches only TextEncoder/TextDecoder/globalThis.crypto.getRandomValues,
// nothing Node-specific -- so the exact same glue file is reused verbatim.
// This mirrors exactly what midnight_onchain_runtime_wasm_fs.js does for
// Node, just with `fetch` instead of `readFileSync`.
export * from './midnight_onchain_runtime_wasm_bg.js';
import * as exports from './midnight_onchain_runtime_wasm_bg.js';
import { __wbg_set_wasm } from './midnight_onchain_runtime_wasm_bg.js';

const wasmUrl = new URL('./midnight_onchain_runtime_wasm_bg.wasm', import.meta.url);
const response = await fetch(wasmUrl);
const bytes = await response.arrayBuffer();

const imports = {};
imports['./midnight_onchain_runtime_wasm_bg.js'] = exports;

const { instance } = await WebAssembly.instantiate(bytes, imports);
__wbg_set_wasm(instance.exports);
instance.exports.__wbindgen_start();
