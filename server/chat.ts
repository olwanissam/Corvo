import Anthropic from '@anthropic-ai/sdk';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PageState, ReplyEvent } from '../src/core/items.ts';
import { FileError, MAX_SEEN_BYTES, isPdf, lastFile, pictureType, readWords, scanned, type ReadFile, type Seen } from './files.ts';
import { BodyTooLarge, fail, readBytes, readJson } from './http.ts';
import { isStatement } from './ledger.ts';
import { explain, think } from './mind.ts';
import { importAndDescribe } from './statements.ts';
import { record } from './transcript.ts';

/** The largest file taken from the page, the same as Telegram allows. */
const MAX_FILE_BYTES = 20_000_000;

/** Writes the reply as it comes: one JSON object per line. The headers go out with the first of them. */
function streamTo(res: ServerResponse) {
  return (event: ReplyEvent) => {
    if (res.destroyed) return;
    if (!res.headersSent) {
      res.writeHead(200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      });
    }
    res.write(`${JSON.stringify(event)}\n`);
  };
}

/** What the page said about itself, taken only in the shape expected. */
function pageState(value: unknown): PageState | undefined {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  if (!value || typeof value !== 'object') return undefined;
  const { voice, hears, wake, about, phone, chat, hearing, alone } = value as Record<string, unknown>;
  /* The parts of the screen that are shown by themselves: a few ids at most. */
  const parts = Array.isArray(alone) ? alone.filter((id): id is string => typeof id === 'string' && /^[\w-]{1,60}$/.test(id)).slice(0, 12) : [];
  if (typeof voice !== 'boolean' || typeof hears !== 'boolean') return undefined;
  return { voice, hears, wake: wake === 'on' || wake === 'off' ? wake : 'none', ...(phone === true && { phone: true }), ...(chat === true && { chat: true }), ...(typeof hearing === 'string' && /^[a-z]{2}(-[A-Z]{2})?$/.test(hearing) && { hearing }), ...(parts.length > 0 && { alone: parts }), ...(typeof about === 'string' && /^[\w-]{1,40}$/.test(about) && { about }) };
}

/** Think about what was said and stream the answer. Failures before the first byte come back as a JSON `{ error }`. */
async function answer(res: ServerResponse, text: string, discuss: boolean, page: PageState | undefined, file?: ReadFile, spokenOver?: string, again?: boolean, picture?: Seen) {
  /* The page stops reading a reply the user speaks over, and from then on cannot be asked to press anything for it. */
  const gone = new AbortController();
  res.on('close', () => gone.abort());
  try {
    const write = streamTo(res);
    await think(text, 'assistant', (delta) => write({ type: 'text', delta }), {
      mode: discuss ? 'discuss' : 'assist',
      file,
      picture,
      spokenOver,
      again,
      onEvent: write,
      screen: true,
      page,
      gone: gone.signal,
    });
    res.end();
  } catch (error) {
    /* A newer message, or the user leaving, cancelled this one. */
    if (error instanceof Anthropic.APIUserAbortError || res.destroyed) return void res.end();
    if (res.headersSent) return void res.end();
    const [status, sentence] = explain(error);
    if (status >= 500) console.error('[chat]', error);
    fail(res, status, sentence);
  }
}

/**
 * POST /api/chat  { text, mode?, spokenOver?, again?, page? }  (page.about: the idea loaded for discussion)  ->  the reply as a stream of ReplyEvent
 * objects, one JSON object per line. Failures before the first byte come
 * back as a JSON `{ error }` with an error status, where the error is a
 * sentence the character can say out loud.
 */
