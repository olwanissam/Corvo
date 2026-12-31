import { dayKey, type Ending, type Habit, type Habits, type Health } from './items.ts';
import { dayAfter, daysBetween, weekStart } from './vitality.ts';

/**
 * The arithmetic behind the habit rings: which days a habit was done on,
 * how strong it is, and whether it is rising or slipping. It is shared by
 * the browser, which draws it, and the server, which tells the assistant the
 * same figures, so it must stay free of anything specific to either.
 *
 * Strength is not a streak. Each day the habit is done lifts it a little
 * and each day it falls behind lowers it a little, with the recent weeks
 * counting most, so one missed day dips it and a long lapse wears it away.
 * It follows the scoring of Loop Habit Tracker: an average that forgets by
 * half about every two weeks for a daily habit, and more slowly for one done
 * less often. Doing the habit never lowers it.
 */

export const LEVELS = ['new', 'forming', 'steady', 'strong'] as const;
export type Level = (typeof LEVELS)[number];
export const levelOf = (score: number): Level => (score >= 80 ? 'strong' : score >= 50 ? 'steady' : score >= 20 ? 'forming' : 'new');

export type Trend = 'rising' | 'holding' | 'slipping';
/** How many points the strength must move in a week to be called rising or slipping. */
const TREND_POINTS = 2;
/** The furthest back the strength looks; what came before no longer moves it. */
const MOST_DAYS = 400;
/** How many weeks the calendar on the Habits screen shows. */
export const CALENDAR_WEEKS = 10;

/** Days a week the habit aims for. One read from the health log aims for the target set on the Health screen. */
export const habitTarget = (habit: Habit, health: Health | null) => {
  const target = habit.source === 'workouts' ? health?.profile.gymTarget : habit.source === 'cardio' ? health?.profile.cardioTarget : habit.target;
  return Math.max(1, Math.min(7, Math.round(target ?? habit.target)));
};

/** The days the habit was done on. */
export function habitDays(habit: Habit, habits: Habits, health: Health | null): Set<string> {
  if (habit.source === 'own') return new Set(habits.done[habit.id] ?? []);
  const kind = habit.source === 'workouts' ? 'workout' : 'cardio';
  return new Set((health?.entries ?? []).filter((entry) => entry.kind === kind).map((entry) => entry.day));
}

/**
 * The strength, 0 to 1, as it stood at the end of `upTo`.
 *
 * A day the habit was done on is worth 1. A day it was not is worth what the
 * seven days ending on it earn: all of 1 when they hold as many days done as
 * the target asks (a day of rest that was due), nothing when the target is
 * every day, and in between a share chosen so that keeping to half the target
 * settles at half the strength. In a first week not yet seven days long, the
 * target is that week's share of it.
 */
function strengthOn(done: Set<number>, target: number, upTo: number) {
  const keep = 0.5 ** (Math.sqrt(target / 7) / 13);
  let score = 0;
  for (let day = Math.max(0, upTo - MOST_DAYS); day <= upTo; day++) {
    let worth = 1;
    if (!done.has(day)) {
      let count = 0;
      for (let back = 1; back < 7; back++) if (done.has(day - back)) count++;
      const pace = Math.min(1, count / ((target * Math.min(7, day + 1)) / 7));
      worth = (pace * (7 - target)) / (7 - pace * target);
    }
    score = score * keep + worth * (1 - keep);
  }
  return score;
}

/** How a habit stands today. */
export interface HabitNow {
  habit: Habit;
  /** Days a week it aims for. */
  target: number;
  days: Set<string>;
  /** The first day that counts: the day it was first tracked, or the first day done when that is earlier. */
  since: string;
  /** Strength out of 100. */
  score: number;
  level: Level;
  /** Against a week ago; null until there is more than a week to go on. */
  trend: Trend | null;
  doneToday: boolean;
  /** This week, from the day the week starts on (see `WEEK_STARTS`): the days done, and which of the seven today is. */
  week: { done: number; days: boolean[]; today: number };
  /** When it stops by itself, with how far along it is; absent when it goes on until it is removed. */
  ends?: Ending;
}

/** A habit's ending with how far along it is: the days done since the number was set. Undefined when it has none. */
export function habitEnding(habit: Habit, days: Set<string>): Ending | undefined {
  if (!habit.ends) return undefined;
  const { on, after, from } = habit.ends;
  if (after === undefined) return on ? { on } : undefined;
  return { ...(on && { on }), after, done: [...days].filter((day) => day >= (from ?? habit.since)).length };
}

export function habitNow(habit: Habit, habits: Habits, health: Health | null, today = dayKey()): HabitNow {
  const days = habitDays(habit, habits, health);
  const target = habitTarget(habit, health);
  const first = [...days].sort()[0];
  const since = first && first < habit.since ? first : habit.since;
  const done = new Set([...days].filter((day) => day >= since && day <= today).map((day) => daysBetween(since, day)));
  const doneToday = days.has(today);
  /* Today counts once it is done; until then it is still to come, and the strength stands as it did last night. */
  const last = daysBetween(since, today) - (doneToday ? 0 : 1);
  const score = last < 0 ? 0 : strengthOn(done, target, last);
  const before = last < 7 ? null : strengthOn(done, target, last - 7);
  const moved = before === null ? 0 : (score - before) * 100;
  const start = weekStart(today);
  const week = Array.from({ length: 7 }, (_, index) => days.has(dayAfter(start, index)));
  return {
    habit,
    target,
    days,
    since,
    score: Math.round(score * 100),
    level: levelOf(score * 100),
    trend: before === null ? null : moved >= TREND_POINTS ? 'rising' : moved <= -TREND_POINTS ? 'slipping' : 'holding',
    doneToday,
    week: { done: week.filter(Boolean).length, days: week, today: daysBetween(start, today) },
    ...(habitEnding(habit, days) && { ends: habitEnding(habit, days) }),
  };
}

/** One day on the calendar: done, not done, or outside what counts (before the habit was tracked, or still to come). */
export type CalendarDay = { day: string; state: 'done' | 'open' | 'out' };

/** The last `CALENDAR_WEEKS` weeks ending with this one, a week at a time from its first day. */
export function habitCalendar(now: HabitNow, today = dayKey()): CalendarDay[][] {
  const first = dayAfter(weekStart(today), -7 * (CALENDAR_WEEKS - 1));
  return Array.from({ length: CALENDAR_WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (_, index) => {
      const day = dayAfter(first, week * 7 + index);
      return { day, state: now.days.has(day) ? ('done' as const) : day > today || day < now.since ? ('out' as const) : ('open' as const) };
    }),
  );
}

/** How many of each of the last `count` whole weeks' days were done, oldest first, ending with last week. */
export function weeksBefore(now: HabitNow, count: number, today = dayKey()): number[] {
  const start = weekStart(today);
  return Array.from({ length: count }, (_, index) => {
    const from = dayAfter(start, -7 * (count - index));
    return Array.from({ length: 7 }, (_, day) => now.days.has(dayAfter(from, day))).filter(Boolean).length;
  });
}

/** "forming, 34 of 100, rising; done today; 3 of 4 days this week". */
export function habitWords(now: HabitNow) {
  return `${now.level}, ${now.score} of 100${now.trend ? `, ${now.trend}` : ''}; ${now.doneToday ? 'done today' : 'not done today'}; ${now.week.done} of ${now.target} ${now.target === 1 ? 'day' : 'days'} this week`;
}
