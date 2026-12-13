// Tiny static server so Volthaul runs at http://localhost:5173 (node tools/serve.mjs)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +process.env.PORT || 5173;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.md': 'text/markdown', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
http.createServer((req, res) => {
  const p = path.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^([/\\])+/, '');
  const file = path.join(ROOT, p || 'index.html');
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    // compress text like the real host does, so timings measured locally are comparable
    if (/gzip/.test(req.headers['accept-encoding'] || '') && /text|javascript|json/.test(type)) { res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip' }).end(zlib.gzipSync(buf, { level: 6 })); return; }
    res.writeHead(200, { 'Content-Type': type }).end(buf);
  });
}).listen(PORT, () => console.log(`Volthaul running at http://localhost:${PORT}`));
