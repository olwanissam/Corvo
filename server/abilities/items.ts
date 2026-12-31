import { SWITCHABLE, featureName, isSwitchable } from '../../src/core/abilities.ts';
import { habits } from '../habits.ts';
import { switchedOn } from '../settings.ts';
import { ties } from '../ties.ts';
import { describeItems } from '../../src/core/items.ts';
import { KINDS, clockTimes, dayKey, dosesOf, endProblem, ending, isClock, isDay, isDone, timesInWords, withDoseTimes, type Kind, BIN_DAYS } from '../../src/core/items.ts';
import { calendarConnected } from '../calendar.ts';
import { store, type ItemPatch } from '../store.ts';
import { clip } from '../activity.ts';
import { PARTS } from '../../src/core/sections.ts';
import { type Turn, type Outcome, type Row, type Ability, type Tool, problem, unknownId, text } from './kit.ts';

/**
 * The times in what a medication's `time` was given as: null when it is one
 * time or none, the times when it is several ("08:00, 22:00"), and 'bad'
 * when it is several and one of them is not a time.
 */
function timesGiven(value: unknown): string[] | 'bad' | null {
  if (typeof value !== 'string' || !/[,;]|\band\b/.test(value)) return null;
  const parts = value.split(/[,;]|\band\b/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  if (!parts.every(isClock)) return 'bad';
  return clockTimes(parts).length > 1 ? clockTimes(parts) : null;
}

const tools: Tool[] = [
  {
    name: 'add_item',
    description:
      "Start keeping track of something for the user. Call this whenever the user tells you about a medication they take, something they need to do, or something they want to be reminded of, even when they mention it in passing rather than asking you to record it. Use kind 'medication' for anything taken daily, 'task' for something to get done, and 'reminder' for something tied to a moment in the day. Call it once per item when the user mentions several.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: KINDS },
        text: {
          type: 'string',
          description: "A short label as it should read on the card, such as 'Vitamin D' or 'Call the bank'.",
        },
        time: {
          type: ['string', 'null'],
          description: "Time of day in 24-hour HH:MM, such as '09:00', or null when the user gave none. Tasks have no time. A medication taken more than once a day is one item, not several: give all its times separated by commas, such as '08:00, 22:00', and each becomes a dose that is ticked off by itself.",
        },
        date: {
          type: ['string', 'null'],
          description: "Tasks and reminders only: the day it is for as YYYY-MM-DD when that is not today, such as tomorrow's date for 'tomorrow at three'. Null for today or for no particular day. Medications repeat daily and have no date.",
        },
        repeat: {
          type: 'string',
          enum: ['none', 'daily', 'weekly'],
          description: "Tasks and reminders: 'daily' when it should come back every day, 'weekly' when it recurs on one day of the week, in which case give `date` as the next day it falls on. 'none' for a one-off. Medications always repeat daily, so use 'none' for them.",
        },
        important: { type: ['boolean', 'null'], description: 'Tasks only: true when the user stresses that it matters.' },
        until: {
          type: ['string', 'null'],
          description: "For something that is to stop by itself: its last day as YYYY-MM-DD, such as the last day of a course of tablets or 'every morning until Friday'. After that day it comes off the list by itself. Null when it goes on until it is removed.",
        },
        times: {
          type: ['integer', 'null'],
          description: 'For a medication, or a task or reminder that repeats, which is to stop after being done a number of times: that number in all, such as 20 for a box of twenty tablets (each dose of a medication taken several times a day counts as one). It comes off the list once that many are ticked. Give it together with `until` when the user says both, and whichever comes first ends it. Null when there is no such number.',
        },
      },
      required: ['kind', 'text', 'time', 'date', 'repeat', 'important', 'until', 'times'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_item',
    description:
      "Change an item you already track, identified by the id shown in square brackets in the current state. Use it to tick something off when the user says they did it or took it (done: true), to undo that (done: false), or to change its wording, time or importance. Pass null for every field that should stay as it is. A medication listed with several doses a day is ticked one dose at a time: say which with `dose`.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        text: { type: ['string', 'null'] },
        time: {
          type: ['string', 'null'],
          description: "24-hour HH:MM to set the time, an empty string to remove it, null to leave it unchanged. For a medication, several times separated by commas ('08:00, 22:00') make it one item with a dose at each; a single time makes it once a day again.",
        },
        date: {
          type: ['string', 'null'],
          description: 'YYYY-MM-DD to move it to that day, an empty string to remove the date, null to leave it unchanged.',
        },
        repeat: {
          type: 'string',
          enum: ['unchanged', 'none', 'daily', 'weekly'],
          description: "Change how it repeats. For 'weekly', also give `date` as a day it falls on.",
        },
        important: { type: ['boolean', 'null'] },
        done: { type: ['boolean', 'null'] },
        dose: {
          type: ['string', 'null'],
          description: "Only for a medication with several doses a day: the HH:MM of the dose that `done` is about, as listed in the current state. Null for anything else, and null with `done` when the user means every dose of the day.",
        },
        until: {
          type: ['string', 'null'],
          description: 'YYYY-MM-DD to make that its last day, after which it comes off the list by itself; an empty string to take the last day off; null to leave it unchanged.',
        },
        times: {
          type: ['integer', 'null'],
          description: 'A number to make it stop by itself after being done that many times in all (what is already counted stays counted); 0 to take that off; null to leave it unchanged.',
        },
      },
      required: ['id', 'text', 'time', 'date', 'repeat', 'important', 'done', 'dose', 'until', 'times'],
      additionalProperties: false,
    },
  },
  {
    name: 'tie_to_feature',
    description:
      'Say which feature a reminder, a task or a habit belongs to, so that it is put away while that feature is switched off on the Settings screen and comes back with it. Most are tied by themselves: by their words (a reminder to practise the guitar belongs to guitar) or by what they are (the follow-up of a job application, a task from the plan of an idea). Call this when one that plainly belongs to a feature was not tied, or with none when one was put away that the user wants kept in view whatever its words say. Medications are never tied.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of the reminder, task or habit.' },
        feature: { type: 'string', enum: [...SWITCHABLE.map((entry) => entry.id), 'none'] },
      },
      required: ['id', 'feature'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_item',
    description:
      'Stop tracking an item entirely, identified by its id. Use this when the user no longer wants it on the list, not when they have simply finished it; for that, mark it done with update_item.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  const { origin } = turn;

  if (name === 'add_item') {
    const text = typeof args.text === 'string' ? args.text.trim() : '';
    if (!KINDS.includes(args.kind as Kind) || !text) return problem('add_item needs a kind and a non-empty text.');
    const kind = args.kind as Kind;
    /* A medication taken more than once a day comes with its times in one string. */
    const times = kind === 'medication' ? timesGiven(args.time) : null;
    if (times === 'bad') return problem("Each time must be 24-hour HH:MM, with commas between several, such as '08:00, 22:00'.");
    if (!times && args.time != null && !isClock(args.time)) return problem('time must be 24-hour HH:MM, or null.');
    if (args.date != null && !isDay(args.date)) return problem('date must be YYYY-MM-DD, or null.');
    const repeat = kind !== 'medication' && (args.repeat === 'daily' || args.repeat === 'weekly') ? args.repeat : undefined;
    const asked = { ...(args.until != null && args.until !== '' && { on: args.until }), ...(args.times != null && args.times !== 0 && { after: args.times }) };
    const wrong = Object.keys(asked).length > 0 ? endProblem({ kind, repeat }, asked) : null;
    if (wrong) return problem(wrong);
    const item = store.add(
      {
        kind,
        text,
        time: kind !== 'task' && isClock(args.time) ? args.time : undefined,
        ...(times && { times }),
        /* A repeating item has no single date; a weekly one keeps the weekday of the date given. */
        date: kind !== 'medication' && !repeat && isDay(args.date) && args.date !== dayKey() ? args.date : undefined,
        repeat,
        weekday: repeat === 'weekly' ? new Date(`${isDay(args.date) ? args.date : dayKey()}T12:00`).getDay() : undefined,
        important: kind === 'task' && args.important === true ? true : undefined,
        ends: ending(asked),
      },
      origin,
    );
    const off = ties.keptInView(item);
    return { content: JSON.stringify(item) + (off ? `\nIts words belong to ${featureName(off)}, which is switched off. It was just asked for, so it stays in view; tie_to_feature puts it away with ${featureName(off)} if that is what the user wants.` : '') };
  }

  if (name === 'tie_to_feature') {
    const id = text(args.id);
    const said = args.feature;
    if (said !== 'none' && !isSwitchable(said)) return problem(`feature must be one of: ${SWITCHABLE.map((entry) => entry.id).join(', ')}, or none.`);
    const item = store.list().find((other) => other.id === id);
    const habit = item ? undefined : habits.get().habits.find((other) => other.id === id);
    if (!item && !habit) return problem(`No reminder, task or habit has the id ${JSON.stringify(id)}.`);
    if (item?.kind === 'medication') return problem('A medication is never tied to a feature: it is not put away by a switch.');
    ties.say(id!, said);
    const what = item ? `the ${item.kind} ${JSON.stringify(item.text)}` : `the habit ${JSON.stringify(habit!.name)}`;
    if (said === 'none') return { content: `Untied ${what}: it belongs to no feature now and stays in view whatever is switched off.` };
    return { content: `Tied ${what} to ${featureName(said)}. ${switchedOn(said) ? `${featureName(said)} is on, so it stays in view; it is put away whenever ${featureName(said)} is switched off.` : `${featureName(said)} is switched off, so it is put away now and comes back when ${featureName(said)} is switched on.`}` };
  }

  if (name === 'update_item') {
    const patch: ItemPatch = {};
    if (typeof args.text === 'string' && args.text.trim()) patch.text = args.text.trim();
    const current = store.list().find((item) => item.id === String(args.id));
    const times = current?.kind === 'medication' ? timesGiven(args.time) : null;
    if (times === 'bad') return problem("Each time must be 24-hour HH:MM, with commas between several, such as '08:00, 22:00'.");
    if (args.time === '') patch.time = undefined;
    else if (times && current) patch.doses = withDoseTimes(current, times).doses;
    else if (args.time != null) {
      if (!isClock(args.time)) return problem('time must be 24-hour HH:MM, an empty string, or null.');
      patch.time = args.time;
    }
    /* One dose of several: ticked by itself, after whatever else was asked for. */
    const dose = typeof args.dose === 'string' && args.dose.trim() ? args.dose.trim() : null;
    if (dose && typeof args.done === 'boolean') {
      const doses = current ? dosesOf(patch.doses ? { ...current, doses: patch.doses } : current).map((entry) => entry.time) : [];
      if (!current) return unknownId(args.id);
      if (doses.length === 0) return problem(`${JSON.stringify(current.text)} has no separate doses, so leave dose as null to tick it off.`);
      if (!doses.includes(dose)) return problem(`${JSON.stringify(current.text)} has no dose at ${dose}. Its doses are at ${timesInWords(doses)}.`);
      if (Object.keys(patch).length > 0 || typeof args.important === 'boolean') {
        if (typeof args.important === 'boolean') patch.important = args.important;
        store.update(current.id, patch, origin);
      }
      const ticked = store.tick(current.id, dose, args.done, origin);
      return ticked ? { content: JSON.stringify(ticked) } : unknownId(args.id);
    }
    if (args.date === '') patch.date = undefined;
    else if (args.date != null) {
      if (!isDay(args.date)) return problem('date must be YYYY-MM-DD, an empty string, or null.');
      patch.date = args.date === dayKey() ? undefined : args.date;
    }
    if (args.repeat === 'none') Object.assign(patch, { repeat: undefined, weekday: undefined });
    if (args.repeat === 'daily') Object.assign(patch, { repeat: 'daily', weekday: undefined, date: undefined });
    if (args.repeat === 'weekly') {
      const anchor = isDay(args.date) ? args.date : dayKey();
      Object.assign(patch, { repeat: 'weekly', weekday: new Date(`${anchor}T12:00`).getDay(), date: undefined });
    }
    if (typeof args.important === 'boolean') patch.important = args.important;
    if (typeof args.done === 'boolean') patch.doneOn = args.done ? dayKey() : undefined;
    /* When it stops by itself: each of the two is set, taken off or left alone, and what has been counted stays counted. */
    if (current && (args.until != null || args.times != null)) {
      const next = {
        on: args.until === '' ? undefined : (args.until ?? current.ends?.on),
        after: args.times === 0 ? undefined : (args.times ?? current.ends?.after),
      };
      const asked = { ...(next.on != null && { on: next.on }), ...(next.after != null && { after: next.after }) };
      if (Object.keys(asked).length === 0) patch.ends = undefined;
      else {
        const repeat = 'repeat' in patch ? patch.repeat : current.repeat;
        /* A last day already behind is only a problem when it is the one being set. */
        const setting = args.until != null && args.until !== '';
        const wrong = setting ? endProblem({ kind: current.kind, repeat }, asked) : next.after != null ? endProblem({ kind: current.kind, repeat }, { after: next.after }) : null;
        if (wrong) return problem(wrong);
        patch.ends = ending({ ...asked, done: current.ends?.done });
      }
    }
    const item = store.update(String(args.id), patch, origin);
    return item ? { content: JSON.stringify(item) } : unknownId(args.id);
  }

  if (name === 'remove_item') {
    const item = store.remove(String(args.id), origin);
    return item ? { content: `Removed ${JSON.stringify(item.text)}. It is in the recycle bin for ${BIN_DAYS} days, from where it can be put back.` } : unknownId(args.id);
  }

  return undefined;
}

