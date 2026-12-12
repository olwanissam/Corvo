import type Anthropic from '@anthropic-ai/sdk';
import { KINDS, dayKey, isClock, isDay, type Finding, type Kind, type Origin } from '../src/core/items.ts';
import { eventsBetween, calendarConnected } from './calendar.ts';
import { moveHome, weatherFor, WeatherError } from './weather.ts';
import { memory } from './memory.ts';
import { history } from './transcript.ts';
import { MEMORY_KINDS, type MemoryKind } from '../src/core/items.ts';
import { LedgerError, addEntry, categorizeOpen, createAccount, overview, removeEntry, transactions } from './ledger.ts';
import { store, type ItemPatch } from './store.ts';
import { topics } from './topics.ts';

/**
 * What the model can do: change the things it keeps track of, and read and
 * add to the user's finances. The API allows only a few nullable fields
 * across strict tools, so the finance tools use optional fields instead and
 * rely on the checks in `run`.
 */
export const TOOLS: Anthropic.Beta.Messages.BetaToolUnion[] = [
  /* Runs on Anthropic's servers: the model searches, reads the results and answers in the same request. */
  { type: 'web_search_20260318', name: 'web_search', max_uses: 4 },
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
          description: "Time of day in 24-hour HH:MM, such as '09:00', or null when the user gave none. Tasks have no time.",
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
      },
      required: ['kind', 'text', 'time', 'date', 'repeat', 'important'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_item',
    description:
      "Change an item you already track, identified by the id shown in square brackets in the current state. Use it to tick something off when the user says they did it or took it (done: true), to undo that (done: false), or to change its wording, time or importance. Pass null for every field that should stay as it is.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        text: { type: ['string', 'null'] },
        time: {
          type: ['string', 'null'],
          description: "24-hour HH:MM to set the time, an empty string to remove it, null to leave it unchanged.",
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
      },
      required: ['id', 'text', 'time', 'date', 'repeat', 'important', 'done'],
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
  {
    name: 'remember',
    description:
      "Save one lasting fact about the user to your long-term memory, so you still know it in every future conversation. Use it for what will matter beyond today: who they are and their circumstances, goals and deadlines they are working towards, ongoing projects, things they commit to doing, routines, the people they mention, and how they like to be helped or pushed. Write one self-contained sentence in the third person with concrete details and dates ('Applying for the Stipendium Hungaricum scholarship; deadline 15 January 2027'). Don't save what belongs in a task or reminder, passing moods, or anything already in your memory: update that entry instead.",
    input_schema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...MEMORY_KINDS], description: "about: who they are; goal: an outcome they want; project: an ongoing effort; commitment: something they said they would do, with when; routine: a habit or schedule; preference: how they want you to work with them; person: someone in their life; feature: an ability you lack that would be worth the user building for you, with what it would do for them." },
        text: { type: 'string' },
      },
      required: ['kind', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_memory',
    description:
      "Rewrite an entry in your long-term memory, identified by the id shown in square brackets, when it has changed or you learned more: progress on a goal, a moved deadline, a corrected detail. Give the complete new sentence, not just the change.",
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string' }, text: { type: 'string' }, kind: { type: 'string', enum: [...MEMORY_KINDS] } },
      required: ['id', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'forget',
    description:
      "Delete an entry from your long-term memory by its id: when the user asks you to forget it, when it turns out to be wrong, or when it is finished and no longer worth knowing (a goal reached, a commitment kept).",
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'search_past_conversations',
    description:
      "Look through everything you and the user have said to each other before, for when they refer to something your memory doesn't hold ('what did we decide about the visa?', 'that idea I had last week'). Give a few distinctive words; exchanges containing all of them come back, newest first, with dates.",
    input_schema: {
      type: 'object',
      properties: { words: { type: 'string', description: 'One to three distinctive words, not a sentence.' } },
      required: ['words'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_weather',
    description:
      "Current weather and a seven-day forecast. The current state already has today's and tomorrow's weather where the user is, so call this for another place (leave `place` out for the user's own) or for days beyond tomorrow.",
    input_schema: {
      type: 'object',
      properties: { place: { type: 'string', description: "A city, optionally with its country: 'Athens' or 'Alexandria, Egypt'." } },
      additionalProperties: false,
    },
  },
  {
    name: 'set_weather_location',
    description:
      "Change where the user is, for the weather shown on screen and given to you on every message. Call it when the user says they have moved or are staying somewhere else for a while ('I'm in Alexandria this week', 'I'm back in Cairo'), not when they merely ask about another place.",
    input_schema: {
      type: 'object',
      properties: { place: { type: 'string', description: "A city, optionally with its country." } },
      required: ['place'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_calendar',
    description:
      "Read the user's calendar for a span of days. The current state already lists today and the next six days, so call this only for dates outside that week, such as 'what do I have on the 28th' or 'am I free next month'. The calendar is read-only: you cannot add, move or cancel events, so offer a reminder instead when the user wants something scheduled.",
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
    name: 'save_to_dig_into',
    description:
      "Save what you just found on the web as a panel the user can open later, in the Discuss view of the screen, to read into properly. Call it after searching for something that deserves more than a glance: an opportunity such as a scholarship or a job, something to decide or buy, a subject they are exploring, anything they are building a task around. Don't call it for quick facts such as the weather, a score or an opening time. The pages from this turn's searches are attached automatically, so search first, then save. Saved topics stay in the current state until the user has read them, so you can remind them.",
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: "A short name for the panel, such as 'Stipendium Hungaricum scholarship 2027/28'." },
        note: {
          type: 'string',
          description: 'Two to four sentences for the user to read later: what this is, the key facts you found such as deadlines or requirements, and what to look at first.',
        },
      },
      required: ['title', 'note'],
      additionalProperties: false,
    },
  },
  {
    name: 'finish_saved_topic',
    description:
      "Mark a saved topic as dealt with, identified by the id shown in the current state, when the user says they have read it or no longer need it. Pass remove: true to delete the panel altogether instead of keeping it as read.",
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string' }, remove: { type: 'boolean' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_finances',
    description:
      "Look at the user's money as recorded in their expense tracker: the balance of each account, net worth, income and spending for one month and the month before it, and that month's spending by category. Call it whenever the user asks how much they have, what they spent or earned, or where their money went. Amounts come back in US dollars with the exchange rates alongside, so convert when the user thinks in another currency.",
    input_schema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'The month to report as YYYY-MM. Leave out for the current month.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'find_transactions',
    description:
      "List individual transactions from the user's expense tracker, newest first. Use it to answer questions about specific spending, such as what they paid a merchant or what they bought last week, and to find the id of an entry you recorded when the user wants it removed. Leave out the filters you don't need.",
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Words to look for in the description, merchant, other party or notes.' },
        month: { type: 'string', description: 'YYYY-MM to limit the search to one month.' },
        category: { type: 'string', description: "A category name, or 'Uncategorized'." },
        limit: { type: 'integer', description: 'How many to return, at most 50. 15 when left out.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'record_money',
    description:
      "Record money the user spent or received in their expense tracker. Call it when the user tells you about a payment or income, such as 'I spent 200 pounds on groceries' or 'I got paid 500 dollars', including when they mention it in passing. It writes to cash and wallet accounts only; accounts filled from bank statements are refused, because the statement will bring the same payment in later. If the result says to ask the user something, ask it and call again with the answer.",
    input_schema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['expense', 'income'] },
        amount: { type: 'number', description: 'The amount as a positive number.' },
        currency: {
          type: 'string',
          description: "Three-letter code of the currency the user named, such as EGP, USD or ILS. In Egypt 'pounds' means EGP. Leave out when they named none, which uses the account's currency.",
        },
        description: { type: 'string', description: "What it was for, short, such as 'Groceries at Carrefour'." },
        account: { type: 'string', description: 'The account name when the user named one; otherwise leave it out.' },
        category: { type: 'string', description: 'A category name when it is obvious or the user gave one, otherwise leave it out to let the saved rules decide.' },
        date: { type: 'string', description: 'YYYY-MM-DD when it was not today; otherwise leave it out.' },
      },
      required: ['direction', 'amount', 'description'],
      additionalProperties: false,
    },
  },
  {
    name: 'categorize_transactions',
    description:
      "Sort the user's uncategorised transactions into their spending categories. An AI categoriser reads each one and files it where it is confident, leaving the rest blank, and never changes a category that is already set. Call it when the user asks to categorise or tidy their transactions, or when a finance answer would be poor because most spending is uncategorised and the user wants the breakdown. Afterwards call get_finances again for the new breakdown.",
    input_schema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM to limit it to one month. Leave out for every uncategorised transaction.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'create_money_account',
    description:
      "Create an account in the user's expense tracker for money that has no bank statement: cash in hand, a mobile wallet such as Vodafone Cash, or similar. Unlike recording, this needs the user's say-so first: call it only after they have agreed and told you the currency, and ask how much is in it right now so the balance starts out right.",
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: "What to call it, such as 'Cash' or 'Vodafone Cash'." },
        type: { type: 'string', enum: ['cash', 'vodafone', 'other'], description: "'vodafone' for a Vodafone Cash wallet." },
        currency: { type: 'string', description: 'Three-letter code, such as EGP.' },
        balance: { type: 'number', description: 'How much is in it today. Leave out if the user does not know.' },
      },
      required: ['name', 'type', 'currency'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_money_record',
    description:
      'Delete a transaction you recorded earlier with record_money, identified by its id, for example when the user says you got it wrong. Transactions that came from bank statements or that the user entered in the app cannot be deleted this way.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

type Outcome = { content: string; is_error?: boolean };

const problem = (content: string): Outcome => ({ content, is_error: true });
const unknownId = (id: unknown) =>
  problem(`No item has the id ${JSON.stringify(id)}. The ids in use are: ${store.list().map((item) => item.id).join(', ') || 'none'}.`);

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Run one tool call. The input comes from the model, so every field is checked before use. */
export async function runTool(name: string, input: unknown, origin: Origin, pages: Finding[] = []): Promise<Outcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  try {
    return await run(name, args, origin, pages);
  } catch (error) {
    /* A LedgerError is written for the model to act on; anything else is a fault to report plainly. */
    if (!(error instanceof LedgerError)) console.error(`[tools] ${name}`, error);
    return problem(error instanceof Error ? error.message : String(error));
  }
}

