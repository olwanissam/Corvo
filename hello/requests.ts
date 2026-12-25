import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { contactKey, normalContact } from './contact.ts';

/**
 * What a visitor leaves at the public door: a message to pass on, or a
 * request for a meeting. The door checks it, writes it as one file into the
 * inbox folder, and that is all it does with it: the private app picks the
 * file up, tells the owner, and takes it out of here. Nothing comes back to
 * the visitor but the word that the owner was told.
 *
 * The private app says, in state.json, which contacts may not ask for a
 * meeting now (one is waiting for an answer or still ahead, or the owner
 * blocked them), and whether the door is closed for the moment.
 */

export const MEETING_MINUTES = 30;
/** A meeting is asked for at least this far ahead, and no further than this. */
const SOONEST_HOURS = 2;
const FURTHEST_DAYS = 90;
export const MOST_TIMES = 3;
const MOST = { name: 80, contact: 200, words: 700, feedback: 300 };

export interface Request {
  id: string;
  /** ISO time it was left. */
  at: string;
  kind: 'message' | 'meeting';
  name: string;
  /** An email address or a phone number. For a meeting, an invitation goes to the one and a call to the other. */
  contact: string;
  /** What they want, in a sentence or two. */
  words: string;
  /** For a meeting: the times that suit them, as instants (ISO, UTC), and the zone they gave them in. */
  times?: string[];
  zone?: string;
  /** The language of the conversation: en or ar. */
  language: string;
  /** Which of the owner's links they came by. */
  link: string;
  /** Left on the plain form, without the assistant. */
  form?: boolean;
}

/**
 * A word about the page itself: whether it was easy to use, and anything
 * they care to add. It has no name and no contact on it, and goes the same
 * way as a request, as a file for the private app to pick up.
 */
export interface Feedback {
  id: string;
  at: string;
  kind: 'feedback';
  rating: 'good' | 'bad';
  words: string;
  language: string;
  link: string;
  /** What they had done here when they left it. */
  after: 'message' | 'meeting' | 'form' | 'nothing';
}

/** Thrown with a sentence for whoever asked: the assistant, which rewords it for the visitor, or the form. */
export class RequestError extends Error {}

export interface DoorState {
  /** The owner has closed the door for now. */
  paused?: boolean;
  /** Contacts that may not ask for a meeting: their keys, and until when (ISO), or forever when there is no time. */
  blocked?: { key: string; until?: string; all?: boolean }[];
}

const tidy = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');

