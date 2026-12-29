import { isManner, strengthOf, type Manner } from '../hello/manner.ts';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { contactKey, isEmail, normalContact } from '../hello/contact.ts';
import { VISITOR_KEEP_DAYS, clockKey, dayKey, type Origin, type VisitorFeedback, type VisitorLink, type VisitorRequest, type Visitors } from '../src/core/items.ts';
import { meet } from './meet.ts';
import { store } from './store.ts';
import { waitlist } from './waitlist.ts';
import { onButton, tellOnTelegram } from './telegram.ts';
import { shownAt } from './settings.ts';

/**
 * The owner's side of the public door (hello/). The door is another
 * program, which visitors talk to; this is where what they leave arrives.
 * Each request is a file in the door's inbox. It is read here as a
 * stranger's text: checked again, cut to length, told to the owner on
 * Telegram, kept in data/visitors.json and shown on the Visitors screen.
 * It is never given to the assistant, which has no tool that reads it, so
 * nothing a visitor writes can steer it.
 *
 * In the other direction this writes the door's state.json: which links
 * open it, who may not ask for a meeting now, whether it is closed, and the
 * few lines visitors may be told about the owner.
 *
 * A meeting is only asked for at the door. Accepting one here follows it
 * up by the contact they gave: with an email address it goes on the owner's
 * Google Calendar with a Meet link and Google writes to them (meet.ts);
 * with a phone number the owner gets a reminder to call at that time, and
 * the meeting goes on the calendar as well, with a link for the owner to
 * send them.
 *
 * It also keeps track, so that the owner does not have to. A request moves
 * on by itself where the clock decides it: a meeting request nobody
 * answered lapses when none of its times is left, and one left waiting a
 * day is brought up once on Telegram. The door's counts of each day are
 * folded in here, by link and in numbers alone, and stay after the
 * requests themselves have been deleted. What visitors say of the page
 * arrives the same way a request does, without a name on it.
 */

const FILE = fileURLToPath(new URL('../data/visitors.json', import.meta.url));
const DOOR = process.env.HELLO_DATA?.replace(/\/?$/, '/') || fileURLToPath(new URL('../data/hello/', import.meta.url));
const INBOX = `${DOOR}inbox/`;
const MEETING_MS = 30 * 60_000;
const DAY_MS = 86_400_000;
/** A request still waiting after this long is brought up once, in the hours when that is welcome. */
const NUDGE_HOURS = 24;
const NUDGE_FROM = 9;
const NUDGE_UNTIL = 21;
/** How far back the tracker's numbers look, and how long a day's numbers are kept at all. */
const TALLY_DAYS = 30;
const DAYS_KEPT = 400;
const MOST_FEEDBACK = 500;

/** One day at the door, in numbers alone: by link id, and how the page was rated. */
interface DayCount {
  links: Record<string, { visits: number; requests: number }>;
  good: number;
  bad: number;
}

interface Kept {
  requests: VisitorRequest[];
  links: VisitorLink[];
  paused: boolean;
  owner: string;
  brief: string;
  /** A line of the owner's own for the door's front page, which anyone can read. Empty says nothing. */
  front: string;
  /** How the door's assistant talks to visitors, and how much of that shows, 1 to 5 (hello/manner.ts). */
  manner: Manner;
  strength: number;
  /** Contacts turned away for good: the hash that is compared, and enough of the contact to know it by. */
  blocked: { key: string; label: string; at: string }[];
  /** What visitors said of the page itself. */
  feedback: VisitorFeedback[];
  /** The door's counts, by day (YYYY-MM-DD). */
  days: Record<string, DayCount>;
}

let kept: Kept = { requests: [], links: [], paused: false, owner: '', brief: '', front: '', manner: 'classic', strength: 3, blocked: [], feedback: [], days: {} };
try {
  kept = { ...kept, ...(JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Kept>) };
} catch {
  /* Nothing has come by yet. */
}

const listeners = new Set<() => void>();

function write(path: string, value: unknown) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 1));
  renameSync(`${path}.tmp`, path);
}

