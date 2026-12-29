import { isDay } from '../../src/core/items.ts';
import { MAX_CAPTION, photoLine, photos } from '../photos.ts';
import { clip } from '../activity.ts';
import { type Turn, type Outcome, type Ability, type Tool, problem, text } from './kit.ts';

/** How many photos a search lists, and how many of them it will show as pictures. */
const PHOTOS_LISTED = 12;
const PHOTOS_SHOWN = 6;

const tools: Tool[] = [
  {
    name: 'find_photos',
    description:
      "Look through the user's gallery: the photos they posted, each with the moment it was posted and what they wrote about it. Call it to find the photo they mean before writing its words or showing it, whenever it is not plainly one of the newest listed in the current state, and to answer what they posted and when. Narrow it by the day it was posted (on, or from and to) and by words that appear in what is written about it (text). A photo with nothing written about it can be found by its day, or by what is in it: set look to true and the small pictures of the first few found are shown to you, to tell apart by eye. Look only when words and days leave more than one photo it could be, since each picture costs a little.",
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Words that all appear in what is written about the photo, in any order, ignoring case. Leave out to go by day alone.' },
        on: { type: 'string', description: 'YYYY-MM-DD: the one day it was posted, on the user\'s clock.' },
        from: { type: 'string', description: 'YYYY-MM-DD: posted on this day or later. Use with to, in place of on, for a stretch of days.' },
        to: { type: 'string', description: 'YYYY-MM-DD: posted on this day or earlier.' },
        look: { type: 'boolean', description: 'true to be shown the small pictures of the first six found.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'caption_photo',
    description:
      "Write what is said about a photo in the gallery: its caption, or a few lines of journal. Call it when the user gives words for a photo, such as 'the caption for this morning's photo is…' or 'add to the photo of the river that…', after making sure which photo is meant. It replaces what was written, so to add to it give the old words and the new together. The day the photo was posted does not change. Use the user's own words as they gave them; write a caption yourself only when they ask you to.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of the photo, from the current state or from find_photos.' },
        caption: { type: 'string', description: 'Everything that is to be written about it from now on. Empty to leave it with nothing written.' },
      },
      required: ['id', 'caption'],
      additionalProperties: false,
    },
  },
  {
    name: 'show_photos',
    description:
      "Put photos from the gallery in front of the user, when they ask to see one or to be sent one. On the screen the Gallery opens at the first of them. On Telegram each is sent as a picture after your reply, with the day it was posted and what is written about it. Up to six at a time, by their ids, in the order to show them.",
    input_schema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 } },
      required: ['ids'],
      additionalProperties: false,
    },
  },
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  if (name === 'find_photos') {
    await photos.ready;
    const days = { on: text(args.on), from: text(args.from), to: text(args.to) };
    for (const [which, day] of Object.entries(days)) if (day && !isDay(day)) return problem(`${JSON.stringify(day)} is not a day. Give ${which} as YYYY-MM-DD.`);
    const from = days.on ?? days.from;
    const to = days.on ?? days.to;
    if (from && to && from > to) return problem('The stretch of days ends before it begins. Give from as the earlier day.');
    const words = text(args.text);
    const found = photos.find({ text: words, from, to });
    const all = photos.list().length;
    const asked = [words && `the words ${JSON.stringify(words)}`, from && to ? (from === to ? `posted on ${from}` : `posted from ${from} to ${to}`) : from ? `posted on or after ${from}` : to ? `posted on or before ${to}` : ''].filter(Boolean).join(', ');
    if (found.length === 0) {
      return { content: all === 0 ? 'The gallery has no photos yet.' : `No photo matches${asked ? ` (${asked})` : ''}. The gallery has ${all}. Words are looked for only in what is written about a photo, so one with nothing written is found by its day; try fewer words or a wider stretch of days.` };
    }
    const listed = found.slice(0, PHOTOS_LISTED);
    const lines = `${found.length === 1 ? '1 photo' : `${found.length} photos`}${asked ? ` (${asked})` : ''}, newest first${found.length > listed.length ? `; the first ${listed.length} are listed, so narrow it to reach the others` : ''}:\n${listed.map((photo) => `- ${photoLine(photo)}`).join('\n')}`;
    if (args.look !== true) return { content: lines };
    const pictures: NonNullable<Outcome['pictures']> = [];
    const seen: string[] = [];
    for (const photo of listed.slice(0, PHOTOS_SHOWN)) {
      const file = await photos.file(photo.id, 'thumb');
      if (!file) continue;
      pictures.push({ type: file.type, data: file.bytes.toString('base64') });
      seen.push(photo.id);
    }
    if (pictures.length === 0) return { content: `${lines}\n\nTheir pictures could not be fetched just now, so they cannot be told apart by eye.` };
    return { content: `${lines}\n\nThe small pictures that follow are of ${seen.join(', ')}, in that order.`, pictures };
  }

  if (name === 'caption_photo') {
    await photos.ready;
    const id = text(args.id) ?? '';
    const before = photos.get(id);
    if (!before) return problem(`No photo has the id ${JSON.stringify(id)}. Find the one that is meant with find_photos. Nothing was changed.`);
    if (typeof args.caption !== 'string') return problem('Give the words to write about it. Nothing was changed.');
    if (args.caption.length > MAX_CAPTION) return problem(`That is ${args.caption.length.toLocaleString('en-US')} characters, and a photo holds ${MAX_CAPTION.toLocaleString('en-US')} at most. Nothing was changed.`);
    const after = photos.change(id, args.caption);
    if (!after) return problem('That photo is no longer in the gallery. Nothing was changed.');
    const was = before.caption ? `It said ${JSON.stringify(clip(before.caption, 200))} before.` : 'Nothing was written about it before.';
    return { content: after.caption === before.caption ? `Nothing to change: that is what it already says. ${photoLine(after)}` : `${after.caption ? 'Written' : 'Cleared'}. ${photoLine(after, 400)}. ${was}` };
  }

  if (name === 'show_photos') {
    await photos.ready;
    const ids = Array.isArray(args.ids) ? [...new Set(args.ids.filter((id): id is string => typeof id === 'string'))].slice(0, PHOTOS_SHOWN) : [];
    const there = ids.map((id) => photos.get(id)).filter((photo) => photo !== null);
    const missing = ids.filter((id) => !there.some((photo) => photo.id === id));
    if (there.length === 0) return problem(ids.length === 0 ? 'Say which photos, by their ids.' : `No photo has the id ${missing.map((id) => JSON.stringify(id)).join(' or ')}. Find the one that is meant with find_photos.`);
    const gone = missing.length > 0 ? ` No photo has the id ${missing.map((id) => JSON.stringify(id)).join(' or ')}.` : '';
    if (turn.control) {
      turn.control({ open: 'gallery', id: there[0].id, asked: true });
      return { content: `The Gallery is open on their screen at ${photoLine(there[0])}.${there.length > 1 ? ` The screen shows one photo at a time: the others (${there.slice(1).map((photo) => photo.id).join(', ')}) are a press on the arrows away, or in the grid behind "All photos".` : ''}${gone} Do not describe the picture as if you had seen it unless you have.` };
    }
    if (turn.sent) {
      turn.sent(there.map((photo) => photo.id));
      return { content: `${there.length === 1 ? 'It is' : `The ${there.length} of them are`} being sent to them on Telegram after your reply, each with its day and its words: ${there.map((photo) => photoLine(photo, 60)).join('; ')}.${gone} Do not repeat the words in your reply.` };
    }
    return problem('There is nowhere to show a photo from here. They are on the Gallery screen of the app.');
  }

  return undefined;
}

/** The user's photos: finding one, writing its words, showing it. */
export const galleryAbility: Ability = {
  id: 'gallery',
  tools,
  run,
  reads: ['find_photos'],
  working: (name, args) => (name === 'find_photos' && args.look === true ? 'Looking through your photos…' : null),
  instructions: [
    `The user keeps a gallery of photos, each dated the moment it was posted and carrying whatever they wrote about it. Your state lists the newest; find_photos reaches the rest by day and by the words written about them, and can show you their small pictures when a photo with nothing written has to be told from its neighbours by what is in it. When the user gives words for a photo, in the chat or on Telegram, work out which photo they mean, most often the one they just posted, and write the words with caption_photo; ask only when two or more fit and looking does not settle it. When they ask to see a photo or to be sent one, use show_photos. You cannot post a new photo for them or remove one: they post on the Gallery screen or by sending a photo on Telegram, and delete there too.`,
  ],
  state: () => ({ gallery: photos.describe() }),
};
