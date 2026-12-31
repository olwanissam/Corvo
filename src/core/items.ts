import type { Personality } from './settings';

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

/**
 * When something stops by itself: after a last day, after it has been done
 * a number of times, or whichever of the two comes first. A course of
 * tablets is the plain case: twenty of them, three a day.
 */
export interface Ending {
  /** The last day (YYYY-MM-DD) it is for. */
  on?: string;
  /** How many times it is to be done in all. Each dose of a medication taken several times a day is one. */
  after?: number;
  /** How many of those times have been done so far. */
  done?: number;
}
/** The most times an ending can count to. */
export const MOST_TIMES = 999;

/** One dose of a medication that is taken more than once a day. */
export interface Dose {
  /** "HH:MM", 24-hour. */
  time: string;
  /** The day (YYYY-MM-DD) this dose was ticked off. */
  doneOn?: string;
  /** The day the assistant last spoke up about this dose. */
  announcedOn?: string;
}

export interface Item {
  id: string;
  kind: Kind;
  text: string;
  /** "HH:MM", 24-hour. Medications repeat daily at this time. With `doses`, the time of the first. */
  time?: string;
  /**
   * A medication taken more than once a day: its doses, two or more, in the
   * order of the clock, each ticked off by itself. The item's own `doneOn`
   * then follows from them: it is done on a day once every dose is. See
   * `settled`.
   */
  doses?: Dose[];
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
  /** When it stops by itself, if it does. Once that has come it is taken off the list (see `hasEnded`). */
  ends?: Ending;
}

/** Something written out in full and kept: a letter, a statement, a plan. See server/documents.ts. */
export interface Paper {
  id: string;
  title: string;
  text: string;
  savedAt: string;
  updatedAt: string;
  /** The résumé on file, which the job hunt looks after: read here, replaced there. */
  kept?: 'resume';
  /** The file the résumé came from. */
  from?: string;
}

/** A photo in the gallery, with what the user wrote about it. The picture itself is at /api/photos/<id>/image, its thumbnail at .../thumb. See server/photos.ts. */
export interface Photo {
  id: string;
  /** A caption, or a few lines of journal. May be empty. */
  caption: string;
  /** ISO timestamp of the moment it was posted, which is its date in the gallery. */
  postedAt: string;
  /** When what is written about it was last changed. */
  editedAt: string;
  /** The size of the kept copy in pixels, so the page can leave it the right room before it loads. */
  width: number;
  height: number;
}

/** Who made a change: the assistant answering on the screen or on Telegram, the user on the screen, the morning job search, or the nightly review. */
export type Actor = 'assistant' | 'telegram' | 'screen' | 'search' | 'review';
export type ActivityArea = 'item' | 'memory' | 'money' | 'statement' | 'topic' | 'job' | 'setting' | 'health' | 'habit' | 'guitar' | 'language' | 'thought' | 'document' | 'photo';

/** A place on the page: one of its screens, and one thing on that screen. */
export interface Where {
  screen: Screen;
  id?: string;
}

/** How many days a removed thing lies in the recycle bin, where it can be put back. After that it is gone for good. */
export const BIN_DAYS = 7;

/** One removed thing in the recycle bin. */
export interface Binned {
  /** The id of the removal in the activity log: what is undone to put the thing back. */
  id: string;
  /** When it was removed, and by whom. */
  at: string;
  by: Actor;
  /** What it is, in a word or two: task, reminder, memory, idea. */
  kind: string;
  text: string;
  /** When it is cleared from the bin for good. */
  until: string;
}

/** One change to what the assistant keeps, as recorded in the activity log. */
export interface Activity {
  id: string;
  /** ISO timestamp. */
  at: string;
  by: Actor;
  area: ActivityArea;
  /** What happened, as a sentence without its subject: "Added the task …". */
  text: string;
  /** Changes made while answering one message, or by one search or review, share this. */
  batch?: string;
  /** Where on the page the thing changed is: the screen, and the thing on it when it is still there. */
  where?: Where;
  /** It can still be taken back. */
  undoable?: boolean;
  /** When it was taken back. */
  undoneAt?: string;
}

/**
 * Whether a change made while no page was open to show it counts as news
 * for the next one that opens: anything that arrived through Telegram or
 * from work done in the background, and what the assistant did to things
 * that have no card. With a page open, `activity.ts` there decides change by
 * change: one in sight is lit where it stands, and the rest get a notice.
 */
export const worthToast = (entry: Activity) =>
  entry.by === 'telegram' ||
  entry.by === 'search' ||
  entry.by === 'review' ||
  (entry.by === 'assistant' && (entry.area === 'memory' || entry.area === 'money' || entry.area === 'statement' || entry.area === 'health' || entry.area === 'habit'));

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