/** What the door is told: no names, no contacts, and of each link only the hash of its secret. */
function tellDoor() {
  const now = Date.now();
  const blocked: { key: string; until?: string; all?: boolean }[] = kept.blocked.map(({ key }) => ({ key, all: true }));
  for (const request of kept.requests) {
    if (request.kind !== 'meeting') continue;
    const key = contactKey(request.contact);
    if (!key) continue;
    if (request.status === 'new') blocked.push({ key });
    else if (request.status === 'accepted' && request.when && Date.parse(request.when) + MEETING_MS > now) blocked.push({ key, until: new Date(Date.parse(request.when) + MEETING_MS).toISOString() });
  }
  try {
    mkdirSync(INBOX, { recursive: true });
    write(`${DOOR}state.json`, {
      paused: kept.paused,
      owner: kept.owner,
      brief: kept.brief,
      front: kept.front,
      manner: kept.manner,
      strength: kept.strength,
      links: kept.links.map((link) => ({ id: link.id, hash: createHash('sha256').update(link.secret).digest('hex') })),
      blocked,
    });
  } catch (error) {
    console.error('[visitors] could not write the door\'s state:', error instanceof Error ? error.message : error);
  }
}

/** Keep what has changed. The door is told as well, unless only the counts moved: nothing it goes by is in those. */
function save(counts = false) {
  try {
    write(FILE, kept);
  } catch (error) {
    console.error('[visitors] could not save:', error instanceof Error ? error.message : error);
  }
  if (!counts) tellDoor();
  listeners.forEach((listener) => listener());
}

const tidy = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');

/** A time on the owner's clock, short enough for a button. */
const clock = (at: string) => `${new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${shownAt(at)}`;

/** Enough of a contact to know it by, and no more. */
const masked = (contact: string) => {
  const [name, host] = contact.split('@');
  return host ? `${name.slice(0, 2)}…@${host}` : `…${contact.replace(/\D/g, '').slice(-3)}`;
};

/** One file from the door's inbox, as a request; null when it is not one. Nothing in it is taken on trust. */
function read(raw: string): VisitorRequest | null {
  let given: Record<string, unknown>;
  try {
    given = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!given || typeof given !== 'object' || typeof given.id !== 'string' || !/^[0-9a-f]{12}$/.test(given.id)) return null;
  const kind = given.kind === 'meeting' ? 'meeting' : given.kind === 'message' ? 'message' : null;
  const name = tidy(given.name, 80);
  const contact = tidy(given.contact, 200);
  const words = tidy(given.words, 700);
  if (!kind || !name || !words || !normalContact(contact)) return null;
  const request: VisitorRequest = {
    id: given.id,
    at: new Date().toISOString(),
    kind,
    name,
    contact,
    words,
    language: given.language === 'ar' ? 'ar' : 'en',
    link: kept.links.find((link) => link.id === given.link)?.label ?? 'a link since taken back',
    status: 'new',
    ...(given.form === true && { form: true }),
  };
  if (kind === 'meeting') {
    const times = (Array.isArray(given.times) ? given.times : [])
      .filter((time): time is string => typeof time === 'string' && !Number.isNaN(Date.parse(time)) && Date.parse(time) > Date.now())
      .slice(0, 3)
      .map((time) => new Date(time).toISOString());
    if (times.length === 0) return null;
    request.times = times;
    request.zone = tidy(given.zone, 64);
  }
  return request;
}

/** One file from the door's inbox, as a note of feedback; null when it is not one. */
function readFeedback(given: Record<string, unknown>): VisitorFeedback | null {
  if (typeof given.id !== 'string' || !/^[0-9a-f]{12}$/.test(given.id) || (given.rating !== 'good' && given.rating !== 'bad')) return null;
  return {
    id: given.id,
    at: new Date().toISOString(),
    rating: given.rating,
    words: tidy(given.words, 300),
    language: given.language === 'ar' ? 'ar' : 'en',
    link: kept.links.find((link) => link.id === given.link)?.label ?? 'a link since taken back',
    after: given.after === 'message' || given.after === 'meeting' || given.after === 'form' ? given.after : 'nothing',
  };
}

