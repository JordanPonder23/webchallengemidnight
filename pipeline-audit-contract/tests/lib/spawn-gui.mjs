// tests/lib/spawn-gui.mjs
//
// Spawns a throwaway auditor-gui/server.js instance for the golden-vector
// suite (tests/golden-vectors.mjs). Only needed to serve the static
// public/vendor/* files over real HTTP, the same way a browser would fetch
// them -- the golden-vector suite never calls any /api/* route on this
// instance, so it doesn't need a live api-server or chain behind it.
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GUI_DIR = path.join(__dirname, '..', '..', 'auditor-gui');

export async function spawnGui({ port, readyTimeoutMs = 20_000 } = {}) {
    const env = { ...process.env, GUI_PORT: String(port) };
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
