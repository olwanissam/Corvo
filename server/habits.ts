import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HABIT_ICONS, HABIT_SOURCES, MOST_HABITS, MOST_TIMES, dayKey, isDay, isOver, type Ending, type Habit, type HabitIcon, type HabitSource, type Habits, type Origin } from '../src/core/items.ts';
import { habitPartId } from '../src/core/sections.ts';
import { habitDays, habitEnding, habitNow, habitWords, weeksBefore, type HabitNow } from '../src/core/strength.ts';
import { dayAfter } from '../src/core/vitality.ts';
import { activity } from './activity.ts';
import { health } from './health.ts';
import { store } from './store.ts';

/**
 * The habits the user means to keep: what each is called, how often a week
 * it is aimed for, and the days it was done on. A habit either keeps days
 * of its own, marked by the user, by the assistant, or by ticking a reminder
 * it is tied to, or it is read from the workouts or the cardio in the health
 * log, so that a day at the gym is said once and counts in both places.
 *
 * It is one file in data/ and stays on this machine.
 */

const FILE = fileURLToPath(new URL('../data/habits.json', import.meta.url));
/** Days of each habit's history kept. */
const KEEP_DAYS = 800;
/** How far back a day can be marked. */
const BACK_DAYS = 730;

/** A request the habits cannot carry out, worded for whoever made it. */
export class HabitError extends Error {}

/* Until the user says otherwise: the two that the health log already knows the days of. */
const fresh = (): Habits => ({
  habits: [
    { id: 'gym', name: 'Gym', icon: 'dumbbell', source: 'workouts', target: 4, since: dayKey() },
    { id: 'cardio', name: 'Cardio', icon: 'pulse', source: 'cardio', target: 2, since: dayKey() },
  ],
  done: {},
});

let state = fresh();
try {
  const kept = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Habits>;
  if (Array.isArray(kept.habits)) state = { habits: kept.habits, done: kept.done ?? {} };
} catch {
  /* Nothing kept yet. */
}

const listeners = new Set<() => void>();

function save(next: Habits) {
  state = next;
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(`${FILE}.tmp`, JSON.stringify(state, null, 2));
  renameSync(`${FILE}.tmp`, FILE);
  listeners.forEach((listener) => listener());
}