async function run(name: string, args: Record<string, unknown>, origin: Origin, pages: Finding[]): Promise<Outcome> {

  if (name === 'add_item') {
    const text = typeof args.text === 'string' ? args.text.trim() : '';
    if (!KINDS.includes(args.kind as Kind) || !text) return problem('add_item needs a kind and a non-empty text.');
    if (args.time != null && !isClock(args.time)) return problem('time must be 24-hour HH:MM, or null.');
    if (args.date != null && !isDay(args.date)) return problem('date must be YYYY-MM-DD, or null.');
    const kind = args.kind as Kind;
    const repeat = kind !== 'medication' && (args.repeat === 'daily' || args.repeat === 'weekly') ? args.repeat : undefined;
    const item = store.add(
      {
        kind,
        text,
        time: kind !== 'task' && isClock(args.time) ? args.time : undefined,
        /* A repeating item has no single date; a weekly one keeps the weekday of the date given. */
        date: kind !== 'medication' && !repeat && isDay(args.date) && args.date !== dayKey() ? args.date : undefined,
        repeat,
        weekday: repeat === 'weekly' ? new Date(`${isDay(args.date) ? args.date : dayKey()}T12:00`).getDay() : undefined,
        important: kind === 'task' && args.important === true ? true : undefined,
      },
      origin,
    );
    return { content: JSON.stringify(item) };
  }

  if (name === 'update_item') {
    const patch: ItemPatch = {};
    if (typeof args.text === 'string' && args.text.trim()) patch.text = args.text.trim();
    if (args.time === '') patch.time = undefined;
    else if (args.time != null) {
      if (!isClock(args.time)) return problem('time must be 24-hour HH:MM, an empty string, or null.');
      patch.time = args.time;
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
    const item = store.update(String(args.id), patch, origin);
    return item ? { content: JSON.stringify(item) } : unknownId(args.id);
  }

  if (name === 'remove_item') {
    const item = store.remove(String(args.id), origin);
    return item ? { content: `Removed ${JSON.stringify(item.text)}.` } : unknownId(args.id);
  }

  if (name === 'remember' || name === 'update_memory' || name === 'forget') {
    const known = () => `The ids in use are: ${memory.list().map((entry) => entry.id).join(', ') || 'none'}.`;
    const kind = (MEMORY_KINDS as readonly unknown[]).includes(args.kind) ? (args.kind as MemoryKind) : undefined;
    const words = typeof args.text === 'string' ? args.text.trim().slice(0, 600) : '';
    if (name === 'forget') {
      const gone = memory.remove(String(args.id));
      return gone ? { content: `Forgotten: ${JSON.stringify(gone.text)}.` } : problem(`No memory has the id ${JSON.stringify(args.id)}. ${known()}`);
    }
    if (!words) return problem('Give the text to remember.');
    if (name === 'update_memory') {
      const changed = memory.update(String(args.id), { text: words, ...(kind && { kind }) });
      return changed ? { content: `Updated memory ${changed.id}.` } : problem(`No memory has the id ${JSON.stringify(args.id)}. ${known()}`);
    }
    if (memory.list().length >= 300) return problem('Your memory is full. Forget or merge entries that no longer matter first.');
    const saved = memory.add(kind ?? 'about', words);
    return { content: `Remembered, with id ${saved.id}.` };
  }

  if (name === 'search_past_conversations') {
    const wanted = String(args.words ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    if (wanted.length === 0) return problem('Give one to three words to look for.');
    const found = (await history(undefined, 1000))
      .filter((exchange) => wanted.every((word) => `${exchange.heard}\n${exchange.said}`.toLowerCase().includes(word)))
      .slice(0, 8);
    if (found.length === 0) return { content: 'Nothing in past conversations contains all of those words. Try fewer or different ones.' };
    const clip = (words: string) => (words.length > 700 ? `${words.slice(0, 700)}…` : words);
    return { content: found.map((exchange) => `[${new Date(exchange.at).toLocaleString('en-GB')}]\nUser: ${clip(exchange.heard)}\nYou: ${clip(exchange.said)}`).join('\n\n') };
  }

  if (name === 'get_weather' || name === 'set_weather_location') {
    try {
      if (name === 'set_weather_location') {
        if (typeof args.place !== 'string' || !args.place.trim()) return problem('Name a place.');
        const place = await moveHome(args.place);
        return { content: `The weather now follows ${place.name}. ${JSON.stringify(await weatherFor())}` };
      }
      return { content: JSON.stringify(await weatherFor(typeof args.place === 'string' && args.place.trim() ? args.place : undefined)) };
    } catch (error) {
      if (error instanceof WeatherError) return problem(error.message);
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

  if (name === 'save_to_dig_into') {
    const title = text(args.title);
    if (!title) return problem('title must not be empty.');
    if (pages.length === 0) return problem('There are no pages to save yet. Search the web first, then call this again in the same turn.');
    const saved = topics.add({ title, note: text(args.note) ?? '', results: pages.slice(0, 12) });
    return { content: `Saved as [${saved.id}] with ${saved.results.length} pages. It now shows as a panel in the Discuss view.` };
  }

  if (name === 'finish_saved_topic') {
    const id = String(args.id);
    const topic = args.remove === true ? topics.remove(id) : topics.setDone(id, true);
    if (!topic) return problem(`No saved topic has the id ${JSON.stringify(args.id)}. The ids in use are: ${topics.list().map((t) => t.id).join(', ') || 'none'}.`);
    return { content: `${args.remove === true ? 'Removed' : 'Marked as read'}: ${JSON.stringify(topic.title)}.` };
  }

  if (name === 'get_finances') {
    if (args.month != null && !MONTH.test(String(args.month))) return problem('month must be YYYY-MM, or null.');
    return { content: JSON.stringify(await overview(text(args.month))) };
  }

  if (name === 'find_transactions') {
    if (args.month != null && !MONTH.test(String(args.month))) return problem('month must be YYYY-MM, or null.');
    const found = await transactions({
      text: text(args.text),
      month: text(args.month),
      category: text(args.category),
      limit: typeof args.limit === 'number' ? args.limit : undefined,
    });
    return { content: found.length ? JSON.stringify(found) : 'No transactions match.' };
  }

  if (name === 'record_money') {
    const description = text(args.description);
    if (args.direction !== 'expense' && args.direction !== 'income') return problem("direction must be 'expense' or 'income'.");
    if (typeof args.amount !== 'number' || !Number.isFinite(args.amount) || args.amount <= 0) return problem('amount must be a positive number.');
    if (!description) return problem('description must say what the money was for.');
    if (args.currency != null && !/^[A-Za-z]{3}$/.test(String(args.currency))) return problem('currency must be a three-letter code, or null.');
    if (args.date != null && !isDay(args.date)) return problem('date must be YYYY-MM-DD, or null.');
    const recorded = await addEntry({
      direction: args.direction,
      amount: args.amount,
      currency: text(args.currency),
      description,
      account: text(args.account),
      category: text(args.category),
      date: text(args.date),
    });
    return { content: JSON.stringify(recorded) };
  }

  if (name === 'categorize_transactions') {
    if (args.month != null && !MONTH.test(String(args.month))) return problem('month must be YYYY-MM.');
    return { content: JSON.stringify(await categorizeOpen(text(args.month))) };
  }

  if (name === 'create_money_account') {
    const label = text(args.name);
    if (!label) return problem('name must not be empty.');
    if (args.type !== 'cash' && args.type !== 'vodafone' && args.type !== 'other') return problem("type must be 'cash', 'vodafone' or 'other'.");
    if (!/^[A-Za-z]{3}$/.test(String(args.currency))) return problem('currency must be a three-letter code.');
    if (args.balance != null && (typeof args.balance !== 'number' || !Number.isFinite(args.balance))) return problem('balance must be a number.');
    const created = await createAccount({ name: label, type: args.type, currency: String(args.currency), balance: args.balance ?? undefined });
    return { content: JSON.stringify(created) };
  }

  if (name === 'remove_money_record') {
    const removed = await removeEntry(String(args.id));
    return { content: `Deleted ${JSON.stringify(removed)}.` };
  }

  return problem(`There is no tool named ${name}.`);
}