const dayOf = (day: string): DayCount => (kept.days[day] ??= { links: {}, good: 0, bad: 0 });

/** Take a note of feedback in. One that is here already has come again with the words they added. */
function note(feedback: VisitorFeedback) {
  const earlier = kept.feedback.find((other) => other.id === feedback.id);
  if (earlier) {
    if (earlier.words || !feedback.words) return false;
    earlier.words = feedback.words;
    tellOnTelegram(`The visitor added: "${feedback.words}"`).catch(() => {});
    return true;
  }
  kept.feedback.push(feedback);
  if (kept.feedback.length > MOST_FEEDBACK) kept.feedback.splice(0, kept.feedback.length - MOST_FEEDBACK);
  dayOf(feedback.at.slice(0, 10))[feedback.rating] += 1;
  tellOnTelegram(`A visitor found the page ${feedback.rating === 'good' ? 'easy' : 'not easy'} to use${feedback.words ? `, and wrote: "${feedback.words}"` : ''}. Came by the link "${feedback.link}".`).catch(() => {});
  return true;
}

/**
 * Fold the door's counts of the day into the days kept here. The door
 * counts by link id and starts afresh each day; what it has for a day
 * replaces what is here for that day, so reading it twice adds nothing.
 */
function fold(): boolean {
  let spend: { day?: unknown; links?: unknown };
  try {
    spend = JSON.parse(readFileSync(`${DOOR}spend.json`, 'utf8')) as { day?: unknown; links?: unknown };
  } catch {
    return false;
  }
  if (typeof spend.day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(spend.day) || !spend.links || typeof spend.links !== 'object') return false;
  const links: DayCount['links'] = {};
  for (const [id, count] of Object.entries(spend.links as Record<string, { visits?: unknown; requests?: unknown }>).slice(0, 100)) {
    if (/^[0-9a-f]{8}$/.test(id)) links[id] = { visits: Math.max(0, Math.round(Number(count?.visits) || 0)), requests: Math.max(0, Math.round(Number(count?.requests) || 0)) };
  }
  const day = dayOf(spend.day);
  if (JSON.stringify(day.links) === JSON.stringify(links)) return false;
  day.links = links;
  return true;
}

/** What the clock decides: a meeting request left unanswered lapses with its last time, and a request left waiting is brought up once. */
function track() {
  const now = Date.now();
  const hour = new Date().getHours();
  let moved = false;
  for (const request of kept.requests) {
    if (request.status !== 'new') continue;
    if (request.kind === 'meeting' && (request.times ?? []).every((time) => Date.parse(time) <= now)) {
      request.status = 'lapsed';
      request.decidedAt = new Date().toISOString();
      moved = true;
      tellOnTelegram(`A meeting request has lapsed: it was not answered, and none of the times ${request.name} asked for is left. Nothing was sent to them, and they may ask again.`).catch(() => {});
    } else if (!request.nudged && now - Date.parse(request.at) > NUDGE_HOURS * 3_600_000 && hour >= NUDGE_FROM && hour < NUDGE_UNTIL) {
      request.nudged = true;
      moved = true;
      tellOnTelegram(`Still waiting for you: ${request.kind === 'meeting' ? 'a meeting request' : 'a message'} from ${request.name}, left ${clock(request.at)}. It is on the Visitors screen.`).catch(() => {});
    }
  }
  if (moved) save();
}