/** The muscle groups a workout can be said to have trained, as the body map on the Health screen draws them. */
export const MUSCLES = ['chest', 'shoulders', 'biceps', 'triceps', 'forearms', 'abs', 'obliques', 'traps', 'lats', 'lower back', 'glutes', 'quads', 'hamstrings', 'calves'] as const;
export type Muscle = (typeof MUSCLES)[number];

/** One thing logged about the user's body: a session of training, some cardio, or a weight. `day` is YYYY-MM-DD. */
export type HealthEntry =
  | { id: string; day: string; kind: 'workout'; muscles: Muscle[]; note?: string }
  /** `speed` in km/h, when it was said. */
  | { id: string; day: string; kind: 'cardio'; minutes: number; speed?: number; note?: string }
  | { id: string; day: string; kind: 'weight'; kg: number };

/** What the user has said about themselves and what they are aiming for. */
export interface HealthProfile {
  heightCm?: number;
  goalKg?: number;
  conditions: string[];
  /** Days of training a week to aim for. */
  gymTarget: number;
  /** Days with cardio a week to aim for. */
  cardioTarget: number;
}

/** Everything behind the Health screen. The medications themselves are items on the board; this keeps which were taken on which day. */
export interface Health {
  profile: HealthProfile;
  entries: HealthEntry[];
  /** For each day, the ids of the medications taken on it. */
  taken: Record<string, string[]>;
  /** For each medication, the first day it was kept track of. */
  since: Record<string, string>;
}

/** The pictures a habit can wear inside its ring. */
export const HABIT_ICONS = ['dumbbell', 'pulse', 'guitar', 'music', 'globe', 'book', 'drop', 'moon', 'leaf', 'pen', 'code', 'sun', 'star'] as const;
export type HabitIcon = (typeof HABIT_ICONS)[number];
/** Where a habit's days come from: days of its own, or the workouts or the cardio in the health log. */
export const HABIT_SOURCES = ['own', 'workouts', 'cardio'] as const;
export type HabitSource = (typeof HABIT_SOURCES)[number];
/** The most habits kept track of at once. */
export const MOST_HABITS = 12;

/** Something the user means to do regularly. */
export interface Habit {
  id: string;
  name: string;
  icon: HabitIcon;
  source: HabitSource;
  /** Days a week to aim for, 1 to 7. A habit read from the health log aims for the target on the Health screen instead. */
  target: number;
  /** A reminder or task whose tick counts as a day done. Only for a habit with days of its own. */
  item?: string;
  /** Practice on the Guitar screen counts as a day done. Only for a habit with days of its own. */
  practice?: 'guitar';
  /** The day (YYYY-MM-DD) it was first kept track of. */
  since: string;
  /** When it stops by itself, if it does: after a last day, or after it has been done on a number of days counted from `from`. */
  ends?: Ending & { from?: string };
}

/** Everything behind the habit rings and the Habits screen. */
export interface Habits {
  habits: Habit[];
  /** For each habit with days of its own, the days it was done on, in order. */
  done: Record<string, string[]>;
}

/** What a stretch of guitar practice was: a minute of changes between two chords, playing along with the click, a chord checked string by string, or playing freely. */
export const GUITAR_KINDS = ['changes', 'play', 'check', 'freestyle'] as const;
export type GuitarKind = (typeof GUITAR_KINDS)[number];

/** One stretch of practice on the Guitar screen, with what was measured in it. */
export interface GuitarSession {
  id: string;
  /** ISO timestamp of when it ended. */
  at: string;
  day: string;
  kind: GuitarKind;
  /** How long was played. */
  seconds: number;
  /** The ids of the chords practised. */
  chords: string[];
  /** changes: how many changes were made in the minute. */
  changes?: number;
  /** play: the tempo of the click. */
  bpm?: number;
  /** play: how many of the chords called were the chord heard. */
  bars?: { clean: number; of: number };
  /**
   * play: the strums against the click, in milliseconds. `mean` is negative
   * when they came early; `spread` is how far from the click they were on
   * average; `on` of `of` were on the beat. `measured` says the delay of the
   * sound was measured from the click itself, not estimated.
   */
  timing?: { mean: number; spread: number; on: number; of: number; measured: boolean };
  /** check: how many of the chord's strings rang clearly. */
  strings?: { ring: number; of: number };
  /** What the coach remarked on while it was played and when it ended, in its own words. */
  notes?: string[];
}