export const isZone = (zone: unknown): zone is string => {
  if (typeof zone !== 'string' || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** How far a zone's clock is ahead of UTC at an instant, in milliseconds. */
function offsetOf(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at);
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant at which the clocks of a zone show this date and time (YYYY-MM-DDTHH:mm). Null when it is not one. */
export function instantOf(local: unknown, zone: string): Date | null {
  if (typeof local !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)) return null;
  const naive = Date.parse(`${local}:00Z`);
  if (Number.isNaN(naive)) return null;
  let at = naive - offsetOf(zone, new Date(naive));
  at = naive - offsetOf(zone, new Date(at));
  return new Date(at);
}

/** A time as the clocks of a zone show it, for reading: "Tuesday 5 January, 14:30". */
export const clockIn = (zone: string, at: Date, language = 'en') =>
  new Intl.DateTimeFormat(language === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

export function door(folder: string) {
  const inbox = `${folder}inbox/`;
  /* Meetings asked for here and not yet taken in by the private app, which answers for them from then on: the same contact may not ask twice in the meantime. */
  const asked = new Map<string, string>();
  const stillAsked = (key: string) => {
    const id = asked.get(key);
    if (id && existsSync(`${inbox}${id}.json`)) return true;
    asked.delete(key);
    return false;
  };

  const state = (): DoorState => {
    try {
      return JSON.parse(readFileSync(`${folder}state.json`, 'utf8')) as DoorState;
    } catch {
      return {};
    }
  };

  function write(request: Request | Feedback) {
    mkdirSync(inbox, { recursive: true });
    writeFileSync(`${inbox}${request.id}.tmp`, JSON.stringify(request));
    renameSync(`${inbox}${request.id}.tmp`, `${inbox}${request.id}.json`);
  }

  /** Whether this contact may not be passed on at all (the owner blocked it), or may not ask for a meeting just now. */
  function standing(contact: string): 'blocked' | 'has-meeting' | 'free' {
    const key = contactKey(contact);
    if (!key) return 'free';
    const now = new Date().toISOString();
    const entries = (state().blocked ?? []).filter((entry) => entry.key === key && (!entry.until || entry.until > now));
    if (entries.some((entry) => entry.all)) return 'blocked';
    return entries.length > 0 || stillAsked(key) ? 'has-meeting' : 'free';
  }

  const base = (given: Record<string, unknown>, link: string) => {
    const name = tidy(given.name, MOST.name);
    if (name.length < 2) throw new RequestError('A name is needed: ask who they are.');
    return { id: randomBytes(6).toString('hex'), at: new Date().toISOString(), name, language: given.language === 'ar' ? 'ar' : 'en', link };
  };

  return {
    paused: () => state().paused === true,
    standing,

    /** Pass a message on. */
    message(given: Record<string, unknown>, link: string, form = false): Request {
      const start = base(given, link);
      const contact = tidy(given.contact, MOST.contact);
      if (!normalContact(contact)) throw new RequestError('The contact has to be an email address or a phone number that can be written or called back: ask for one.');
      const words = tidy(given.summary ?? given.words, MOST.words);
      if (words.length < 10) throw new RequestError('It has to say what they want, in a sentence or two.');
      /* Said as done, and dropped: a blocked sender learns nothing from it. */
      const request: Request = { ...start, kind: 'message', contact, words, ...(form && { form: true }) };
      if (standing(contact) !== 'blocked') write(request);
      return request;
    },

    /**
     * Leave a word about the page. Given the id of an earlier note, it is
     * that note said again with more in it: the rating first, at a press,
     * and then whatever they wrote.
     */
    feedback(given: Record<string, unknown>, link: string, id?: string): Feedback {
      const rating = given.rating === 'good' ? 'good' : given.rating === 'bad' ? 'bad' : null;
      if (!rating) throw new RequestError('A rating is needed.');
      const after = given.after === 'message' || given.after === 'meeting' || given.after === 'form' ? given.after : 'nothing';
      const note: Feedback = { id: id ?? randomBytes(6).toString('hex'), at: new Date().toISOString(), kind: 'feedback', rating, words: tidy(given.words, MOST.feedback), language: given.language === 'ar' ? 'ar' : 'en', link, after };
      write(note);
      return note;
    },

    /** Ask for a meeting. */
    meeting(given: Record<string, unknown>, link: string): Request {
      const start = base(given, link);
      const contact = tidy(given.contact, MOST.contact);
      if (!normalContact(contact)) throw new RequestError('A meeting needs an email address or a phone number that works, for the invitation or the call: ask for one.');
      const words = tidy(given.reason, MOST.words);
      if (words.length < 10) throw new RequestError('It has to say what the meeting is about, in a sentence or two.');
      if (!isZone(given.timezone)) throw new RequestError('The time zone has to be a name such as Europe/Berlin or America/New_York: ask which city they are in and use its zone.');
      const zone = given.timezone;
      const wanted = Array.isArray(given.times) ? given.times.slice(0, MOST_TIMES) : [];
      const now = Date.now();
      const times: string[] = [];
      for (const local of wanted) {
        const at = instantOf(local, zone);
        if (!at) throw new RequestError(`${JSON.stringify(local)} is not a time. Write each as YYYY-MM-DDTHH:mm, on their own clock.`);
        if (at.getTime() < now + SOONEST_HOURS * 3_600_000) throw new RequestError(`${clockIn(zone, at)} is too soon or already past: a meeting is asked for at least ${SOONEST_HOURS} hours ahead. Ask for another time.`);
        if (at.getTime() > now + FURTHEST_DAYS * 86_400_000) throw new RequestError(`${clockIn(zone, at)} is more than ${FURTHEST_DAYS} days away. Ask for a nearer time.`);
        if (!times.includes(at.toISOString())) times.push(at.toISOString());
      }
      if (times.length === 0) throw new RequestError(`At least one time that suits them is needed, and up to ${MOST_TIMES}: ask when.`);
      const where = standing(contact);
      if (where === 'has-meeting') throw new RequestError('This person already has a meeting request waiting for an answer, or a meeting still ahead, so another cannot be asked for now. Say so kindly. They can still leave a message instead.');
      const request: Request = { ...start, kind: 'meeting', contact, words, times: times.sort(), zone };
      if (where !== 'blocked') {
        write(request);
        const key = contactKey(contact);
        if (key) asked.set(key, request.id);
      }
      return request;
    },
  };
}