function announce(request: VisitorRequest) {
  const lines = [
    request.kind === 'meeting' ? 'A visitor asks for a 30-minute meeting.' : `A visitor left a message${request.form ? ' on the form' : ''}.`,
    `From: ${request.name}`,
    `Contact: ${request.contact}`,
    `About: ${request.words}`,
  ];
  if (request.kind === 'meeting') lines.push('Times, on your clock:', ...(request.times ?? []).map((time, index) => `${index + 1}. ${clock(time)}`), `Their zone: ${request.zone || 'not given'}`);
  lines.push(`Came by the link "${request.link}".`);
  const buttons = request.kind === 'meeting' ? [...(request.times ?? []).map((time, index) => [{ text: `Accept ${clock(time)}`, data: `visit:${request.id}:a${index}` }]), [{ text: 'Decline', data: `visit:${request.id}:d` }]] : undefined;
  tellOnTelegram(lines.join('\n'), buttons && { buttons }).catch((error) => console.error('[visitors] could not tell on Telegram:', error instanceof Error ? error.message : error));
}

/** Take in whatever the door has left. */
function collect() {
  let names: string[] = [];
  try {
    names = readdirSync(INBOX).filter((name) => /^[0-9a-f]{12}\.json$/.test(name));
  } catch {
    /* No inbox yet: the counts are still read. */
  }
  const counted = fold();
  let took = false;
  for (const name of names.slice(0, 50)) {
    let request: VisitorRequest | null = null;
    try {
      const raw = readFileSync(`${INBOX}${name}`, 'utf8').slice(0, 8000);
      unlinkSync(`${INBOX}${name}`);
      /* A word about the page, and not a request: nothing in it is taken on trust either. */
      if (/"kind"\s*:\s*"feedback"/.test(raw)) {
        let given: unknown = null;
        try {
          given = JSON.parse(raw);
        } catch {
          /* Not one. */
        }
        const feedback = given && typeof given === 'object' ? readFeedback(given as Record<string, unknown>) : null;
        if (feedback && note(feedback)) took = true;
        continue;
      }
      request = read(raw);
    } catch (error) {
      console.error('[visitors] could not take a request in:', error instanceof Error ? error.message : error);
      continue;
    }
    if (!request || kept.requests.some((other) => other.id === request.id)) continue;
    const key = contactKey(request.contact);
    if (key && kept.blocked.some((entry) => entry.key === key)) continue;
    /* One meeting request at a time from one contact, whatever name it comes under. */
    if (request.kind === 'meeting' && kept.requests.some((other) => other.kind === 'meeting' && contactKey(other.contact) === key && (other.status === 'new' || (other.status === 'accepted' && other.when !== undefined && Date.parse(other.when) + MEETING_MS > Date.now())))) continue;
    kept.requests.push(request);
    took = true;
    announce(request);
  }
  if (took) save();
  else if (counted) save(true);
}

/** Requests are deleted this long after they were dealt with, or after the meeting. */
function forget() {
  const before = Date.now() - VISITOR_KEEP_DAYS * DAY_MS;
  const staying = kept.requests.filter((request) => Math.max(Date.parse(request.at), Date.parse(request.decidedAt ?? request.at), Date.parse(request.when ?? request.at)) > before);
  const words = kept.feedback.filter((feedback) => Date.parse(feedback.at) > before);
  const oldest = new Date(Date.now() - DAYS_KEPT * DAY_MS).toISOString().slice(0, 10);
  const stale = Object.keys(kept.days).filter((day) => day < oldest);
  for (const day of stale) delete kept.days[day];
  const lapsed = staying.length !== kept.requests.length || words.length !== kept.feedback.length || stale.length > 0;
  kept.requests = staying;
  kept.feedback = words;
  if (lapsed) save();
  /* A meeting that has passed frees its contact to ask again. */
  else tellDoor();
}

const find = (id: string) => kept.requests.find((request) => request.id === id);
/** Why a request can no longer be answered. */
const answered = (request: VisitorRequest) => (request.status === 'accepted' ? 'Already accepted.' : request.status === 'lapsed' ? 'It has lapsed: none of its times is left.' : 'Already declined.');

/**
 * What accepting a meeting sets going, in a sentence for the owner. With an
 * email address the meeting goes on the owner's calendar with the visitor
 * as its guest, and Google sends the invitation. With a phone number the
 * owner gets a reminder to call, and the meeting goes on the calendar
 * without a guest: nobody can be written to, so its Meet link is given to
 * the owner to pass on. The assistant reads reminders and the titles of
 * calendar events, so neither carries a word the visitor wrote: the
 * reminder has the number alone, and the event's title is the owner's own
 * name, or says only that it is a visitor.
 */
