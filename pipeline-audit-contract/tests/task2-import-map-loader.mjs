// task2-import-map-loader.mjs
//
// Node module-resolution hook that emulates index.html's browser
// <script type="importmap"> for Node-side golden-vector tests. Node has no
// built-in notion of an HTML import map; this gives the exact same bare
// specifier -> URL mapping to Node's loader, so the golden-vector test runs
// the *actual* browser-targeted files (public/vendor/..., public/signing-browser.js)
// unmodified, fetched over HTTP from a running auditor-gui instance, using
// only standard Fetch/WebAssembly/SubtleCrypto APIs (enabled by
// --experimental-network-imports). This is not a reimplementation of the
// browser path for testing purposes -- it is the same path, same bytes,
// same bare-specifier resolution table as the browser gets, just resolved
// by Node's loader instead of a browser's.
// GUI_BASE is supplied via register()'s `data` option (see
// tests/golden-vectors.mjs), not process.env -- module customization hooks
// run in a separate loader realm that does not reliably inherit env vars
// set by the main thread after that realm starts.
let GUI_BASE = process.env.TASK2_GUI_BASE || 'http://localhost:3120';
let IMPORT_MAP = buildImportMap(GUI_BASE);

function buildImportMap(base) {
    return {
        '@midnight-ntwrk/onchain-runtime-v3': `${base}/vendor/onchain-runtime-v3/browser-loader.js`,
        '@midnight-ntwrk/compact-runtime': `${base}/vendor/compact-runtime/index.js`,
        'object-inspect': `${base}/vendor/object-inspect/index.js`,
    };
}

export async function initialize(data) {
    if (data?.guiBase) {
        GUI_BASE = data.guiBase;
        IMPORT_MAP = buildImportMap(GUI_BASE);
    }
}

// Deliberately does NOT redirect a bare specifier regardless of importer --
// only when the IMPORTING module itself is one we already fetched over
// HTTP (i.e. a transitive import inside the vendor tree, exactly like a
// browser resolving `@midnight-ntwrk/compact-runtime` from inside
// browser-loader.js via the page's <script type="importmap">). A bare
// `@midnight-ntwrk/compact-runtime` import written directly in a *local*
// test file is left to Node's normal node_modules resolution untouched --
// golden-vectors.mjs reaches the browser-side copy by importing its literal
// http(s) URL instead, which is also exactly how a browser-vs-Node
// comparison should be written: two distinct, explicit entry points, never
// the same bare specifier silently meaning two different things depending
// on hidden hook state.
export async function resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith('http://') || context.parentURL?.startsWith('https://')) {
        // Node's own resolver refuses to resolve relative specifiers against
        // an http(s) parent (that's what --experimental-network-imports
        // used to gate, and it was removed outright in recent Node). Do the
        // same relative-URL resolution a browser does natively, ourselves.
        if (specifier.startsWith('./') || specifier.startsWith('../')) {
            return { url: new URL(specifier, context.parentURL).href, shortCircuit: true };
        }
        if (IMPORT_MAP[specifier]) {
            return { url: IMPORT_MAP[specifier], shortCircuit: true };
        }
    }
    return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
    if (url.startsWith('http://') || url.startsWith('https://')) {
        const res = await fetch(url);
        const source = await res.text();
        return { format: 'module', source, shortCircuit: true };
    }
    return nextLoad(url, context);
}
