import react from '@vitejs/plugin-react';
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlib, gzip } from 'node:zlib';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';

/* The dev server reloads this file when server code changes; stop the old Telegram listener first, and call off an announcement of what is new that the old copy had not yet made. */
const shared = globalThis as { stopCompanionTelegram?: () => void; stopCompanionNews?: () => void; stopCompanionVisitors?: () => void; stopCompanionWaitlist?: () => void };

/**
 * Serves the API from the dev server, so `npm run dev` is the whole app.
 * The server code is imported here, not at the top of the file, because it
 * reads its settings as it loads and they are only in place once the config
 * function below has run.
 */
async function middleware(): Promise<Connect.NextHandleFunction> {
  const { handleApi } = await import('./server/api.ts');
  const { guard } = await import('./server/auth.ts');
  /* The guard comes first, so the page's own files are behind the sign-in as well. */
  return (req, res, next) => void (guard(req, res) || handleApi(req, res) || next());
}

/*
 * The voice activity detector (src/voice/ears.ts) fetches its model, its audio
 * worklet and the runtime that executes the model while the page is running, so
 * the bundler never sees them. They are served from /vad/ straight out of
 * node_modules here, and copied into dist/vad by the build.
 */
const require = createRequire(import.meta.url);
const VAD_DIR = dirname(require.resolve('@ricky0123/vad-web'));
const ORT_DIR = dirname(require.resolve('onnxruntime-web'));
const VAD_FILES: Record<string, [folder: string, type: string]> = {
  'silero_vad_v5.onnx': [VAD_DIR, 'application/octet-stream'],
  'vad.worklet.bundle.min.js': [VAD_DIR, 'text/javascript; charset=utf-8'],
  'ort-wasm-simd-threaded.mjs': [ORT_DIR, 'text/javascript; charset=utf-8'],
  'ort-wasm-simd-threaded.wasm': [ORT_DIR, 'application/wasm'],
};

const vadFiles: Connect.NextHandleFunction = (req, res, next) => {
  const name = (req.url ?? '').split('?')[0].replace(/^\/vad\//, '');
  const found = (req.url ?? '').startsWith('/vad/') ? VAD_FILES[name] : undefined;
  if (!found) return next();
  readFile(join(found[0], name)).then(
    (body) => res.writeHead(200, { 'Content-Type': found[1], 'Cache-Control': 'private, max-age=604800' }).end(body),
    () => res.writeHead(404).end(),
  );
};

/*
 * The built files are sent compressed (server/index.ts), and compressing well
 * takes seconds, so it is done once here and not for every request: beside each
 * file that shrinks, the build leaves a .br and a .gz copy. The voice detector's
 * runtime is the one that matters most, 15 MB going out as under 3.
 */
const SHRINKS = /\.(js|mjs|css|html|svg|json|wasm|onnx)$/;
const pressBrotli = promisify(brotliCompress);
const pressGzip = promisify(gzip);

async function compress(folder: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) await compress(path);
    else if (SHRINKS.test(entry.name)) {
      /* A file kept from an earlier build has its copies already. */
      const [made, packed] = await Promise.all([stat(path), stat(`${path}.gz`).catch(() => null)]);
      if (packed && packed.mtimeMs >= made.mtimeMs) continue;
      const body = await readFile(path);
      if (body.length < 1024) continue;
      /* The slowest, tightest setting for everything but the largest files, where it would add most of a minute to every build. */
      const quality = body.length < 1_000_000 ? zlib.BROTLI_MAX_QUALITY : 9;
      const [br, gz] = await Promise.all([
        pressBrotli(body, { params: { [zlib.BROTLI_PARAM_QUALITY]: quality, [zlib.BROTLI_PARAM_SIZE_HINT]: body.length, [zlib.BROTLI_PARAM_LGWIN]: 24 } }),
        pressGzip(body, { level: 9 }),
      ]);
      if (br.length < body.length * 0.95) await writeFile(`${path}.br`, br);
      if (gz.length < body.length * 0.95) await writeFile(`${path}.gz`, gz);
    }
  }
}

/**
 * Every build names the page's files afresh, and a page that is open in a
 * browser goes on asking for the names it was given: the parts it fetches
 * only when they are needed, such as the voice detector, most of all. So a
 * build does not empty the folder first (see `emptyOutDir` below), and a
 * page left open across an update still finds its files. What is older
 * than this many days is cleared out here.
 */
const KEEP_DAYS = 30;
async function clearOld(folder: string): Promise<void> {
  const before = Date.now() - KEEP_DAYS * 86_400_000;
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile()) continue;
    const path = join(folder, entry.name);
    if ((await stat(path)).mtimeMs < before) await rm(path, { force: true });
  }
}

let building = false;
/* Where the build is written: dist, or the folder named by BUILD_OUT (the deploy builds beside the page being served). */
let builtIn = join(process.cwd(), 'dist');

const api: Plugin = {
  name: 'companion-api',
  configResolved(config) {
    building = config.command === 'build';
    builtIn = resolve(config.root, config.build.outDir);
  },
  async configureServer(server) {
    server.middlewares.use(await middleware());
    server.middlewares.use(vadFiles);
    const { startTelegram } = await import('./server/telegram.ts');
    shared.stopCompanionTelegram?.();
    shared.stopCompanionTelegram = startTelegram();
    const { startNews } = await import('./server/news.ts');
    shared.stopCompanionNews?.();
    shared.stopCompanionNews = startNews();
    const { startVisitors } = await import('./server/visitors.ts');
    shared.stopCompanionVisitors?.();
    shared.stopCompanionVisitors = startVisitors();
    const { startWaitlist } = await import('./server/waitlist.ts');
    shared.stopCompanionWaitlist?.();
    shared.stopCompanionWaitlist = startWaitlist();
  },
  async configurePreviewServer(server) {
    server.middlewares.use(await middleware());
  },
  async closeBundle() {
    if (!building) return;
    const out = join(builtIn, 'vad');
    await mkdir(out, { recursive: true });
    await Promise.all(Object.entries(VAD_FILES).map(([name, [folder]]) => copyFile(join(folder, name), join(out, name))));
    await clearOld(join(builtIn, 'assets'));
    await compress(builtIn);
  },
};

export default defineConfig(({ mode }) => {
  /* Server-side secrets from .env; nothing here reaches the browser bundle. */
  const secrets = loadEnv(mode, process.cwd(), ['ANTHROPIC_', 'TELEGRAM_', 'WHISPER_', 'SUPABASE_', 'VITE_SUPABASE_', 'EXPENSE_', 'CALENDAR_', 'TIMEZONE', 'WEATHER_', 'ELEVENLABS_', 'LOCAL_VOICE', 'PIPER_', 'VOICE_', 'ACCESS_', 'GOOGLE_', 'MODEL_', 'ALLOWED_HOSTS', 'WAKE_']);
  for (const [name, value] of Object.entries(secrets)) process.env[name] ??= value;

  /*
   * Vite refuses requests for a host name it was not told about. Tailscale's names (anything.ts.net) are
   * let through, so `tailscale serve` works as it is; others, such as a domain behind a reverse proxy,
   * go in ALLOWED_HOSTS, separated by commas.
   */
  const allowedHosts = ['.ts.net', ...(process.env.ALLOWED_HOSTS ?? '').split(',').map((host) => host.trim()).filter(Boolean)];

  return {
    plugins: [react(), api],
    build: { emptyOutDir: false, outDir: process.env.BUILD_OUT || 'dist' },
    server: { port: 5180, allowedHosts },
    preview: { allowedHosts },
  };
});
