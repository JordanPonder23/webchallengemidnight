// tests/lib/spawn-server.mjs
//
// Spawns a throwaway api-server instance for the regression suite: its own
// port, its own scratch deployed-address.json (via DEPLOYED_ADDRESS_FILE --
// see api-server/deployed-address.js), so every run starts from a truly
// fresh contract and is safe to re-run repeatedly without clobbering
// whatever deployed-address.json a human/other worktree is using. This
// deliberately exercises the DEPLOYED_ADDRESS_FILE override path, which
// NOTES.md ("Task 2") flagged as added-but-never-exercised.
//
// Waits for the literal LAST line of server.js's startup banner
// ("Startup complete") before resolving -- see NOTES.md ("Task 1:
// three-party wallets", "A readiness-detection race in spawn-server.mjs")
// for the bug this fixes. A prior version matched "No deployed contract
// yet" OR "Reconnected to existing contract", believing both were printed
// inside the app.listen() callback (i.e. server already accepting
// connections). That's only true for the former -- "Reconnected to
// existing contract" is printed by deployed-address.js's
// resolveReconnectAddress() during _doInitialize()'s EARLY reconnect
// check, well before wallet loading/DUST registration/listen(). Every
// prior exerciser of this helper (tests/regression.mjs) only ever used
// REDEPLOY=true against a brand-new address file, so that message never
// fired and the bug was latent. Task 1's three-party suite was the first
// to spawn a server with REDEPLOY=false against an EXISTING address file
// (vendor/auditor reconnecting to admin's freshly-deployed contract),
// which resolved `ready` the instant "Reconnected..." printed -- while the
// child was still deep in wallet sync/DUST registration, well before
// listen() -- producing an ECONNREFUSED race against the very next HTTP
// call. "Startup complete" is the actual final line of the listen()
// callback on BOTH the fresh-deploy and reconnect-pending paths, so it's
// correct for either.

import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_SERVER_DIR = path.join(__dirname, '..', '..', 'api-server');
const TMP_DIR = path.join(__dirname, '..', '.tmp');

function freshAddressFilePath() {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    return path.join(TMP_DIR, `deployed-address.test-${process.pid}-${Date.now()}.json`);
}

// Task 29a: same disposable-scratch-file philosophy as freshAddressFilePath
// above, for api-server/content-store.js's new sqlite file -- each spawned
// server gets its OWN store, so repeated test runs don't pile rows into one
// ever-growing shared file, and two suites running concurrently (or a
// concurrent overnight run in a different worktree) can never collide on
// the same recordId.
function freshContentStoreDbPath() {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    return path.join(TMP_DIR, `content-store.test-${process.pid}-${Date.now()}.sqlite`);
}

// Task 29e finding: api-server/commit-queue.js has the exact same
// COMMIT_QUEUE_DB_PATH override api-server/content-store.js's
// CONTENT_STORE_DB_PATH already gets scoped through above -- but this
// function never scoped it, so every spawnFreshServer() call (every test
// suite, plus any ad hoc script built on this helper) shared ONE default
// `api-server/data/commit-queue.sqlite` file. A row a test deliberately
// leaves at PENDING or FAILED_PERMANENT (e.g. a Section 6 DUST-cap negative
// case) survives that server process's shutdown and sits in the shared
// file; the NEXT spawnFreshServer() call -- against a brand-new contract
// address with brand-new (zeroed) on-chain nonces -- picks it up on its
// first scheduled flush and gets a stale "Replay: nonce must increase"
// (or similarly invalid) failure batched into its own, unrelated
// transaction. Found while building Task 29e's own manual end-to-end
// demo (see NOTES.md "Task 29e") immediately after a full `npm test` run
// had left exactly one PENDING and one FAILED_PERMANENT row behind.
// Same disposable-scratch-file fix as freshContentStoreDbPath above.
function freshCommitQueueDbPath() {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    return path.join(TMP_DIR, `commit-queue.test-${process.pid}-${Date.now()}.sqlite`);
}

