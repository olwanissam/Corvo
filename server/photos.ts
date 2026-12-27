import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dayKey, type Photo } from '../src/core/items.ts';
import { activity, clip } from './activity.ts';
import { cloud, cloudConfigured, type Cloud } from './cloud.ts';
import { synced } from './synced.ts';

/**
 * The gallery: photos the user posts, each with a caption or a few lines of
 * journal and the moment it was posted.
 *
 * The words and dates are a list like every other (a table in the cloud, a
 * file here). The pictures are files. The browser shrinks a photo before it
 * sends it, so what arrives is already a small copy and a thumbnail; the
 * original never leaves the user's device and is not kept. Both files are
 * written under data/photos and, when the cloud is set up, copied to a
 * private storage bucket in the background, in a folder that only the
 * signed-in user can read. A file that is not on this machine (a new one,
 * say) is fetched from the bucket the first time it is asked for.
 */

export type PhotoKind = 'webp' | 'jpeg';
type Which = 'image' | 'thumb';

/** The most a small copy and a thumbnail may weigh. A phone photo shrunk to 1600 pixels is a fifth of the first. */
export const MAX_IMAGE_BYTES = 1_500_000;
export const MAX_THUMB_BYTES = 200_000;
export const MAX_CAPTION = 4000;
const MAX_SIDE = 4000;
const BUCKET = 'companion-photos';
const DIR = fileURLToPath(new URL('../data/photos/', import.meta.url));
const UNSENT = `${DIR}unsent.json`;
const TYPES: Record<PhotoKind, string> = { webp: 'image/webp', jpeg: 'image/jpeg' };

interface Kept {
  id: string;
  caption: string;
  postedAt: string;
  editedAt: string;
  width: number;
  height: number;
  bytes: number;
  kind: PhotoKind;
}

const list = synced<Kept, { id: string; caption: string; created_at: string; edited_at: string; width: number; height: number; bytes: number; kind: PhotoKind }>({
  name: 'photos',
  table: 'companion_photos',
  toRow: (photo) => ({ id: photo.id, caption: photo.caption, created_at: photo.postedAt, edited_at: photo.editedAt, width: photo.width, height: photo.height, bytes: photo.bytes, kind: photo.kind }),
  fromRow: (row) => ({ id: row.id, caption: row.caption, postedAt: new Date(row.created_at).toISOString(), editedAt: new Date(row.edited_at).toISOString(), width: row.width, height: row.height, bytes: row.bytes, kind: row.kind }),
});

const listeners = new Set<() => void>();
function save(next: Kept[]) {
  list.set(next);
  listeners.forEach((listener) => listener());
}

/** What a file is, by how it begins: the name it was sent under proves nothing. */
export function kindOf(bytes: Buffer): PhotoKind | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

const fileOf = (photo: Pick<Kept, 'id' | 'kind'>, which: Which) => `${photo.id}${which === 'thumb' ? '.thumb' : ''}.${photo.kind === 'jpeg' ? 'jpg' : 'webp'}`;
/* Line ends as one kind, no trailing spaces, and no more than a blank line between paragraphs. */
const tidy = (caption: string) => caption.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_CAPTION);
const shown = (photo: Kept): Photo => ({ id: photo.id, caption: photo.caption, postedAt: photo.postedAt, editedAt: photo.editedAt, width: photo.width, height: photo.height });
const named = (photo: Kept) => (photo.caption ? `the photo "${clip(photo.caption.split('\n')[0])}"` : `a photo posted ${photo.postedAt.slice(0, 10)}`);

