import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTANT_NAME } from '../src/config.ts';
import { dayKey, isDone, moments, type Finding } from '../src/core/items.ts';
import { applications } from './applications.ts';
import { documents } from './documents.ts';
import { resumeAsWord, resumeFileName } from './docx.ts';
import { FileError, MAX_SEEN_BYTES, isPdf, lastFile, pictureType, readWords, scanned, type ReadFile, type Seen } from './files.ts';
import { isStatement } from './ledger.ts';
import { importAndDescribe } from './statements.ts';
import { explain, think } from './mind.ts';
import { activity, clip } from './activity.ts';
import { MAX_IMAGE_BYTES, MAX_THUMB_BYTES, photos } from './photos.ts';
import { store as items } from './store.ts';
import { record } from './transcript.ts';
import { transcribe } from './transcribe.ts';
import { switchedOn } from './settings.ts';

/**
 * The Telegram channel: a private chat with a bot, where text messages and
 * voice notes reach the same mind as the screen does. Voice notes are
 * transcribed on this machine first. A bank statement sent as a file is
 * imported into the expense tracker; any other PDF, Word or text file is
 * read, and its words go to the mind along with what the user wrote. A
 * photo goes into the gallery with its caption, without the mind being asked:
 * Telegram has already made small copies of it, and those are what is kept.
 *
 * The bot answers one person only. That is TELEGRAM_CHAT_ID when set;
 * otherwise whoever messages the bot first, remembered in data/telegram.json.
 */

const FILE = fileURLToPath(new URL('../data/telegram.json', import.meta.url));
const MAX_REPLY = 4000;
/** A document that fits in one message with its title is sent as one; a longer one goes as a file. */
const MESSAGE_ROOM = 3800;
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
  /**
   * The last photos put in the gallery from here, oldest first: the message
   * the photo came in and the one that said it was added, so that a reply to
   * either can change what is written about it.
   */
  posted?: { messages: number[]; photo: string }[];
}

/** How many photos a reply can still reach. */
const POSTED_KEPT = 40;
/**
 * Words under a photo that say it is a receipt to record, not a picture for
 * the gallery, in English and Arabic. Kept to words that a caption for a
 * keepsake would not use.
 */
const RECEIPT = /\b(receipt|invoice)s?\b|فاتور|[إا]يصال/i;
/** A photo's caption on Telegram holds this much. */
const CAPTION_ROOM = 1000;
/** A size at least this long on its longer side is sharp enough for a tile in the gallery's grid. */
const THUMB_LEAST = 300;

interface Media {
  file_id: string;
  file_size?: number;
  mime_type?: string;
  file_name?: string;
}

/** One of the sizes Telegram makes of a photo sent to it. */
export interface Picture extends Media {
  width: number;
  height: number;
}

/**
 * Of the sizes Telegram made of a photo, the two the gallery keeps: the
 * largest that is not too heavy, and the smallest that still fills a tile.
 * Null when there is none it could keep.
 */
export function sizesToKeep(sizes: Picture[]): { image: Picture; thumb: Picture } | null {
  const small = [...sizes].sort((a, b) => a.width * a.height - b.width * b.height);
  const image = [...small].reverse().find((size) => (size.file_size ?? 0) <= MAX_IMAGE_BYTES);
  const light = small.filter((size) => (size.file_size ?? 0) <= MAX_THUMB_BYTES && size.width * size.height <= (image?.width ?? 0) * (image?.height ?? 0));
  const thumb = light.find((size) => Math.max(size.width, size.height) >= THUMB_LEAST) ?? light.at(-1);
  return image && thumb ? { image, thumb } : null;
}

/** Of the sizes Telegram made of a photo, the sharpest that is light enough to be looked at: a receipt's small print needs it. */
export function sizeToRead(sizes: Picture[]): Picture | null {
  return [...sizes].sort((a, b) => b.width * b.height - a.width * a.height).find((size) => (size.file_size ?? 0) <= MAX_SEEN_BYTES) ?? null;
}