// `walletSeed`/`dbName`/`addressFile`/`redeploy` support Task 1's three-party
// suite (tests/three-party.mjs), which spawns THREE of these -- admin,
// vendor, auditor -- each with its own real WALLET_SEED (so each is a
// genuinely distinct on-chain wallet, not just a distinct Schnorr key under
// one shared wallet), its own LevelDB dir (MIDNIGHT_DB_NAME -- see NOTES.md,
// "Task 1: three-party wallets"), and all three pointed at the SAME
// addressFile so only the first (admin, which deploys) writes it and the
// other two reconnect to that same contract instead of deploying their own.
// `debugMode` (default true): every existing live suite that uses this
// helper reads /api/debug/* routes (circuit-calls, content-store history,
// reconciliation, the tamper primitive, ...), so the default keeps them
// all working unmodified post-lockdown. tests/debug-lockdown.mjs is the one
// caller that passes `debugMode: false` deliberately, to prove the gate
// 404s every /api/debug/* route when the flag is genuinely unset -- it
// explicitly deletes DEBUG_MODE from the child's env rather than setting
// '0', so that negative case matches the real deployed posture exactly
// (unset, not "set to a falsy string").
export async function spawnFreshServer({
    port,
    readyTimeoutMs = 120_000,
    walletSeed,
    dbName,
    addressFile: addressFileOverride,
    redeploy = true,
    contentStoreDbPath: contentStoreDbPathOverride,
    commitQueueDbPath: commitQueueDbPathOverride,
    debugMode = true,
} = {}) {
    const addressFile = addressFileOverride || freshAddressFilePath();
    const contentStoreDbPath = contentStoreDbPathOverride || freshContentStoreDbPath();
    const commitQueueDbPath = commitQueueDbPathOverride || freshCommitQueueDbPath();
    // Belt-and-suspenders: DEPLOYED_ADDRESS_FILE already points at a file
    // that doesn't exist, so the server would deploy fresh regardless, but
    // REDEPLOY=true keeps this suite correct even if a future change makes
    // the file pre-exist for some reason (e.g. a leftover from a killed run).
    const env = {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        DEPLOYED_ADDRESS_FILE: addressFile,
        REDEPLOY: redeploy ? 'true' : 'false',
        CONTENT_STORE_DB_PATH: contentStoreDbPath,
        COMMIT_QUEUE_DB_PATH: commitQueueDbPath,
    };
    if (walletSeed) env.WALLET_SEED = walletSeed;
    if (dbName) env.MIDNIGHT_DB_NAME = dbName;
    if (debugMode) {
        env.DEBUG_MODE = '1';
    } else {
        delete env.DEBUG_MODE;
    }

    const proc = spawn('node', ['server.js'], { cwd: API_SERVER_DIR, env });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const ready = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                reject(new Error(
                    `api-server did not finish startup within ${readyTimeoutMs}ms.\n` +
                    `--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`
                ));
            }
        }, readyTimeoutMs);

        proc.stdout.on('data', (chunk) => {
            stdout += chunk.toString();
            if (!settled && stdout.includes('Startup complete')) {
                settled = true;
                clearTimeout(timer);
                resolve();
            }
        });
        proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
        proc.on('exit', (code) => {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(new Error(`api-server exited early (code ${code}) during startup.\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`));
            }
        });
        proc.on('error', (err) => {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(err);
            }
        });
    });

    await ready;

    return {
        baseUrl: `http://127.0.0.1:${port}`,
        proc,
        addressFile,
        contentStoreDbPath,
        getLogs: () => ({ stdout, stderr }),
        async stop() {
            if (proc.exitCode !== null || proc.killed) return;
            proc.kill('SIGTERM');
            await new Promise((resolve) => {
                const t = setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* already gone */ } resolve(); }, 5000);
                proc.once('exit', () => { clearTimeout(t); resolve(); });
            });
            try { fs.unlinkSync(addressFile); } catch { /* fine if absent */ }
            // WAL mode (content-store.js) leaves -wal/-shm sidecar files
            // alongside the main .sqlite file until a clean close -- the
            // server process just got SIGTERM/SIGKILL'd above, not a
            // graceful db.close(), so sweep all three.
            for (const suffix of ['', '-wal', '-shm']) {
                try { fs.unlinkSync(contentStoreDbPath + suffix); } catch { /* fine if absent */ }
            }
        },
    };
}