/** Everything behind the Guitar screen's progress. */
export interface Guitar {
  /** Minutes of practice a day to aim for. */
  aim: number;
  /** Oldest first. */
  sessions: GuitarSession[];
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

/** How many days a saved topic stays listed after it is marked as read. Then it clears itself, into the recycle bin. */
export const READ_TOPIC_DAYS = 7;

/** The saved topics as plain text, with their ids, for the language model. */
export function describeTopics(topics: Topic[]) {
  const waiting = topics.filter((topic) => !topic.doneOn);
  if (waiting.length === 0) return 'Saved to dig into later: nothing waiting.';
  const lines = waiting.map(
    (topic) => `- [${topic.id}] ${topic.title} (saved ${topic.savedAt.slice(0, 10)}, ${topic.results.length} pages): ${topic.note}`,
  );
  return `Saved to dig into later, not yet read by the user:\n${lines.join('\n')}`;
}

export const APPLICATION_STATUSES = ['found', 'drafted', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** A job the user is applying for, with what was prepared for it. */
export interface Application {
  id: string;
  company: string;
  role: string;
  /** Where the posting is, when known. */
  url?: string;
  /** The posting's own words, kept because postings get taken down. */
  posting: string;
  /** The résumé as tailored for this job, in the plain-text form described in server/docx.ts. Empty when none was written. */
  resume: string;
  /** The short note to send with it. */
  note: string;
  status: ApplicationStatus;
  /** ISO timestamps. */
  savedAt: string;
  updatedAt: string;
  /** The day (YYYY-MM-DD) it was sent. */
  appliedOn?: string;
  /** The day to chase it up. */
  followUpOn?: string;
  /** The reminder on the board that stands for that follow-up. */
  reminderId?: string;
}

/** The morning job search: its settings and how the last run went. */
export interface JobSearch {
  on: boolean;
  /** What to look for, in the user's words. Empty until it is set up. */
  brief: string;
  /** The hour of the day (0 to 23) it runs at. */
  hour: number;
  /** It skips Saturday and Sunday. */
  weekdays: boolean;
  last?: { at: string; found: number; problem?: string };
  /** A search is under way. */
  running: boolean;
  /** How many found jobs have not been acted on. */
  waiting: number;
}

/** The résumé the user keeps on file, which each application's version starts from. */
export interface Resume {
  /** The file it came from, when it came from one. */
  name?: string;
  text: string;
  updatedAt: string;
}

/** An application that still needs something from the user. */
export const isOpen = (application: Application) => application.status !== 'rejected' && application.status !== 'withdrawn';

/** A job the morning search turned up that the user has not acted on: nothing has been written for it yet. */
export const isFind = (application: Application) => application.status === 'found';

/** A posting older than this many days is not worth preparing for: by then most have closed. */
export const FRESH_DAYS = 7;

/**
 * The day a found job's posting was published, when the search could tell.
 * It is kept as a line of the posting's text ("Posted: 2026-12-11"), where
 * the user reads it and the résumé writer sees it too.
 */
export function postedOn(application: Pick<Application, 'posting'>): string | null {
  const day = /^Posted: (\d{4}-\d{2}-\d{2})\b/m.exec(application.posting)?.[1];
  return day && isDay(day) ? day : null;
}

/** How many days ago a day was. */
export const daysSince = (day: string, today = dayKey()) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000);

/** "posted 3 days ago", or that the posting did not say. */
export function postedWords(day: string | null, today = dayKey()): string {
  if (!day) return 'posting date not given';
  const days = daysSince(day, today);
  return days <= 0 ? 'posted today' : days === 1 ? 'posted yesterday' : `posted ${days} days ago`;
}

/** Whether an application at this stage has gone to the employer. */
export const wasSent = (status: ApplicationStatus) => status !== 'found' && status !== 'drafted';

/** The applications as plain text, with their ids, for the language model. */
export function describeApplications(applications: Application[], resume: Resume | null) {
  const onFile = resume
    ? `The user's résumé is on file (${resume.text.split(/\s+/).length} words, last changed ${resume.updatedAt.slice(0, 10)}).`
    : "The user's résumé is not on file yet.";
  const finds = applications.filter(isFind);
  const open = applications.filter((application) => isOpen(application) && !isFind(application));
  const closed = applications.length - open.length - finds.length;
  const today = dayKey();
  const lines = open.map((application) => {
    const stage =
      application.status === 'drafted'
        ? `prepared ${application.savedAt.slice(0, 10)}, not sent yet`
        : `${application.status}${application.appliedOn ? `, sent ${application.appliedOn}` : ''}`;
    const chase = !application.followUpOn
      ? ''
      : application.followUpOn < today
        ? `, follow-up was due ${application.followUpOn}`
        : application.followUpOn === today
          ? ', follow-up is due today'
          : `, follow up on ${application.followUpOn}`;
    return `- [${application.id}] ${application.role} at ${application.company}: ${stage}${chase}`;
  });
  const logged =
    open.length + closed === 0
      ? 'Job applications: none logged.'
      : `Job applications still open:\n${lines.join('\n') || '- none'}${closed ? `\n(${closed} more closed: rejected or withdrawn.)` : ''}`;
  return [logged, describeFinds(finds), onFile].filter(Boolean).join('\n');
}

/** The jobs the search found, the latest batch numbered in the order it was sent to the user. */
function describeFinds(finds: Application[]) {
  if (finds.length === 0) return '';
  const day = (application: Application) => dayKey(new Date(application.savedAt));
  const latest = finds.map(day).sort().at(-1)!;
  const batch = finds.filter((application) => day(application) === latest);
  const older = finds.length - batch.length;
  return [
    `Jobs the search found on ${latest}, in the order they were sent to the user, none acted on yet:`,
    ...batch.map((application, index) => `${index + 1}. [${application.id}] ${application.role} at ${application.company} (${postedWords(postedOn(application))})`),
    ...(older ? [`(${older} older finds are still waiting; get_applications lists them.)`] : []),
  ].join('\n');
}

/**
 * What the server sends while answering, one JSON object per line: pieces of
 * the spoken reply, news of web searches as they start and come back, and
 * word of a résumé or note written for a job application.
 */
export type ReplyEvent =
  | { type: 'text'; delta: string }
  | { type: 'searching' }
  /** Something that takes more than a moment has started; `what` is a line to show meanwhile. */
  | { type: 'working'; what: string }
  | { type: 'found'; query: string; results: Finding[] }
  | { type: 'application'; id: string; company: string; role: string; resume: boolean; note: boolean }
  /** A document was written or rewritten, for a channel with no screen to hand over. */
  | { type: 'document'; id: string }
  /** Photos from the gallery are to be sent, by a channel with no screen to open them on. */
  | { type: 'photos'; ids: string[] }
  /** The assistant changes what is on the screen, or its own sound: see `ScreenControl`. */
  | ({ type: 'control' } & ScreenControl);

/**
 * The places on the page the assistant can take the user to. `home` is the
 * character with nothing in front of it, `today` the day's cards, `discuss`
 * discussion mode with its saved topics, and the rest the screens in the Menu.
 * `consider` is the board of the user's own ideas; `ideas` the abilities the
 * assistant would like built for it; `documents` what it has written for the
 * user to read and send; `gallery` the user's photos and what they wrote
 * about each.
 */
export const SCREENS = ['home', 'today', 'discuss', 'history', 'activity', 'bin', 'visitors', 'memory', 'jobs', 'documents', 'consider', 'ideas', 'health', 'habits', 'guitar', 'language', 'gallery', 'balances', 'usage', 'settings', 'voice', 'news'] as const;
export type Screen = (typeof SCREENS)[number];

export const TOUR_PACES = ['slow', 'normal', 'fast'] as const;
export type TourPace = (typeof TOUR_PACES)[number];
export const SCROLL_DIRECTIONS = ['up', 'down', 'top', 'bottom'] as const;
export type ScrollDirection = (typeof SCROLL_DIRECTIONS)[number];
/** The screens the assistant can take the user through one thing at a time: the rows of a list, or the named parts of a screen (see `sections.ts`). */
export const TOURED = ['consider', 'ideas', 'memory', 'jobs', 'documents', 'activity', 'discuss', 'today', 'health', 'habits', 'guitar', 'language', 'balances', 'usage', 'settings', 'news', 'history'] as const satisfies readonly Screen[];

/** One control on the screen to be worked as the user's hand would: pressed, switched, chosen from or typed into. */
export interface Press {
  id: string;
  /** on or off for a toggle, the choice for a picker, the words for a field. */
  value?: string;
  /** The user has said yes to it, for a control that removes, sends or undoes. */
  confirmed?: boolean;
}

/** What the assistant asks of the page, sent with the reply it belongs to. */
export interface ScreenControl {
  /** The screen to open. */
  open?: Screen;
  /** The one thing on that screen to bring into view and highlight. With `discuss`, an idea from the To consider board to load for the discussion. */
  id?: string;
  /** Several named parts of that screen to show together, with the rest of it put away. */
  parts?: string[];
  /** Things on that screen to be taken through one after another, in this order, as the assistant speaks of each. */
  tour?: string[];
  /** How unhurried the tour is to be; without it, the pace the user last set. */
  pace?: TourPace;
  /** Move the screen that is open by a page, or to its top or bottom. */
  scroll?: ScrollDirection;
  /** The user asked to see it in this message. Otherwise showing it is the assistant's idea, and it gives way to a user who is busy elsewhere. */
  asked?: boolean;
  /** Switch the assistant's voice on or off. */
  voice?: boolean;
  /** Start listening once the reply has been spoken, or stop listening. */
  microphone?: boolean;
  /** Switch the wake word on or off. */
  wake?: boolean;
  /** Switch the text chat on or off: the conversation as messages to be read, with the voice silent. */
  chat?: boolean;
  /** Listen for speech in this language (a tag such as es-ES) from the next thing said; null goes back to the user's own. */
  hear?: string | null;
  /** An idea from the To consider board that the talk under way has turned out to be about, in discussion mode or not: its page goes beside the character, in place of the day's cards. */
  discussing?: string;
  /** Work one control on the screen. */
  press?: Press;
  /** Say which controls are on the screen in front; `within` one part or row of it. */
  see?: { within?: string };
  /** The page is to say what came of `press` or `see`, to /api/control/answer under this token. */
  token?: string;
}

/** What the page says about itself with each message, so the assistant's tools can answer for what they did. */
export interface PageState {
  /** The assistant's voice is on. */
  voice: boolean;
  /** This browser can listen to speech. */
  hears: boolean;
  /** The wake word: listening, switched off, or not possible in this browser. */
  wake: 'on' | 'off' | 'none';
  /** The page is open on a phone, where the wake word is less sure of itself. */
  phone?: boolean;
  /** The idea from the To consider board whose page is beside the character, if one is: loaded for discussion, or taken up as the talk turned to it. */
  about?: string;
  /** Text chat is on: the user types and reads, and nothing is spoken. */
  chat?: boolean;
  /** The microphone is listening for this language (a tag such as es-ES) and not the user's own: a practice in it is under way. */
  hearing?: string;
  /** The parts of the screen in front that are shown by themselves, the rest of it being put away. */
  alone?: string[];
}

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

/** The doses of a medication taken more than once a day; none for anything else. */
export const dosesOf = (item: Item): Dose[] => (item.kind === 'medication' && item.doses && item.doses.length > 1 ? item.doses : []);

/** An item at one of the moments it comes due: itself, or a medication at one of its doses, with that dose's time and tick as its own. */
export interface Moment extends Item {
  /** The time of the dose this stands for, when the medication has several. */
  dose?: string;
}

/** An item as the moments it comes due at: one, or one for each dose of a medication taken several times a day. */
export function moments(item: Item): Moment[] {
  const doses = dosesOf(item);
  if (doses.length === 0) return [item];
  return doses.map((dose) => ({ ...item, doses: undefined, time: dose.time, doneOn: dose.doneOn, announcedOn: dose.announcedOn, dose: dose.time }));
}

/** Times as given, in the order of the clock, each once. */
export const clockTimes = (times: readonly unknown[]): string[] => [...new Set(times.filter(isClock))].sort();

/** "08:00", "08:00 and 22:00", "08:00, 14:00 and 22:00". */
export const timesInWords = (times: readonly string[]) => (times.length < 3 ? times.join(' and ') : `${times.slice(0, -1).join(', ')} and ${times.at(-1)}`);

/**
 * An item with its doses in order and what follows from them. Fewer than two
 * doses is no list of doses at all: the one that is left becomes the item's
 * own time and tick. With two or more, the item's time is the first dose's,
 * and it counts as done on a day only when every dose was done that day,
 * which is what the health figures and a habit tied to it go by.
 */
export function settled(item: Item): Item {
  if (item.doses === undefined) return item;
  const { doses: given, ...rest } = item;
  const byTime = new Map<string, Dose>();
  if (item.kind === 'medication') for (const dose of given) if (isClock(dose.time) && !byTime.has(dose.time)) byTime.set(dose.time, dose);
  const doses = [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time)).map((dose) => ({ time: dose.time, ...(dose.doneOn && { doneOn: dose.doneOn }), ...(dose.announcedOn && { announcedOn: dose.announcedOn }) }));
  if (doses.length === 0) return rest;
  if (doses.length === 1) return { ...rest, time: doses[0].time, doneOn: doses[0].doneOn, announcedOn: doses[0].announcedOn };
  const day = doses[0].doneOn;
  return { ...rest, doses, time: doses[0].time, doneOn: day && doses.every((dose) => dose.doneOn === day) ? day : undefined, announcedOn: undefined };
}

