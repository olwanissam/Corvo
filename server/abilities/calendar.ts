import { describeCalendar } from '../calendar.ts';
import { REPEATS } from '../agenda.ts';
import { isDay } from '../../src/core/items.ts';
import { AgendaError, agenda, eventWords } from '../agenda.ts';
import { eventsBetween, calendarConnected } from '../calendar.ts';
import { type Outcome, type Ability, type Tool, problem } from './kit.ts';

const tools: Tool[] = [
  {
    name: 'get_calendar',
    description:
      "Read the user's calendar for a span of days. The current state already lists today and the next six days, so call this only for dates outside that week, such as 'what do I have on the 28th' or 'am I free next month'. To put something on the calendar or change what is there, use add_event, change_event and remove_event.",
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'First day, YYYY-MM-DD.' },
        to: { type: 'string', description: 'Last day, YYYY-MM-DD, at most 62 days after the first.' },
      },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_event',
    description:
      "Put an event on the user's Google Calendar: an appointment, a meeting, a trip, a birthday, time blocked for something. A thing to be nudged about is a reminder (add_item), not an event. Give the day and, unless it lasts all day, the start time on the user's own clock; with no end it lasts an hour. The result says what was added and names any event it overlaps, which you should tell the user. The same title at the same time is not added twice.",
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'What it is, as it should read on the calendar.' },
        date: { type: 'string', description: 'The day, YYYY-MM-DD.' },
        start: { type: 'string', description: 'Start time, HH:MM on the 24-hour clock. Leave out for an event that lasts all day.' },
        end: { type: 'string', description: 'End time, HH:MM. Leave out for one hour.' },
        location: { type: 'string', description: 'Where it is, if they said.' },
        notes: { type: 'string', description: "Anything to keep in the event's description." },
        repeat: { type: 'string', enum: [...REPEATS], description: 'Only when it is to repeat.' },
      },
      required: ['title', 'date'],
      additionalProperties: false,
    },
  },
  {
    name: 'change_event',
    description:
      "Move or change one event on the user's Google Calendar: another day, other times, a new title or place. Say which event by the day it is on now and words from its title, and by its start time too when two events that day have similar titles; then give only what changes. Moved without a new end, it keeps its length. Of an event that repeats, only the occurrence on that day changes. When the event has guests, Google emails them the change: the first call then changes nothing and tells you to ask the user, and you call again with confirmed true once they say yes.",
    input_schema: {
      type: 'object',
      properties: {
        on: { type: 'string', description: 'The day the event is on now, YYYY-MM-DD.' },
        title: { type: 'string', description: 'Words from its title as it is now.' },
        at: { type: 'string', description: 'The time it starts now, HH:MM. Only needed to tell two similar events apart.' },
        new_title: { type: 'string' },
        new_date: { type: 'string', description: 'YYYY-MM-DD.' },
        new_start: { type: 'string', description: 'HH:MM on the 24-hour clock.' },
        new_end: { type: 'string', description: 'HH:MM.' },
        all_day: { type: 'boolean', description: 'True to make it last all day.' },
        location: { type: 'string', description: 'The new place; an empty string clears it.' },
        confirmed: { type: 'boolean', description: 'True only after the user has agreed that the guests be told.' },
      },
      required: ['on', 'title'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_event',
    description:
      "Take one event off the user's Google Calendar, only when they asked for that event to be cancelled or removed. Say which by the day it is on and words from its title, and by its start time too when needed. Of an event that repeats, only the occurrence on that day goes. It does not go to the recycle bin here: Google Calendar keeps it in its own bin for 30 days. When the event has guests, Google emails them that it is cancelled: the first call then removes nothing and tells you to ask the user, and you call again with confirmed true once they say yes.",
    input_schema: {
      type: 'object',
      properties: {
        on: { type: 'string', description: 'The day the event is on, YYYY-MM-DD.' },
        title: { type: 'string', description: 'Words from its title.' },
        at: { type: 'string', description: 'The time it starts, HH:MM. Only needed to tell two similar events apart.' },
        confirmed: { type: 'boolean', description: 'True only after the user has agreed that the guests be told.' },
      },
      required: ['on', 'title'],
      additionalProperties: false,
    },
  },
];

async function run(name: string, args: Record<string, unknown>): Promise<Outcome | undefined> {
  if (name === 'add_event' || name === 'change_event' || name === 'remove_event') {
    try {
      if (name === 'add_event') {
        const { entry, already, clashes } = await agenda.add({ title: args.title, date: args.date, start: args.start, end: args.end, location: args.location, notes: args.notes, repeat: args.repeat });
        if (already) return { content: `Already on the calendar: ${eventWords(entry)}. Nothing was added.` };
        return { content: `Added to the calendar: ${eventWords(entry)}${typeof args.repeat === 'string' ? `, repeating ${args.repeat}` : ''}.${clashes.length > 0 ? ` It overlaps ${clashes.map(eventWords).join(' and ')}: tell the user.` : ''}` };
      }
      const entry = await agenda.find(args.on, args.title, args.at);
      const removing = name === 'remove_event';
      if (entry.guests > 0 && args.confirmed !== true) {
        return {
          content: `Nothing was changed yet. ${eventWords(entry)} has ${entry.guests === 1 ? 'a guest' : `${entry.guests} guests`}, and Google will email ${entry.guests === 1 ? 'them' : 'each of them'} that it ${removing ? 'is cancelled' : 'has changed'}. Ask the user whether to go ahead, and if they say yes call again with confirmed true.`,
        };
      }
      const others = entry.repeating ? ` It repeats: only this occurrence was ${removing ? 'removed' : 'changed'}, and the others stay as they were.` : '';
      const told = entry.guests > 0 ? ' Google has told the guests.' : '';
      if (removing) {
        await agenda.remove(entry);
        return { content: `Removed from the calendar: ${eventWords(entry)}.${others}${told} It can be put back for 30 days from the bin in Google Calendar.` };
      }
      const changed = await agenda.change(entry, { title: args.new_title, date: args.new_date, start: args.new_start, end: args.new_end, allDay: args.all_day, location: args.location });
      return { content: `Changed on the calendar: it is now ${eventWords(changed)}.${others}${told}` };
    } catch (error) {
      if (error instanceof AgendaError) return problem(error.message);
      throw error;
    }
  }

  if (name === 'get_calendar') {
    if (!calendarConnected()) return problem("No calendar is connected yet. The companion's .env file needs CALENDAR_ICS_URLS.");
    if (!isDay(args.from) || !isDay(args.to)) return problem('from and to must be YYYY-MM-DD.');
    const from = new Date(`${args.from}T00:00`);
    const to = new Date(`${args.to}T00:00`);
    to.setDate(to.getDate() + 1);
    if (to <= from || to.getTime() - from.getTime() > 63 * 86_400_000) return problem('Ask for between 1 and 62 days.');
    const events = await eventsBetween(from, to);
    return { content: events.length ? JSON.stringify(events.map(({ id: _id, ...event }) => event)) : 'Nothing on the calendar in that span.' };
  }

  return undefined;
}

/** Reading the user's Google Calendar, and adding, changing and removing events on it. */
export const calendarAbility: Ability = {
  id: 'calendar',
  tools,
  run,
  reads: ['get_calendar'],
  instructions: [
    `You can see the user's Google Calendar when the current state lists it. Use it when they ask about their day or week, when a task or reminder would clash with something, and when planning. You can also write to it, with add_event, change_event and remove_event, when the current state says it is connected for writing; when it is not, say that they connect it once with the Connect Google Calendar button on the Visitors screen, and offer a reminder meanwhile. Put something on the calendar when they ask for an event, an appointment, a meeting or time blocked; a thing to be nudged about stays a reminder, and never do both for the same thing unless asked. Add what they asked for without asking again, and say the day and time back in your reply so that a misheard one is caught. Before moving or removing an event be sure which one they mean, and remove one only when they asked for that event to go. Times in the calendar are the user's local time.`,
  ],
  state: async () => ({
    calendar: `${await describeCalendar()}\n${agenda.ready() ? 'Google Calendar is connected for writing: you can add, change and remove events.' : 'Google Calendar is not connected for writing, so events cannot be added or changed until the user connects it on the Visitors screen.'}`,
  }),
};
