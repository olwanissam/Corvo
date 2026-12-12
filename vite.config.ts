import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';

/* The dev server reloads this file when server code changes; stop the old Telegram listener first. */
const shared = globalThis as { stopCompanionTelegram?: () => void };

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

const api: Plugin = {
  name: 'companion-api',
  async configureServer(server) {
    server.middlewares.use(await middleware());
    const { startTelegram } = await import('./server/telegram.ts');
    shared.stopCompanionTelegram?.();
    shared.stopCompanionTelegram = startTelegram();
  },
  async configurePreviewServer(server) {
    server.middlewares.use(await middleware());
  },
};

export default defineConfig(({ mode }) => {
  /* Server-side secrets from .env; nothing here reaches the browser bundle. */
  const secrets = loadEnv(mode, process.cwd(), ['ANTHROPIC_', 'TELEGRAM_', 'WHISPER_', 'SUPABASE_', 'VITE_SUPABASE_', 'EXPENSE_', 'CALENDAR_', 'TIMEZONE', 'WEATHER_', 'ELEVENLABS_', 'LOCAL_VOICE', 'PIPER_', 'VOICE_', 'ACCESS_']);
  for (const [name, value] of Object.entries(secrets)) process.env[name] ??= value;

  return {
    plugins: [react(), api],
    server: { port: 5180 },
  };
});