/** A medication's doses set to these times, keeping the tick of each time it already had. */
export function withDoseTimes(item: Item, times: readonly string[]): Item {
  const had = new Map((item.doses ?? (item.time ? [{ time: item.time, doneOn: item.doneOn, announcedOn: item.announcedOn }] : [])).map((dose) => [dose.time, dose]));
  return settled({ ...item, doses: clockTimes(times).map((time) => had.get(time) ?? { time }) });
}

export const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** An ending as it was handed over, kept only where it says something: a real day, a whole number of times from 1 up. Undefined when it says nothing. */
export function ending(value: unknown): Ending | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const given = value as Record<string, unknown>;
  const after = Number.isInteger(given.after) && (given.after as number) >= 1 && (given.after as number) <= MOST_TIMES ? (given.after as number) : undefined;
  const on = isDay(given.on) ? given.on : undefined;
  if (!on && !after) return undefined;
  const done = after && Number.isInteger(given.done) && (given.done as number) > 0 ? Math.min(given.done as number, MOST_TIMES) : 0;
  return { ...(on && { on }), ...(after && { after, done }) };
}

/**
 * What is wrong with an ending asked for an item, in words for whoever
 * asked; null when it can be set. A number of times needs something that
 * comes back: a medication, or a task or reminder that repeats.
 */
