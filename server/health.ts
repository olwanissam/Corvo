import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUSCLES, dayKey, isDay, type Health, type HealthEntry, type HealthProfile, type Muscle } from '../src/core/items.ts';
import { GLOW_DAYS, RUN_KMH, WEEK_DAYS, adherence, bmiWord, cardioDayWords, cardioDays, dayAfter, entryWords, gymWeek, muscleGlow, vitality, vitalityWord, weightNow } from '../src/core/vitality.ts';
import type { PARTS } from '../src/core/sections.ts';
import { activity } from './activity.ts';
import { store } from './store.ts';

/**
 * What the Health screen shows: the user's profile, and a log of workouts,
 * cardio and weights. It also keeps which medications were taken on which
 * day, which the board itself forgets overnight, by looking at the board
 * every time a medication changes.
 *
 * It is one file in data/ and stays on this machine.
 */

const FILE = fileURLToPath(new URL('../data/health.json', import.meta.url));
/** Days of medication history kept. */
const KEEP_DAYS = 120;
/** The most entries kept; the oldest go first. */
const KEEP_ENTRIES = 5000;

/** A request the health log cannot carry out, worded for whoever made it. */
export class HealthError extends Error {}

const fresh = (): Health => ({ profile: { conditions: [], gymTarget: 4, cardioTarget: 2 }, entries: [], taken: {}, since: {} });

let state = fresh();
try {
  const kept = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Health>;
  state = { ...fresh(), ...kept, profile: { ...fresh().profile, ...kept.profile } };
} catch {
  /* Nothing logged yet. */
}

const listeners = new Set<() => void>();

function save(next: Health) {
  state = next;
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(`${FILE}.tmp`, JSON.stringify(state, null, 2));
  renameSync(`${FILE}.tmp`, FILE);
  listeners.forEach((listener) => listener());
}

const medications = () => store.list().filter((item) => item.kind === 'medication');

/** Note which medications count as taken today, and start counting any that are new. */
function noteTaken() {
  const today = dayKey();
  const all = medications();
  const taken = all.filter((item) => item.doneOn === today).map((item) => item.id).sort();
  const since = { ...state.since };
  for (const item of all) since[item.id] ??= today;
  const oldest = dayAfter(today, -KEEP_DAYS);
  const days = Object.fromEntries(Object.entries({ ...state.taken, [today]: taken }).filter(([day, ids]) => day >= oldest && (ids.length > 0 || day === today)));
  if (JSON.stringify([days, since]) !== JSON.stringify([state.taken, state.since])) save({ ...state, taken: days, since });
}

void store.ready.then(() => {
  noteTaken();
  store.onChange((change) => change.kind === 'medication' && noteTaken());
});

const number = (value: unknown, least: number, most: number) => (typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most ? value : null);
const words = (value: unknown, most: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : undefined);
const rounded = (value: number) => Math.round(value * 10) / 10;

/** An entry before it has an id, of whichever kind. */
type NewEntry = HealthEntry extends infer Entry ? (Entry extends unknown ? Omit<Entry, 'id'> : never) : never;

/** Check something to be logged, from the model or from the page. `day` defaults to today. */
function checked(raw: Record<string, unknown>): NewEntry {
  const today = dayKey();
  const day = raw.day === undefined || raw.day === null ? today : raw.day;
  if (!isDay(day) || day > today || day < dayAfter(today, -730)) throw new HealthError('The day must be YYYY-MM-DD, today or within the last two years.');
  if (raw.kind === 'weight') {
    const kg = number(raw.kg, 20, 400);
    if (kg === null) throw new HealthError('A weight is a number of kilograms between 20 and 400.');
    return { day, kind: 'weight', kg: rounded(kg) };
  }
  if (raw.kind === 'cardio') {
    const minutes = number(raw.minutes, 1, 600);
    if (minutes === null) throw new HealthError('Cardio needs its length in minutes, between 1 and 600.');
    const speed = raw.speed === undefined || raw.speed === null ? undefined : number(raw.speed, 1, 60);
    if (speed === null) throw new HealthError('A speed is in km/h, between 1 and 60; leave it out when it was not said.');
    const note = words(raw.note, 60);
    return { day, kind: 'cardio', minutes: rounded(minutes), ...(speed && { speed: rounded(speed) }), ...(note && { note }) };
  }
  if (raw.kind === 'workout') {
    const given = Array.isArray(raw.muscles) ? raw.muscles : [];
    const unknown = given.filter((muscle) => !(MUSCLES as readonly unknown[]).includes(muscle));
    if (unknown.length > 0) throw new HealthError(`Not a muscle group I keep: ${unknown.map(String).join(', ')}. Use: ${MUSCLES.join(', ')}.`);
    const note = words(raw.note, 120);
    return { day, kind: 'workout', muscles: MUSCLES.filter((muscle) => given.includes(muscle)), ...(note && { note }) };
  }
  throw new HealthError("kind must be 'workout', 'cardio' or 'weight'.");
}

