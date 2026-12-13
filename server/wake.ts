import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fail, send } from './http.ts';

/**
 * The files for the wake word, which the page listens for by itself (see
 * src/voice/wake.ts). Three small models from the openWakeWord project run
 * in the browser: one turns sound into a spectrogram, one turns that into
 * speech features, and one says how much the last second and a half sounded
 * like the phrase. Only the last is specific to a phrase.
 *
 * They are kept in the project's .wake folder, and fetched from the
 * project's releases the first time they are asked for. Another phrase is
 * another third file: put it in .wake and name it in WAKE_WORD_MODEL, with
 * the words to say in WAKE_WORD_PHRASE.
 */

const HOME = fileURLToPath(new URL('../.wake/', import.meta.url));
const SOURCE = 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/';
/** The two files every phrase shares. */
const SHARED = ['melspectrogram.onnx', 'embedding_model.onnx'];
const STOCK = 'hey_jarvis_v0.1.onnx';
const STOCK_PHRASE = 'Hey Jarvis';

const wordFile = () => (process.env.WAKE_WORD_MODEL?.trim() || STOCK).replace(/^.*[\\/]/, '');
export const wakePhrase = () => process.env.WAKE_WORD_PHRASE?.trim() || (wordFile() === STOCK ? STOCK_PHRASE : wordFile().replace(/(_v[\d.]+)?\.onnx$/i, '').replace(/[_-]+/g, ' '));

const fetching = new Map<string, Promise<Buffer>>();

/** A model file, from the folder or, for the ones the project publishes, from its releases. */
function model(name: string): Promise<Buffer> {
  const path = `${HOME}${name}`;
  if (existsSync(path)) return Promise.resolve(readFileSync(path));
  if (!SHARED.includes(name) && name !== STOCK) return Promise.reject(new Error(`${name} is not in the .wake folder.`));
  let pending = fetching.get(name);
  if (!pending) {
    pending = (async () => {
      const response = await fetch(SOURCE + name);
      if (!response.ok) throw new Error(`${name} could not be fetched (${response.status}).`);
      const bytes = Buffer.from(await response.arrayBuffer());
      mkdirSync(HOME, { recursive: true });
      writeFileSync(`${path}.part`, bytes);
      renameSync(`${path}.part`, path);
      console.log(`[wake] fetched ${name}`);
      return bytes;
    })().finally(() => fetching.delete(name));
    fetching.set(name, pending);
  }
  return pending;
}

/**
 *   GET /api/wake         { phrase, files }: the words to say, and the three files to load, in the order they run
 *   GET /api/wake/:file   one of those files
 */
export async function handleWake(req: IncomingMessage, res: ServerResponse, pathname: string) {
  if (req.method !== 'GET') return fail(res, 405, 'These can only be read.');
  if (pathname === '/api/wake') return send(res, 200, { phrase: wakePhrase(), files: [...SHARED, wordFile()] });
  const name = pathname.slice('/api/wake/'.length);
  if (![...SHARED, wordFile()].includes(name)) return fail(res, 404, 'No such file.');
  try {
    const bytes = await model(name);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length, 'Cache-Control': 'private, max-age=604800' });
    res.end(bytes);
  } catch (error) {
    console.error('[wake]', error instanceof Error ? error.message : error);
    fail(res, 503, 'The wake word files are not available.');
  }
}