export function endProblem(item: Pick<Item, 'kind' | 'repeat'>, asked: unknown, today = dayKey()): string | null {
  const given = (asked ?? {}) as Record<string, unknown>;
  if (given.on !== undefined && given.on !== null && (!isDay(given.on) || given.on < today)) return 'The last day must be YYYY-MM-DD, today or later.';
  if (given.after !== undefined && given.after !== null) {
    if (!Number.isInteger(given.after) || (given.after as number) < 1 || (given.after as number) > MOST_TIMES) return `The number of times is a whole number from 1 to ${MOST_TIMES}.`;
    if (item.kind !== 'medication' && !item.repeat) return `Only something that comes back can end after a number of times: a medication, or a ${item.kind} that repeats. Make it repeat first, or give it a last day.`;
  }
  if (!ending(asked)) return 'An ending needs a last day, a number of times, or both.';
  return null;
}

/** Whether what was set for it has come: its last day is behind, or it has been done as many times as it was for. Nothing is sent for it from then on. */
export const isOver = (thing: { ends?: Ending }, today = dayKey()) =>
  Boolean(thing.ends && ((thing.ends.on !== undefined && today > thing.ends.on) || (thing.ends.after !== undefined && (thing.ends.done ?? 0) >= thing.ends.after)));

/** How many times an item was ticked on a day: one for each dose of a medication with several, else one or none. */
export const ticksOn = (item: Item, day: string) => (dosesOf(item).length > 0 ? dosesOf(item).filter((dose) => dose.doneOn === day).length : item.doneOn === day ? 1 : 0);

