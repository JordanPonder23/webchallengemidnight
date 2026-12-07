// tests/lib/orchestrate.mjs
//
// "Genesis-block" cold-start orchestration for the regression suite (Task 3).
// Makes the suite safe to run headless / unattended: if the Midnight Docker
// (podman) stack isn't already up, bring it up ourselves (`podman compose
// up -d` against midnight-local-dev/standalone.yml) and poll each service's
// real port/endpoint until it answers, instead of assuming a human already
// started it. If the stack IS already running (the common case on this dev
// box -- see NOTES.md), this is a no-op after the first probe.

import net from 'net';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { ping as redisPing } from '../../api-server/shared-cache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..', '..', '..'); // worktree root
const COMPOSE_DIR = path.join(REPO_ROOT, 'midnight-local-dev');
const COMPOSE_FILE = path.join(COMPOSE_DIR, 'standalone.yml');

const SERVICES = [
    { name: 'proof-server', host: '127.0.0.1', port: 6300, http: 'http://127.0.0.1:6300/version' },
    { name: 'node', host: '127.0.0.1', port: 9944, http: 'http://127.0.0.1:9944/health' },
    { name: 'indexer', host: '127.0.0.1', port: 8088, http: null },
];

function tcpProbe(host, port, timeoutMs = 1500) {
    return new Promise((resolve) => {
        const sock = net.createConnection({ host, port, timeout: timeoutMs });
        sock.once('connect', () => { sock.destroy(); resolve(true); });
        sock.once('error', () => resolve(false));
        sock.once('timeout', () => { sock.destroy(); resolve(false); });
    });
}

async function httpProbe(url, timeoutMs = 1500) {
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), timeoutMs);
        const res = await fetch(url, { signal: ctrl.signal });
        clearTimeout(t);
        return res.ok || res.status < 500;
    } catch {
        return false;
    }
}

async function indexerGraphqlProbe(timeoutMs = 1500) {
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), timeoutMs);
        const res = await fetch('http://127.0.0.1:8088/api/v4/graphql', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: '{ __typename }' }),
            signal: ctrl.signal,
        });
        clearTimeout(t);
        if (!res.ok) return false;
        const body = await res.json();
        return body?.data?.__typename === 'Query';
    } catch {
        return false;
    }
}

async function probeAll() {
    const results = {};
    for (const svc of SERVICES) {
        results[svc.name] = await tcpProbe(svc.host, svc.port);
    }
    return results;
}

async function allUp() {
    const tcp = await probeAll();
    if (!Object.values(tcp).every(Boolean)) return false;
    // TCP accepting connections isn't the same as "ready to serve" --
    // confirm with a real request on each, mirroring the compose
    // healthchecks in standalone.yml.
    const proofOk = await httpProbe('http://127.0.0.1:6300/version');
    const nodeOk = await httpProbe('http://127.0.0.1:9944/health');
    const indexerOk = await indexerGraphqlProbe();
    return proofOk && nodeOk && indexerOk;
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

function runPodmanComposeUp() {
    return new Promise((resolve, reject) => {
        console.log(`   -> running: podman compose -f ${COMPOSE_FILE} up -d`);
        const proc = spawn('podman', ['compose', '-f', COMPOSE_FILE, 'up', '-d'], {
            cwd: COMPOSE_DIR,
            stdio: 'inherit',
        });
        proc.on('error', reject);
        proc.on('exit', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`podman compose up exited with code ${code}`));
        });
    });
}

// Task 4 ("Exercise the cold-start path for real"): the whole point of
// ensureStackUp's compose-up fallback is to handle a genuinely-stopped
// stack, but `allUp()` treats "already up" as a silent no-op -- so a run
// against a stack that was secretly already warm "passes" the cold-start
// exercise without ever having exercised it. Called only when a run
// explicitly wants to PROVE cold start (see run-all.mjs's ASSERT_COLD_START
// env flag); throws loudly if any service answers, so a false "cold start
// verified" can't happen by accident.
export async function assertStackIsDown() {
    const tcp = await probeAll();
    const anyUp = Object.values(tcp).some(Boolean);
    if (anyUp) {
        throw new Error(
            `Pre-flight cold-start assertion FAILED: expected every service down, but the ` +
            `port probe says otherwise (${JSON.stringify(tcp)}). This run does not genuinely ` +
            `exercise the cold-start path. Stop the stack first: ` +
            `\`podman compose -f ${COMPOSE_FILE} down\`.`
        );
    }
    console.log(`   Pre-flight: confirmed genuinely DOWN (port probe: ${JSON.stringify(tcp)}).\n`);
}