interface Message {
  message_id: number;
  chat: { id: number; type: string };
  text?: string;
  caption?: string;
  /** A photo, in each of the sizes Telegram made of it. */
  photo?: Picture[];
  /** The message this one answers. */
  reply_to_message?: { message_id: number };
  voice?: Media;
  audio?: Media;
  video_note?: Media;
  document?: Media;
}

/** A button under one of the bot's messages was pressed. */
interface Press {
  id: string;
  data?: string;
  message?: { message_id: number; chat: { id: number }; text?: string };
}

interface Update {
  update_id: number;
  message?: Message;
  callback_query?: Press;
}

/** What may go with a message the bot sends unasked. */
export interface Extra {
  /** Put a Done button under it that ticks off this item: its id, a colon, and the day (YYYY-MM-DD) the tick is for; then, for one dose of a medication taken several times a day, another colon and the dose's time. */
  done?: string;
  /** Or rows of buttons of the sender's own, each with the data it sends back when pressed: a name registered with `onButton`, a colon, and the rest. */
  buttons?: { text: string; data: string }[][];
}

/** What a press of such a button does, by the name before the colon. It answers with a line to show under the message. */
const buttonHandlers = new Map<string, (rest: string) => string | Promise<string>>();
export function onButton(name: string, handler: (rest: string) => string | Promise<string>) {
  buttonHandlers.set(name, handler);
}

/** Set while the bot is running: writes to the owner's chat. */
let outbox: ((text: string, extra?: Extra) => Promise<boolean>) | null = null;

/**
 * Send the user a message they did not ask for, such as the morning's job
 * search or a reminder at its time. Resolves false when there is no bot, or
 * nobody has linked a chat to it yet.
 */
