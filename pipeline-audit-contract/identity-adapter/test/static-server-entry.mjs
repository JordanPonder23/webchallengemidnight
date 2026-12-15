// identity-adapter/test/static-server-entry.mjs
//
// The actual server process start/test/static-server.mjs spawns as a
// CHILD PROCESS (see that file's comment for why this has to be a
// separate OS process, not an in-process http.createServer in the same
// Node process that later calls node:module's register() + a dynamic
// http(s) import() -- empirically, the module-customization hooks thread
// hangs indefinitely talking to an HTTP server running in its own owning
// process, the same way every other spawn-*.mjs helper in tests/lib
// avoids this entirely by always using child_process.spawn).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.IA_STATIC_PORT);

const MIME = {
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.wasm': 'application/wasm',
};

const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
    const filePath = path.join(ROOT, pathname);
    if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) {
        res.writeHead(403);
        return res.end('Forbidden');
    }
    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404);
            return res.end('Not found');
        }
        const ext = path.extname(filePath);
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        res.end(data);
    });
});

server.listen(PORT, () => {
    // Exact substring static-server.mjs's readiness check polls for.
    console.log(`identity-adapter static server listening on http://localhost:${PORT}`);
});