/* The ids whose files have still to reach the bucket. Kept in a file, so a restart or a day offline loses none. */
function unsent(): string[] {
  try {
    const ids = JSON.parse(readFileSync(UNSENT, 'utf8')) as unknown;
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
function setUnsent(ids: string[]) {
  mkdirSync(DIR, { recursive: true });
  if (ids.length === 0) return rmSync(UNSENT, { force: true });
  writeFileSync(`${UNSENT}.tmp`, JSON.stringify(ids));
  renameSync(`${UNSENT}.tmp`, UNSENT);
}

/** The user's own folder in the bucket: the storage rules let them into no other. */
async function folder(db: Cloud) {
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) throw new Error(error?.message ?? 'not signed in');
  return data.user.id;
}

/** Files go to the bucket one after another, in the background. */
let sending: Promise<void> = Promise.resolve();
function send() {
  if (!cloudConfigured()) return;
  sending = sending.then(async () => {
    try {
      const db = await cloud();
      if (!db) return;
      const home = await folder(db);
      for (const id of unsent()) {
        const photo = list.get().find((other) => other.id === id);
        if (photo) {
          for (const which of ['image', 'thumb'] as const) {
            const name = fileOf(photo, which);
            if (!existsSync(DIR + name)) continue;
            const { error } = await db.storage.from(BUCKET).upload(`${home}/${name}`, readFileSync(DIR + name), { contentType: TYPES[photo.kind], upsert: true });
            if (error) throw new Error(error.message);
          }
        }
        setUnsent(unsent().filter((other) => other !== id));
      }
    } catch (error) {
      console.error('[photos] not copied to the cloud yet:', error instanceof Error ? error.message : error);
    }
  });
}

function forget(photo: Kept) {
  for (const which of ['image', 'thumb'] as const) rmSync(DIR + fileOf(photo, which), { force: true });
  setUnsent(unsent().filter((id) => id !== photo.id));
  if (!cloudConfigured()) return;
  sending = sending.then(async () => {
    try {
      const db = await cloud();
      if (!db) return;
      const home = await folder(db);
      const { error } = await db.storage.from(BUCKET).remove([`${home}/${fileOf(photo, 'image')}`, `${home}/${fileOf(photo, 'thumb')}`]);
      if (error) throw new Error(error.message);
    } catch (error) {
      console.error('[photos] not removed from the cloud:', error instanceof Error ? error.message : error);
    }
  });
}

const newestFirst = () => [...list.get()].sort((a, b) => b.postedAt.localeCompare(a.postedAt) || b.id.localeCompare(a.id));
/** The day a photo was posted, on the user's own clock. */
const dayOf = (photo: Pick<Kept, 'postedAt'>) => dayKey(new Date(photo.postedAt));
/** A photo as one line for the model: its id, when it was posted, and the start of what is written about it. */
export function photoLine(photo: Photo, most = 160) {
  const at = new Date(photo.postedAt);
  const when = `${at.toLocaleDateString('en-GB', { weekday: 'long' })} ${at.getDate()} ${at.toLocaleDateString('en-GB', { month: 'long' })} ${at.getFullYear()} at ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  const words = photo.caption.replace(/\s+/g, ' ').trim();
  return `[${photo.id}] posted ${when}: ${words ? JSON.stringify(words.length > most ? `${words.slice(0, most - 1)}…` : words) : 'nothing written about it'}`;
}

/** Which photos to look for: words that all appear in what is written, and the days they were posted between. */
export interface PhotoSearch {
  text?: string;
  /** YYYY-MM-DD, on the user's clock; both ends are included. */
  from?: string;
  to?: string;
}

export const photos = {
  /** Resolves once the list is loaded. Files still waiting to be copied to the cloud are then sent. */
  ready: list.ready.then(() => {
    if (unsent().length > 0) send();
  }),

  /** The newest first. */
  list: (): Photo[] => newestFirst().map(shown),

  get(id: string): Photo | null {
    const photo = list.get().find((other) => other.id === id);
    return photo ? shown(photo) : null;
  },

  /** The photos posted on the days asked for whose words hold every word looked for, the newest first. */
  find({ text, from, to }: PhotoSearch): Photo[] {
    const words = (text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    return newestFirst()
      .filter((photo) => {
        const day = dayOf(photo);
        if ((from && day < from) || (to && day > to)) return false;
        const written = photo.caption.toLowerCase();
        return words.every((word) => written.includes(word));
      })
      .map(shown);
  },

  /** The gallery in a few lines, for the model: how many photos there are and the newest of them. */
  describe(): string {
    const all = newestFirst();
    if (all.length === 0) return 'Gallery: no photos yet.';
    const newest = all.slice(0, 3).map((photo) => `- ${photoLine(shown(photo), 100)}`);
    return `Gallery: ${all.length === 1 ? '1 photo' : `${all.length} photos`}, each dated when it was posted. ${all.length > 3 ? 'The newest three' : 'All of them'}, newest first:\n${newest.join('\n')}${all.length > 3 ? '\nfind_photos reaches the others.' : ''}`;
  },

  /**
   * Keep a photo: the small copy and its thumbnail as the browser made them,
   * with what was written about it. It is dated now, the moment it is
   * posted. Returns the photo, or a sentence saying why it was not kept.
   */
  add(given: { image: Buffer; thumb: Buffer; caption?: string; width: number; height: number }): Photo | string {
    const kind = kindOf(given.image);
    if (!kind || kindOf(given.thumb) !== kind) return 'That is not a photo this can keep. It takes JPEG and WebP pictures.';
    if (given.image.length > MAX_IMAGE_BYTES || given.thumb.length > MAX_THUMB_BYTES) return 'That photo is too large to keep. It should have been made smaller before it was sent.';
    const side = (value: number) => Number.isInteger(value) && value > 0 && value <= MAX_SIDE;
    if (!side(given.width) || !side(given.height)) return 'That photo did not say how large it is.';
    const now = new Date().toISOString();
    const photo: Kept = { id: randomBytes(4).toString('hex'), caption: tidy(given.caption ?? ''), postedAt: now, editedAt: now, width: given.width, height: given.height, bytes: given.image.length + given.thumb.length, kind };
    mkdirSync(DIR, { recursive: true });
    writeFileSync(DIR + fileOf(photo, 'image'), given.image);
    writeFileSync(DIR + fileOf(photo, 'thumb'), given.thumb);
    setUnsent([...unsent(), photo.id]);
    save([...list.get(), photo]);
    send();
    activity.note({ area: 'photo', text: `Posted ${named(photo)} to the gallery`, where: { screen: 'gallery' } });
    return shown(photo);
  },

  /** Change what is written about a photo. Its date stays the day it was posted. */
  change(id: string, caption: string): Photo | null {
    const current = list.get().find((photo) => photo.id === id);
    if (!current) return null;
    const next: Kept = { ...current, caption: tidy(caption) };
    if (next.caption === current.caption) return shown(current);
    next.editedAt = new Date().toISOString();
    save(list.get().map((photo) => (photo.id === id ? next : photo)));
    activity.note({ area: 'photo', text: `Rewrote what is said about ${named(next)}`, where: { screen: 'gallery', id: next.id } });
    return shown(next);
  },

  /** Remove a photo for good: its words, its files here and its copies in the cloud. */
  remove(id: string): Photo | null {
    const current = list.get().find((photo) => photo.id === id);
    if (!current) return null;
    save(list.get().filter((photo) => photo.id !== id));
    forget(current);
    activity.note({ area: 'photo', text: `Removed ${named(current)} from the gallery`, where: { screen: 'gallery' } });
    return shown(current);
  },

  /** The bytes of a photo or its thumbnail, and what kind of picture they are. Null when there is no such photo, or its file cannot be had. */
  async file(id: string, which: Which): Promise<{ bytes: Buffer; type: string } | null> {
    const photo = list.get().find((other) => other.id === id);
    if (!photo) return null;
    const name = fileOf(photo, which);
    if (existsSync(DIR + name)) return { bytes: readFileSync(DIR + name), type: TYPES[photo.kind] };
    if (!cloudConfigured()) return null;
    try {
      const db = await cloud();
      if (!db) return null;
      const { data, error } = await db.storage.from(BUCKET).download(`${await folder(db)}/${name}`);
      if (error || !data) throw new Error(error?.message ?? 'nothing came back');
      const bytes = Buffer.from(await data.arrayBuffer());
      mkdirSync(DIR, { recursive: true });
      writeFileSync(DIR + name, bytes);
      return { bytes, type: TYPES[photo.kind] };
    } catch (error) {
      console.error(`[photos] ${name} could not be fetched from the cloud:`, error instanceof Error ? error.message : error);
      return null;
    }
  },

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