async function followUp(request: VisitorRequest, origin: Origin): Promise<string> {
  const when = request.when as string;
  const state = meet.state();
  if (!isEmail(request.contact)) {
    /* Set once, however often the calendar is tried again. */
    if (request.follow !== 'reminder') {
      const at = new Date(when);
      store.add({ kind: 'reminder', text: `Call the visitor who asked for a meeting: ${request.contact.replace(/[^+\d\s().-]/g, '').trim()}`, date: dayKey(at), time: clockKey(at) }, origin);
      request.follow = 'reminder';
      save();
    }
    const reminder = `A reminder to call ${request.name} on ${request.contact} is set for then`;
    /* A calendar that was never connected is not missed; one that has lapsed is worth a word. */
    if (state === 'lapsed') return `${reminder}. It is not on your calendar: Google Calendar has to be connected again, on the Visitors screen.`;
    if (state !== 'connected') return `${reminder}.`;
    const made = await meet.invite({
      id: request.id,
      when,
      minutes: MEETING_MS / 60_000,
      title: 'Meeting with a visitor',
      about: `Asked for by ${request.name} (${request.contact}):\n\n${request.words}`,
    });
    if (!made.ok) return `${reminder}. It could not be put on your calendar (${made.problem}); that can be tried again from the Visitors screen.`;
    request.booked = true;
    if (made.link) request.meet = made.link;
    save();
    if (!made.link) return `${reminder}, and the meeting is on your calendar.`;
    /* The address ends the sentence, with no full stop to be taken for part of it. */
    return `${reminder}, and the meeting is on your calendar${/^https:\/\/meet\.google\.com\//.test(made.link) ? ', with a Google Meet link you can send them' : ''}: ${made.link}`;
  }
  if (state !== 'connected') {
    return state === 'lapsed'
      ? `No invitation was sent: Google Calendar has to be connected again, on the Visitors screen. Until then, write to ${request.contact} yourself.`
      : `No invitation was sent, since Google Calendar is not connected (Visitors screen). Write to ${request.contact} yourself.`;
  }
  const made = await meet.invite({
    id: request.id,
    when,
    minutes: MEETING_MS / 60_000,
    title: `Meeting with ${kept.owner || 'me'}`,
    about: `Asked for by ${request.name} (${request.contact}):\n\n${request.words}`,
    guest: request.contact,
  });
  if (!made.ok) return `The invitation could not be sent (${made.problem}). Write to ${request.contact} yourself, or send it again from the Visitors screen.`;
  request.follow = 'invited';
  if (made.link) request.meet = made.link;
  save();
  return `An invitation with a Google Meet link went to ${request.contact}, and the meeting is on your calendar.`;
}

