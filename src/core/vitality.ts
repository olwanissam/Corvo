import { WEEKDAYS, dayKey, type Health, type HealthEntry, type Item, type Muscle } from './items.ts';

/**
 * The arithmetic behind the Health screen: the week's training, how
 * faithfully each medication is taken, where the weight is heading, which
 * muscles were trained lately, and the one score that sums it up. It is
 * shared by the browser, which draws it, and the server, which tells the
 * assistant the same figures, so it must stay free of anything specific to
 * either.
 */

type Of<K extends HealthEntry['kind']> = Extract<HealthEntry, { kind: K }>;

const DAY_MS = 86_400_000;
const noon = (day: string) => new Date(`${day}T12:00`);
/** The day `by` days after this one (before it, when negative). */
export const dayAfter = (day: string, by: number) => {
  const date = noon(day);
  date.setDate(date.getDate() + by);
  return dayKey(date);
};
/** How many days `to` is after `from`. */
export const daysBetween = (from: string, to: string) => Math.round((noon(to).getTime() - noon(from).getTime()) / DAY_MS);
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const round1 = (value: number) => Math.round(value * 10) / 10;

export const entriesOf = <K extends HealthEntry['kind']>(health: Health, kind: K) =>
  (health.entries.filter((entry) => entry.kind === kind) as Of<K>[]).sort((a, b) => a.day.localeCompare(b.day));

/**
 * The day the week starts on, 0 for Sunday to 6 for Saturday. Saturday: the
 * user's week runs Saturday to Friday, so a training week, a habit's week and
 * the calendars are all counted from there. Change this one number to move it.
 */
export const WEEK_STARTS = 6;
/** The seven days by name, in the order the week runs. */
export const WEEK_DAYS = Array.from({ length: 7 }, (_, index) => WEEKDAYS[(WEEK_STARTS + index) % 7]);
/** The first day of the week `day` is in. */
export const weekStart = (day: string) => dayAfter(day, -((noon(day).getDay() - WEEK_STARTS + 7) % 7));

/** This week's training: which of its seven days had a workout, against the target. */
export function gymWeek(health: Health, today = dayKey()) {
  const start = weekStart(today);
  const trained = new Set(entriesOf(health, 'workout').map((entry) => entry.day));
  const days = Array.from({ length: 7 }, (_, index) => trained.has(dayAfter(start, index)));
  return { done: days.filter(Boolean).length, target: health.profile.gymTarget, days, today: daysBetween(start, today) };
}

/** How many days the medication figures look back over. */
export const ADHERENCE_DAYS = 14;

export interface Adherence {
  id: string;
  name: string;
  /** Days taken, out of the days that count. */
  taken: number;
  of: number;
  /** The last `ADHERENCE_DAYS` days, oldest first: taken, missed, or null for a day that does not count (before it was kept track of, or today while it is still to be taken). */
  days: (boolean | null)[];
}

/** For each medication, how many of the last two weeks it was taken on. */
export function adherence(health: Health, medications: Item[], today = dayKey()): Adherence[] {
  return medications.map((medication) => {
    const since = health.since[medication.id] ?? today;
    const days = Array.from({ length: ADHERENCE_DAYS }, (_, index) => {
      const day = dayAfter(today, index - ADHERENCE_DAYS + 1);
      if (day < since) return null;
      const took = health.taken[day]?.includes(medication.id) ?? false;
      return day === today && !took ? null : took;
    });
    return { id: medication.id, name: medication.text, taken: days.filter((day) => day === true).length, of: days.filter((day) => day !== null).length, days };
  });
}

export interface WeightNow {
  kg: number;
  day: string;
  /** Body mass index, when the height is known. */
  bmi?: number;
  /** The change since the weight of about four weeks before, when there is an earlier one. */
  change?: { kg: number; days: number };
}

/** The healthy range of the body mass index. */
export const BMI_RANGE = [18.5, 25] as const;
export const bmiWord = (bmi: number) => (bmi < BMI_RANGE[0] ? 'under the healthy range' : bmi < BMI_RANGE[1] ? 'in the healthy range' : bmi < 30 ? 'a little over the healthy range' : 'over the healthy range');

/** The latest weight, with what it has done over the last four weeks. */
export function weightNow(health: Health): WeightNow | null {
  const weights = entriesOf(health, 'weight');
  const latest = weights.at(-1);
  if (!latest) return null;
  const from = dayAfter(latest.day, -28);
  const earlier = weights.find((entry) => entry.day >= from && entry.day < latest.day) ?? weights.at(-2);
  const metres = (health.profile.heightCm ?? 0) / 100;
  return {
    kg: latest.kg,
    day: latest.day,
    ...(metres > 0 && { bmi: round1(latest.kg / metres ** 2) }),
    ...(earlier && { change: { kg: round1(latest.kg - earlier.kg), days: daysBetween(earlier.day, latest.day) } }),
  };
}

/** How long a trained muscle stays lit on the body map. */
export const GLOW_DAYS = 5;

