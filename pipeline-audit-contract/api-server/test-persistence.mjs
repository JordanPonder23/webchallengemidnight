// api-server/test-persistence.mjs
//
// End-to-end test for Task 2 ("persist deployed contract address"), run
// against a LIVE local Midnight stack (not mocked). Spawns real
// `node server.js` child processes to exercise actual process restarts:
//   1. fresh clone (no deployed-address.json)   -> deploy required, as today
//   2. restart after a successful deploy        -> reconnects to the SAME
//                                                    address, no redeploy,
//                                                    reads still work
//   3. corrupt deployed-address.json             -> startup fails fast and
//                                                    loudly, non-zero exit
//   4. stale deployed-address.json (unreachable
//      address, e.g. after a chain reset)        -> same: loud, fast, non-
//                                                    zero exit
//   5. REDEPLOY=true with a stale file present   -> starts fine, ignores
//                                                    the file, a fresh
//                                                    deploy overwrites it
//   6. Mismatched "chain" (network name)          -> loud exit(1), message
//                                                    names expected vs
//                                                    found chain ("WRONG
//                                                    NETWORK")
//   7. Mismatched chainGenesisHash, same chain
//      name (chain reset/recreated under the
//      same network label)                        -> loud exit(1),
//                                                    "WRONG NETWORK STATE"
//   8. Missing chainGenesisHash / artifacts
//      fields (file predates this check, or was
//      hand-edited)                                -> stale-file path
//      Mismatched artifact/compiler version        -> loud exit(1),
//                                                    "needs a fresh
//                                                    deploy" message
//
// See api-server/deployed-address.js and NOTES.md ("Enforce chain/version
// on reconnect") for the detection logic these scenarios exercise.
//
// Usage: node test-persistence.mjs [port]
// (defaults to 3011; backs up/restores this worktree's own
// deployed-address.json around the whole run, so it's safe to run against a
// checkout that already has a real deployment on file.)

import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADDRESS_FILE = path.join(__dirname, '..', 'deployed-address.json');
const PORT = process.argv[2] || '3011';
const BASE = `http://localhost:${PORT}`;

let passCount = 0;
let failCount = 0;
function check(label, cond, extra = '') {
    if (cond) {
        passCount++;
        console.log(`  PASS  ${label}`);
    } else {
        failCount++;
        console.log(`  FAIL  ${label}  ${extra}`);
    }
}

function backupAddressFile() {
    return fs.existsSync(ADDRESS_FILE) ? fs.readFileSync(ADDRESS_FILE, 'utf8') : null;
}
function restoreAddressFile(backup) {
    if (backup === null) fs.rmSync(ADDRESS_FILE, { force: true });
    else fs.writeFileSync(ADDRESS_FILE, backup);
}
function flipFirstHexChar(addr) {
    return (addr[0] === 'f' ? 'e' : 'f') + addr.slice(1);
}

// Spawns `node server.js` and resolves as soon as either it logs its
// "listening" line (fully initialized -- see server.js's eager startup
// init) or the process exits, whichever comes first. Bounded by a safety
// timeout so a hung server can't hang the test suite.
function spawnServer(env = {}) {
    return new Promise((resolve) => {
        const child = spawn('node', ['server.js'], {
            cwd: __dirname,
            env: { ...process.env, PORT, ...env },
        });
        let output = '';
        let settled = false;
        const settle = (result) => {
            if (settled) return;
            settled = true;
            resolve(result);
        };
        child.stdout.on('data', (d) => {
            output += d.toString();
            // Wait for the server's own "fully up" marker, not "listening
            // on" (which prints earlier in the same synchronous console.log
            // burst, in app.listen's callback, before the trailing lines in
            // that same burst have necessarily been flushed to this 'data'
            // handler) and not "Reconnected to existing contract" (which,
            // confusingly, also appears much earlier, inside
            // _doInitialize()'s fast pre-wallet-sync reconnect check -- see
            // server.js's "Startup complete" line, which is deliberately
            // unique and always the true last line printed before the
            // server accepts connections).
            if (/Startup complete/.test(output)) {
                settle({ child, output: () => output, exited: false });
            }
        });
        child.stderr.on('data', (d) => { output += d.toString(); });
        child.on('exit', (code) => settle({ child: null, output: () => output, exited: true, code }));
        setTimeout(() => settle({ child, output: () => output, exited: false, timedOut: true }), 90_000);
    });
}

function killAndWait(child) {
    return new Promise((resolve) => {
        if (!child || child.exitCode !== null) return resolve();
        child.on('exit', () => resolve());
        child.kill('SIGTERM');
    });
}

