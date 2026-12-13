import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTANT_NAME } from '../src/config.ts';
import type { Finding } from '../src/core/items.ts';
import { applications } from './applications.ts';
import { resumeAsWord, resumeFileName } from './docx.ts';
import { FileError, isPdf, lastFile, readWords, type ReadFile } from './files.ts';
import { LedgerError, importStatement, isStatement } from './ledger.ts';
import { explain, think } from './mind.ts';
import { record } from './transcript.ts';
import { transcribe } from './transcribe.ts';

/**
 * The Telegram channel: a private chat with a bot, where text messages and
 * voice notes reach the same mind as the screen does. Voice notes are
 * transcribed on this machine first. A bank statement sent as a file is
 * imported into the expense tracker; any other PDF, Word or text file is
 * read, and its words go to the mind along with what the user wrote.
 *
 * The bot answers one person only. That is TELEGRAM_CHAT_ID when set;
 * otherwise whoever messages the bot first, remembered in data/telegram.json.
 */

const FILE = fileURLToPath(new URL('../data/telegram.json', import.meta.url));
const MAX_REPLY = 4000;
/**
 * Telegram cuts a long message into pieces of at most 4096 characters and
 * delivers them one after another. A piece this long is probably not the
 * last, so it is held for a moment to be joined with what follows.
 */
const PROBABLY_CUT = 3800;
const WAIT_FOR_REST_MS = 1500;
const WORD_FILE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

interface Saved {
  /** The chat this bot belongs to. */
  owner?: number;
  /** The next update to ask Telegram for, so nothing is handled twice. */
  offset?: number;
  /** The chat is in discussion mode (/discuss) rather than the everyday one (/assist). */
  discuss?: boolean;
}

interface Media {
  file_id: string;
  file_size?: number;
  mime_type?: string;
  file_name?: string;
}

interface Message {
  chat: { id: number; type: string };
  text?: string;
  caption?: string;
  voice?: Media;
  audio?: Media;
  video_note?: Media;
  document?: Media;
}

interface Update {
  update_id: number;
  message?: Message;
}

/** Set while the bot is running: writes to the owner's chat. */
let outbox: ((text: string) => Promise<boolean>) | null = null;

/**
 * Send the user a message they did not ask for, such as the morning's job
 * search. Resolves false when there is no bot, or nobody has linked a chat
 * to it yet.
 */
export async function tellOnTelegram(text: string): Promise<boolean> {
  return outbox ? outbox(text) : false;
}

class TelegramError extends Error {
  code: number;
  constructor(code: number, description: string) {
    super(description);
    this.code = code;
  }
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/** Starts listening if a bot token is configured. Returns a function that stops it. */
export function startTelegram(): () => void {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.log('[telegram] off: no TELEGRAM_BOT_TOKEN');
    return () => {};
  }

  const stopping = new AbortController();
  const saved = load();
  const fixedOwner = Number(process.env.TELEGRAM_CHAT_ID) || undefined;