// Ensures node/indexer/proof-server are reachable, starting the stack via
// `podman compose up -d` if not, then polling (with a generous timeout --
// the node healthcheck alone allows up to ~40s start_period+retries, and a
// genuinely cold container pull/start can take longer) until all three
// respond for real, not just accept a TCP connection.
export async function ensureStackUp({ maxWaitMs = 180_000, pollIntervalMs = 2000 } = {}) {
    console.log('== Genesis check: is the Midnight stack already up? ==');
    if (await allUp()) {
        console.log('   All services (node :9944, indexer :8088, proof-server :6300) already up.\n');
        return { startedByUs: false };
    }

    console.log('   Not fully up -- bringing up the stack via podman compose.');
    await runPodmanComposeUp();

    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
        if (await allUp()) {
            console.log('   Stack is up.\n');
            return { startedByUs: true };
        }
        await sleep(pollIntervalMs);
    }

    const tcp = await probeAll();
    throw new Error(
        `Midnight stack did not come up within ${maxWaitMs}ms. ` +
        `Port probes: ${JSON.stringify(tcp)}. Check \`podman ps\` / \`podman compose -f ${COMPOSE_FILE} logs\`.`
    );
}

// Task 9: same "never trust inherited processes" cold-start philosophy as
// ensureStackUp() above, applied to the shared Redis cache the read-model
// v1 layer depends on. Unlike the Midnight stack, Redis isn't a dependency
// this suite requires exclusively -- other worktrees' overnight runs on
// this same host can be using port 6379 too (see BACKLOG.md's Ground Rules
// on ports 3000-3002) -- so this only ever creates/starts a container if
// NOTHING answers on 6379 yet, and tolerates "container name already in
// use" / "already started" errors from a concurrent run racing to do the
// same thing: either way, the poll loop below is the actual source of
// truth, not whether our own create/start command happened to win the race.
const REDIS_CONTAINER_NAME = 'pipeline-redis';
const REDIS_IMAGE = 'docker.io/library/redis:7-alpine';

function runPodman(args) {
    return new Promise((resolve, reject) => {
        const proc = spawn('podman', args, { stdio: 'inherit' });
        proc.on('error', reject);
        proc.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`podman ${args.join(' ')} exited ${code}`))));
    });
}

export async function ensureRedisUp({ maxWaitMs = 30_000, pollIntervalMs = 500 } = {}) {
    console.log('== Genesis check: is the shared Redis cache (Task 9) already up? ==');
    if (await redisPing()) {
        console.log('   Redis already reachable on 127.0.0.1:6379.\n');
        return { startedByUs: false };
    }

    console.log(`   Not reachable -- starting/creating container "${REDIS_CONTAINER_NAME}".`);
    try {
        await runPodman(['start', REDIS_CONTAINER_NAME]);
    } catch {
        try {
            await runPodman(['run', '-d', '--name', REDIS_CONTAINER_NAME, '-p', '6379:6379', REDIS_IMAGE]);
        } catch (err) {
            // Could be "name already in use" from a concurrent worktree run
            // winning the race, or a genuine failure -- either way, let the
            // poll loop below be the actual judge.
            console.log(`   (start/run attempt reported: ${err.message} -- polling to see if it's up anyway)`);
        }
    }

    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
        if (await redisPing()) {
            console.log('   Redis is up.\n');
            return { startedByUs: true };
        }
        await sleep(pollIntervalMs);
    }

    throw new Error(
        `Redis did not come up within ${maxWaitMs}ms on 127.0.0.1:6379. Check ` +
        `\`podman ps -a --filter name=${REDIS_CONTAINER_NAME}\` / \`podman logs ${REDIS_CONTAINER_NAME}\`.`
    );
}

export { COMPOSE_FILE, COMPOSE_DIR };
