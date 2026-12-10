// tests/debug-lockdown.mjs
//
// Debug endpoint lockdown (pre-deployment security task, fork summary §6.2):
// every /api/debug/* route in api-server/server.js -- including the
// content-store tamper primitive -- must be gated behind DEBUG_MODE=1,
// default OFF, and return a bare 404 (not 403) when off, so an unauthenticated
// prober can't even tell the surface exists. The gate itself lives in
// server.js as an app.use('/api/debug', ...) middleware registered before
// any debug route.
//
// This suite proves BOTH postures against a live, freshly-spawned server:
//   1. DEBUG_MODE unset -> every /api/debug/* route 404s.
//   2. DEBUG_MODE=1      -> every /api/debug/* route is reachable again
//      (not necessarily 200 -- the tamper primitive legitimately errors on
//      a recordId that was never written, which is a DIFFERENT status than
//      the gate's 404 and proves the real handler ran, not the gate).
//
// Deliberately does NOT re-prove the tamper-detection/reconciliation
// behavior itself -- tests/regression.mjs (run with DEBUG_MODE=1, the
// spawnFreshServer default) already covers that end-to-end. This suite's
// whole job is the gate, not the primitive's own behavior.

import { spawnFreshServer } from './lib/spawn-server.mjs';

const PORT = Number(process.env.DEBUG_LOCKDOWN_TEST_PORT || 3150);

// Every route currently under /api/debug/* in api-server/server.js. Kept as
// an explicit list (not derived from the server) so this suite fails loudly
// -- "route X isn't covered" -- if a future /api/debug/* route is added
// here without a matching entry, rather than silently passing because it
// happened to iterate over whatever the server exposes.
const DEBUG_ROUTES = [
    { method: 'GET', path: '/api/debug/circuit-calls' },
    { method: 'GET', path: '/api/debug/commit-queue' },
    { method: 'GET', path: '/api/debug/shared-cache-stats' },
    { method: 'GET', path: '/api/debug/content-store/lockdown-test-record/history' },
    { method: 'GET', path: '/api/debug/reconciliation' },
    { method: 'POST', path: '/api/debug/reconciliation/run-now', body: {} },
    { method: 'POST', path: '/api/debug/content-store/lockdown-test-record/tamper', body: { value: 'tampered-by-debug-lockdown-test' } },
];

export async function runDebugLockdownSuite() {
    let passCount = 0;
    let failCount = 0;
    const failures = [];

    function check(label, cond, extra = '') {
        if (cond) {
            passCount++;
            console.log(`  PASS  ${label}`);
        } else {
            failCount++;
            failures.push(label);
            console.log(`  FAIL  ${label}  ${extra}`);
        }
    }

    async function request(baseUrl, route) {
        const res = await fetch(`${baseUrl}${route.path}`, {
            method: route.method,
            headers: route.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
            body: route.body !== undefined ? JSON.stringify(route.body) : undefined,
        });
        const text = await res.text();
        return { status: res.status, rawText: text };
    }

    console.log('\n== Spawning a fresh api-server with DEBUG_MODE unset (debug-lockdown suite, OFF posture) ==');
    let offServer;
    try {
        offServer = await spawnFreshServer({ port: PORT, debugMode: false });
        console.log(`  server up: ${offServer.baseUrl}`);

        console.log('\n== 1. DEBUG_MODE unset: every /api/debug/* route 404s ==');
        for (const route of DEBUG_ROUTES) {
            const r = await request(offServer.baseUrl, route);
            check(
                `${route.method} ${route.path} -> 404 when DEBUG_MODE is unset`,
                r.status === 404,
                `got ${r.status}: ${r.rawText.slice(0, 200)}`
            );
        }
    } finally {
        if (offServer) await offServer.stop();
    }

    console.log('\n== Spawning a fresh api-server with DEBUG_MODE=1 (debug-lockdown suite, ON posture) ==');
    let onServer;
    try {
        onServer = await spawnFreshServer({ port: PORT, debugMode: true });
        console.log(`  server up: ${onServer.baseUrl}`);

        console.log('\n== 2. DEBUG_MODE=1: every /api/debug/* route is reachable again (gate no longer blocks it) ==');
        for (const route of DEBUG_ROUTES) {
            const r = await request(onServer.baseUrl, route);
            check(
                `${route.method} ${route.path} -> not 404 when DEBUG_MODE=1`,
                r.status !== 404,
                `got ${r.status}: ${r.rawText.slice(0, 200)}`
            );
        }

        console.log('\n== 3. DEBUG_MODE=1: representative GET routes come back clean (200, sane shape) ==');
        {
            const r = await request(onServer.baseUrl, { method: 'GET', path: '/api/debug/circuit-calls' });
            check('GET /api/debug/circuit-calls -> 200', r.status === 200, r.rawText);
        }
        {
            const r = await request(onServer.baseUrl, { method: 'GET', path: '/api/debug/commit-queue' });
            check('GET /api/debug/commit-queue -> 200', r.status === 200, r.rawText);
        }
        {
            const r = await request(onServer.baseUrl, { method: 'GET', path: '/api/debug/shared-cache-stats' });
            check('GET /api/debug/shared-cache-stats -> 200', r.status === 200, r.rawText);
        }
        {
            const r = await request(onServer.baseUrl, { method: 'GET', path: '/api/debug/content-store/lockdown-test-record/history' });
            check('GET /api/debug/content-store/:recordId/history -> 200 (empty history for a never-written recordId)', r.status === 200, r.rawText);
        }
        {
            const r = await request(onServer.baseUrl, { method: 'GET', path: '/api/debug/reconciliation' });
            check('GET /api/debug/reconciliation -> 200', r.status === 200, r.rawText);
        }
    } finally {
        if (onServer) await onServer.stop();
    }

    return { passCount, failCount, failures };
}

// Allow `node debug-lockdown.mjs` standalone, same convention as the other
// suites here (regression.mjs/three-party.mjs are only ever imported, but
// task2-e2e.mjs/golden-vectors.mjs are runnable directly -- this follows
// that latter pattern since it's cheap enough to run on its own).
if (import.meta.url === `file://${process.argv[1]}`) {
    runDebugLockdownSuite().then(({ passCount, failCount, failures }) => {
        console.log(`\n${passCount} passed, ${failCount} failed (debug-lockdown.mjs)`);
        if (failCount > 0) {
            console.log('Failed checks:');
            for (const f of failures) console.log(`  - ${f}`);
        }
        process.exit(failCount > 0 ? 1 : 0);
    });
}