const newId = () => randomBytes(3).toString('hex');
const words = (value: unknown, most: number) => (typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ').slice(0, most) : undefined);
const onDay = (day: string) => (day === dayKey() ? 'today' : `on ${new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`);
const aWeek = (target: number) => (target === 7 ? 'every day' : `${target} ${target === 1 ? 'day' : 'days'} a week`);
const fromLog = (habit: Habit) => (habit.source === 'workouts' ? 'the workouts' : 'the cardio');

const find = (id: unknown) => state.habits.find((habit) => habit.id === id);
function need(id: unknown): Habit {
  const habit = find(id);
  if (!habit) throw new HabitError(`No habit has the id ${JSON.stringify(id)}. The habits: ${state.habits.map((other) => `${other.id} (${other.name})`).join(', ') || 'none'}.`);
  return habit;
}

/** Put a day into a habit's days, or take it out. */
function withDay(from: Habits, id: string, day: string, done: boolean): Habits {
  const oldest = dayAfter(dayKey(), -KEEP_DAYS);
  const days = (from.done[id] ?? []).filter((other) => other !== day && other >= oldest);
  return { ...from, done: { ...from.done, [id]: done ? [...days, day].sort() : days } };
}

/* What each tied reminder or task was last seen to be: the day it was ticked, if any. */
const seen = new Map<string, string | undefined>();

/**
 * Keep the habits in step with the reminders and tasks they are tied to. One
 * that has just been ticked counts as that day done; one unticked again the
 * same day no longer does. A habit whose reminder has gone keeps its days and
 * loses the tie.
 */
function noteTicks(first = false) {
  const today = dayKey();
  const items = store.list();
  let next = state;
  for (const habit of state.habits) {
    if (!habit.item) continue;
    const item = items.find((other) => other.id === habit.item);
    if (!item) {
      next = { ...next, habits: next.habits.map((other) => (other.id === habit.id ? (({ item: _gone, ...rest }) => rest)(other) : other)) };
      seen.delete(habit.item);
      continue;
    }
    const was = first ? undefined : seen.get(item.id);
    const now = item.doneOn;
    seen.set(item.id, now);
    const days = next.done[habit.id] ?? [];
    /* Ticked, on a day not yet counted. On starting up this also takes in a tick made while the server was away. */
    if (now && isDay(now) && now !== was && now >= habit.since && now <= today && !days.includes(now)) next = withDay(next, habit.id, now, true);
    else if (!first && was === today && now !== today && days.includes(today)) next = withDay(next, habit.id, today, false);
  }
  if (next !== state) save(next);
}

void store.ready.then(() => {
  noteTicks(true);
  store.onChange(() => noteTicks());
});

/** Check what a habit is to be, from the model or from the page. `current` is the habit being changed, when there is one. */
function checked(raw: Record<string, unknown>, current?: Habit): Omit<Habit, 'id' | 'since'> {
  const name = raw.name === undefined ? current?.name : words(raw.name, 40);
  if (!name) throw new HabitError('A habit needs a name of a word or two.');
  if (state.habits.some((other) => other.id !== current?.id && other.name.toLowerCase() === name.toLowerCase())) throw new HabitError(`There is already a habit called ${name}.`);

  const source = (raw.source === undefined || raw.source === null ? (current?.source ?? 'own') : raw.source) as HabitSource;
  if (!HABIT_SOURCES.includes(source)) throw new HabitError(`A habit counts one of: ${HABIT_SOURCES.join(', ')}.`);
  if (current && source !== current.source) throw new HabitError('What a habit counts cannot be changed afterwards. Remove it and add it again.');
  if (source !== 'own' && state.habits.some((other) => other.id !== current?.id && other.source === source)) {
    throw new HabitError(`${state.habits.find((other) => other.source === source)!.name} already counts ${source === 'workouts' ? 'the workouts' : 'the cardio'} in the health log.`);
  }

  const icon = (raw.icon === undefined || raw.icon === null ? (current?.icon ?? 'star') : raw.icon) as HabitIcon;
  if (!HABIT_ICONS.includes(icon)) throw new HabitError(`icon must be one of: ${HABIT_ICONS.join(', ')}.`);

  let target = current?.target ?? 7;
  if (raw.target !== undefined && raw.target !== null) {
    if (source !== 'own') throw new HabitError(`This habit counts ${source === 'workouts' ? 'the workouts' : 'the cardio'} in the health log, so its target is the one on the Health screen: change it with set_health_profile.`);
    if (typeof raw.target !== 'number' || !Number.isInteger(raw.target) || raw.target < 1 || raw.target > 7) throw new HabitError('The target is a whole number of days a week, from 1 to 7.');
    target = raw.target;
  }

  let item = current?.item;
  if (raw.item !== undefined) {
    if (raw.item === null || raw.item === '') item = undefined;
    else {
      if (source !== 'own') throw new HabitError('Only a habit with days of its own can be tied to a reminder or a task.');
      const found = store.list().find((other) => other.id === raw.item && other.kind !== 'medication');
      if (!found) throw new HabitError(`No reminder or task has the id ${JSON.stringify(raw.item)}.`);
      const taken = state.habits.find((other) => other.id !== current?.id && other.item === found.id);
      if (taken) throw new HabitError(`That one is already tied to ${taken.name}.`);
      item = found.id;
    }
  }
  let practice = current?.practice;
  if (raw.practice !== undefined) {
    if (raw.practice && source !== 'own') throw new HabitError('Only a habit with days of its own can count practice on the Guitar screen.');
    practice = raw.practice ? 'guitar' : undefined;
  }
  /* When it stops by itself: `until` a last day, `times` a number of days done, counted from the day that number is set. Null, '' or 0 takes that one off. */
  let ends = current?.ends ? { ...current.ends } : {};
  if (raw.until !== undefined) {
    if (raw.until === null || raw.until === '') delete ends.on;
    else if (!isDay(raw.until) || raw.until < dayKey()) throw new HabitError('The last day must be YYYY-MM-DD, today or later.');
    else ends.on = raw.until;
  }
  if (raw.times !== undefined) {
    if (raw.times === null || raw.times === 0 || raw.times === '') ends = { ...(ends.on && { on: ends.on }) };
    else if (typeof raw.times !== 'number' || !Number.isInteger(raw.times) || raw.times < 1 || raw.times > MOST_TIMES) throw new HabitError(`The number of days to do it is a whole number from 1 to ${MOST_TIMES}.`);
    else if (raw.times !== ends.after) ends = { ...(ends.on && { on: ends.on }), after: raw.times, from: ends.from ?? dayKey() };
  }
  return { name, icon, source, target, ...(item && { item }), ...(practice && { practice }), ...((ends.on || ends.after) && { ends }) };
}

/** A habit's ending with how far along it is. Undefined when it has none. */
const endOf = (habit: Habit): Ending | undefined => habitEnding(habit, habitDays(habit, state, health.get()));
/** An ending in words: "after 30 days done (12 so far)", "after Mon, 4 Jan", or both. */
const endWords = (ends: Ending, counted = true) =>
  [ends.after !== undefined && `after ${ends.after} ${ends.after === 1 ? 'day' : 'days'} done${counted ? ` (${ends.done ?? 0} so far)` : ''}`, ends.on !== undefined && `after ${new Date(`${ends.on}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`].filter(Boolean).join(', or ');

/* Taking a change back. */
activity.undoable('habit-added', ({ id }) => {
  if (!find(id)) throw new Error('It has already been removed.');
  const { [String(id)]: _days, ...done } = state.done;
  save({ habits: state.habits.filter((habit) => habit.id !== id), done });
});
activity.undoable('habit-changed', ({ before }) => {
  const back = before as Habit;
  if (!find(back.id)) throw new Error('It is no longer there to change back.');
  save({ ...state, habits: state.habits.map((habit) => (habit.id === back.id ? back : habit)) });
});
activity.undoable('habit-removed', ({ habit, days, at }) => {
  const back = habit as Habit;
  if (find(back.id)) return;
  const all = [...state.habits];
  all.splice(Math.min(Number(at) || 0, all.length), 0, back);
  save({ habits: all, done: { ...state.done, ...(back.source === 'own' && { [back.id]: days as string[] }) } });
}, ({ habit }) => ({ kind: 'habit', text: (habit as Habit).name }));
activity.undoable('habit-day', ({ id, day, was }) => {
  if (!find(id)) throw new Error('That habit is no longer tracked.');
  habits.mark(String(id), { day: String(day), done: Boolean(was) }, 'screen');
});

const stands = (habit: Habit, today = dayKey()): HabitNow => habitNow(habit, state, health.get(), today);

/** Says which habits are put away just now (see ties.ts). */
let away: ((habit: Habit) => boolean) | null = null;
const visible = () => state.habits.filter((habit) => !away?.(habit));

export const habits = {
  /** Resolves once the reminders, the tasks and the health log are known. */
  ready: Promise.all([store.ready, health.ready]).then(() => undefined),
  get: (): Habits => state,
  /** The habits to show: all of them but those put away with a feature that is switched off. */
  shown: (): Habits => ({ ...state, habits: visible() }),
  hides(test: (habit: Habit) => boolean) {
    away = test;
  },
  /** How one habit stands today. */
  now: (id: string) => stands(need(id)),

  add(raw: Record<string, unknown>): Habit {
    if (state.habits.length >= MOST_HABITS) throw new HabitError(`${MOST_HABITS} habits are tracked already, which is the most. Remove one first.`);
    const habit: Habit = { id: newId(), ...checked(raw), since: dayKey() };
    save({ ...state, habits: [...state.habits, habit] });
    seen.delete(habit.item ?? '');
    activity.note({ where: { screen: 'habits', id: `habit-${habit.id}` }, area: 'habit', text: `Started tracking the habit ${habit.name}, ${habit.source === 'own' ? aWeek(habit.target) : `from ${fromLog(habit)} in the health log`}`, undo: { how: 'habit-added', id: habit.id } });
    noteTicks();
    return habit;
  },

  /** Change a habit's name, icon, target or the reminder it is tied to. A missing key leaves that part alone. */
  change(id: string, raw: Record<string, unknown>): Habit {
    const before = need(id);
    const habit: Habit = { id: before.id, ...checked(raw, before), since: before.since };
    if (JSON.stringify(habit) === JSON.stringify(before)) return before;
    const said = [
      habit.name !== before.name && `renamed to ${habit.name}`,
      habit.target !== before.target && `now ${aWeek(habit.target)}`,
      habit.icon !== before.icon && `icon ${habit.icon}`,
      habit.item !== before.item && (habit.item ? `counts when "${store.list().find((item) => item.id === habit.item)?.text ?? 'its reminder'}" is ticked` : 'no longer tied to a reminder'),
      habit.practice !== before.practice && (habit.practice ? 'counts practice on the Guitar screen' : 'no longer counts practice on the Guitar screen'),
      `${habit.ends?.on}/${habit.ends?.after}` !== `${before.ends?.on}/${before.ends?.after}` && (habit.ends ? `ends by itself ${endWords(habit.ends, false)}` : 'no longer ends by itself'),
    ].filter(Boolean);
    save({ ...state, habits: state.habits.map((other) => (other.id === id ? habit : other)) });
    /* A newly tied reminder that is already ticked today counts from now. */
    if (habit.item !== before.item && habit.item) seen.delete(habit.item);
    activity.note({ where: { screen: 'habits', id: `habit-${before.id}` }, area: 'habit', text: `Changed the habit ${before.name}: ${said.join('; ')}`, undo: { how: 'habit-changed', before } });
    noteTicks();
    return need(id);
  },

  remove(id: string): Habit | null {
    const habit = find(id);
    if (!habit) return null;
    const { [id]: days = [], ...done } = state.done;
    const at = state.habits.indexOf(habit);
    save({ habits: state.habits.filter((other) => other.id !== id), done });
    activity.note({ where: { screen: 'habits' }, area: 'habit', text: `Stopped tracking the habit ${habit.name}`, undo: { how: 'habit-removed', habit, days, at } });
    return habit;
  },

  /** The habits that end by themselves, each with how far along it is. */
  endings(): { id: string; name: string; ends: Ending }[] {
    return visible().flatMap((habit) => {
      const ends = endOf(habit);
      return ends ? [{ id: habit.id, name: habit.name, ends }] : [];
    });
  },

  /**
   * Stop tracking every habit whose end has come, and hand them back. One
   * whose last day is behind goes; one done on as many days as it was for
   * stays through the day of the last of them, like an item (see `hasEnded`
   * in items.ts). It goes to the recycle bin, from where it comes back
   * without its end.
   */
  endOver(today = dayKey()): Habit[] {
    const over = state.habits.filter((habit) => {
      const ends = endOf(habit);
      if (!ends || !isOver({ ends }, today)) return false;
      if (ends.on !== undefined && today > ends.on) return true;
      return ([...habitDays(habit, state, health.get())].sort().at(-1) ?? '') < today;
    });
    for (const habit of over) {
      const ends = endOf(habit)!;
      const { [habit.id]: days = [], ...done } = state.done;
      const at = state.habits.indexOf(habit);
      save({ habits: state.habits.filter((other) => other.id !== habit.id), done });
      const why = ends.on !== undefined && today > ends.on ? `it was to run until ${new Date(`${ends.on}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}` : `it was for ${ends.after} ${ends.after === 1 ? 'day' : 'days'}, and they are done`;
      const { ends: _over, ...open } = habit;
      activity.note({ where: { screen: 'habits' }, area: 'habit', by: 'review', text: `Stopped tracking the habit ${habit.name}: ${why}`, undo: { how: 'habit-removed', habit: open, days, at } });
    }
    return over;
  },

  /**
   * Mark a habit as done on a day, or as not done. Today's mark on a habit
   * tied to a reminder is made by ticking the reminder, so that the two
   * never disagree.
   */
  mark(id: string, raw: { day?: unknown; done?: unknown }, origin: Origin): HabitNow {
    const habit = need(id);
    if (habit.source !== 'own') throw new HabitError(`${habit.name} counts ${fromLog(habit)} in the health log. Log the ${habit.source === 'workouts' ? 'workout' : 'cardio'} with log_health and it counts by itself.`);
    const today = dayKey();
    const day = raw.day === undefined || raw.day === null ? today : raw.day;
    if (!isDay(day) || day > today || day < dayAfter(today, -BACK_DAYS)) throw new HabitError('The day must be YYYY-MM-DD, today or within the last two years.');
    const done = raw.done !== false;
    if ((state.done[id] ?? []).includes(day) === done) return stands(habit);
    const item = day === today && habit.item ? store.list().find((other) => other.id === habit.item) : undefined;
    if (item && (item.doneOn === today) !== done) {
      store.update(item.id, { doneOn: done ? today : undefined }, origin);
      if ((state.done[id] ?? []).includes(day) === done) return stands(need(id));
    }
    save(withDay(state, id, day, done));
    activity.note({ where: { screen: 'habits', id: `habit-${habit.id}` }, area: 'habit', text: done ? `Marked ${habit.name} as done ${onDay(day)}` : `Marked ${habit.name} as not done ${onDay(day)}`, undo: { how: 'habit-day', id, day, was: !done } });
    return stands(habit);
  },

  /**
   * Practice on the Guitar screen came to enough on `day` to count: mark it
   * for the habits that count it. The very first time, when no habit has
   * been told to, the one habit that wears the guitar is taken to be meant.
   */
  practised(day: string, first: boolean) {
    let counting = state.habits.filter((habit) => habit.practice === 'guitar');
    const worn = state.habits.filter((habit) => habit.source === 'own' && habit.icon === 'guitar');
    if (counting.length === 0 && first && worn.length === 1) {
      const before = worn[0];
      const habit: Habit = { ...before, practice: 'guitar' };
      save({ ...state, habits: state.habits.map((other) => (other.id === habit.id ? habit : other)) });
      activity.note({ where: { screen: 'habits', id: `habit-${habit.id}` }, area: 'habit', text: `${habit.name} now counts practice on the Guitar screen`, undo: { how: 'habit-changed', before } });
      counting = [habit];
    }
    let next = state;
    for (const habit of counting) if (!(next.done[habit.id] ?? []).includes(day)) next = withDay(next, habit.id, day, true);
    if (next !== state) save(next);
  },

  /** How things stand in a line, for the assistant to keep in mind. */
  describe(): string {
    if (visible().length === 0) return 'Habits: none tracked (set_habit starts tracking one).';
    return `Habits, with ids (log_habit marks one done when the user says they did it):\n${visible()
      .map((habit) => {
        const now = stands(habit);
        const ends = endOf(habit);
        return `- [${habit.id}] ${habit.name}: ${habitWords(now)}${habit.source === 'own' ? '' : ` (counted from ${fromLog(habit)} in the health log)`}${ends ? `; ends by itself ${endWords(ends)}` : ''}`;
      })
      .join('\n')}`;
  },

  /** What the Habits screen shows of each habit, in words, for a tour or for pointing at one. */
  rows(): { id: string; name: string; about: string }[] {
    return visible().map((habit) => {
      const now = stands(habit);
      const before = weeksBefore(now, 4);
      const tied = habit.item && store.list().find((item) => item.id === habit.item);
      return {
        id: habitPartId(habit.id),
        name: `the habit ${habit.name}`,
        about:
          `${habit.name} [${habit.id}], aimed for ${aWeek(now.target)}: ${habitWords(now)}. The four weeks before this one, oldest first: ${before.join(', ')} days. Tracked since ${now.since}. ` +
          (habit.source === 'own' ? (tied ? `Ticking the ${tied.kind} "${tied.text}" counts as doing it.` : 'Marked day by day.') : `Counted from ${fromLog(habit)} in the health log.`) +
          (habit.practice ? ' A day with five minutes of practice on the Guitar screen counts too.' : '') +
          (endOf(habit) ? ` It ends by itself ${endWords(endOf(habit)!)}.` : ''),
      };
    });
  },

  /** Every habit as text. */
  detail(): string {
    const all = habits.rows();
    if (all.length === 0) return 'No habits are tracked. set_habit starts tracking one.';
    return [
      `Today is ${dayKey()}. Strength is out of 100 and weighted towards the recent weeks, so a missed day dips it and does not reset it: under 20 is new, from 20 forming, from 50 steady, from 80 strong. Rising or slipping is against a week ago.`,
      ...all.map((row) => `- ${row.about}`),
    ].join('\n');
  },

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
