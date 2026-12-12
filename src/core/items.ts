/**
 * The things the assistant keeps track of. This file is shared by the
 * browser and the server, so it must stay free of anything specific to
 * either.
 */

export type Kind = 'medication' | 'task' | 'reminder';
export type Repeat = 'daily' | 'weekly';
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const KINDS: Kind[] = ['medication', 'task', 'reminder'];

/** Where a change came from: a card on screen, the assistant itself, or Telegram. */
export type Origin = 'screen' | 'assistant' | 'telegram';

export interface Item {
  id: string;
  kind: Kind;
  text: string;
  /** "HH:MM", 24-hour. Medications repeat daily at this time. */
  time?: string;
  /** The day (YYYY-MM-DD) a task or reminder is for. Without one it belongs to today, whenever today is. */
  date?: string;
  /**
   * Tasks and reminders: comes back every day, or every week on `weekday`.
   * Like a medication, ticking it off then only counts for that day.
   */
  repeat?: Repeat;
  /** For a weekly repeat: the day of the week, 0 for Sunday to 6 for Saturday. */
  weekday?: number;
  /** Tasks only: sorts to the top. */
  important?: boolean;
  /** The day (YYYY-MM-DD) it was ticked off. A medication counts as taken only on that day. */
  doneOn?: string;
  /** The day the assistant last spoke up about it, so it does so once a day. */
  announcedOn?: string;
}

/** How the assistant is being talked to: getting things done, or thinking something through together. */
export type Mode = 'assist' | 'discuss';

/** One page the assistant found on the web. */
export interface Finding {
  title: string;
  url: string;
}

export const MEMORY_KINDS = ['about', 'goal', 'project', 'commitment', 'routine', 'preference', 'person', 'journal', 'feature'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

/** One lasting thing the assistant knows about the user. */
export interface Memory {
  id: string;
  kind: MemoryKind;
  text: string;
  savedAt: string;
  updatedAt: string;
}

/** Current conditions and a week's forecast for one place. Temperatures in Celsius, wind in km/h. */
export interface Weather {
  place: string;
  now: { temperature: number; feelsLike: number; humidity: number; wind: number; sky: string; code: number };
  days: { date: string; high: number; low: number; rainChance: number; sky: string; sunrise: string; sunset: string }[];
}

/** Something on the user's calendar. */
export interface CalendarEvent {
  /** Unique per occurrence, so a weekly event has a different id each week. */
  id: string;
  title: string;
  allDay: boolean;
  /** An ISO instant, or YYYY-MM-DD for an all-day event. */
  start: string;
  /** Same form as `start`. For an all-day event it is the day after the last day. */
  end: string;
  location?: string;
}

/** One thing the user said and what the assistant answered, as kept in the transcript. */
export interface PastExchange {
  /** ISO timestamp of when the user's words arrived. */
  at: string;
  channel: 'chat' | 'telegram';
  /** True when `heard` is the transcription of a recording. */
  voice: boolean;
  heard: string;
  said: string;
  /** What the assistant did while answering: the tool and what it was given. */
  did: { tool: string; input: unknown; failed?: boolean }[];
  problem?: string;
}

/** Something looked up and saved to read into later. */
export interface Topic {
  id: string;
  title: string;
  /** Why it matters and what the search turned up, in a few sentences. */
  note: string;
  results: Finding[];
  /** ISO timestamp. */
  savedAt: string;
  /** The day the user finished with it. */
  doneOn?: string;
}

/** The saved topics as plain text, with their ids, for the language model. */
export function describeTopics(topics: Topic[]) {
  const waiting = topics.filter((topic) => !topic.doneOn);
  if (waiting.length === 0) return 'Saved to dig into later: nothing waiting.';
  const lines = waiting.map(
    (topic) => `- [${topic.id}] ${topic.title} (saved ${topic.savedAt.slice(0, 10)}, ${topic.results.length} pages): ${topic.note}`,
  );
  return `Saved to dig into later, not yet read by the user:\n${lines.join('\n')}`;
}

/**
 * What the server sends while answering, one JSON object per line: pieces of
 * the spoken reply, and news of web searches as they start and come back.
 */
export type ReplyEvent =
  | { type: 'text'; delta: string }
  | { type: 'searching' }
  | { type: 'found'; query: string; results: Finding[] };

/** Sent to the browser whenever the stored items change. */
export interface Change {
  kind: Kind;
  origin: Origin;
}

export const dayKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const clockKey = (date = new Date()) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

export const isClock = (value: unknown): value is string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export const isDone = (item: Item) => item.doneOn === dayKey();

export const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** True for an item that is tracked but not part of today: dated after today, or a weekly one on another weekday. */
export const isLater = (item: Item) =>
  item.repeat === 'weekly' ? item.weekday !== new Date().getDay() : item.date !== undefined && item.date > dayKey();

/** "every day" or "every Monday" for a repeating item, otherwise an empty string. */
export const repeatLabel = (item: Item) =>
  item.repeat === 'daily' ? 'every day' : item.repeat === 'weekly' ? `every ${WEEKDAYS[item.weekday ?? 0]}` : '';

/** Items of one kind in the order they should be dealt with. */
export function sortItems(kind: Kind, from: Item[]) {
  const list = from.filter((item) => item.kind === kind);
  if (kind === 'task') return list.sort((a, b) => Number(b.important ?? false) - Number(a.important ?? false));
  return list.sort((a, b) =>
    `${a.date ?? ''} ${a.time ?? '99'}`.localeCompare(`${b.date ?? ''} ${b.time ?? '99'}`),
  );
}

/** The items as plain text, with their ids, for the language model. */
export function describeItems(items: Item[]) {
  const section = (title: string, kind: Kind, done: string, open: string) => {
    const list = sortItems(kind, items);
    if (list.length === 0) return `${title}: none recorded.`;
    const lines = list.map(
      (item) =>
        `- [${item.id}] ${item.text}${item.repeat ? ` (repeats ${repeatLabel(item)})` : ''}${item.date ? ` on ${item.date}` : ''}${item.time ? ` at ${item.time}` : ''}${item.important ? ' (marked important)' : ''}: ${isDone(item) ? done : open}`,
    );
    return `${title}:\n${lines.join('\n')}`;
  };
  return [
    section('Daily medications', 'medication', 'taken today', 'not taken yet today'),
    section('Tasks', 'task', 'done', 'open'),
    section('Reminders', 'reminder', 'done', 'pending'),
    'For a repeating task or reminder, done and open refer to today only.',
  ].join('\n\n');
}
