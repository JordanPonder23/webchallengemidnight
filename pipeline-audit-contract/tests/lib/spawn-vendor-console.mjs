// tests/lib/spawn-vendor-console.mjs
//
// Spawns a throwaway vendor-console/server.js instance (Task 31), the
// write-capable GUI package -- mirrors spawn-gui.mjs's shape for
// auditor-gui exactly, except this one accepts an explicit `apiBase` since
// every real caller of this helper needs to point the GUI at a specific
// disposable api-server instance (spawn-gui.mjs's own spawnGuiWithApiBase,
// duplicated ad hoc inside task2-e2e.mjs, is the precedent for why this
// needs its own first-class parameter instead of being bolted on later).
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GUI_DIR = path.join(__dirname, '..', '..', 'vendor-console');

export async function spawnVendorConsole({ port, apiBase, readyTimeoutMs = 20_000 } = {}) {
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
                reject(new Error(`vendor-console did not start within ${readyTimeoutMs}ms.\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`));
            }
        }, readyTimeoutMs);

        proc.stdout.on('data', (chunk) => {
            stdout += chunk.toString();
            if (!settled && stdout.includes('Vendor Console listening')) {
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
                reject(new Error(`vendor-console exited early (code ${code}).\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`));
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