export async function tellOnTelegram(text: string, extra?: Extra): Promise<boolean> {
  return outbox ? outbox(text, extra) : false;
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

  outbox = async (text, extra) => {
    const owner = fixedOwner ?? saved.owner;
    if (owner === undefined) return false;
    if (extra?.done) {
      await call('sendMessage', { chat_id: owner, text: text.slice(0, MAX_REPLY), reply_markup: { inline_keyboard: [[{ text: 'Done', callback_data: `done:${extra.done}` }]] } });
    } else if (extra?.buttons) {
      await call('sendMessage', { chat_id: owner, text: text.slice(0, MAX_REPLY), link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: extra.buttons.map((row) => row.map((button) => ({ text: button.text, callback_data: button.data }))) } });
    } else {
      await send(owner, text);
    }
    return true;
  };

  /**
   * A photo: into the gallery with what was written under it, dated now.
   * Telegram made the small copies when the photo was sent, so nothing is
   * resized here and no model is asked.
   *
   * One whose words say it is a receipt is not for the gallery: it is looked
   * at and recorded. So is one the user says is a receipt afterwards, with
   * the button under the message that said it was added.
   */
  async function posted(chat: number, message: Message) {
    const caption = (message.caption ?? '').trim();
    if (RECEIPT.test(caption) && switchedOn('finances')) return receipt(chat, message.photo ?? [], caption);
    /* With the gallery switched off there is nowhere to put it: it is looked at, like a picture sent with a message on the screen. */
    if (!switchedOn('gallery')) return receipt(chat, message.photo ?? [], caption, 'picture');
    const heard = `[photo] ${caption || '(sent with nothing written)'}`;
    const say = async (reply: string, photo?: string, problem?: string) => {
      record({ at: new Date().toISOString(), channel: 'telegram', heard, said: reply, did: [], ...(problem && { problem }) });
      if (!photo) return void (await send(chat, reply));
      const { message_id } = await call<{ message_id: number }>('sendMessage', {
        chat_id: chat,
        text: reply,
        reply_markup: photoButtons(photo),
      });
      saved.posted = [...(saved.posted ?? []), { messages: [message.message_id, message_id], photo }].slice(-POSTED_KEPT);
      store(saved);
    };
    const sizes = sizesToKeep(message.photo ?? []);
    if (!sizes) return say("That photo is too large for the gallery, even in the smaller sizes Telegram made of it. It wasn't added.", undefined, 'no size small enough');
    const done = busy(chat);
    let kept: ReturnType<typeof photos.add>;
    try {
      const image = Buffer.from(await download(sizes.image));
      const thumb = sizes.thumb.file_id === sizes.image.file_id ? image : Buffer.from(await download(sizes.thumb));
      await photos.ready;
      kept = activity.during('telegram', () => photos.add({ image, thumb, caption, width: sizes.image.width, height: sizes.image.height }));
    } catch (error) {
      console.error('[telegram] fetching a photo', error);
      return say("I couldn't fetch that photo from Telegram, so it isn't in the gallery. Try sending it again.", undefined, error instanceof Error ? error.message : String(error));
    } finally {
      done();
    }
    if (typeof kept === 'string') return say(`${kept} It wasn't added to the gallery.`, undefined, kept);
    await say(
      kept.caption
        ? `Added to your gallery, dated today, with “${clip(kept.caption.split('\n')[0])}”${kept.caption.includes('\n') ? ' and the rest of what you wrote' : ''}. Reply to this message to change the words.`
        : 'Added to your gallery, dated today, with nothing written about it. Reply to this message with a caption or a few lines and I will put them with it.',
      kept.id,
    );
  }

  /** A photo sent as a receipt: looked at by the model, which records what it shows. It does not go into the gallery. */
  async function receipt(chat: number, sizes: Picture[], caption: string, as: 'receipt' | 'picture' = 'receipt') {
    const heard = as === 'receipt' ? `[receipt photo] ${caption || '(sent with nothing written)'}` : `[picture: photo] ${caption || '(sent with no message)'}`;
    const size = sizeToRead(sizes);
    const fail = async (reply: string, problem: string) => {
      record({ at: new Date().toISOString(), channel: 'telegram', heard, said: reply, did: [], problem });
      await send(chat, reply);
    };
    if (!size) return fail('That photo is too large for me to look at, even in the smaller sizes Telegram made of it. Nothing was recorded.', 'no size small enough');
    const done = busy(chat);
    let bytes: Uint8Array;
    try {
      bytes = await download(size);
    } catch (error) {
      console.error('[telegram] fetching a receipt', error);
      return fail("I couldn't fetch that photo from Telegram, so nothing was recorded. Try sending it again.", error instanceof Error ? error.message : String(error));
    } finally {
      done();
    }
    const type = pictureType(bytes);
    if (!type) return fail("That did not arrive as a picture I can look at, so nothing was recorded. Try sending it again.", 'not a picture');
    await answer(chat, heard, false, undefined, { name: as === 'receipt' ? 'receipt' : 'photo', type, bytes });
  }

  /** The "It's a receipt" button under a photo's message: out of the gallery it comes, and it is read as a receipt instead. */
  async function asReceipt(press: Press, chat: number, photo: string) {
    await photos.ready;
    const kept = photos.get(photo);
    const file = kept ? await photos.file(photo, 'image') : null;
    const type = file ? pictureType(file.bytes) : null;
    if (!kept || !file || !type) return void (await call('answerCallbackQuery', { callback_query_id: press.id, text: kept ? 'Its picture could not be fetched just now. Try again in a moment.' : 'That photo is no longer in the gallery.' }));
    activity.during('telegram', () => photos.remove(photo));
    saved.posted = (saved.posted ?? []).filter((entry) => entry.photo !== photo);
    store(saved);
    await call('answerCallbackQuery', { callback_query_id: press.id, text: 'Reading it as a receipt.' });
    if (press.message?.text) await call('editMessageText', { chat_id: chat, message_id: press.message.message_id, text: 'Taken out of the gallery and read as a receipt.' });
    await answer(chat, `[receipt photo] ${kept.caption || '(sent with nothing written)'}`, false, undefined, { name: 'receipt', type, bytes: file.bytes });
  }

  /** Words sent in reply to a photo that went into the gallery, or to the message that said so: they become what is written about it. */
  async function captioned(chat: number, photo: string, words: string) {
    await photos.ready;
    const changed = activity.during('telegram', () => photos.change(photo, words));
    const reply = changed ? `That is what the photo says now: “${clip(changed.caption.split('\n')[0])}”${changed.caption.includes('\n') ? ' and the rest' : ''}.` : 'That photo is no longer in the gallery.';
    record({ at: new Date().toISOString(), channel: 'telegram', heard: `[caption for a photo] ${words}`, said: reply, did: [] });
    await send(chat, reply);
  }

  /** The buttons under the message that says a photo went into the gallery. */
  const photoButtons = (photo: string) => ({ inline_keyboard: [[{ text: 'Remove it', callback_data: `unpost:${photo}` }, ...(switchedOn('finances') ? [{ text: "It's a receipt", callback_data: `receipt:${photo}` }] : [])]] });

  /**
   * The "Remove it" button under a photo's message. A removed photo is gone
   * for good and a button is easily pressed by a thumb in passing, so the
   * press only asks: the two buttons are changed for a yes and a no.
   */
  async function unposting(press: Press, chat: number, photo: string) {
    await photos.ready;
    if (!photos.get(photo) || !press.message) return unposted(press, chat, photo);
    await call('answerCallbackQuery', { callback_query_id: press.id, text: 'Remove it for good?' });
    await call('editMessageReplyMarkup', {
      chat_id: chat,
      message_id: press.message.message_id,
      reply_markup: { inline_keyboard: [[{ text: 'Yes, remove it for good', callback_data: `unpostyes:${photo}` }, { text: 'No, keep it', callback_data: `unpostno:${photo}` }]] },
    });
  }

  /** The no to that question: the photo stays, and the message has its first buttons back. */
  async function keptPosted(press: Press, chat: number, photo: string) {
    await photos.ready;
    if (!photos.get(photo)) return unposted(press, chat, photo);
    await call('answerCallbackQuery', { callback_query_id: press.id, text: 'Kept in the gallery.' });
    if (press.message) await call('editMessageReplyMarkup', { chat_id: chat, message_id: press.message.message_id, reply_markup: photoButtons(photo) });
  }

  /** The yes to it: take the photo out of the gallery again. */
  async function unposted(press: Press, chat: number, photo: string) {
    await photos.ready;
    const note = activity.during('telegram', () => photos.remove(photo)) ? 'Removed from the gallery.' : 'It was already gone from the gallery.';
    saved.posted = (saved.posted ?? []).filter((entry) => entry.photo !== photo);
    store(saved);
    await call('answerCallbackQuery', { callback_query_id: press.id, text: note });
    if (press.message?.text) await call('editMessageText', { chat_id: chat, message_id: press.message.message_id, text: `${press.message.text.replace(/ Reply to this message.*$/s, '')}\n${note}` });
  }

  /** The Done button under a reminder: tick the item off for the day the reminder was for, and say so on the message itself. */
  async function pressed(press: Press) {
    const chat = press.message?.chat.id;
    if (chat === undefined || chat !== (fixedOwner ?? saved.owner)) return void (await call('answerCallbackQuery', { callback_query_id: press.id }));
    const [, photo] = /^unpost:([0-9a-f]+)$/.exec(press.data ?? '') ?? [];
    if (photo) return unposting(press, chat, photo);
    const [, sure, asked] = /^unpost(yes|no):([0-9a-f]+)$/.exec(press.data ?? '') ?? [];
    if (asked) return sure === 'yes' ? unposted(press, chat, asked) : keptPosted(press, chat, asked);
    const [, paid] = /^receipt:([0-9a-f]+)$/.exec(press.data ?? '') ?? [];
    if (paid) return asReceipt(press, chat, paid);
    /* A button another part of the app put under its own message. */
    const [, name, rest] = /^([a-z]+):(.*)$/s.exec(press.data ?? '') ?? [];
    const handler = name ? buttonHandlers.get(name) : undefined;
    if (handler) {
      const note = await handler(rest);
      await call('answerCallbackQuery', { callback_query_id: press.id, text: note.slice(0, 190) });
      if (press.message?.text) await call('editMessageText', { chat_id: chat, message_id: press.message.message_id, text: `${press.message.text}\n\n${note}`, link_preview_options: { is_disabled: true } });
      return;
    }
    const [, id, day, dose] = /^done:([0-9a-f]+):(\d{4}-\d{2}-\d{2})(?::(\d{2}:\d{2}))?$/.exec(press.data ?? '') ?? [];
    await items.ready;
    const whole = id ? items.list().find((candidate) => candidate.id === id) : undefined;
    /* The button of one dose ticks that dose: the medication as it stands at that time, if it still has a dose then. */
    const item = whole && dose ? moments(whole).find((moment) => moment.dose === dose) : whole;
    let note: string;
    if (!item) note = whole ? 'That dose is no longer on your list.' : 'That one is no longer on your list.';
    else if (day !== dayKey()) note = 'That reminder was for another day.';
    else if (isDone(item)) note = item.kind === 'medication' ? 'Already marked as taken.' : 'Already ticked off.';
    else {
      if (dose) items.tick(item.id, dose, true, 'telegram');
      else items.update(item.id, { doneOn: dayKey() }, 'telegram');
      note = item.kind === 'medication' ? 'Marked as taken.' : 'Ticked off.';
    }
    await call('answerCallbackQuery', { callback_query_id: press.id, text: note });
    /* Writing it under the message also takes the button away. */
    if (press.message?.text) await call('editMessageText', { chat_id: chat, message_id: press.message.message_id, text: `${press.message.text}\n${note}` });
  }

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

  /** A photo from the gallery, sent as a picture with the day it was posted and what is written about it. */
  async function sendPhoto(chat: number, id: string) {
    const photo = photos.get(id);
    const file = photo ? await photos.file(id, 'image') : null;
    if (!photo || !file) throw new Error(`photo ${id} could not be had`);
    const at = new Date(photo.postedAt);
    const day = `${at.toLocaleDateString('en-GB', { weekday: 'long' })} ${at.getDate()} ${at.toLocaleDateString('en-GB', { month: 'long' })} ${at.getFullYear()}`;
    const words = photo.caption.length > CAPTION_ROOM - day.length - 2 ? `${photo.caption.slice(0, CAPTION_ROOM - day.length - 3)}…` : photo.caption;
    const form = new FormData();
    form.set('chat_id', String(chat));
    form.set('caption', words ? `${day}\n${words}` : day);
    form.set('photo', new Blob([new Uint8Array(file.bytes)], { type: file.type }), `${id}.${file.type === 'image/jpeg' ? 'jpg' : 'webp'}`);
    const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form });
    const body = (await response.json()) as { ok: boolean; description?: string; error_code?: number };
    if (!body.ok) throw new TelegramError(body.error_code ?? response.status, body.description ?? 'Telegram refused');
  }

  async function answer(chat: number, heard: string, voice: boolean, file?: ReadFile, picture?: Seen) {
    const done = busy(chat);
    let reply = '';
    const pages: Finding[] = [];
    /* Applications a résumé or a note was written for while answering: id to which of the two. */
    const written = new Map<string, { resume: boolean; note: boolean }>();
    /* Documents written or rewritten while answering, to send after the reply. */
    const handed = new Set<string>();
    /* Photos from the gallery that were asked for, likewise. */
    const wanted: string[] = [];
    try {
      await think(heard, 'telegram', (delta) => (reply += delta), {
        voice,
        file,
        picture,
        wait: true,
        mode: saved.discuss ? 'discuss' : 'assist',
        onEvent: (event) => {
          if (event.type === 'application') {
            const before = written.get(event.id);
            written.set(event.id, { resume: event.resume || before?.resume === true, note: event.note || before?.note === true });
          }
          if (event.type === 'document') handed.add(event.id);
          if (event.type === 'photos') for (const id of event.ids) if (!wanted.includes(id)) wanted.push(id);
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
    for (const id of wanted) {
      try {
        await sendPhoto(chat, id);
      } catch (error) {
        console.error('[telegram] sending a photo', error);
        await send(chat, "I couldn't send that photo over just now. It is in the Gallery on the screen.");
        break;
      }
    }
    for (const id of handed) {
      const paper = documents.get(id);
      if (!paper) continue;
      try {
        /* One that fits in a message is read where it lands; a longer one goes as a text file. */
        if (paper.title.length + paper.text.length + 2 <= MESSAGE_ROOM) await send(chat, `${paper.title}\n\n${paper.text}`);
        else await sendFile(chat, `${paper.title.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Document'}.txt`, new TextEncoder().encode(paper.text), 'text/plain');
      } catch (error) {
        console.error('[telegram] handing over a document', error);
        await send(chat, "I couldn't send that over just now. It is saved, and you can read it under Documents on the screen.");
      }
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
    /* A picture sent as a file arrives as the original. It cannot be made smaller here, so it is not for the gallery; one light enough is looked at as it is. */
    const pictured = file.mime_type?.startsWith('image/') === true;
    const unreadable = 'That is a kind of picture I cannot look at as a file. Send it as a photo instead: with nothing written it goes into your gallery, and with the word "receipt" under it I read it and record it.';
    /* A phone's own kind of picture, say, which is not fetched only to be turned away. */
    if (pictured && !/^image\/(jpeg|png|webp|gif)$/.test(file.mime_type ?? '')) return void (await send(chat, unreadable));
    if (pictured && (file.file_size ?? 0) > MAX_SEEN_BYTES) {
      return void (await send(chat, 'That picture is too large for me to look at as a file. Send it as a photo instead: Telegram makes a photo small on the way. With nothing written it goes into your gallery, and with the word "receipt" under it I read it and record it.'));
    }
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
    const kind = pictureType(bytes);
    if (kind || pictured) {
      if (!kind || bytes.length > MAX_SEEN_BYTES) return void (await send(chat, unreadable));
      return answer(chat, `[picture: ${name}] ${caption || '(sent with no message)'}`, false, undefined, { name, type: kind, bytes });
    }
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const sheet = /\.xlsx?$/i.test(name);
    if (sheet || (isPdf(bytes) && (await isStatement(name, buffer)))) return statement(chat, name, buffer);

    let read: ReadFile;
    done = busy(chat);
    try {
      read = await readWords(name, bytes);
      if (read.text.length < 20) {
        /* No words to take out of it: a scan of a few pages is looked at instead. */
        const scan = await scanned(name, bytes);
        if (scan) return answer(chat, `[scanned file: ${name}] ${caption || '(sent with no message)'}`, false, undefined, scan);
        throw new FileError("I couldn't find any words in that file. If it is a scan, I can look at one of up to four pages; this one is longer or too large for that.");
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
    const { reply, problem } = await importAndDescribe(name, bytes, 'telegram').finally(done);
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
    if (held && (recording || message.document || message.photo || !message.text)) await release();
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
    if (message.photo?.length) return posted(chat, message);

    let text = (message.text ?? message.caption ?? '').trim();
    const about = message.reply_to_message && saved.posted?.find((entry) => entry.messages.includes(message.reply_to_message!.message_id));
    if (about && text && !text.startsWith('/')) return captioned(chat, about.photo, text);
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
    if (!text) return void (await send(chat, 'I can read text, listen to voice notes, read PDF, Word and text files, bank statements included, put a photo you send into your gallery, and read a photo of a receipt when the word "receipt" is written under it. Nothing else yet.'));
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
          { offset: saved.offset, timeout: 50, allowed_updates: ['message', 'callback_query'] },
          stopping.signal,
        );
        for (const update of updates) {
          /* Move past it before handling, so a message that crashes us is not retried forever. */
          saved.offset = update.update_id + 1;
          store(saved);
          if (update.message) {
            await handle(update.message).catch((error) => console.error('[telegram]', error));
          }
          if (update.callback_query) {
            await pressed(update.callback_query).catch((error) => console.error('[telegram]', error));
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