/** How lately each muscle was trained: 1 for today, fading to nothing after `GLOW_DAYS` days. */
export function muscleGlow(health: Health, today = dayKey()): Partial<Record<Muscle, number>> {
  const glow: Partial<Record<Muscle, number>> = {};
  for (const workout of entriesOf(health, 'workout')) {
    const ago = daysBetween(workout.day, today);
    if (ago < 0 || ago >= GLOW_DAYS) continue;
    for (const muscle of workout.muscles) glow[muscle] = Math.max(glow[muscle] ?? 0, 1 - ago / GLOW_DAYS);
  }
  return glow;
}

/** How far a cardio session went, in km, or null when its speed was not said. */
export const distance = (session: Of<'cardio'>) => (session.speed ? round1((session.minutes * session.speed) / 60) : null);

/** A session at this pace or faster is a run. Slower, or with no pace said, it is a walk: it counts as cardio, and is never held against a run. */
export const RUN_KMH = 6;

/** One day's cardio, added up: a run, the walk after it and the walk to the gym are one day's work, not three sessions to compare. */
export interface CardioDay {
  day: string;
  /** Every minute of cardio that day. */
  minutes: number;
  /** The minutes of it that were run. */
  runMinutes: number;
  /** The pace of the running in km/h, averaged over its minutes. */
  speed?: number;
  /** How far the running went, in km. */
  km?: number;
}

export function cardioDays(health: Health): CardioDay[] {
  const days = new Map<string, { minutes: number; runMinutes: number; km: number }>();
  for (const session of entriesOf(health, 'cardio')) {
    const day = days.get(session.day) ?? { minutes: 0, runMinutes: 0, km: 0 };
    day.minutes += session.minutes;
    if ((session.speed ?? 0) >= RUN_KMH) {
      day.runMinutes += session.minutes;
      day.km += (session.minutes * session.speed!) / 60;
    }
    days.set(session.day, day);
  }
  return [...days].map(([day, { minutes, runMinutes, km }]) => ({
    day,
    minutes: round1(minutes),
    runMinutes: round1(runMinutes),
    ...(runMinutes > 0 && { speed: round1((km / runMinutes) * 60), km: Math.round(km * 100) / 100 }),
  }));
}

/** A day of cardio in words: "40 minutes of cardio, 10 of them running at 8.5 km/h, 1.4 km". */
export function cardioDayWords(day: CardioDay) {
  const minutes = (count: number) => `${count} ${count === 1 ? 'minute' : 'minutes'}`;
  const ran = day.runMinutes > 0 ? ` at ${day.speed} km/h, ${round1(day.km!)} km` : '';
  if (day.runMinutes === 0) return `${minutes(day.minutes)} of cardio`;
  if (day.runMinutes === day.minutes) return `${minutes(day.minutes)} of running${ran}`;
  return `${minutes(day.minutes)} of cardio, ${day.runMinutes} of them running${ran}`;
}

export type VitalityPart = 'training' | 'cardio' | 'medication' | 'weight';

export interface Vitality {
  /** 0 to 100, or null while there is nothing to go on. */
  score: number | null;
  parts: { key: VitalityPart; label: string; score: number | null; why: string }[];
}

/** How much each part counts for. Parts with nothing to go on are left out and the rest share the whole. */
const WEIGHTS: Record<VitalityPart, number> = { training: 0.35, medication: 0.3, cardio: 0.2, weight: 0.15 };
/** A change of this many kg a week towards the aim earns the weight part full marks, and as much away from it none. */
const KG_A_WEEK = 0.25;

export const vitalityWord = (score: number) => (score >= 80 ? 'Strong' : score >= 60 ? 'Steady' : score >= 40 ? 'Slipping' : 'Low');

/**
 * One figure for how things are going, out of 100, with the four it is made
 * of: training against the weekly target over the last four weeks, cardio
 * (how regular, and whether the runs go further than at the start), the
 * medications taken over the last two weeks, and whether the weight is where
 * it should be or heading there.
 */