export const visitors = {
  onChange(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },

  /** Everything the Visitors screen shows. */
  async view(): Promise<Visitors> {
    let today = { spent: 0, visits: 0, requests: 0 };
    try {
      const spend = JSON.parse(readFileSync(`${DOOR}spend.json`, 'utf8')) as { day?: string; spent?: number; visits?: number; requests?: number };
      if (spend.day === new Date().toISOString().slice(0, 10)) today = { spent: Number(spend.spent) || 0, visits: Number(spend.visits) || 0, requests: Number(spend.requests) || 0 };
    } catch {
      /* Nobody has come by today. */
    }
    const running = await fetch(`http://127.0.0.1:${Number(process.env.HELLO_PORT ?? 5181)}/healthz`, { signal: AbortSignal.timeout(1500) }).then(
      (answer) => answer.ok,
      () => false,
    );
    /* The last so many days at the door, by the label of each link; a link since taken back keeps its numbers under one heading. */
    const since = new Date(Date.now() - (TALLY_DAYS - 1) * DAY_MS).toISOString().slice(0, 10);
    const byLabel = new Map<string, { label: string; visits: number; requests: number; accepted: number }>();
    const row = (label: string) => byLabel.get(label) ?? byLabel.set(label, { label, visits: 0, requests: 0, accepted: 0 }).get(label)!;
    for (const link of kept.links) row(link.label);
    let good = 0;
    let bad = 0;
    for (const [day, count] of Object.entries(kept.days)) {
      if (day < since) continue;
      good += count.good;
      bad += count.bad;
      for (const [id, numbers] of Object.entries(count.links)) {
        const entry = row(kept.links.find((link) => link.id === id)?.label ?? 'Links since taken back');
        entry.visits += numbers.visits;
        entry.requests += numbers.requests;
      }
    }
    for (const request of kept.requests) if (request.status === 'accepted' && Date.parse(request.decidedAt ?? request.at) >= Date.parse(since)) row(kept.links.some((link) => link.label === request.link) ? request.link : 'Links since taken back').accepted += 1;
    return {
      requests: [...kept.requests].sort((a, b) => b.at.localeCompare(a.at)),
      links: kept.links,
      paused: kept.paused,
      owner: kept.owner,
      brief: kept.brief,
      front: kept.front,
      manner: isManner(kept.manner) ? kept.manner : 'classic',
      strength: strengthOf(kept.strength),
      blocked: kept.blocked.map(({ key, label, at }) => ({ key, label, at })),
      today,
      cap: Number(process.env.HELLO_DAILY_DOLLARS ?? 3) || 3,
      running,
      address: (process.env.HELLO_URL ?? '').trim().replace(/\/+$/, ''),
      calendar: meet.state(),
      calendarAccount: meet.account(),
      feedback: [...kept.feedback].sort((a, b) => b.at.localeCompare(a.at)),
      waitlist: waitlist.view(),
      tally: { days: TALLY_DAYS, links: [...byLabel.values()].filter((entry) => kept.links.some((link) => link.label === entry.label) || entry.visits + entry.requests + entry.accepted > 0), good, bad },
    };
  },

  /** Look at the clock now, and move on whatever it has decided. Done every minute by itself. */
  track,

  /** Something the screen shows has changed outside the requests, such as the calendar's connection. */
  changed: () => listeners.forEach((listener) => listener()),

  /** How many requests wait for an answer or a look. */
  waiting: () => kept.requests.filter((request) => request.status === 'new').length,

  set(change: { paused?: unknown; owner?: unknown; brief?: unknown; front?: unknown; manner?: unknown; strength?: unknown }) {
    if (isManner(change.manner)) kept.manner = change.manner;
    if (change.strength !== undefined && strengthOf(change.strength) === change.strength) kept.strength = change.strength;
    if (typeof change.paused === 'boolean') kept.paused = change.paused;
    if (typeof change.owner === 'string') kept.owner = tidy(change.owner, 60);
    if (typeof change.brief === 'string') kept.brief = tidy(change.brief, 600);
    if (typeof change.front === 'string') kept.front = tidy(change.front, 200);
    save();
  },

  /** A new link to hand out, known by a label only the owner sees. */
  link(label: string): VisitorLink | null {
    const name = tidy(label, 60);
    if (!name || kept.links.length >= 50) return null;
    const link: VisitorLink = { id: randomBytes(4).toString('hex'), label: name, secret: randomBytes(18).toString('base64url'), madeAt: new Date().toISOString() };
    kept.links.push(link);
    save();
    return link;
  },

  /** Take a link back: it opens nothing from now on. */
  unlink(id: string): boolean {
    const before = kept.links.length;
    kept.links = kept.links.filter((link) => link.id !== id);
    if (kept.links.length === before) return false;
    save();
    return true;
  },

  /** Accept a meeting at one of the times asked for, and follow it up. Answers with a sentence for the owner. */
  async accept(id: string, index: number, origin: Origin = 'screen'): Promise<{ ok: boolean; note: string }> {
    const request = find(id);
    if (!request || request.kind !== 'meeting') return { ok: false, note: 'That request is no longer there.' };
    if (request.status !== 'new') return { ok: false, note: answered(request) };
    const when = request.times?.[index];
    if (!when) return { ok: false, note: 'That time is not one they asked for.' };
    if (Date.parse(when) < Date.now()) return { ok: false, note: 'That time has already passed.' };
    request.status = 'accepted';
    request.when = when;
    request.decidedAt = new Date().toISOString();
    save();
    return { ok: true, note: `Accepted for ${clock(when)}. ${await followUp(request, origin)}` };
  },

  /**
   * For a meeting already accepted: send the invitation that did not go out
   * then, or, where they gave a phone number, put it on the calendar now.
   */
  async invite(id: string): Promise<{ ok: boolean; note: string }> {
    const request = find(id);
    if (!request || request.kind !== 'meeting' || request.status !== 'accepted' || !request.when) return { ok: false, note: 'That meeting is no longer there.' };
    const byPhone = !isEmail(request.contact);
    if (request.follow === 'invited') return { ok: false, note: 'The invitation has already gone out.' };
    if (byPhone && request.booked) return { ok: false, note: 'It is already on your calendar.' };
    if (Date.parse(request.when) < Date.now()) return { ok: false, note: 'That time has already passed.' };
    const note = await followUp(request, 'screen');
    return { ok: byPhone ? find(id)?.booked === true : find(id)?.follow === 'invited', note };
  },

  decline(id: string): { ok: boolean; note: string } {
    const request = find(id);
    if (!request || request.kind !== 'meeting') return { ok: false, note: 'That request is no longer there.' };
    if (request.status !== 'new') return { ok: false, note: answered(request) };
    request.status = 'declined';
    request.decidedAt = new Date().toISOString();
    save();
    return { ok: true, note: 'Declined. Nothing was sent to them, and they may ask again.' };
  },

  /** A message has been read. */
  seen(id: string): boolean {
    const request = find(id);
    if (!request || request.status !== 'new' || request.kind !== 'message') return false;
    request.status = 'seen';
    request.decidedAt = new Date().toISOString();
    save();
    return true;
  },

  /** Delete one request now. */
  remove(id: string): boolean {
    const before = kept.requests.length;
    kept.requests = kept.requests.filter((request) => request.id !== id);
    if (kept.requests.length === before) return false;
    save();
    return true;
  },

  /** Turn this request's sender away for good, and drop what they have waiting. */
  block(id: string): boolean {
    const request = find(id);
    const key = request && contactKey(request.contact);
    if (!request || !key) return false;
    if (!kept.blocked.some((entry) => entry.key === key)) kept.blocked.push({ key, label: masked(request.contact), at: new Date().toISOString() });
    for (const other of kept.requests) {
      if (contactKey(other.contact) !== key || other.status !== 'new') continue;
      other.status = other.kind === 'meeting' ? 'declined' : 'seen';
      other.decidedAt = new Date().toISOString();
    }
    save();
    return true;
  },

  unblock(key: string): boolean {
    const before = kept.blocked.length;
    kept.blocked = kept.blocked.filter((entry) => entry.key !== key);
    if (kept.blocked.length === before) return false;
    save();
    return true;
  },
};

/* The buttons under a meeting request on Telegram. */
onButton('visit', async (rest) => {
  const [, id, what, index] = /^([0-9a-f]{12}):(a|d)(\d)?$/.exec(rest) ?? [];
  if (!id) return 'That button is no longer good.';
  return (what === 'a' ? await visitors.accept(id, Number(index), 'telegram') : visitors.decline(id)).note;
});

/** Start taking requests in from the door. Returns what stops it. */
export function startVisitors(): () => void {
  tellDoor();
  collect();
  forget();
  track();
  const collecting = setInterval(collect, 5000);
  const forgetting = setInterval(forget, 3_600_000);
  const tracking = setInterval(track, 60_000);
  collecting.unref();
  forgetting.unref();
  tracking.unref();
  return () => {
    clearInterval(collecting);
    clearInterval(forgetting);
    clearInterval(tracking);
  };
}
