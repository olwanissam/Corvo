import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { featureInWords, isSwitchable, type Switchable, type Tied } from '../src/core/abilities.ts';
import type { Habit, Item } from '../src/core/items.ts';
import { applications } from './applications.ts';
import { habits } from './habits.ts';
import { switchedOn } from './settings.ts';
import { store } from './store.ts';
import { thoughts } from './thoughts.ts';

/**
 * Which feature a reminder, a task or a habit belongs to, so that it can be
 * put away when that feature is switched off and brought back with it. A
 * tie is, in this order: what was said of it by hand (the assistant's
 * `feature` field, kept in data/ties.json), what it plainly is (the
 * follow-up of a job application, a task from the plan of an idea, a habit
 * counted from the health log or from guitar practice), and failing those,
 * what its words say. A medication is never tied to anything: it is not put
 * away by a switch.
 *
 * Putting away is only ever a matter of what is shown and sent. The things
 * themselves stay where they are kept, untouched.
 */

const FILE = fileURLToPath(new URL('../data/ties.json', import.meta.url));

type Said = Switchable | 'none';
let kept: Record<string, Said> | undefined;

function load(): Record<string, Said> {
  if (kept) return kept;
  kept = {};
  try {
    const file = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, unknown>;
    for (const [id, said] of Object.entries(file)) if (said === 'none' || isSwitchable(said)) kept[id] = said;
  } catch {
    /* Nothing said yet. */
  }
  return kept;
}

function feature(item: Item): Switchable | null {
  if (item.kind === 'medication') return null;
  const said = load()[item.id];
  if (said) return said === 'none' ? null : said;
  if (applications.list().some((application) => application.reminderId === item.id)) return 'jobs';
  if (thoughts.list().some((thought) => thought.tasks.some((task) => task.id === item.id))) return 'consider';
  return featureInWords(item.text);
}

function featureOfHabit(habit: Habit): Switchable | null {
  const said = load()[habit.id];
  if (said) return said === 'none' ? null : said;
  if (habit.source !== 'own') return 'health';
  if (habit.practice === 'guitar') return 'guitar';
  const item = habit.item && store.list().find((other) => other.id === habit.item);
  return (item && feature(item)) || featureInWords(habit.name);
}

export const ties = {
  /** The feature an item belongs to, or null. */
  of: feature,
  ofHabit: featureOfHabit,

  /** Whether it is put away just now, because the feature it belongs to is switched off. */
  away: (item: Item) => {
    const its = feature(item);
    return its !== null && !switchedOn(its);
  },
  habitAway: (habit: Habit) => {
    const its = featureOfHabit(habit);
    return its !== null && !switchedOn(its);
  },

  /** The reminders, tasks and habits that belong to a feature, in words for the Settings screen and for the assistant. */
  with(id: Switchable): Tied[] {
    return [
      ...store.list().filter((item) => feature(item) === id).map((item) => ({ id: item.id, kind: item.kind as Tied['kind'], text: item.text })),
      ...habits.get().habits.filter((habit) => featureOfHabit(habit) === id).map((habit) => ({ id: habit.id, kind: 'habit' as const, text: habit.name })),
    ];
  },

  /**
   * For something just added by hand or asked for: were it put away the
   * moment it was made, it would look lost. So when its words belong to a
   * feature that is off, it is kept in view, and the feature is returned
   * for whoever added it to say so.
   */
  keptInView(item: Item): Switchable | null {
    const its = feature(item);
    if (its === null || switchedOn(its)) return null;
    ties.say(item.id, 'none');
    return its;
  },

  /** What was said of it by hand, if anything. */
  said: (id: string): Said | undefined => load()[id],

  /** Say by hand which feature it belongs to, or 'none' for no feature whatever its words say. */
  say(id: string, said: Said) {
    load()[id] = said;
    try {
      mkdirSync(dirname(FILE), { recursive: true });
      writeFileSync(FILE, `${JSON.stringify(load())}\n`);
    } catch (error) {
      console.error('[ties]', error);
    }
  },
};

/* The two lists that are shown and sent from leave out what is put away. */
store.hides(ties.away);
habits.hides(ties.habitAway);
