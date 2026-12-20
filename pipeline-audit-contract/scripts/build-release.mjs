// scripts/build-release.mjs
//
// Deployment spike (BACKLOG.md "Deployment spike"): assembles the
// production-mode artifact bundle this task's done condition requires --
// a pruned, secret-free copy of api-server/vendor-console/auditor-gui
// (plus the compiled contract artifacts api-server needs on disk,
// NodeZkConfigProvider-style, per NOTES.md's known trap #4) under
// dist/release/, with every test/dev-only/backup file left out.
//
// Deliberately NOT a bundler step -- nothing in this repo is bundled
// (plain ES modules + an import map, see vendor-console/public/index.html).
// "Build" here means "assemble the exact tree you'd rsync to a VPS."
//
// node_modules handling: symlinked back to this workspace's own installed
// node_modules (fast, zero network risk, correct for THIS host) rather
// than reinstalled fresh. This proves the pruned SOURCE layout boots
// correctly; it does NOT prove `npm install` portability, and a symlink
// can't cross machines anyway.
//
// CORRECTED 2026-12-20 (empirically, not guessed -- see DEPLOYMENT-PLAN.md
// §3.2/§9): this bundle is NOT what a fresh VPS should `npm install`
// against. It ships no package-lock.json and omits the `counter-cli`
// workspace entirely; a fresh `npm install --legacy-peer-deps` run
// against JUST this pruned tree resolves the hoisted root
// `@midnight-ntwrk/compact-runtime` to 0.15.0 with no
// `contract/node_modules` override, reproducing the exact "Version
// mismatch: compiled code expects 0.16.0, runtime is 0.15.0" crash this
// script's own history (below) already hit once. Verified fix: run
// `npm install --legacy-peer-deps` at the FULL `pipeline-audit-contract/`
// root (package-lock.json + all three workspaces present) on the target
// host instead -- confirmed this reproduces the correct
// `contract/node_modules/@midnight-ntwrk/compact-runtime@0.16.0` override
// and boots api-server for real. `npm ci` does not work either way (no
// package-lock.json ships in the bundle, and `npm ci` requires one). This
// bundle's remaining real value is as the secret-free "what's load-bearing"
// reference DEPLOYMENT-PLAN.md §1 describes, and for same-machine dry runs
// like §6 below -- not as the thing you copy to a fresh VPS.
//
// Found by this script's own first dry run (not guessed): this is an npm
// workspace, and TWO packages (api-server/, contract/) carry their OWN
// local node_modules override directory for dependencies whose version
// conflicts with the hoisted root (api-server/node_modules: wallet-sdk-*
// + uuid; contract/node_modules: @midnight-ntwrk/compact-runtime@0.16.0,
// vs root's pinned 0.15.0 -- same version-skew class as NOTES.md's
// documented ledger-v8 duplicate-package trap, just a different package).
// Symlinking ONLY the root node_modules into each service (the first cut
// of this script) skipped those local overrides and resolved the WRONG
// compact-runtime version, which fails loudly and immediately
// ("Version mismatch: compiled code expects 0.16.0, runtime is 0.15.0") --
// see DEPLOYMENT-PLAN.md / NOTES.md for this exact failure, kept as a
// documented trap rather than silently fixed-and-forgotten. The fix: each
// service's OWN local node_modules is symlinked first (so Node's
// nearest-wins resolution still finds the override), and a SEPARATE root
// node_modules symlink lives one level up, at dist/release/node_modules,
// so anything NOT locally overridden still resolves exactly as it does
// in the unbundled source tree.
//
// Usage: node scripts/build-release.mjs [--out <dir>]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..'); // pipeline-audit-contract/

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const OUT_DIR = outIdx !== -1 && args[outIdx + 1]
    ? path.resolve(args[outIdx + 1])
    : path.join(REPO_ROOT, 'dist', 'release');

// Per-service exclude lists -- dev/test/backup/inspect files that must
// never ship. Matched against the path relative to each service's own
// root directory.
const EXCLUDE_API_SERVER = new Set([
    'midnight-level-db', // runtime private-state DB -- regenerated fresh per deploy
    'data', // content-store.js / commit-queue.js sqlite -- regenerated fresh
    'node_modules', // handled separately -- see symlinkNodeModules()
    'test-persistence.mjs',
    'test-signature-auth.mjs',
    'inspect-all.js',
    'inspect-output.txt',
    'inspect-sdk.js',
    'install-output.txt',
    'midnight-client-back.js',
    'midnight-client.old',
    'server-backup.js',
    'package-lock.json',
]);