async function todayRows(): Promise<Row[]> {
  const items = store.shown();
  const count = (kind: Kind, one: string, many: string, done: string) => {
    const mine = items.filter((item) => item.kind === kind);
    return mine.length === 0 ? `no ${many} yet` : `${mine.length} ${mine.length === 1 ? one : many}, ${mine.filter(isDone).length} ${done} today`;
  };
  const about: Record<(typeof PARTS.today)[number]['id'], string> = {
    'today-date': 'The date, the time and the weather where they are.',
    'today-calendar': "Today's events from their calendar, then tomorrow's.",
    'today-medication': `The medications to take each day: ${count('medication', 'medication', 'medications', 'taken')}.`,
    'today-task': `Their tasks: ${count('task', 'task', 'tasks', 'done')}.`,
    'today-reminder': `Their reminders: ${count('reminder', 'reminder', 'reminders', 'done')}.`,
  };
  return [
    /* The calendar card is there only once a calendar is connected. */
    ...PARTS.today.filter((part) => part.id !== 'today-calendar' || calendarConnected()).map((part) => ({ id: part.id, name: `the ${part.name} card`, about: `${part.name} card. ${about[part.id]} You know what is on it from what you were told of their day.` })),
    ...items.map((item) => ({ id: item.id, name: `the ${item.kind} ${JSON.stringify(clip(item.text, 80))}`, about: `${item.kind}: ${clip(item.text, 120)}${isDone(item) ? ' (done today)' : ''}`, aside: true as const })),
  ];
}