  async function call<T>(method: string, params: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal,
    });
    const body = (await response.json()) as { ok: boolean; result: T; description?: string; error_code?: number };
    if (!body.ok) throw new TelegramError(body.error_code ?? response.status, body.description ?? 'Telegram refused');
    return body.result;
  }

  const send = async (chat: number, text: string) => {
    for (let at = 0; at < text.length; at += MAX_REPLY) {
      await call('sendMessage', { chat_id: chat, text: text.slice(at, at + MAX_REPLY), link_preview_options: { is_disabled: true } });
    }
  };

  outbox = async (text) => {
    const owner = fixedOwner ?? saved.owner;
    if (owner === undefined) return false;
    await send(owner, text);
    return true;
  };

  /** Shows "typing…" (or similar) in the chat until the returned function is called. */
  const busy = (chat: number, action: 'typing' | 'record_voice' = 'typing') => {
    const show = () => void call('sendChatAction', { chat_id: chat, action }).catch(() => {});
    show();
    const timer = setInterval(show, 4500);
    return () => clearInterval(timer);
  };

  async function download(media: Media): Promise<Uint8Array> {
    const { file_path } = await call<{ file_path: string }>('getFile', { file_id: media.file_id });
    const response = await fetch(`https://api.telegram.org/file/bot${token}/${file_path}`);
    if (!response.ok) throw new Error(`Download failed with ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async function sendFile(chat: number, name: string, bytes: Uint8Array, type: string) {
    const form = new FormData();
    form.set('chat_id', String(chat));
    form.set('document', new Blob([new Uint8Array(bytes)], { type }), name);
    const response = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: 'POST', body: form });
    const body = (await response.json()) as { ok: boolean; description?: string; error_code?: number };
    if (!body.ok) throw new TelegramError(body.error_code ?? response.status, body.description ?? 'Telegram refused');
  }

  async function answer(chat: number, heard: string, voice: boolean, file?: ReadFile) {
    const done = busy(chat);
    let reply = '';
    const pages: Finding[] = [];
    /* Applications a résumé or a note was written for while answering: id to which of the two. */
    const written = new Map<string, { resume: boolean; note: boolean }>();
    try {
      await think(heard, 'telegram', (delta) => (reply += delta), {
        voice,
        file,
        wait: true,
        mode: saved.discuss ? 'discuss' : 'assist',
        onEvent: (event) => {
          if (event.type === 'application') {
            const before = written.get(event.id);
            written.set(event.id, { resume: event.resume || before?.resume === true, note: event.note || before?.note === true });
          }
          if (event.type !== 'found') return;
          for (const page of event.results) if (!pages.some((seen) => seen.url === page.url)) pages.push(page);
        },
      });
    } catch (error) {
      console.error('[telegram]', error);
      reply = explain(error)[1];
    } finally {
      done();
    }
    await send(chat, reply.trim() || 'Done.');
    if (pages.length > 0) {
      await send(chat, `Found online:\n${pages.slice(0, 6).map((page) => `• ${page.title}\n${page.url}`).join('\n')}`);
    }
    for (const [id, parts] of written) {
      const application = applications.get(id);
      if (!application) continue;
      try {
        if (parts.resume && application.resume) {
          await sendFile(chat, resumeFileName(application.company, application.role), await resumeAsWord(application.resume), WORD_FILE);
        }
        if (parts.note && application.note) await send(chat, application.note);
      } catch (error) {
        console.error('[telegram] handing over an application', error);
        await send(chat, "I couldn't send that over just now. It is saved, and you can get it under Jobs on the screen.");
      }
    }
  }

  /** A file: a bank statement goes into the expense tracker; anything else is read and answered like a message. */
  async function received(chat: number, file: Media, caption: string) {
    const name = file.file_name ?? 'file';
    if ((file.file_size ?? 0) > 20_000_000) return void (await send(chat, 'That file is too big for me to fetch from Telegram.'));
    let bytes: Uint8Array;
    let done = busy(chat);
    try {
      bytes = await download(file);
    } catch (error) {
      console.error('[telegram] download', error);
      return void (await send(chat, "I couldn't fetch that file from Telegram. Try sending it again."));
    } finally {
      done();
    }
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const sheet = /\.xlsx?$/i.test(name);
    if (sheet || (isPdf(bytes) && (await isStatement(name, buffer)))) return statement(chat, name, buffer);

    let read: ReadFile;
    done = busy(chat);
    try {
      read = await readWords(name, bytes);
      if (read.text.length < 20) {
        throw new FileError("I couldn't find any words in that file. If it is a scan or a photo of a page, I can only read files whose text can be selected.");
      }
    } catch (error) {
      if (!(error instanceof FileError)) console.error('[telegram] reading a file', error);
      const reply = error instanceof FileError ? error.message : "Something went wrong while I was reading that file.";
      record({ at: new Date().toISOString(), channel: 'telegram', heard: `[file: ${name}] ${caption}`.trim(), said: reply, did: [], problem: error instanceof Error ? error.message : String(error) });
      return void (await send(chat, reply));
    } finally {
      done();
    }
    lastFile.set(read);
    await answer(chat, `[file: ${name}] ${caption || '(sent with no message)'}`, false, read);
  }

  /** Import a bank statement into the expense tracker and say what came of it. */
  async function statement(chat: number, name: string, bytes: ArrayBuffer) {
    const done = busy(chat);
    let reply: string;
    let problem: string | undefined;
    try {
      const result = await importStatement(name, bytes);
      const rows = (count: number) => `${count} transaction${count === 1 ? '' : 's'}`;
      reply = [
        `Imported the ${result.bank} statement for ${result.period} into ${result.account}${result.createdAccount ? ', an account I created for it' : ''}.`,
        `Added ${rows(result.added)}${result.duplicates ? `, skipped ${result.duplicates} already there` : ''}.`,
        result.added > 0 && `Categorised ${result.categorized} of them${result.categorized < result.added ? '; the rest I wasn\'t sure about' : ''}.`,
        result.closingBalance && `Closing balance: ${result.closingBalance}.`,
        result.possibleTransfers > 0 &&
          `${result.possibleTransfers} of them look like transfers between your own accounts. Link them on the Import or Transactions page of the expense tracker so they don't count as spending.`,
        result.warnings.length > 0 && `The statement raised ${result.warnings.length} warning${result.warnings.length === 1 ? '' : 's'}:\n${result.warnings.slice(0, 5).join('\n')}`,
      ]
        .filter(Boolean)
        .join('\n');
    } catch (error) {
      if (!(error instanceof LedgerError)) console.error('[telegram] statement', error);
      problem = error instanceof Error ? error.message : String(error);
      reply = error instanceof LedgerError ? problem : "Something went wrong while importing that file, and nothing was added.";
    } finally {
      done();
    }
    record({ at: new Date().toISOString(), channel: 'telegram', heard: `[file] ${name}`, said: reply, did: [], ...(problem && { problem }) });
    await send(chat, reply);
  }

  /** The start of a long message, waiting for the rest of it. */
  let held: { chat: number; text: string; timer: ReturnType<typeof setTimeout> } | null = null;

  /** Answer a held message as it stands. */
  async function release() {
    if (!held) return;
    const { chat, text, timer } = held;
    clearTimeout(timer);
    held = null;
    await answer(chat, text, false);
  }

  async function handle(message: Message) {
    const chat = message.chat.id;
    if (message.chat.type !== 'private') return;

    const owner = fixedOwner ?? saved.owner;
    if (owner === undefined) {
      saved.owner = chat;
      store(saved);
      console.log('[telegram] linked to the first chat that wrote in');
      await send(chat, `Hi, I'm ${ASSISTANT_NAME}. This chat is now linked to me, and I'll only answer here. Send me text or voice notes about anything you want me to keep track of.`);
      if (!message.text || message.text.startsWith('/start')) return;
    } else if (chat !== owner) {
      return void (await send(chat, 'This is a private assistant.'));
    }

    const recording = message.voice ?? message.audio ?? message.video_note;
    /* Anything but more text means a held message was complete after all. */
    if (held && (recording || message.document || !message.text)) await release();
    if (recording) {
      if ((recording.file_size ?? 0) > 20_000_000) return void (await send(chat, "That recording is too long for me. Keep it under about 20 megabytes."));
      const done = busy(chat, 'record_voice');
      let heard: string;
      try {
        heard = await transcribe(await download(recording), message.audio ? 'audio' : 'ogg');
      } catch (error) {
        console.error('[telegram] transcription', error);
        return void (await send(chat, "I couldn't make out that recording. Something went wrong while transcribing it."));
      } finally {
        done();
      }
      if (!heard) return void (await send(chat, "I didn't hear any words in that one."));
      await send(chat, `Heard: “${heard}”`);
      return answer(chat, heard, true);
    }

    if (message.document) return received(chat, message.document, (message.caption ?? '').trim());

    let text = (message.text ?? message.caption ?? '').trim();
    if (held) {
      const earlier = held.text;
      clearTimeout(held.timer);
      held = null;
      const cut = text.length >= PROBABLY_CUT;
      text = `${earlier}\n${text}`;
      if (!cut) return answer(chat, text, false);
    }
    if (text.length >= PROBABLY_CUT) {
      held = { chat, text, timer: setTimeout(() => void release().catch((error) => console.error('[telegram]', error)), WAIT_FOR_REST_MS) };
      return;
    }
    if (text.startsWith('/start')) {
      return void (await send(chat, `I'm here. Send me text or voice notes and I'll keep track of what matters. Send /discuss when you want to think something through with me, and /assist to go back.`));
    }
    if (/^\/(discuss|assist)\b/.test(text)) {
      saved.discuss = text.startsWith('/discuss');
      store(saved);
      return void (await send(
        chat,
        saved.discuss
          ? "Discussion mode. Tell me what's on your mind and we'll think it through. Send /assist to go back."
          : 'Back to everyday mode.',
      ));
    }
    if (!text) return void (await send(chat, 'I can read text, listen to voice notes, and read PDF, Word and text files, bank statements included. Nothing else yet.'));
    await answer(chat, text, false);
  }

  async function listen() {
    try {
      const me = await call<{ username: string }>('getMe', {}, stopping.signal);
      console.log(`[telegram] listening as @${me.username}`);
    } catch (error) {
      if (stopping.signal.aborted) return;
      if (error instanceof TelegramError && (error.code === 401 || error.code === 404)) {
        return console.error('[telegram] off: Telegram rejected the bot token');
      }
      console.error('[telegram] could not reach Telegram yet:', error instanceof Error ? error.message : error);
    }

    while (!stopping.signal.aborted) {
      try {
        const updates = await call<Update[]>(
          'getUpdates',
          { offset: saved.offset, timeout: 50, allowed_updates: ['message'] },
          stopping.signal,
        );
        for (const update of updates) {
          /* Move past it before handling, so a message that crashes us is not retried forever. */
          saved.offset = update.update_id + 1;
          store(saved);
          if (update.message) {
            await handle(update.message).catch((error) => console.error('[telegram]', error));
          }
        }
      } catch (error) {
        if (stopping.signal.aborted) return;
        if (error instanceof TelegramError && error.code === 401) {
          return console.error('[telegram] off: Telegram rejected the bot token');
        }
        /* 409 means another copy of this server is listening with the same token. */
        const conflict = error instanceof TelegramError && error.code === 409;
        console.error('[telegram]', conflict ? 'another copy of me is already listening; retrying' : error);
        await sleep(conflict ? 15_000 : 5_000, stopping.signal);
      }
    }
  }

  void listen();
  return () => {
    if (held) clearTimeout(held.timer);
    outbox = null;
    stopping.abort();
  };
}

function load(): Saved {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as Saved;
  } catch {
    return {};
  }
}

function store(saved: Saved) {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(saved));
  } catch (error) {
    console.error('[telegram]', error);
  }
}