/** The last day it was ticked on, or '' when it never was. */
export const lastTicked = (item: Item) => [item.doneOn, ...dosesOf(item).map((dose) => dose.doneOn)].filter((day): day is string => Boolean(day)).sort().at(-1) ?? '';

/**
 * Whether it is to come off the list now. One whose last day is behind is.
 * One done as many times as it was for stays for the rest of the day the
 * last of them was ticked, so that a tick made by mistake can be taken
 * back, and comes off when that day is over.
 */
export const hasEnded = (item: Item, today = dayKey()) => isOver(item, today) && ((item.ends?.on !== undefined && today > item.ends.on) || lastTicked(item) < today);

const shortDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** An ending in a few words for a card: "7 of 20", "until 4 Jan", or both. Empty when there is none. */
export const endLabel = (ends: Ending | undefined) =>
  ends ? [ends.after !== undefined && `${ends.done ?? 0} of ${ends.after}`, ends.on !== undefined && `until ${shortDay(ends.on)}`].filter(Boolean).join(', ') : '';

/** The same as a clause for a sentence: "after 20 times (7 done so far)", "after 2027-01-04", or both with "or", whichever comes first. */
export const endSaid = (ends: Ending | undefined) =>
  ends ? [ends.after !== undefined && `after ${ends.after} ${ends.after === 1 ? 'time' : 'times'} (${ends.done ?? 0} done so far)`, ends.on !== undefined && `after ${ends.on}`].filter(Boolean).join(', or ') : '';

/** True for an item that is tracked but not part of today: dated after today, or a weekly one on another weekday. */
export const isLater = (item: Item) =>
  item.repeat === 'weekly' ? item.weekday !== new Date().getDay() : item.date !== undefined && item.date > dayKey();

/**
 * How many minutes ago a medication or reminder came due today. Null when it
 * has no time, is for another day, is ticked off or is still to come.
 */
export function minutesLate(item: Item, now = new Date()): number | null {
  if (item.kind === 'task' || !item.time || isDone(item) || isLater(item) || isOver(item, dayKey(now))) return null;
  const late = now.getHours() * 60 + now.getMinutes() - (Number(item.time.slice(0, 2)) * 60 + Number(item.time.slice(3)));
  return late >= 0 ? late : null;
}

/** "every day" or "every Monday" for a repeating item, otherwise an empty string. */
export const repeatLabel = (item: Item) =>
  item.repeat === 'daily' ? 'every day' : item.repeat === 'weekly' ? `every ${WEEKDAYS[item.weekday ?? 0]}` : '';

/** The headings the task list is read under, in the order they come. */
export type TaskGroupId = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'none';
export const TASK_GROUPS: readonly { id: TaskGroupId; title: string }[] = [
  { id: 'overdue', title: 'Overdue' },
  { id: 'today', title: 'Today' },
  { id: 'tomorrow', title: 'Tomorrow' },
  { id: 'week', title: 'This week' },
  { id: 'later', title: 'Later' },
  { id: 'none', title: 'No date' },
];

