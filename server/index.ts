/* Production server: the built page from dist/ plus the API. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.ts';
import { guard } from './auth.ts';
import { running } from './running.ts';
import { startTelegram, tellOnTelegram } from './telegram.ts';
import { startLimit } from './limit.ts';
import { startNews } from './news.ts';
import { startVisitors } from './visitors.ts';
import { startWaitlist } from './waitlist.ts';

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

/* The compressed copies the build leaves beside the larger files (vite.config.ts), the smaller kind first. */
const PACKED = [
  ['br', '.br'],
  ['gzip', '.gz'],
] as const;

/** Whether the browser said it takes this kind of compression. */
const takes = (accepted: string, encoding: string) => new RegExp(`(^|,)\\s*${encoding}\\s*(;\\s*q=(?!0(\\.0+)?\\s*(,|$))[^,]*)?(,|$)`, 'i').test(accepted);

/**
 * How long a browser may keep a file without asking for it again. Always
 * `private`: everything here is behind the sign-in.
 */
function keeping(pathname: string, file: string): string {
  /* The page names the files of the build it belongs to, so it is asked for afresh every time; it is under a kilobyte. */
  if (file.endsWith('index.html')) return 'no-cache';
  /* Their names change whenever their contents do, so a copy never goes stale. */
  if (pathname.startsWith('/assets/')) return 'private, max-age=31536000, immutable';
  /* The voice detector's files are large and change only with a new version of it. */
  if (pathname.startsWith('/vad/')) return 'private, max-age=604800';
  /* The icons. */
  return 'private, max-age=86400';
}

createServer(async (req, res) => {
  /* The app is its owner's alone: nothing of it belongs in a search engine, the sign-in page included. */
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if ((req.url ?? '').split('?')[0] === '/robots.txt') return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end('User-agent: *\nDisallow: /\n');
  /* Up, and which code: asked by the deploy after a restart, and by anything that watches from outside. */
  if ((req.url ?? '').split('?')[0] === '/healthz') return void res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ ok: true, ...running }));
  if (guard(req, res) || handleApi(req, res)) return;
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');

  let file = normalize(join(DIST, decodeURIComponent(pathname)));
  if (!file.startsWith(DIST) || !extname(file)) file = join(DIST, 'index.html');
  try {
    const accepted = String(req.headers['accept-encoding'] ?? '');
    let body: Buffer | undefined;
    let encoding: string | undefined;
    for (const [name, suffix] of PACKED) {
      if (!takes(accepted, name)) continue;
      body = await readFile(file + suffix).catch(() => undefined);
      if (body) {
        encoding = name;
        break;
      }
    }
    body ??= await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': keeping(pathname, file),
      Vary: 'Accept-Encoding',
      ...(encoding && { 'Content-Encoding': encoding }),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}).listen(PORT, () => {
  console.log(`Companion is on http://localhost:${PORT}`);
  startTelegram();
  startLimit(tellOnTelegram);
  startNews();
  startVisitors();
  startWaitlist();
});