/** The tasks, reminders and medications of the Today board. Always joined: everything else leans on it. */
export const itemsAbility: Ability = {
  id: 'items',
  tools,
  run,
  instructions: [
    `You keep track of the user's daily medications, tasks and reminders, and of their money. A conversation starts with a current_state block listing everything you track right now, with an id in square brackets before each item. After that a message carries a current_state block only when something has changed, holding just the parts that did; the latest copy of each part is the truth, and earlier copies of it are out of date. The user did not say those blocks. The same items appear on cards on the screen, where the user can also add, tick off and remove them, so the list can change between messages without you doing anything.`,
    `When the user tells you about something to keep track of, whether typed or spoken, record it with your tools right away rather than asking for permission, and do the same when they say they've done or taken something. People mention these things in passing, so listen for them: "I need to call the bank tomorrow morning" is a reminder to record. A task or reminder can repeat every day or every week, which is what to use when the user says every day, daily, each morning, or every Monday; ticking a repeating one off only counts for that day, and it comes back the next time. Anything that is to stop by itself carries its end: a last day (\`until\`), a number of times in all (\`times\`), or both, as with a course of tablets, so many in the box, taken until a given date. You do not remove it when the end comes: it is counted as it is ticked and comes off the list by itself, and the user is told on Telegram. A task with a time, and a task or reminder set for a day, is sent to their phone on Telegram then, so say so when it helps. A task or reminder for another day carries that day's date, so work the date out from the time stamp when the user says tomorrow or names a weekday. Ask a short question only when you can't tell what to record, for example a medication with no hint of when it's taken. After changing something, say what you did in a few words so the user can confirm it by ear. Say that you noted, saved, added, wrote or changed something only when a tool call in this same turn did it and its result says so; words alone change nothing. When a result says that nothing was saved or changed, tell the user that plainly and put it right, and never tell them something is kept when it is not. Answer questions about their day from the current state and never invent items.`,
  ],
  state: () => ({ items: describeItems(store.shown()) }),
  rows: { today: todayRows },
};