const EXCLUDE_DOTFILES_AND_SECRETS = (relPath) => {
    const base = path.basename(relPath);
    // Never ship a real .env, only .env.example-style templates. There are
    // none of these in api-server/vendor-console/auditor-gui today, but
    // this guard makes a future one a build failure, not a silent leak.
    if (base.endsWith('.env') && !base.endsWith('.env.example')) return true;
    if (base === '.env') return true;
    return false;
};

function rmrf(p) {
    fs.rmSync(p, { recursive: true, force: true });
}

function copyPruned(srcDir, destDir, excludeTopLevel) {
    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        if (excludeTopLevel.has(entry.name)) continue;
        const srcPath = path.join(srcDir, entry.name);
        const destPath = path.join(destDir, entry.name);
        if (EXCLUDE_DOTFILES_AND_SECRETS(entry.name)) continue;
        fs.cpSync(srcPath, destPath, { recursive: true, dereference: true });
    }
}

// Symlinks `serviceDir/node_modules` to the REAL service's own local
// node_modules override, if the source service has one (api-server/,
// contract/ both do -- see header comment). A root-level fallback
// symlink (dist/release/node_modules -> real root node_modules) is
// created separately, once, by rootNodeModulesFallback() below, so
// anything not locally overridden still resolves exactly as it does in
// the unbundled source tree's own node_modules walk-up.
function symlinkOwnNodeModules(realServiceDir, destServiceDir) {
    const real = path.join(realServiceDir, 'node_modules');
    if (!fs.existsSync(real)) return;
    const link = path.join(destServiceDir, 'node_modules');
    fs.symlinkSync(real, link, 'dir');
}

function rootNodeModulesFallback() {
    const real = path.join(REPO_ROOT, 'node_modules');
    const link = path.join(OUT_DIR, 'node_modules');
    fs.symlinkSync(real, link, 'dir');
}

console.log(`Building release bundle -> ${OUT_DIR}`);
rmrf(OUT_DIR);
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---- root node_modules fallback (must exist before any service symlink
// walk-up is exercised) ----
rootNodeModulesFallback();

// ---- api-server ----
{
    const dest = path.join(OUT_DIR, 'api-server');
    copyPruned(path.join(REPO_ROOT, 'api-server'), dest, EXCLUDE_API_SERVER);
    symlinkOwnNodeModules(path.join(REPO_ROOT, 'api-server'), dest);
    console.log('  api-server: OK');
}

// ---- contract (only the compiled artifacts api-server's CONTRACT_PATH
// and NodeZkConfigProvider need on disk -- not contract/src/*.compact
// sources, not contract/node_modules' test deps -- PLUS contract's own
// node_modules override, which the compiled contract code's bare
// `@midnight-ntwrk/compact-runtime` import resolves against first) ----
{
    const destOut = path.join(OUT_DIR, 'contract', 'src', 'pipeline2-out');
    fs.mkdirSync(path.dirname(destOut), { recursive: true });
    fs.cpSync(
        path.join(REPO_ROOT, 'contract', 'src', 'pipeline2-out'),
        destOut,
        { recursive: true, dereference: true }
    );
    symlinkOwnNodeModules(path.join(REPO_ROOT, 'contract'), path.join(OUT_DIR, 'contract'));
    console.log('  contract/src/pipeline2-out (compiled artifacts): OK');
}

// ---- vendor-console / auditor-gui (static-serving GUIs; ship verbatim,
// nothing dev-only lives under these two today) ----
for (const site of ['vendor-console', 'auditor-gui']) {
    const dest = path.join(OUT_DIR, site);
    copyPruned(path.join(REPO_ROOT, site), dest, new Set());
    console.log(`  ${site}: OK`);
}

// ---- root package.json (reference only -- NOT installed against in this
// bundle; see header comment) ----
fs.cpSync(path.join(REPO_ROOT, 'package.json'), path.join(OUT_DIR, 'package.json'));

// ---- manifest describing what was pruned, for anyone auditing the bundle ----
fs.writeFileSync(
    path.join(OUT_DIR, 'BUNDLE-MANIFEST.json'),
    JSON.stringify({
        builtAt: new Date().toISOString(),
        excludedFromApiServer: [...EXCLUDE_API_SERVER],
        nodeModules: 'symlinked to workspace root (see scripts/build-release.mjs header comment)',
        note: 'Production artifact bundle for the Deployment spike dry run. Not a standalone portable tarball -- see DEPLOYMENT-PLAN.md.',
    }, null, 2)
);

console.log('Release bundle built.');