async function post(reqPath, body) {
    const res = await fetch(`${BASE}${reqPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
    });
    let json;
    try { json = await res.json(); } catch { json = {}; }
    return { status: res.status, body: json };
}

async function get(reqPath) {
    const res = await fetch(`${BASE}${reqPath}`);
    let json;
    try { json = await res.json(); } catch { json = {}; }
    return { status: res.status, body: json };
}

async function main() {
    console.log(`Testing against a fresh api-server on port ${PORT}\n`);
    const originalBackup = backupAddressFile();

    try {
        console.log('== 1. Fresh clone (no deployed-address.json) ==');
        fs.rmSync(ADDRESS_FILE, { force: true });
        let r = await spawnServer();
        check('server started without a deployed-address.json', !r.exited, r.output());
        check('health reports no contract deployed', /No deployed contract yet/.test(r.output()), r.output());

        const noTask = await get('/api/tasks/whatever');
        check('reading a task before any deploy fails (contract not deployed)', noTask.status >= 400, JSON.stringify(noTask));

        const deployRes = await post('/api/deploy', {});
        check('deploy succeeds', deployRes.status === 200 && !!deployRes.body.address, JSON.stringify(deployRes));
        const firstAddress = deployRes.body.address;

        check('deployed-address.json was written', fs.existsSync(ADDRESS_FILE));
        const record1 = JSON.parse(fs.readFileSync(ADDRESS_FILE, 'utf8'));
        check('deployed-address.json records the deployed address', record1.address === firstAddress, JSON.stringify(record1));
        check('deployed-address.json records a deploy tx id', typeof record1.deployTxId === 'string' && record1.deployTxId.length > 0, JSON.stringify(record1));
        check('deployed-address.json records the chain', record1.chain === 'undeployed', JSON.stringify(record1));
        check('deployed-address.json records a chain genesis hash', typeof record1.chainGenesisHash === 'string' && record1.chainGenesisHash.startsWith('0x'), JSON.stringify(record1));
        check('deployed-address.json records artifact/compiler version', typeof record1.artifacts?.compilerVersion === 'string', JSON.stringify(record1));
        check('deployed-address.json records a timestamp', typeof record1.deployedAt === 'string' && !Number.isNaN(Date.parse(record1.deployedAt)), JSON.stringify(record1));

        // "some-task-id" was never submitted, so a correctly-working contract
        // reports it as 404, not 200 -- this is just confirming the contract
        // is actually callable post-deploy (no 500/connection error), not
        // that the specific id exists. (GET /api/tasks/:taskId's 404
        // translation for a never-inserted key predates this task -- see
        // NOTES.md, "Task 1: signature scheme".)
        const readAfterDeploy = await get('/api/tasks/some-task-id');
        check('tasks endpoint reachable (404, not a connection/deploy error) right after deploy', readAfterDeploy.status === 404, JSON.stringify(readAfterDeploy));

        await killAndWait(r.child);
        console.log();

        console.log('== 2. Restart after a successful deploy (matching chain/version -> connects) ==');
        r = await spawnServer();
        check('server started on restart', !r.exited, r.output());
        check('server logged a reconnect to the previous address', r.output().includes(firstAddress) && /Reconnected/.test(r.output()), r.output());

        const health = await get('/health');
        check('health reports the SAME contract address after restart', health.body.contractAddress === firstAddress, JSON.stringify(health));

        const readAfterRestart = await get('/api/tasks/some-task-id');
        check('tasks endpoint still reachable after restart (404, no new deploy needed)', readAfterRestart.status === 404, JSON.stringify(readAfterRestart));

        await killAndWait(r.child);
        console.log();

        console.log('== 3. Corrupt deployed-address.json ==');
        fs.writeFileSync(ADDRESS_FILE, '{ not valid json');
        const t0 = Date.now();
        r = await spawnServer();
        const elapsedMs = Date.now() - t0;
        check('server exits (does not come up) on a corrupt file', r.exited === true, r.output());
        check('exit code is non-zero', r.code !== 0, String(r.code));
        check('failure message is actionable (mentions REDEPLOY)', /REDEPLOY/.test(r.output()), r.output());
        check('fails fast, before any wallet-sync wait', elapsedMs < 20_000, `${elapsedMs}ms`);
        console.log();

        console.log('== 4. Stale deployed-address.json (unreachable address) ==');
        const staleRecord = { ...record1, address: flipFirstHexChar(record1.address) };
        fs.writeFileSync(ADDRESS_FILE, JSON.stringify(staleRecord, null, 2));
        r = await spawnServer();
        check('server exits on a stale/unreachable address', r.exited === true, r.output());
        check('exit code is non-zero (stale)', r.code !== 0, String(r.code));
        check('failure message names the stale address', r.output().includes(staleRecord.address), r.output());
        check('failure message is actionable (mentions REDEPLOY)', /REDEPLOY/.test(r.output()), r.output());
        console.log();

        console.log('== 5. REDEPLOY=true overrides a stale file ==');
        r = await spawnServer({ REDEPLOY: 'true' });
        check('server starts with REDEPLOY=true despite a stale file', !r.exited, r.output());
        check('server logs that it is ignoring the existing file', /REDEPLOY requested/.test(r.output()), r.output());

        const redeployRes = await post('/api/deploy', {});
        check('fresh deploy succeeds under REDEPLOY', redeployRes.status === 200 && !!redeployRes.body.address, JSON.stringify(redeployRes));
        const secondAddress = redeployRes.body.address;
        check('fresh deploy produced a NEW address', secondAddress !== firstAddress, `${secondAddress} vs ${firstAddress}`);

        const record2 = JSON.parse(fs.readFileSync(ADDRESS_FILE, 'utf8'));
        check('deployed-address.json overwritten with the new address', record2.address === secondAddress, JSON.stringify(record2));

        await killAndWait(r.child);
        console.log();

        console.log('== 6. Mismatched chain (network name) -> WRONG NETWORK ==');
        const wrongChainRecord = { ...record2, chain: 'testnet' };
        fs.writeFileSync(ADDRESS_FILE, JSON.stringify(wrongChainRecord, null, 2));
        r = await spawnServer();
        check('server exits on a mismatched chain', r.exited === true, r.output());
        check('exit code is non-zero (wrong chain)', r.code !== 0, String(r.code));
        check('failure message names the recorded ("testnet") chain', r.output().includes('"testnet"'), r.output());
        check('failure message names the currently-configured ("undeployed") chain', r.output().includes('"undeployed"'), r.output());
        check('failure message calls this out as the wrong network', /WRONG NETWORK/.test(r.output()), r.output());
        console.log();

        console.log('== 7. Mismatched chainGenesisHash, same chain name -> WRONG NETWORK STATE ==');
        const wrongGenesisRecord = { ...record2, chainGenesisHash: '0xdeadbeef00000000000000000000000000000000000000000000000000000000' };
        fs.writeFileSync(ADDRESS_FILE, JSON.stringify(wrongGenesisRecord, null, 2));
        r = await spawnServer();
        check('server exits on a mismatched genesis hash', r.exited === true, r.output());
        check('exit code is non-zero (wrong genesis)', r.code !== 0, String(r.code));
        check('failure message names the recorded genesis hash', r.output().includes(wrongGenesisRecord.chainGenesisHash), r.output());
        check('failure message calls this out as a different chain instance', /WRONG NETWORK STATE/.test(r.output()), r.output());
        check('failure message is actionable (mentions REDEPLOY)', /REDEPLOY/.test(r.output()), r.output());
        console.log();

        console.log('== 8. Missing chain/version fields -> treated as stale ==');
        const missingGenesis = { ...record2 };
        delete missingGenesis.chainGenesisHash;
        fs.writeFileSync(ADDRESS_FILE, JSON.stringify(missingGenesis, null, 2));
        r = await spawnServer();
        check('server exits when chainGenesisHash is missing', r.exited === true, r.output());
        check('exit code is non-zero (missing genesis hash)', r.code !== 0, String(r.code));
        check('failure message treats missing genesis hash as stale (mentions REDEPLOY)', /REDEPLOY/.test(r.output()), r.output());

        const missingArtifacts = { ...record2 };
        delete missingArtifacts.artifacts;
        fs.writeFileSync(ADDRESS_FILE, JSON.stringify(missingArtifacts, null, 2));
        r = await spawnServer();
        check('server exits when artifacts block is missing', r.exited === true, r.output());
        check('exit code is non-zero (missing artifacts)', r.code !== 0, String(r.code));
        check('failure message treats missing artifacts as stale (mentions REDEPLOY)', /REDEPLOY/.test(r.output()), r.output());
        console.log();

        console.log('== 9. Mismatched artifact/compiler version -> needs a fresh deploy ==');
        const wrongVersionRecord = {
            ...record2,
            artifacts: { ...record2.artifacts, compilerVersion: '0.99.0' },
        };
        fs.writeFileSync(ADDRESS_FILE, JSON.stringify(wrongVersionRecord, null, 2));
        r = await spawnServer();
        check('server exits on a mismatched compiler version', r.exited === true, r.output());
        check('exit code is non-zero (version mismatch)', r.code !== 0, String(r.code));
        check('failure message names recorded vs current compiler version', r.output().includes('0.99.0') && r.output().includes(record2.artifacts.compilerVersion), r.output());
        check('failure message is actionable (mentions REDEPLOY)', /REDEPLOY/.test(r.output()), r.output());
        console.log();
    } finally {
        restoreAddressFile(originalBackup);
    }

    console.log(`${passCount} passed, ${failCount} failed`);
    process.exit(failCount > 0 ? 1 : 0);
}

main();
