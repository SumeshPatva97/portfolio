// Local preview: serves public/ and runs the contact function. Start with: npm run dev
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import contact from './netlify/functions/contact.mjs';

const PORT = 5500;
const ROOT = path.resolve(import.meta.dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
};

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? `localhost:${PORT}`}`);

    if (url.pathname === '/api/contact') {
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const result = await contact(new Request(url, {
        method: req.method,
        headers: { 'Content-Type': req.headers['content-type'] ?? '', Origin: req.headers.origin ?? '' },
        ...(hasBody && { body: req, duplex: 'half' }),
      }), { ip: req.socket.remoteAddress });
      res.writeHead(result.status, Object.fromEntries(result.headers));
      return res.end(await result.text());
    }

    const file = path.join(ROOT, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(ROOT + path.sep)) throw new Error('Outside public folder');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Portfolio running at http://localhost:${PORT}`));
