/* Production server: the built page from dist/ plus the API. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.ts';
import { guard } from './auth.ts';
import { startTelegram } from './telegram.ts';
import { startNews } from './news.ts';
import { startVisitors } from './visitors.ts';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const PORT = Number(process.env.PORT ?? 5180);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};

createServer(async (req, res) => {
  if (guard(req, res) || handleApi(req, res)) return;
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');

  let file = normalize(join(DIST, decodeURIComponent(pathname)));
  if (!file.startsWith(DIST) || !extname(file)) file = join(DIST, 'index.html');
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      /* The voice detector's files are large and change only with a new version of it. */
      ...(pathname.startsWith('/vad/') && { 'Cache-Control': 'private, max-age=604800' }),
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}).listen(PORT, () => {
  console.log(`Companion is on http://localhost:${PORT}`);
  startTelegram();
  startNews();
  startVisitors();
});
