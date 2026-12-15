// identity-adapter/test/static-server.mjs
//
// Spawns a throwaway static file server (static-server-entry.mjs) for
// serving identity-adapter/ itself over real HTTP -- used by
// test/parity.mjs to prove browser.mjs works when actually fetched like a
// browser would, the same technique tests/lib/spawn-gui.mjs uses for
// auditor-gui/public, and for the exact same reason that helper spawns a
// CHILD PROCESS rather than running an in-process http.createServer: an
// in-process server, hit by test/parity.mjs's own dynamic `import()` of an
// http(s) URL (via node:module's `register()` module-customization hook),
// hangs indefinitely -- confirmed empirically by isolating every other
// variable (IPv4 vs IPv6 binding, headers, chunked-vs-fixed-length
// responses, MIME types -- all identical either way) until only "same
// process vs separate process" remained, and only the separate-process
// form ever returns. See static-server-entry.mjs for the actual server.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENTRY = path.join(__dirname, 'static-server-entry.mjs');

export async function startStaticServer({ port, readyTimeoutMs = 20_000 } = {}) {
    const env = { ...process.env, IA_STATIC_PORT: String(port) };
    const proc = spawn('node', [ENTRY], { env });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const ready = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                reject(new Error(`identity-adapter static server did not start within ${readyTimeoutMs}ms.\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`));
            }
        }, readyTimeoutMs);

        proc.stdout.on('data', (chunk) => {
            stdout += chunk.toString();
            if (!settled && stdout.includes('identity-adapter static server listening')) {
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
                reject(new Error(`identity-adapter static server exited early (code ${code}).\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`));
            }
        });
        proc.on('error', (err) => {
            if (!settled) { settled = true; clearTimeout(timer); reject(err); }
        });
    });

    await ready;

    return {
        baseUrl: `http://localhost:${port}`,
        proc,
        async stop() {
            if (proc.exitCode !== null || proc.killed) return;
            proc.kill('SIGTERM');
            await new Promise((resolve) => {
                const t = setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* already gone */ } resolve(); }, 5000);
                proc.once('exit', () => { clearTimeout(t); resolve(); });
            });
        },
    };
}
