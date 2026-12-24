import react from '@vitejs/plugin-react';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';

/* The dev server reloads this file when server code changes; stop the old Telegram listener first, and call off an announcement of what is new that the old copy had not yet made. */
const shared = globalThis as { stopCompanionTelegram?: () => void; stopCompanionNews?: () => void; stopCompanionVisitors?: () => void };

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

let building = false;

const api: Plugin = {
  name: 'companion-api',
  configResolved(config) {
    building = config.command === 'build';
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
  },
  async configurePreviewServer(server) {
    server.middlewares.use(await middleware());
  },
  async closeBundle() {
    if (!building) return;
    const out = join(process.cwd(), 'dist', 'vad');
    await mkdir(out, { recursive: true });
    await Promise.all(Object.entries(VAD_FILES).map(([name, [folder]]) => copyFile(join(folder, name), join(out, name))));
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
    server: { port: 5180, allowedHosts },
    preview: { allowedHosts },
  };
});