export async function handleChat(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return fail(res, 405, 'That is not how to talk to me.');

  let text: string;
  let discuss = false;
  let spokenOver: string | undefined;
  let again = false;
  let page: PageState | undefined;
  try {
    const body = (await readJson(req)) as { text?: unknown; mode?: unknown; spokenOver?: unknown; again?: unknown; page?: unknown };
    again = body.again === true;
    page = pageState(body.page);
    if (typeof body.text !== 'string' || !body.text.trim()) throw new Error('No text');
    text = body.text.trim();
    discuss = body.mode === 'discuss';
    /* An empty one says the reply was stopped before any of it was heard. */
    if (typeof body.spokenOver === 'string') spokenOver = body.spokenOver.replace(/\s+/g, ' ').trim().slice(0, 200);
  } catch {
    return fail(res, 400, "I couldn't read that message.");
  }
  await answer(res, text, discuss, page, undefined, spokenOver, again);
}

/**
 * POST /api/file  (a form with `file`, and optionally `text`, `mode` and `page`)
 * A file attached to a message on the page, handled as one sent on
 * Telegram is: a bank statement goes into the expense tracker, a picture
 * (a receipt, say) or a scan of a few pages is looked at as it is, and
 * anything else is read and answered like a message. The reply is the same
 * stream as /api/chat gives.
 */
export async function handleFile(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return fail(res, 405, 'That is not how to send me a file.');

  let name: string;
  let bytes: Uint8Array;
  let caption: string;
  let discuss: boolean;
  let page: PageState | undefined;
  try {
    const body = await readBytes(req, MAX_FILE_BYTES + 200_000);
    /* The platform's own form parser, so no dependency is needed for this. */
    const form = await new Response(new Blob([new Uint8Array(body)]), { headers: { 'Content-Type': req.headers['content-type'] ?? '' } }).formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new Error('No file');
    if (file.size > MAX_FILE_BYTES) throw new BodyTooLarge();
    name = file.name.replace(/[\r\n"]/g, ' ').trim().slice(0, 200) || 'file';
    bytes = new Uint8Array(await file.arrayBuffer());
    caption = String(form.get('text') ?? '').trim();
    discuss = form.get('mode') === 'discuss';
    page = pageState(form.get('page'));
  } catch (error) {
    return error instanceof BodyTooLarge
      ? fail(res, 413, 'That file is too big for me. Twenty megabytes is the most I can take.')
      : fail(res, 400, "I couldn't read what you sent.");
  }

  const write = streamTo(res);
  /* A reply that needs no thinking: say it, and keep it in the history. */
  const say = (reply: string, problem?: string) => {
    record({ at: new Date().toISOString(), channel: 'chat', heard: `[file: ${name}] ${caption}`.trim(), said: reply, did: [], ...(problem && { problem }) });
    write({ type: 'text', delta: reply });
    res.end();
  };

  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  if (/\.xlsx?$/i.test(name) || (isPdf(bytes) && (await isStatement(name, buffer)))) {
    write({ type: 'working', what: 'Importing the statement…' });
    const { reply, problem } = await importAndDescribe(name, buffer, 'assistant');
    return say(reply, problem);
  }

  /* A picture is looked at, not read: the page made it small before sending it. */
  const kind = pictureType(bytes);
  if (kind) {
    if (bytes.length > MAX_SEEN_BYTES) return say('That picture is too large for me to look at. Send a smaller copy of it.', 'picture too large');
    return answer(res, `[picture: ${name}] ${caption || '(sent with no message)'}`, discuss, page, undefined, undefined, undefined, { name, type: kind, bytes });
  }

  let read: ReadFile;
  try {
    read = await readWords(name, bytes);
    if (read.text.length < 20) {
      /* No words to take out of it: a scan of a few pages is looked at instead. */
      const scan = await scanned(name, bytes);
      if (scan) return answer(res, `[scanned file: ${name}] ${caption || '(sent with no message)'}`, discuss, page, undefined, undefined, undefined, scan);
      throw new FileError("I couldn't find any words in that file. If it is a scan, I can look at one of up to four pages; this one is longer or too large for that.");
    }
  } catch (error) {
    if (!(error instanceof FileError)) console.error('[chat] reading a file', error);
    return say(error instanceof FileError ? error.message : 'Something went wrong while I was reading that file.', error instanceof Error ? error.message : String(error));
  }
  lastFile.set(read);
  await answer(res, `[file: ${name}] ${caption || '(sent with no message)'}`, discuss, page, read);
}
