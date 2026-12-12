import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTANT_NAME } from '../src/config.ts';
import type { Finding } from '../src/core/items.ts';
import { LedgerError, importStatement } from './ledger.ts';
import { explain, think } from './mind.ts';
import { record } from './transcript.ts';
import { transcribe } from './transcribe.ts';

/**
 * The Telegram channel: a private chat with a bot, where text messages and
 * voice notes reach the same mind as the screen does. Voice notes are
 * transcribed on this machine first. A bank statement sent as a file is
 * imported into the expense tracker.
 *
 * The bot answers one person only. That is TELEGRAM_CHAT_ID when set;
 * otherwise whoever messages the bot first, remembered in data/telegram.json.
 */

const FILE = fileURLToPath(new URL('../data/telegram.json', import.meta.url));
const MAX_REPLY = 4000;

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

  async function answer(chat: number, heard: string, voice: boolean) {
    const done = busy(chat);
    let reply = '';
    const pages: Finding[] = [];
    try {
      await think(heard, 'telegram', (delta) => (reply += delta), {
        voice,
        wait: true,
        mode: saved.discuss ? 'discuss' : 'assist',
        onEvent: (event) => {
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
  }

  /** A file: treat it as a bank statement and import it into the expense tracker. */
  async function statement(chat: number, file: Media) {
    const name = file.file_name ?? 'statement';
    if ((file.file_size ?? 0) > 20_000_000) return void (await send(chat, 'That file is too big for me to fetch from Telegram.'));
    const done = busy(chat);
    let reply: string;
    let problem: string | undefined;
    try {
      const bytes = await download(file);
      const result = await importStatement(name, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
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

    if (message.document) return statement(chat, message.document);

    const text = (message.text ?? message.caption ?? '').trim();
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
    if (!text) return void (await send(chat, 'I can read text, listen to voice notes and import bank statements sent as files. Nothing else yet.'));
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
  return () => stopping.abort();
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