const newId = () => randomBytes(4).toString('hex');
const onDay = (day: string) => (day === dayKey() ? 'today' : `on ${new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`);

/* Taking a change back: the entry goes back to what it was, or goes; a removed one returns; the profile is as it was. */
activity.undoable('health-entry', ({ id, before }) => {
  if (!state.entries.some((entry) => entry.id === id)) throw new Error('It is no longer in the log.');
  save({ ...state, entries: before ? state.entries.map((entry) => (entry.id === id ? (before as HealthEntry) : entry)) : state.entries.filter((entry) => entry.id !== id) });
});
activity.undoable('health-removed', ({ entry }) => {
  const back = entry as HealthEntry;
  if (!state.entries.some((other) => other.id === back.id)) save({ ...state, entries: [...state.entries, back] });
}, ({ entry }) => ({ kind: 'health entry', text: `${entryWords(entry as HealthEntry)}, ${onDay((entry as HealthEntry).day)}` }));
activity.undoable('health-profile', ({ before }) => save({ ...state, profile: before as HealthProfile }));

export const health = {
  /** Resolves once the board's medications are known. */
  ready: store.ready,
  get: (): Health => state,

  /**
   * Log a workout, some cardio or a weight. A second workout on one day adds
   * its muscles to the first, and a second weight on one day replaces the
   * first, so that saying a thing twice does not count it twice.
   */
  log(raw: Record<string, unknown>): HealthEntry {
    const input = checked(raw);
    const same = input.kind === 'cardio' ? undefined : state.entries.find((entry) => entry.kind === input.kind && entry.day === input.day);
    let entry: HealthEntry;
    if (same?.kind === 'workout' && input.kind === 'workout') {
      const note = [same.note, input.note].filter(Boolean).join('; ').slice(0, 120);
      entry = { ...same, muscles: MUSCLES.filter((muscle: Muscle) => same.muscles.includes(muscle) || input.muscles.includes(muscle)), ...(note && { note }) };
    } else entry = { ...input, id: same?.id ?? newId() } as HealthEntry;
    const entries = same ? state.entries.map((other) => (other.id === same.id ? entry : other)) : [...state.entries, entry];
    save({ ...state, entries: entries.sort((a, b) => a.day.localeCompare(b.day)).slice(-KEEP_ENTRIES) });
    if (JSON.stringify(same) !== JSON.stringify(entry)) {
      const said = entry.kind === 'weight' ? `Logged a weight of ${entry.kg} kg` : entry.kind === 'cardio' ? `Logged ${entryWords(entry)}` : `Logged a workout${entry.muscles.length ? `: ${entry.muscles.join(', ')}` : ''}`;
      activity.note({ where: { screen: 'health', id: entry.id }, area: 'health', text: `${said}, ${onDay(entry.day)}`, undo: { how: 'health-entry', id: entry.id, before: same ?? null } });
    }
    return entry;
  },

  remove(id: string): HealthEntry | null {
    const entry = state.entries.find((other) => other.id === id);
    if (!entry) return null;
    save({ ...state, entries: state.entries.filter((other) => other.id !== id) });
    activity.note({ where: { screen: 'health', id: 'health-entries' }, area: 'health', text: `Removed from the health log: ${entryWords(entry)}, ${onDay(entry.day)}`, undo: { how: 'health-removed', entry } });
    return entry;
  },

  /** Change the profile. A key set to null clears the height or the goal weight; a missing key leaves that part alone. */
  setProfile(raw: Record<string, unknown>): HealthProfile {
    const next = { ...state.profile };
    const said: string[] = [];
    const set = (key: 'heightCm' | 'goalKg' | 'gymTarget' | 'cardioTarget', least: number, most: number, whole: boolean, label: (value: number) => string) => {
      if (raw[key] === undefined) return;
      if (raw[key] === null && (key === 'heightCm' || key === 'goalKg')) {
        if (next[key] !== undefined) said.push(`cleared the ${key === 'heightCm' ? 'height' : 'goal weight'}`);
        delete next[key];
        return;
      }
      const value = number(raw[key], least, most);
      if (value === null || (whole && !Number.isInteger(value))) throw new HealthError(`${key} must be ${whole ? 'a whole number' : 'a number'} between ${least} and ${most}.`);
      if (next[key] !== rounded(value)) said.push(label(rounded(value)));
      next[key] = rounded(value);
    };
    set('heightCm', 80, 250, false, (value) => `height ${value} cm`);
    set('goalKg', 20, 400, false, (value) => `goal weight ${value} kg`);
    set('gymTarget', 1, 7, true, (value) => `training target ${value} days a week`);
    set('cardioTarget', 0, 7, true, (value) => `cardio target ${value} days a week`);
    if (raw.conditions !== undefined) {
      if (!Array.isArray(raw.conditions)) throw new HealthError('conditions must be a list of short names.');
      const named = raw.conditions.map((condition) => words(condition, 80)).filter((condition): condition is string => Boolean(condition));
      /* The same one written twice, in whatever capitals, is kept once. */
      const conditions = named.filter((condition, index) => named.findIndex((other) => other.toLowerCase() === condition.toLowerCase()) === index).slice(0, 12);
      if (JSON.stringify(conditions) !== JSON.stringify(next.conditions)) said.push(conditions.length ? `conditions: ${conditions.join(', ')}` : 'cleared the conditions');
      next.conditions = conditions;
    }
    if (said.length === 0) return state.profile;
    const before = state.profile;
    save({ ...state, profile: next });
    activity.note({ where: { screen: 'health', id: 'health-profile' }, area: 'health', text: `Changed the health profile: ${said.join('; ')}`, undo: { how: 'health-profile', before } });
    return next;
  },

  /** How things stand in a line or two, for the assistant to keep in mind. */
  describe(): string {
    if (state.entries.length === 0 && state.profile.heightCm === undefined && state.profile.conditions.length === 0) return 'Health: nothing logged yet (log_health records a workout, cardio or a weight when the user mentions one).';
    const week = gymWeek(state);
    const weight = weightNow(state);
    const score = vitality(state, medications()).score;
    return [
      `Health: ${week.done} of ${week.target} training days this week`,
      weight && `last weight ${weight.kg} kg on ${weight.day}`,
      score !== null && `vitality ${score} of 100`,
    ]
      .filter(Boolean)
      .join('; ')
      .concat('. get_health has the rest.');
  },

  /** What each part of the Health screen shows, in words, under that part's id. */
  parts(): Record<(typeof PARTS.health)[number]['id'], string> {
    const today = dayKey();
    const { profile } = state;
    const week = gymWeek(state);
    const weight = weightNow(state);
    const score = vitality(state, medications());
    const active = cardioDays(state);
    const recent = [...state.entries].reverse().slice(0, 12);
    const glow = Object.entries(muscleGlow(state, today)).sort((a, b) => b[1] - a[1]);
    const weekdays = WEEK_DAYS.filter((_, index) => week.days[index]);
    return {
      'health-vitality': `Vitality: ${score.score === null ? 'not enough logged to say' : `${score.score} of 100 (${vitalityWord(score.score).toLowerCase()})`}. ${score.parts.map((part) => `${part.label} ${part.score ?? 'n/a'}: ${part.why}`).join(' ')}`,
      'health-profile': [
        `Profile: height ${profile.heightCm ? `${profile.heightCm} cm` : 'not given'}; goal weight ${profile.goalKg ? `${profile.goalKg} kg` : 'none set'}; conditions: ${profile.conditions.join(', ') || 'none given'}; targets: training ${profile.gymTarget} days a week, cardio ${profile.cardioTarget}.`,
        weight
          ? `Weight: ${weight.kg} kg on ${weight.day}${weight.bmi ? `, BMI ${weight.bmi} (${bmiWord(weight.bmi)})` : ''}${weight.change ? `, ${weight.change.kg > 0 ? 'up' : weight.change.kg < 0 ? 'down' : 'unchanged'}${weight.change.kg ? ` ${Math.abs(weight.change.kg)} kg` : ''} over ${weight.change.days} days` : ''}.`
          : 'Weight: none logged.',
      ].join('\n'),
      'health-medications': `Medications over the last two weeks: ${adherence(state, medications()).map((entry) => `${entry.name} ${entry.taken} of ${entry.of} days`).join('; ') || 'none on the board'}.`,
      'health-training': `Training this week (from ${WEEK_DAYS[0]}): ${week.done} of ${week.target} days${weekdays.length ? `, on ${weekdays.join(', ')}` : ''}.`,
      'health-cardio': active.length
        ? `Cardio, each day added up (a run is ${RUN_KMH} km/h or faster; anything slower, or with no speed, is a walk): ${active.length} ${active.length === 1 ? 'day' : 'days'} logged; the first, ${active[0].day}: ${cardioDayWords(active[0])}${active.length > 1 ? `; the latest, ${active.at(-1)!.day}: ${cardioDayWords(active.at(-1)!)}` : ''}.`
        : 'Cardio: none logged.',
      'health-muscles': glow.length
        ? `Muscles lit on the body map, the most lately trained first (they fade over ${GLOW_DAYS} days): ${glow.map(([muscle, share]) => `${muscle}${share === 1 ? ' (today)' : ''}`).join(', ')}.`
        : `Body map: nothing trained in the last ${GLOW_DAYS} days, so nothing is lit.`,
      'health-entries': recent.length ? `Latest entries, newest first:\n${recent.map((entry) => `- [${entry.id}] ${entry.day}: ${entryWords(entry)}`).join('\n')}` : 'Nothing logged yet.',
    };
  },

  /** Everything the Health screen shows, as text. */
  detail(): string {
    const parts = health.parts();
    return [`Today is ${dayKey()}.`, parts['health-profile'], parts['health-training'], parts['health-cardio'], parts['health-medications'], parts['health-vitality'], parts['health-muscles'], parts['health-entries']].join('\n');
  },

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