export function vitality(health: Health, medications: Item[], today = dayKey()): Vitality {
  const first = health.entries.map((entry) => entry.day).sort()[0];
  /* Judge over the last four weeks, or over as long as anything has been logged when that is less, so that a first week is measured against its share of the target and not a whole one. */
  const span = Math.max(1, Math.min(28, first ? daysBetween(first, today) + 1 : 1));
  const from = dayAfter(today, 1 - span);
  const within = (entry: { day: string }) => entry.day >= from && entry.day <= today;
  const each = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;
  const weeks = span / 7;
  const over = span === 28 ? 'the last four weeks' : span === 1 ? 'the one day logged so far' : `the ${span} days logged so far`;

  const workouts = entriesOf(health, 'workout');
  const trained = new Set(workouts.filter(within).map((entry) => entry.day)).size;
  const training =
    workouts.length === 0
      ? { score: null, why: 'No training logged yet.' }
      : { score: clamp(trained / (health.profile.gymTarget * weeks)), why: `${each(trained)} of training in ${over}, against ${health.profile.gymTarget} a week.` };

  /* A day's cardio is added up before anything is compared, so a short walk after a run adds to the day and never counts against it. */
  const active = cardioDays(health);
  let cardio: { score: number | null; why: string } = { score: null, why: 'No cardio logged yet.' };
  if (active.length > 0) {
    const days = active.filter(within).length;
    const regular = health.profile.cardioTarget > 0 ? clamp(days / (health.profile.cardioTarget * weeks)) : 1;
    /* Progress is how far the runs go against the first day with one. Walks leave it alone; with no runs at all, it is the day's minutes. */
    const ran = active.filter((day) => day.runMinutes > 0);
    const measured = ran.length > 0 ? ran : active;
    const reach = (day: CardioDay) => (ran.length > 0 ? day.km! : day.minutes);
    const recent = measured.slice(-3);
    const ratio = recent.reduce((sum, day) => sum + reach(day), 0) / recent.length / reach(measured[0]);
    const progress = measured.length === 1 ? 0.5 : clamp((ratio - 0.8) / 0.4);
    cardio = {
      score: 0.6 * regular + 0.4 * progress,
      why: `${each(days)} with cardio in ${over}, against ${health.profile.cardioTarget} a week${measured.length > 1 ? `; lately ${ran.length > 0 ? 'the runs go' : 'the minutes are'} ${Math.round(ratio * 100)}% of the first day's` : ''}.`,
    };
  }

  const counted = adherence(health, medications, today).filter((entry) => entry.of > 0);
  const taken = counted.reduce((sum, entry) => sum + entry.taken, 0);
  const due = counted.reduce((sum, entry) => sum + entry.of, 0);
  const medication = due === 0 ? { score: null, why: medications.length ? 'Counted from tomorrow.' : 'No medications on the board.' } : { score: taken / due, why: `${taken} of ${due} doses taken in the last two weeks.` };

  let weight: { score: number | null; why: string } = { score: null, why: 'No weight logged yet.' };
  const now = weightNow(health);
  if (now) {
    const metres = (health.profile.heightCm ?? 0) / 100;
    const goal = health.profile.goalKg;
    const range = goal ? [goal - 1, goal + 1] : metres > 0 ? [BMI_RANGE[0] * metres ** 2, BMI_RANGE[1] * metres ** 2] : null;
    const aim = goal ? `the goal of ${goal} kg` : 'the healthy range for the height';
    if (!range) weight = { score: null, why: 'Needs a height or a goal weight to judge by.' };
    else if (now.kg >= range[0] && now.kg <= range[1]) weight = { score: 1, why: `${now.kg} kg, ${goal ? `within a kilo of ${aim}` : `in ${aim}`}.` };
    else if (!now.change || now.change.days < 7) weight = { score: null, why: `${now.kg} kg, outside ${aim}; a second weight a week or more apart shows which way it is heading.` };
    else {
      const towards = (now.change.kg / (now.change.days / 7)) * (now.kg > range[1] ? -1 : 1);
      weight = { score: clamp(0.5 + towards / (2 * KG_A_WEEK)), why: `${now.kg} kg, outside ${aim} and ${Math.abs(towards) < 0.05 ? 'holding still' : towards > 0 ? 'heading towards it' : 'heading away from it'}.` };
    }
  }

  const found = { training, cardio, medication, weight };
  const labels: Record<VitalityPart, string> = { training: 'Training', medication: 'Medication', cardio: 'Cardio', weight: 'Weight' };
  const parts = (Object.keys(WEIGHTS) as VitalityPart[]).map((key) => ({ key, label: labels[key], score: found[key].score === null ? null : Math.round(found[key].score * 100), why: found[key].why }));
  const scored = parts.filter((part) => part.score !== null);
  const share = scored.reduce((sum, part) => sum + WEIGHTS[part.key], 0);
  return { score: scored.length === 0 ? null : Math.round(scored.reduce((sum, part) => sum + (part.score ?? 0) * WEIGHTS[part.key], 0) / share), parts };
}

/** One logged entry in words: "trained chest and triceps", "20 minutes of cardio at 9 km/h", "weighed 74.5 kg". */
export function entryWords(entry: HealthEntry) {
  if (entry.kind === 'weight') return `weighed ${entry.kg} kg`;
  if (entry.kind === 'cardio') return `${entry.minutes} ${entry.minutes === 1 ? 'minute' : 'minutes'} of ${entry.note || 'cardio'}${entry.speed ? ` at ${entry.speed} km/h` : ''}`;
  const muscles = entry.muscles.length > 1 ? `${entry.muscles.slice(0, -1).join(', ')} and ${entry.muscles.at(-1)}` : entry.muscles[0];
  return `trained${muscles ? ` ${muscles}` : ''}${entry.note ? ` (${entry.note})` : ''}`;
}