const daysOn = (from: Date, days: number) => {
  const date = new Date(from);
  date.setDate(date.getDate() + days);
  return dayKey(date);
};

/** The day a task is next for: today for one done every day, the coming weekday for a weekly one, its date for a dated one. Null when it has none. */
export function taskDay(item: Item, now = new Date()): string | null {
  if (item.repeat === 'daily') return dayKey(now);
  if (item.repeat === 'weekly') return daysOn(now, ((item.weekday ?? 0) - now.getDay() + 7) % 7);
  return item.date ?? null;
}

/**
 * The heading a task belongs under. "This week" is the six days from
 * today, not what is left until Sunday, so that a week's plan stays in
 * one run whichever day it is read on. A task past its day is overdue
 * until it is ticked, and then it is among today's.
 */
export function taskGroup(item: Item, now = new Date()): TaskGroupId {
  const day = taskDay(item, now);
  if (!day) return 'none';
  const today = dayKey(now);
  if (day < today) return item.doneOn === today ? 'today' : 'overdue';
  if (day === today) return 'today';
  if (day === daysOn(now, 1)) return 'tomorrow';
  return day <= daysOn(now, 6) ? 'week' : 'later';
}

/** Tasks by name, for someone looking one up. */
export const tasksByName = (tasks: Item[]) => [...tasks].sort((a, b) => a.text.localeCompare(b.text, undefined, { sensitivity: 'base', numeric: true }));

/** Items of one kind in the order they should be dealt with. */
export function sortItems(kind: Kind, from: Item[], now = new Date()) {
  const list = from.filter((item) => item.kind === kind);
  if (kind === 'task') {
    /* By heading, then by day, the important ones first within a day, and otherwise as they were added. */
    const today = dayKey(now);
    const placed = list.map((item, added) => {
      const group = taskGroup(item, now);
      /* One ticked late is among today's, not ahead of them. */
      return { item, added, group: TASK_GROUPS.findIndex((heading) => heading.id === group), day: group === 'today' ? today : (taskDay(item, now) ?? '') };
    });
    return placed
      .sort((a, b) => a.group - b.group || a.day.localeCompare(b.day) || Number(b.item.important ?? false) - Number(a.item.important ?? false) || (a.item.time ?? '99').localeCompare(b.item.time ?? '99') || a.added - b.added)
      .map(({ item }) => item);
  }
  /*
   * Medications and reminders: what is for today by the clock, those with no
   * time last, and then what is for later days, each day in turn. One left
   * over from an earlier day is among today's. At the same time of day the
   * earlier date comes first.
   */
  const today = dayKey(now);
  const placed = list.map((item, added) => {
    const day = taskDay(item, now) ?? today;
    return { item, added, day: day < today ? today : day };
  });
  return placed
    .sort((a, b) => a.day.localeCompare(b.day) || (a.item.time ?? '99').localeCompare(b.item.time ?? '99') || (a.item.date ?? '').localeCompare(b.item.date ?? '') || a.added - b.added)
    .map(({ item }) => item);
}

