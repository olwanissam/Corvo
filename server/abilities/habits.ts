import { HABIT_SOURCES } from '../../src/core/items.ts';
import { HABIT_ICONS } from '../../src/core/items.ts';
import { dayKey } from '../../src/core/items.ts';
import { clip } from '../activity.ts';
import { HabitError, habits } from '../habits.ts';
import { habitWords } from '../../src/core/strength.ts';
import { type Turn, type Outcome, type Row, type Ability, type Tool, problem, text } from './kit.ts';

const tools: Tool[] = [
  {
    name: 'log_habit',
    description:
      "Mark one of the user's habits as done on a day when they say they did it (\"I practised guitar\", \"did my Duolingo yesterday\"), including in passing, or as not done to put a mistake right. The habits and their ids are in the current state. A habit counted from the health log is not marked here: log the workout or the cardio with log_health and it counts by itself.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD when it was not today; otherwise leave it out.' },
        done: { type: 'boolean', description: 'false takes the day back. Leave out to mark it done.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_habit',
    description:
      "Start tracking a habit, change one, or stop tracking one, when the user asks (\"track reading three times a week\", \"make guitar five days a week\", \"stop tracking Duolingo\"). Without id it adds one: give its name in a word or two, days_a_week and the icon that fits best. With id it changes only what you give. counts says where its days come from and is set once: own, the usual, for a habit marked day by day; workouts or cardio for one read from the health log, whose target is the one on the Health screen. item_id ties it to a reminder or task of theirs, so that ticking that off counts as doing the habit; null unties it. remove: true stops tracking it and drops its days.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        days_a_week: { type: 'integer' },
        icon: { type: 'string', enum: [...HABIT_ICONS] },
        counts: { type: 'string', enum: [...HABIT_SOURCES] },
        item_id: { type: ['string', 'null'] },
        guitar_practice: { type: 'boolean', description: 'True makes a day with five minutes of practice on the Guitar screen count as a day done; false stops that.' },
        until: { type: ['string', 'null'], description: 'For a habit that is to stop by itself: its last day as YYYY-MM-DD ("track cold showers until the end of January"). After that day it stops being tracked. Null takes the last day off. Leave out otherwise.' },
        times: { type: ['integer', 'null'], description: 'For a habit that is to stop by itself after being done on a number of days, counted from the day the number is first set ("do it thirty times and then stop"). Null or 0 takes that off. Leave out otherwise.' },
        remove: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_habits',
    description:
      'Every habit on the Habits screen as text: its strength out of 100 and its level (new, forming, steady, strong), whether it is rising or slipping, this week against its target, and the four weeks before. Call it when the user asks how their habits are going, or which are solid and which are slipping, and the lines in the current state do not answer it.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  const { origin } = turn;

  if (name === 'log_habit' || name === 'set_habit' || name === 'get_habits') {
    await habits.ready;
    try {
      if (name === 'get_habits') return { content: habits.detail() };
      if (name === 'log_habit') {
        const now = habits.mark(text(args.id) ?? '', { day: text(args.date), done: args.done }, origin);
        return { content: `${now.habit.name} is marked as ${args.done === false ? 'not done' : 'done'} ${text(args.date) && text(args.date) !== dayKey() ? `on ${text(args.date)}` : 'today'}. It now stands at: ${habitWords(now)}.` };
      }
      const id = text(args.id);
      if (args.remove === true) {
        const removed = id ? habits.remove(id) : null;
        return removed ? { content: `${removed.name} is no longer tracked. Its ring is gone from the screen.` } : problem(`No habit has the id ${JSON.stringify(args.id)}. The current state lists the habits with their ids.`);
      }
      const given = { name: args.name, icon: args.icon, target: args.days_a_week, source: args.counts, item: args.item_id, practice: args.guitar_practice ?? undefined, until: args.until, times: args.times };
      const habit = id ? habits.change(id, given) : habits.add(given);
      return { content: `${id ? 'Changed' : 'Now tracking'} [${habit.id}] ${habit.name}: ${habitWords(habits.now(habit.id))}. ${id ? '' : 'Its ring is on the screen beside the heart, and its calendar is on the Habits screen.'}`.trim() };
    } catch (error) {
      if (error instanceof HabitError) return problem(error.message);
      throw error;
    }
  }

  return undefined;
}

async function habitsRows(): Promise<Row[]> {
  await habits.ready;
  return habits.rows().map((row) => ({ ...row, about: clip(row.about, 500) }));
}

/** The user's habits and how strong each one is. */
export const habitsAbility: Ability = {
  id: 'habits',
  tools,
  run,
  state: () => ({ habits: habits.describe() }),
  rows: { habits: habitsRows },
};
