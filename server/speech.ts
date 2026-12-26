import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseHotkey } from '../src/core/hotkey.ts';

/**
 * The assistant's voice, made on the server and played by the browser.
 *
 *  - ElevenLabs, when ELEVENLABS_API_KEY is set: the most lifelike, paid,
 *    and each spoken sentence is sent to them as text.
 *  - Otherwise Piper, a free voice that runs on this machine. It lives in
 *    the project's .voice folder (a Python environment plus voice files);
 *    nothing leaves the machine. LOCAL_VOICE=off turns it off.
 *
 * When neither can speak, the browser falls back to its own voice.
 */

const HOME = fileURLToPath(new URL('../.voice/', import.meta.url));
const PYTHON = `${HOME}bin/python`;
const MODELS = `${HOME}models`;
const PIPER_PORT = Number(process.env.PIPER_PORT) || 5182;
const PIPER = `http://127.0.0.1:${PIPER_PORT}`;
/* "Brian", one of ElevenLabs' stock voices: a deep, calm man's voice. */
const ELEVEN_VOICE = 'nPczCjzI2devNBz1zQrb';
const MAX_CHARS = 1200;

/** VOICE_SPEED: 1 is the voice's normal pace, 1.1 a little faster, 0.9 a little slower. Kept between 0.7 and 1.5. */
export function voiceSpeed() {
  const speed = Number(process.env.VOICE_SPEED);
  return Number.isFinite(speed) && speed > 0 ? Math.min(1.5, Math.max(0.7, speed)) : 1;
}

/** The key that opens the microphone when MIC_KEY names none: one no browser uses for anything of its own. */
const MIC_KEY = 'F2';
let refused = '';
/**
 * MIC_KEY: the key on the keyboard that opens the microphone, written as in
 * a menu ("F2", "Ctrl+Space", "Alt+M"). F2 when not set, and "off" for none.
 * One the page cannot listen for is said so in the log, once, and F2 stands.
 */
export function micKey(): string | null {
  const written = process.env.MIC_KEY?.trim();
  if (!written) return MIC_KEY;
  if (/^(off|none|no)$/i.test(written)) return null;
  const read = parseHotkey(written);
  if (read) return read.label;
  if (refused !== written) console.warn(`[voice] MIC_KEY "${written}" is not a key the page can listen for, so ${MIC_KEY} is used. Write one key, alone or with Ctrl, Alt, Shift or Cmd: F2, Ctrl+Space, Alt+M.`);
  refused = written;
  return MIC_KEY;
}

const key = () => process.env.ELEVENLABS_API_KEY?.trim();
const englishVoice = () => process.env.PIPER_VOICE?.trim() || 'en_US-joe-medium';
const arabicVoice = () => process.env.PIPER_VOICE_AR?.trim() || 'ar_JO-kareem-medium';
const installed = (voice: string) => existsSync(`${MODELS}/${voice}.onnx`);
const local = () => process.env.LOCAL_VOICE !== 'off' && existsSync(PYTHON) && installed(englishVoice());

/** Whether the server can speak at all. */
export const hostedVoice = () => Boolean(key()) || local();

const shared = globalThis as { companionPiper?: ChildProcess };

/** Start the Piper speech server once per process; it keeps its voices loaded between sentences. */
function startPiper() {
  if (shared.companionPiper || !local()) return;
  const child = spawn(
    PYTHON,
    ['-W', 'ignore', '-m', 'piper.http_server', '--host', '127.0.0.1', '--port', String(PIPER_PORT), '-m', englishVoice(), '--data-dir', MODELS],
    { stdio: 'ignore' },
  );
  shared.companionPiper = child;
  child.on('exit', () => {
    if (shared.companionPiper === child) shared.companionPiper = undefined;
  });
  process.once('exit', () => child.kill());
  /* Being stopped by a signal skips 'exit', so stop the voice first and then carry on stopping. */
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      child.kill();
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
    });
  }
}

async function piper(text: string, signal: AbortSignal): Promise<Response | null> {
  const arabic = /[؀-ۿ]/.test(text);
  if (arabic && !installed(arabicVoice())) return null;
  startPiper();
  /* Just after starting, the speech server needs a few seconds to load its voice. */
  for (let attempt = 0; attempt < 30 && !signal.aborted; attempt++) {
    try {
      const answer = await fetch(`${PIPER}/synthesize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        /* Piper stretches each sound by length_scale, so a faster pace is a smaller number. */
        body: JSON.stringify({ text, voice: arabic ? arabicVoice() : englishVoice(), length_scale: 1 / voiceSpeed() }),
        signal,
      });
      return answer.ok ? answer : null;
    } catch {
      if (!shared.companionPiper) return null;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return null;
}

async function elevenLabs(text: string, signal: AbortSignal): Promise<Response | null> {
  const voice = process.env.ELEVENLABS_VOICE_ID?.trim() || ELEVEN_VOICE;
  const answer = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key()!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL?.trim() || 'eleven_flash_v2_5',
      /* ElevenLabs accepts speeds from 0.7 to 1.2. */
      voice_settings: { speed: Math.min(1.2, voiceSpeed()) },
    }),
    signal,
  });
  if (answer.ok) return answer;
  console.error(`[speech] ElevenLabs answered ${answer.status}: ${(await answer.text()).slice(0, 200)}`);
  return null;
}

/** POST /api/speak { text }: answers with audio of the text, or an error the browser treats as "use your own voice". */
export async function handleSpeak(_req: IncomingMessage, res: ServerResponse, body: unknown) {
  const text = typeof (body as { text?: unknown })?.text === 'string' ? (body as { text: string }).text.trim().slice(0, MAX_CHARS) : '';
  const fail = (status: number, error: string) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error }));
  if (!hostedVoice()) return fail(404, 'No voice is set up on the server.');
  if (!text) return fail(400, 'Nothing to say.');

  const abort = new AbortController();
  res.on('close', () => abort.abort());
  try {
    /* An ElevenLabs failure (allowance used up, say) falls back to the local voice. */
    const answer = (key() ? await elevenLabs(text, abort.signal).catch(() => null) : null) ?? (local() ? await piper(text, abort.signal) : null);
    if (!answer?.body) return fail(502, 'The voice could not say that.');
    res.writeHead(200, { 'Content-Type': answer.headers.get('content-type') ?? 'audio/wav', 'Cache-Control': 'no-store' });
    for await (const chunk of answer.body) res.write(chunk);
    res.end();
  } catch (error) {
    if (abort.signal.aborted) return;
    console.error('[speech]', error instanceof Error ? error.message : error);
    if (res.headersSent) res.end();
    else fail(502, 'The voice could not say that.');
  }
}

/* Load the local voice ahead of the first sentence. */
if (!key()) startPiper();