/** The items as plain text, with their ids, for the language model. */
export function describeItems(items: Item[]) {
  const ends = (item: Item) => (item.ends ? `; ends by itself ${endSaid(item.ends)}${isOver(item) ? ', which has come: it comes off the list when today is over' : ''}` : '');
  const section = (title: string, kind: Kind, done: string, open: string) => {
    const list = sortItems(kind, items);
    if (list.length === 0) return `${title}: none recorded.`;
    const lines = list.map(
      (item) =>
        dosesOf(item).length > 0
          ? `- [${item.id}] ${item.text}, ${dosesOf(item).length} doses a day: ${moments(item).map((dose) => `${dose.time} ${isDone(dose) ? done : open}`).join('; ')}${ends(item)}`
          : `- [${item.id}] ${item.text}${item.repeat ? ` (repeats ${repeatLabel(item)})` : ''}${item.date ? ` on ${item.date}` : ''}${item.time ? ` at ${item.time}` : ''}${item.important ? ' (marked important)' : ''}: ${isDone(item) ? done : open}${ends(item)}`,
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

/** Days a visitor's request is kept after it was dealt with, or after the meeting it asked for. */
export const VISITOR_KEEP_DAYS = 30;

/** What someone left at the public door: a message for the owner, or a request for a meeting. */
export interface VisitorRequest {
  id: string;
  /** ISO time it arrived. */
  at: string;
  kind: 'message' | 'meeting';
  name: string;
  /** An email address or a phone number. */
  contact: string;
  /** What they want, in a sentence or two. */
  words: string;
  /** For a meeting: the times that suit them (ISO), and the zone they gave them in. */
  times?: string[];
  zone?: string;
  language: 'en' | 'ar';
  /** The label of the link they came by. */
  link: string;
  /** Left on the plain form, without the public assistant. */
  form?: boolean;
  /** new: waiting. seen: a message that was read. accepted and declined: a meeting request answered. lapsed: one that was not, until none of its times was left. */
  status: 'new' | 'seen' | 'accepted' | 'declined' | 'lapsed';
  /** The owner has been reminded once that it is still waiting. */
  nudged?: boolean;
  /** For an accepted meeting: the time chosen. */
  when?: string;
  decidedAt?: string;
  /** What accepting it set going: an invitation from the owner's calendar, or a reminder to call. Absent when nothing went out. */
  follow?: 'invited' | 'reminder';
  /** With a reminder to call: the meeting is on the owner's calendar as well. */
  booked?: boolean;
  /** The meeting's link, when it went on the calendar. */
  meet?: string;
}

/**
 * Where a request has got to, which follows from what was done with it and
 * from the clock, so that nobody has to keep it up: a meeting accepted is
 * upcoming until its time, on now for its half hour, and held after that.
 */
export type VisitorStage = 'waiting' | 'read' | 'upcoming' | 'now' | 'held' | 'declined' | 'lapsed';
export const VISITOR_STAGES: VisitorStage[] = ['waiting', 'upcoming', 'now', 'held', 'read', 'declined', 'lapsed'];
const VISITOR_MEETING_MS = 30 * 60_000;
export function visitorStage(request: VisitorRequest, now = Date.now()): VisitorStage {
  if (request.status === 'new') return 'waiting';
  if (request.status === 'seen') return 'read';
  if (request.status !== 'accepted') return request.status;
  const at = Date.parse(request.when ?? '');
  if (Number.isNaN(at) || now < at) return 'upcoming';
  return now < at + VISITOR_MEETING_MS ? 'now' : 'held';
}

/** A word a visitor left about the door's page itself. It carries no name and no contact. */
export interface VisitorFeedback {
  id: string;
  at: string;
  rating: 'good' | 'bad';
  /** What they added, if anything. */
  words: string;
  language: 'en' | 'ar';
  /** The label of the link they came by. */
  link: string;
  /** What they had done at the door when they left it. */
  after: 'message' | 'meeting' | 'form' | 'nothing';
}

/** A link that opens the public door, known to the owner by its label. */
export interface VisitorLink {
  id: string;
  label: string;
  /** The part of the address that makes it unguessable. */
  secret: string;
  madeAt: string;
}

/** Everything the Visitors screen shows. */
export interface Visitors {
  requests: VisitorRequest[];
  links: VisitorLink[];
  /** The door is closed for now. */
  paused: boolean;
  /** What the owner is called in front of visitors, and the few lines they may be told. */
  owner: string;
  brief: string;
  /** A line of the owner's own on the door's front page, which anyone can read. */
  front: string;
  /** How the door's assistant talks to visitors, and how much of that shows, 1 to 5. */
  manner: Personality;
  strength: number;
  blocked: { key: string; label: string; at: string }[];
  /** Today at the door: dollars spent on its model, conversations begun, requests left. */
  today: { spent: number; visits: number; requests: number };
  /** The most the door may spend in a day, in dollars. */
  cap: number;
  /** Whether the door's own program is answering. */
  running: boolean;
  /** The public address links are made for; empty when it has not been set. */
  address: string;
  /** The owner's Google Calendar, which sends the invitations. unset: the server lacks its settings. ready: it can be connected. lapsed: it has to be connected again. */
  calendar: 'unset' | 'ready' | 'connected' | 'lapsed';
  /** The account it is connected as. */
  calendarAccount: string;
  /** What visitors said of the page itself, newest first. */
  feedback: VisitorFeedback[];
  /**
   * The door over the last so many days, in numbers alone: by link, how
   * many conversations were begun, how many requests were left and how many
   * meetings were accepted; and how the page was rated.
   */
  tally: { days: number; links: { label: string; visits: number; requests: number; accepted: number }[]; good: number; bad: number };
  /** The demo page's waiting list and its numbers for today. */
  waitlist: Waitlist;
}

/** Somebody who left an address on the demo page, to be written to when the assistant opens to others. */
export interface WaitlistEntry {
  id: string;
  at: string;
  email: string;
  /** What they said they would use it for, if they said. */
  note?: string;
}

export interface Waitlist {
  entries: WaitlistEntry[];
  /** Where the demo page is, when the owner has said. */
  address: string;
  /** Today on the demo: dollars spent on its model, questions answered, addresses left. */
  today: { spent: number; answers: number; joins: number };
  /** The most it may spend on its model in a day. */
  cap: number;
}
