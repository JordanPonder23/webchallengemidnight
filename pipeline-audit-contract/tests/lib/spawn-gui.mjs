// tests/lib/spawn-gui.mjs
//
// Spawns a throwaway auditor-gui/server.js instance. Originally only needed by the
// golden-vector suite (tests/golden-vectors.mjs) to serve the static public/vendor/*
// files over real HTTP, the same way a browser would fetch them -- that suite never
// calls any /api/* route on its instance, so it didn't need a live api-server behind
// it, which is why `apiBase` was optional and omittable for a long time.
//
// BACKLOG.md "Auditor-gui -- bolt an advanced/granular lookup panel" (2026-12-19)
// needed a SECOND caller that does need a live api-server behind this GUI (to
// exercise the advanced lookup's /api/audit/* proxy against real on-chain data) --
// tests/task2-e2e.mjs already had its own ad hoc `spawnGuiWithApiBase` for exactly
// this reason (see that file's own comment on why it didn't widen this helper for "a
// single caller"); with a second real caller now, widening this one for both is the
// same call spawn-vendor-console.mjs's own header comment made for its sibling GUI.
// `getOutput()` added alongside apiBase for the same zero-key-custody check
// task31-vendor-console-e2e.mjs/vendor-console-advanced-panel-e2e.mjs already run.
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GUI_DIR = path.join(__dirname, '..', '..', 'auditor-gui');

export async function spawnGui({ port, apiBase, readyTimeoutMs = 20_000 } = {}) {
    const env = { ...process.env, GUI_PORT: String(port) };
    if (apiBase) env.API_SERVER_URL = apiBase;
    const proc = spawn('node', ['server.js'], { cwd: GUI_DIR, env });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const ready = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                reject(new Error(`auditor-gui did not start within ${readyTimeoutMs}ms.\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`));
            }
        }, readyTimeoutMs);

        proc.stdout.on('data', (chunk) => {
            stdout += chunk.toString();
            if (!settled && stdout.includes('Auditor GUI listening')) {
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
                reject(new Error(`auditor-gui exited early (code ${code}).\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`));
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
        getLogs: () => ({ stdout, stderr }),
        getOutput: () => stdout + stderr,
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
