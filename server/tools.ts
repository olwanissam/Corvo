import type Anthropic from '@anthropic-ai/sdk';
import { APPLICATION_STATUSES, KINDS, SCREENS, clockTimes, dayKey, dosesOf, isClock, isDay, isDone, timesInWords, withDoseTimes, type Application, type ApplicationStatus, type Finding, type Kind, type Origin, type PageState, type Screen, type ScreenControl } from '../src/core/items.ts';
import { applications, resume, type ApplicationPatch } from './applications.ts';
import { MAX_DOCUMENT, RESUME_ID, documents, sizeInWords } from './documents.ts';
import type { Actor, Binned, Paper } from '../src/core/items.ts';
import { jobSearch, searchJobs } from './jobsearch.ts';
import { lastFile, passages, stretch } from './files.ts';
import { MAX_CAPTION, photoLine, photos } from './photos.ts';
import { WriterError, writeApplication } from './writer.ts';
import { AgendaError, REPEATS, agenda, eventWords } from './agenda.ts';
import { eventsBetween, calendarConnected } from './calendar.ts';
import { moveHome, weatherFor, WeatherError } from './weather.ts';
import { memory } from './memory.ts';
import { history } from './transcript.ts';
import { BIN_DAYS, MEMORY_KINDS, SCROLL_DIRECTIONS, TOURED, TOUR_PACES, isFind, postedOn, postedWords, type MemoryKind, type ScrollDirection, type TourPace } from '../src/core/items.ts';
import { LedgerError, addEntry, balanceSheet, categorizeOpen, createAccount, overview, removeEntry, transactions } from './ledger.ts';
import { amount, monthName } from '../src/core/money.ts';
import { keyPointsOf } from './keypoints.ts';
import { handedSearch } from './websearch.ts';
import { store, type ItemPatch } from './store.ts';
import { topics } from './topics.ts';
import { activity, clip } from './activity.ts';
import { BriefingError, briefing } from './briefing.ts';
import { wakePhrase } from './wake.ts';
import { HealthError, health } from './health.ts';
import { guitar } from './guitar.ts';
import type { HandAnswer } from './hands.ts';
import { HabitError, habits } from './habits.ts';
import { HABIT_ICONS, HABIT_SOURCES, MUSCLES } from '../src/core/items.ts';
import { habitWords } from '../src/core/strength.ts';
import { entryWords, gymWeek, vitality } from '../src/core/vitality.ts';
import { PARTS, habitPartId, intoTalks, releaseId, talkId, usageDayId } from '../src/core/sections.ts';
import { RELEASES } from '../src/core/releases.ts';
import { THOUGHT_STAGES, readingOf } from '../src/core/consider.ts';
import { ThoughtError, thoughts } from './thoughts.ts';
import { ASSISTANT_NAME } from '../src/config.ts';
import { priceOf, usageReport, usageSummary } from './usage.ts';
import { cheaperModel, chosenModels, mainModel, modelChoice, modelFor, searchModel } from './models.ts';
import { FEATURES } from '../src/core/models.ts';
import { THEMES } from '../src/core/look.ts';
import { settings } from './settings.ts';
import { cheaperForNow, overLimit } from './limit.ts';
import { BACKGROUND, OVER_LIMIT, PERSONALITIES } from '../src/core/settings.ts';
import { spentToday } from './usage.ts';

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
      },
      required: ['kind', 'text', 'time', 'date', 'repeat', 'important'],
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
      },
      required: ['id', 'text', 'time', 'date', 'repeat', 'important', 'done', 'dose'],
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
    name: 'get_bin',
    description:
      "List what is in the recycle bin: everything removed in the last 7 days that has not been put back, whether you removed it, the user did on the screen, or it was removed from Telegram. It holds tasks, reminders, medications, memories, ideas of theirs, documents, habits, saved topics, health entries and guitar sessions. Each line has the id to give restore_removed, when the thing was removed and when it is cleared for good. Use it when the user asks what was removed or deleted, or wants something back.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'restore_removed',
    description:
      "Put things from the recycle bin back as they were, by their ids from get_bin. Use it when the user wants back something that they or you removed. A task that was a step of an idea's plan goes back into that plan where it stood. What was removed more than 7 days ago is gone for good and cannot be put back.",
    input_schema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' }, description: 'The bin ids of the things to put back, from get_bin.' } },
      required: ['ids'],
      additionalProperties: false,
    },
  },
  {
    name: 'remember',
    description:
      "Save one lasting fact about the user to your long-term memory, so you still know it in every future conversation. Use it for what will matter beyond today: who they are and their circumstances, goals and deadlines they are working towards, ongoing projects, things they commit to doing, routines, the people they mention, and how they like to be helped or pushed. Write one self-contained sentence in the third person with concrete details and dates ('Applying for the Stipendium Hungaricum scholarship; deadline 15 January 2027'). Don't save what belongs in a task or reminder, passing moods, or anything already in your memory: update that entry instead. A memory can hold 600 characters; an idea of kind feature, being a small design, 1,500.",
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
  {
    name: 'save_to_dig_into',
    description:
      "Save what you just found on the web as a panel the user can open later, in the Discuss view of the screen, to read into properly. Call it after searching for something that deserves more than a glance: an opportunity such as a scholarship or a job, something to decide or buy, a subject they are exploring, anything they are building a task around. Don't call it for quick facts such as the weather, a score or an opening time. The pages from this turn's searches are attached automatically, so search first, then save. Saved topics stay in the current state until the user has read them, so you can remind them. What you looked up for one of the user's ideas on the To consider board is tied to that idea and listed on its page: in a discussion about an idea that happens by itself, and otherwise give `idea`.",
    input_schema: {
      type: 'object',
      properties: {
        idea: { type: 'string', description: 'The id of the idea on the To consider board this was looked up for, when it was for one. Left out in a discussion about an idea, that idea is taken.' },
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
      "Mark a saved topic as dealt with, identified by the id shown in the current state, when the user says they have read it or no longer need it. Pass remove: true to delete the panel altogether instead of keeping it as read. One kept as read clears itself from the list a week later, into the recycle bin.",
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
  {
    name: 'save_resume',
    description:
      "Keep the user's résumé on file, replacing the one kept before. It is what every job application starts from. Call it when the user sends or pastes their résumé, or asks for a lasting change to it. Leave `text` out to keep the file they last sent exactly as it arrived, which is right whenever the résumé came as a file; give `text` only when it was typed or pasted, or when you are saving an edited version.",
    input_schema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'The whole résumé. Leave out to keep the last file sent.' } },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'get_resume',
    description: "Read the résumé the user keeps on file, in full. Call it before tailoring a résumé for a job, and whenever a question is about what their résumé says.",
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'prepare_application',
    description:
      "Have an application written: a résumé tailored to one job and a short note to send with it. A separate writer does it from the résumé on file and the posting, so you don't read the résumé or write anything yourself, and it takes about half a minute. Use it when the user gives you a job posting, when they ask to prepare a job the morning search found, and when they want a change to a résumé or note written earlier. For a new job give company, role and where the posting is. For a job already logged, including one the search found, give only its id. For a change, give the id and say in `request` what to change. The result tells you what the posting asks for that the résumé does not show, and how the résumé and note reach the user.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of a logged application or found job, from the current state. Leave out for a new job.' },
        company: { type: 'string' },
        role: { type: 'string', description: 'The job title as the posting gives it.' },
        url: { type: 'string', description: 'The address of the posting, when the user gave one.' },
        posting_from: {
          type: 'string',
          enum: ['this_message', 'last_file', 'text'],
          description:
            "Where the posting's words are, so you need not retype them: 'this_message' when the user pasted the posting in the message you are answering now, 'last_file' when it is the file they last sent, 'text' when you give it yourself in `posting`.",
        },
        posting: { type: 'string', description: "The posting's words, only with posting_from 'text'." },
        request: {
          type: 'string',
          description: "What the writer should know beyond the résumé and the posting: the change the user asked for, what they want emphasised, or a fact about their experience that they told you and the résumé does not hold. Leave out when there is nothing.",
        },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'save_application',
    description:
      "Log a job application without having anything written for it: one the user made on their own, or a posting they want kept for later. To have the résumé and note written, use prepare_application instead.",
    input_schema: {
      type: 'object',
      properties: {
        company: { type: 'string' },
        role: { type: 'string', description: 'The job title as the posting gives it.' },
        url: { type: 'string', description: 'The address of the posting, when the user gave one.' },
        posting_from: {
          type: 'string',
          enum: ['this_message', 'last_file', 'text'],
          description: "Where the posting's words are, as in prepare_application. Leave out when there is no posting.",
        },
        posting: { type: 'string', description: "The posting's words, only with posting_from 'text'." },
        status: {
          type: 'string',
          enum: APPLICATION_STATUSES.filter((status) => status !== 'found'),
          description: "'applied' when they say they already sent it; 'drafted', the default, while they have not.",
        },
        applied_on: { type: 'string', description: 'YYYY-MM-DD it was sent, when that was not today.' },
      },
      required: ['company', 'role'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_application',
    description:
      "Change a logged job application, identified by the id shown in square brackets in the current state. Use it when the user says they sent it (status 'applied', which sets a reminder to follow up a week later unless you give another day), when they hear back (status 'interview', 'offer' or 'rejected') or give up on it ('withdrawn'), and when they have followed up (set follow_up_on to the next day worth chasing, or to an empty string for none). Leave out whatever stays as it is. Pass remove: true to delete the application altogether, which is also how to drop a job the search found that the user does not want. Changes to the résumé or the note go through prepare_application.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        status: { type: 'string', enum: [...APPLICATION_STATUSES] },
        applied_on: { type: 'string', description: 'YYYY-MM-DD it was sent, when that was not today.' },
        follow_up_on: { type: 'string', description: 'YYYY-MM-DD to follow up on, or an empty string for no follow-up.' },
        company: { type: 'string' },
        role: { type: 'string' },
        url: { type: 'string' },
        remove: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'write_document',
    description:
      "Write something out in full for the user and keep it on the Documents screen, where they read it, correct it, copy it and download it: a letter, a motivation or cover letter that is not for a job application, an essay, a statement, a plan, a long message to send, anything they will paste or send somewhere or that is longer than a few spoken sentences. This is the only way anything you write is kept: there are no other files, downloads or exports of yours, so never say you saved, exported or drafted a text unless this call made it. Give a title that says what it is and for whom, and the whole text as plain text: paragraphs separated by a blank line, no Markdown, no placeholders in brackets unless a fact is truly missing, and then say which in your reply. With id, it replaces that document with a new version, for which you give the whole new text (the earlier one can be brought back with Undo); do that when they ask for changes, and write a second document only when they want both kept. The result gives the real length in characters and words: when a limit was asked for and the text is outside it, write it again before you answer. The document opens on their screen by itself, and on Telegram it is sent to them, so do not read it out or repeat it: say in a sentence or two what it covers, its real length when a limit matters, and anything you could not confirm.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The document to replace with a new version. Leave out to write a new one.' },
        title: { type: 'string', description: 'What it is and for whom, such as "Motivation letter, Example University MSc in Data Science". Needed for a new document; with id, only to rename it.' },
        text: { type: 'string', description: 'The whole text. Needed for a new document; with id, the whole new version, or leave out to only rename.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_document',
    description:
      'Read one of the documents on the Documents screen in full, by its id from the current state. Call it before changing a document, quoting from it or answering about what it says, unless you wrote that very text earlier in this conversation and the state does not show it changed since: the user corrects documents on the screen themselves, and writes their own there too. Asked to look at one, read it and say what you think of it; do not rewrite it unless they ask you to.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'remove_document',
    description: 'Remove a document from the Documents screen, when the user asks for it to be deleted. It can be brought back with Undo.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'find_photos',
    description:
      "Look through the user's gallery: the photos they posted, each with the moment it was posted and what they wrote about it. Call it to find the photo they mean before writing its words or showing it, whenever it is not plainly one of the newest listed in the current state, and to answer what they posted and when. Narrow it by the day it was posted (on, or from and to) and by words that appear in what is written about it (text). A photo with nothing written about it can be found by its day, or by what is in it: set look to true and the small pictures of the first few found are shown to you, to tell apart by eye. Look only when words and days leave more than one photo it could be, since each picture costs a little.",
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Words that all appear in what is written about the photo, in any order, ignoring case. Leave out to go by day alone.' },
        on: { type: 'string', description: 'YYYY-MM-DD: the one day it was posted, on the user\'s clock.' },
        from: { type: 'string', description: 'YYYY-MM-DD: posted on this day or later. Use with to, in place of on, for a stretch of days.' },
        to: { type: 'string', description: 'YYYY-MM-DD: posted on this day or earlier.' },
        look: { type: 'boolean', description: 'true to be shown the small pictures of the first six found.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'caption_photo',
    description:
      "Write what is said about a photo in the gallery: its caption, or a few lines of journal. Call it when the user gives words for a photo, such as 'the caption for this morning's photo is…' or 'add to the photo of the river that…', after making sure which photo is meant. It replaces what was written, so to add to it give the old words and the new together. The day the photo was posted does not change. Use the user's own words as they gave them; write a caption yourself only when they ask you to.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of the photo, from the current state or from find_photos.' },
        caption: { type: 'string', description: 'Everything that is to be written about it from now on. Empty to leave it with nothing written.' },
      },
      required: ['id', 'caption'],
      additionalProperties: false,
    },
  },
  {
    name: 'show_photos',
    description:
      "Put photos from the gallery in front of the user, when they ask to see one or to be sent one. On the screen the Gallery opens at the first of them. On Telegram each is sent as a picture after your reply, with the day it was posted and what is written about it. Up to six at a time, by their ids, in the order to show them.",
    input_schema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 } },
      required: ['ids'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_file',
    description:
      "Look further into the file the user last sent, when it was too long to show whole. A file reaches you a stretch at a time, and the note under each stretch says where the next one starts. Call it only when the user's question needs a part you have not seen. When you are after something specific, search for it with `find` rather than reading stretch after stretch: you get every passage that contains those words, with where each one sits, and can then read around one with `from`. Try another wording when a search finds nothing, since a contract says 'terminate' where a person says 'end'.",
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'integer', description: 'The character to start reading at, as the note under a stretch or a search result gave it.' },
        find: { type: 'string', description: 'A word or short phrase to search the whole file for, ignoring case. Give this or from, not both.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'set_job_search',
    description:
      "Set up, change, stop or run the daily job search. Each morning the server searches the web for openings that match a brief, reads the postings, weighs them against the résumé on file, logs the best few as found and sends them to the user on Telegram. Call it when the user asks for jobs to be searched for them regularly, changes what they are looking for or when it should run, or wants it stopped. Give only what changes. Write `brief` as a complete description of the jobs wanted and of the user's hard conditions: the kinds of role, the seniority, remote or where, who must be allowed to apply, the kind of employer, and anything that rules a job out. Draw on what you remember about them, since the searcher sees only the brief and the résumé. Pass run_now: true when they want a search right away; it takes a few minutes and its results arrive by themselves, so tell them that and don't wait for it.",
    input_schema: {
      type: 'object',
      properties: {
        on: { type: 'boolean', description: 'Whether the search runs every morning.' },
        brief: { type: 'string', description: 'What to look for, replacing the brief kept before.' },
        hour: { type: 'integer', description: "The hour of the day to run at, 0 to 21, in the user's time. 8 unless they say otherwise." },
        weekdays_only: { type: 'boolean', description: 'True to skip Saturday and Sunday.' },
        run_now: { type: 'boolean' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'get_applications',
    description:
      "Read the user's job applications. With an id, one application in full: the posting, the résumé written for it and the note, which you need before revising either, drafting a follow-up message or helping them prepare for an interview. Without an id, a line for every application ever logged, including the rejected and withdrawn ones the current state leaves out.",
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: [], additionalProperties: false },
  },
  {
    name: 'log_health',
    description:
      "Log what the user says about their training, cardio or weight on the Health screen: 'chest and triceps today, ran 10 minutes', 'I weighed 74.5 this morning', 'went to the gym yesterday'. Call it whenever they mention one, including in passing, with everything they said in one call. For a workout give the muscle groups trained: 'legs' is quads, hamstrings, glutes and calves; 'arms' is biceps, triceps and forearms; 'back' is lats, traps and lower back; 'core' is abs and obliques; an empty list when they only said they trained. A second workout on the same day adds to the first. A day's cardio is added up too, so log a run and a walk as two calls, each with its own minutes; a walk never counts against a run. Taking a medication is not logged here: tick it off with update_item.",
    input_schema: {
      type: 'object',
      properties: {
        workout: {
          type: 'object',
          properties: { muscles: { type: 'array', items: { type: 'string', enum: [...MUSCLES] } }, note: { type: 'string', description: 'Only what the muscle list cannot say, in a few words; usually left out.' } },
          required: ['muscles'],
          additionalProperties: false,
        },
        cardio: {
          type: 'object',
          properties: {
            minutes: { type: 'number' },
            speed_kmh: { type: 'number', description: 'Only when they said a speed.' },
            note: { type: 'string', description: 'What it was when not a run on a treadmill, in a word or two: "walk to the gym", "cycling", "swimming".' },
          },
          required: ['minutes'],
          additionalProperties: false,
        },
        weight_kg: { type: 'number' },
        date: { type: 'string', description: 'YYYY-MM-DD when it was not today; otherwise leave it out.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_health_profile',
    description:
      "Change the profile at the top of the Health screen when the user tells you their height, a goal weight, how many days a week they aim to train or do cardio, or a health condition. Give only what changes. conditions replaces the whole list, so include the ones already there (get_health lists them) unless the user wants one gone.",
    input_schema: {
      type: 'object',
      properties: {
        height_cm: { type: ['number', 'null'] },
        goal_weight_kg: { type: ['number', 'null'], description: 'null clears it.' },
        training_days_a_week: { type: 'integer' },
        cardio_days_a_week: { type: 'integer' },
        conditions: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_health',
    description:
      "Everything on the Health screen as text: the profile, weight with its trend and BMI, this week's training against the target, cardio from the first session to the latest, each medication's two weeks, the vitality score with what it is made of, and the latest entries with their ids. Call it before answering a question about the user's health, fitness or progress that the line in the current state does not answer.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'remove_health_entry',
    description: 'Take a workout, a cardio session or a weight out of the health log, when it was logged by mistake or the user corrects it (then log the right one). The id is in the result of log_health or get_health.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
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
  {
    name: 'get_guitar',
    description:
      "The guitar practice log as text: minutes today against the aim, the days practised, one-minute chord changes for each pair of chords from the first try to the best, how the strums sat against the click each time (rushing or dragging, and by how much), and the chords checked string by string. Call it when the user asks how their guitar is going or what to work on, and the line in the current state does not answer it. The practice itself happens on the Guitar screen, which listens through the microphone: open it with show_screen when they want to tune or practise.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'set_briefing',
    description:
      "The morning briefing is one Telegram message a day with the day's weather, calendar, medications, reminders, tasks and how the week's habits stand; the current state says whether it is on and when it is sent. Call this to move its time ('send my morning message at seven'), to stop or start it, or to send today's right now when the user asks to see it. Give only what changes. It is made without you, so it costs nothing; don't write a briefing of your own in its place unless the user asks you for a summary in the conversation.",
    input_schema: {
      type: 'object',
      properties: {
        on: { type: 'boolean', description: 'Whether it is sent each morning.' },
        time: { type: 'string', description: "When it is sent, HH:MM on the 24-hour clock, by the user's own clock." },
        send_now: { type: 'boolean', description: "True to send today's briefing to Telegram at once, whatever the time." },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_usage',
    description:
      "What you have cost the user, as text: the estimated dollars today, yesterday, over the last 7 days, this month and the last 30 days; what that went on (everyday conversation, discussion mode, job applications, the nightly review, the morning job search), with the requests, tokens and web searches of each; how it splits between writing to the cache, reading from it, other input and the replies; day by day; and which of the two models you are thinking with now, with the price of each. Call it when the user asks what you cost, how much they have spent or used, where the tokens or the money went, or which model you are running on, and before advising them on how to spend less. These are estimates from list prices: the actual bill and the credit left on their account are in the Anthropic Console, which you cannot see, so say that when they ask what is left. Say a few sums the way a person would, not the whole list, and open the Usage screen with show_screen when they want the table. Switching models is theirs to do on that screen.",
    input_schema: {
      type: 'object',
      properties: { days: { type: 'integer', description: 'How many days back the breakdown goes, from 1 to 90. 30 when left out.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'set_idea',
    description:
      "Note or change one of the user's own ideas on their To consider board: something they might do one day, such as a business, a project, a trip or a thing to write. This is their board; an ability you would like built for you is a different thing and goes to remember with kind feature. Without id it notes a new idea as a seed: give a title of a few words and, as note, the line they said. With id it changes only what you give. note adds a passing thought to it, in their words. what and why are the two paragraphs of its page, what it is and why it matters: each replaces what was there, so give the whole of it, two or three plain sentences. questions replaces the whole list of what is still open, so include the ones that still stand and leave out the ones now answered. decided adds decisions, each a sentence that will still make sense months later; today's date is added for you. tasks turns it into a project: each becomes a task of the user's on the board, tied to this idea, and phase names the stage of the plan it belongs to (research, build, launch and the like) when there are more than a few; phases sets the order of those stages. related ties it to other ideas that bear on it, each with a few words on how; unrelated unties. reading ties saved topics to it by their ids, the panels of web findings you saved to dig into, so that they are listed on its page; not_reading unties. stage moves it between seed, exploring, shaped and project yourself only when the user says so; writing its page moves a seed to exploring, and giving it tasks makes it a project, without you. dropped_because drops it on purpose and keeps the reason. paused true sets it aside for now without dropping it, when the user wants to park it and come back to it later, with paused_because as the reason or what it is waiting for: it keeps its stage, is listed apart as paused, and the open tasks of its plan leave the user's tasks until paused false picks it up again, which puts them back. remove deletes it for good, for one noted by mistake. The result is how it now stands.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of the idea, from the current state. Leave out to note a new one.' },
        title: { type: 'string' },
        note: { type: 'string' },
        what: { type: 'string' },
        why: { type: 'string' },
        questions: { type: 'array', items: { type: 'string' } },
        decided: { type: 'array', items: { type: 'string' } },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: { text: { type: 'string' }, phase: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD when it is for a particular day.' } },
            required: ['text'],
            additionalProperties: false,
          },
        },
        phases: { type: 'array', items: { type: 'string' } },
        related: {
          type: 'array',
          items: { type: 'object', properties: { id: { type: 'string' }, how: { type: 'string' } }, required: ['id'], additionalProperties: false },
        },
        unrelated: { type: 'array', items: { type: 'string' } },
        reading: { type: 'array', items: { type: 'string' }, description: 'Ids of saved topics, from the current state, to tie to it.' },
        not_reading: { type: 'array', items: { type: 'string' } },
        stage: { type: 'string', enum: THOUGHT_STAGES.filter((stage) => stage !== 'dropped') },
        dropped_because: { type: 'string' },
        paused: { type: 'boolean' },
        paused_because: { type: 'string' },
        remove: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_idea',
    description:
      "Read from the user's To consider board. With an id, one idea's whole page: what it is, why it matters, the open questions, the decisions, the thoughts added in passing, its plan by phase and the ideas related to it. Call it before answering about an idea, adding to its page or planning it, unless that page is already in the current state because it is the idea in discussion. With no idea in discussion yet, reading one makes it that idea and puts its page beside you, which is how you pick up an idea the user starts thinking through. Without an id, every idea in a line each, the dropped ones included.",
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'show_screen',
    description:
      "Change what is on the user's screen: open one of the app's screens, and optionally bring one thing on it into view and highlight it. Use it when the user asks to see or open something (\"open my jobs\", \"show me that idea\", \"go to the activity log\", \"close that\"), and right after you have added or found something at their request that is easier to look at than to listen to, to show it where it now lives. Do not use it otherwise: a screen that changes unasked is an interruption. It works only while the user is talking to you on the screen, not on Telegram. Say what you have to say first and call this in the same turn: when it succeeds, your reply ends there.",
    input_schema: {
      type: 'object',
      properties: {
        screen: {
          type: 'string',
          enum: [...SCREENS],
          description:
            "home: close every screen, leaving just you. today: the day's cards (calendar, medication, tasks, reminders). discuss: switch to discussion mode, where the saved topics are listed; the conversation starts afresh in that mode from their next message, and with the id of one of their ideas that idea is loaded for it. The rest are the screens in the Menu: history (past conversations), activity (the log of changes), bin (the recycle bin: what was removed in the last 7 days and can be put back), visitors (what people left at the user's public link, and the links themselves; you cannot read it, only open it), memory, jobs, documents (what you have written for them with write_document, and their résumé on file), consider (the To consider board, the user's own ideas), ideas (your own ideas for abilities worth building for you), health (vitality, training, cardio, weight and medications), habits (each habit's ring, week and calendar), guitar (the tuner, the chord check, the practice drills and their progress), gallery (their photos, each with what they wrote about it and the date it was posted; they add photos there themselves, or by sending one to you on Telegram, which puts it in without you; you cannot add or remove one, but find_photos, caption_photo and show_photos let you find one, write its words and open it large), balances (what each of their accounts in the expense tracker holds, all together in dollars, and this month's income and spending by category; the same figures get_finances gives you), usage (what the model has cost), settings (the theme, one of Night, Gen Z and Millennial; a daily spending limit; quiet hours; switches for the work you do by yourself; and which model does each kind of work: everyday chat, discussion mode, web searches, the job search, applications, the nightly review, speaking first and the key points; the user changes them there, you cannot), voice (the Voice part of the Settings screen: hands free or hold to talk, pauses, speaking over you, the wake word), news (release notes).",
        },
        id: {
          type: 'string',
          description:
            'What to bring into view and highlight there: the id of a task, reminder or medication (today), a saved topic, or an idea of theirs to load for discussion (discuss), a memory (memory), an idea of theirs (consider), one of your own (ideas), a job application (jobs), a document, which opens it for reading, or resume for the résumé on file (documents), an entry of the log (activity) or a habit (habits). Or a named part of a screen, when they ask to see or go to it ("show me the cardio charts", "go to my medications", "highlight the calendar"). A part is then shown by itself, and so is the part a thing sits in: the rest of that screen is put away until they press Show everything, or until you show the screen again without an id when they ask for all of it. ' +
            `On health: ${PARTS.health.map((part) => part.id).join(', ')}. On guitar: ${PARTS.guitar.map((part) => part.id).join(', ')}. On today, a card: ${PARTS.today.map((part) => part.id).join(', ')}. On balances: ${PARTS.balances.map((part) => part.id).join(', ')}. On settings: ${PARTS.settings.map((part) => part.id).join(', ')}. On usage: usage-totals, or one day as usage-YYYY-MM-DD. ` +
            'A release note (news) and a past conversation (history) have ids too; a tour lists them, and so does the error for an id that is not there. Leave out to just open the screen.',
        },
        tour: {
          anyOf: [
            { type: 'string', enum: ['all'] },
            { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20 },
          ],
          description:
            'Take the user through several things on the screen one after another, when they ask to be walked or talked through a list or a screen ("go through my ideas", "walk me through what I have to consider", "walk me through the activity log", "take me through my health", "what is new, one by one", "scroll through it and point things out"): "all", or the ids in the order to visit them. Works on consider, ideas, memory, jobs, activity, discuss, today, health, habits, guitar, usage, news and history; on today, health, guitar and usage the things are the named parts of the screen. Use it instead of id. For a tour, make this call without a reply: the result lists the items and tells you how to speak of each so that the screen keeps step with you.',
        },
        pace: { type: 'string', enum: [...TOUR_PACES], description: 'For a tour, only when the user asks for a pace ("slowly", "quickly"). Otherwise leave it out and the pace they last chose is kept.' },
        asked: { type: 'boolean', description: 'True when the user asked in this message to see it. False when showing it is your own idea: then, if they are busy on another screen, they are offered it instead of being taken there, and a screen opened this way closes again by itself a few seconds after your reply unless they take it up, so never say it was left open.' },
      },
      required: ['screen', 'asked'],
      additionalProperties: false,
    },
  },
  {
    name: 'press_control',
    description:
      "Work one control on the user's screen as their hand would: press a button, switch a toggle, choose from a picker or type into a field. This is for what has no tool of its own: starting and stopping the guitar drills, choosing their chords and tempo, a screen's filters, pickers and buttons. Where a tool does the thing itself (ticking or changing an item, marking a habit, logging health, your voice and the wake word, opening a screen), use that tool. `screen` opens that screen first when it is not the one in front. On the Guitar screen the ids are: guitar-tuner-go, guitar-check-go, guitar-changes-go, guitar-freestyle-go and guitar-play-go (value on starts that part listening, off stops it); guitar-check-chord (value Em, Am, C, G, D, A, E or Dm); guitar-changes-first and guitar-changes-second (the two chords of one-minute changes); guitar-play-tempo (strums a minute, 40 to 120 in tens); guitar-play-calls (on or off: whether you say the next chord); guitar-play-chord-Em and the like (on or off: whether play along uses that chord); guitar-aim (minutes a day); guitar-coach (on or off: whether the coach remarks aloud on the playing as it goes). The tuner takes no string: it names whichever string is played. Every other control has an id too: get it from see_controls, never guess one. Several calls in one turn are carried out in order, so \"check my G chord\" is guitar-check-chord with value G and then guitar-check-go with value on. In the chord check the chord is held and its strings are picked one at a time from the thickest, never strummed, and a string that does not ring is asked for again. Say your few words first and make the calls in the same turn, as with show_screen: the result says what really happened, and only when something failed are you asked again, to say so. Anything that starts the guitar listening begins the moment you stop speaking, and your own microphone is closed while it listens, so keep that reply to one short sentence that also says how they get you back: the wake word, pressing Stop, or half a minute of silence, after which it stops by itself. A control that removes, sends or undoes something is refused until the user has said yes to exactly that: ask, and call again with confirmed true once they have. It works only while the user is talking to you on the screen.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of the control.' },
        value: { type: 'string', description: 'on or off for a toggle or a part that listens (left out, it is flipped); the choice for a picker, by its name or number; the words for a field. Left out for a plain button.' },
        screen: { type: 'string', enum: [...SCREENS], description: 'The screen the control is on, to open it first if need be.' },
        confirmed: { type: 'boolean', description: 'True only when the user has just said yes to this removal, sending or undoing.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'see_controls',
    description:
      'The controls on the screen in front of the user right now: each with its id for press_control, what it is called, what kind it is, how it is set and what it can be set to. Call it before pressing anything whose id you have not been given, and to answer what something on the screen is set to. `screen` opens that screen first; `within` narrows the list to one part or row of the screen by its id, which a long screen needs.',
    input_schema: {
      type: 'object',
      properties: {
        screen: { type: 'string', enum: [...SCREENS] },
        within: { type: 'string', description: 'The id of a part of the screen or of a row on it.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'scroll_screen',
    description:
      'Scroll whichever screen is open on the user\'s screen, when they ask ("scroll down", "go back up", "to the bottom"): up or down by a page, or to the top or bottom. It works only while the user is talking to you on the screen. Say what you have to say first and call this in the same turn: your reply ends there. To go to a named part of a screen, or to take them through a screen part by part, use show_screen with id or tour instead.',
    input_schema: {
      type: 'object',
      properties: { direction: { type: 'string', enum: [...SCROLL_DIRECTIONS] } },
      required: ['direction'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_sound',
    description:
      "Switch your voice, your listening, the wake word or the text chat on or off on the user's screen, when they ask (\"go quiet\", \"mute yourself\", \"talk to me again\", \"stop listening\", \"start listening\", \"turn the wake word off\", \"switch to text\", \"let's just type\"). Give only what should change. It works only while the user is talking to you on the screen, not on Telegram. The result says how they can reach you afterwards; pass that on in a few words when it matters, as once you stop listening you cannot hear them ask you to start again.",
    input_schema: {
      type: 'object',
      properties: {
        voice: { type: 'boolean', description: 'false mutes you: your replies are then shown as text only. true gives you your voice back.' },
        microphone: { type: 'boolean', description: 'false ends the spoken conversation after this reply. true starts listening once this reply has been spoken.' },
        wake_word: { type: 'boolean', description: 'Whether saying the wake phrase starts a conversation while the page is open.' },
        text_chat: { type: 'boolean', description: 'true switches the screen to text chat: the conversation shown as written messages, typed and read, with your voice off and the microphone closed. false leaves it and gives your voice back if it was on before. Do not also give voice or microphone with it.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
];

/** What a tool may need to know about the message being answered. */
export interface Turn {
  origin: Origin;
  /** What the user said in this message, as they wrote it. */
  heard: string;
  /** Every page found on the web so far in this turn. */
  pages: Finding[];
  /** The model a web search is handed to in this conversation, when searches have one of their own. */
  searcher?: string;
  /** Called as a handed-over search starts and as it comes back, so the page can show it as it does any search. */
  searching?: () => void;
  found?: (query: string, results: Finding[]) => void;
  /** Ends what the turn is waiting for when the user cuts in. */
  signal?: AbortSignal;
  /** Called when a résumé or note was written for an application, so the channel can hand it over. */
  wrote?: (application: Application, parts: { resume: boolean; note: boolean }) => void;
  /** Called when a document was written or rewritten, so a channel with no screen can hand it over. */
  handed?: (paper: Paper) => void;
  /** Called with the gallery photos to send, by a channel with no screen to open them on. */
  sent?: (ids: string[]) => void;
  /** Changes what is on the page the message came from, or its sound. Absent when it came from somewhere with no page. */
  control?: (change: ScreenControl) => void;
  /** Has that page do something and waits for it to say what happened. */
  ask?: (change: ScreenControl) => Promise<HandAnswer>;
  /** What that page said about itself, when it did. */
  page?: PageState;
  /**
   * The idea the talk is about, if it is about one, and whether the
   * conversation is in discussion mode. `adopt` makes an idea that one, on
   * the page as well; it is absent when there is no page to show it on.
   */
  discussion?: { about: string | null; mode?: boolean; adopt?: (id: string) => void };
}

/** `pictures` are shown to the model with the words: small pictures from the gallery, for it to tell apart by eye. */
export type Outcome = { content: string; is_error?: boolean; pictures?: { type: string; data: string }[] };

/** How many photos a search lists, and how many of them it will show as pictures. */
const PHOTOS_LISTED = 12;
const PHOTOS_SHOWN = 6;

/* Taking back money the assistant recorded deletes that one record. */
activity.undoable('money-recorded', ({ id }) => removeEntry(String(id)));

const problem = (content: string): Outcome => ({ content, is_error: true });
const unknownId = (id: unknown) =>
  problem(`No item has the id ${JSON.stringify(id)}. The ids in use are: ${store.list().map((item) => item.id).join(', ') || 'none'}.`);

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** Tells the model how what it wrote reaches the user, so it can say so. */
function delivery(application: Application, written: { resume?: string; note?: string }, origin: Origin) {
  if (!written.resume && !written.note) return '';
  const parts = [written.resume && 'the résumé as a Word file', written.note && 'the note as a message of its own'].filter(Boolean).join(' and ');
  return origin === 'telegram'
    ? ` Right after your reply the user is sent ${parts}.`
    : ` The user can get ${written.resume ? 'the résumé as a Word file' : ''}${written.resume && written.note ? ' and ' : ''}${written.note ? 'the note to copy' : ''} under Jobs on the screen, in the entry for ${application.company}.`;
}

const chase = (application: Application) =>
  application.followUpOn && (application.status === 'applied' || application.status === 'interview')
    ? ` A reminder to follow up is set for ${application.followUpOn}.`
    : '';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A line for the screen while a tool that takes more than a moment runs; null for the quick ones. */
export function workingOn(name: string, input: unknown): string | null {
  const args = (input ?? {}) as Record<string, unknown>;
  if (name === 'prepare_application') return args.request ? 'Rewriting your application…' : 'Writing your résumé and a note to go with it…';
  if (name === 'categorize_transactions') return 'Sorting your transactions…';
  if (name === 'get_finances' || name === 'find_transactions') return 'Looking at your finances…';
  if (name === 'search_past_conversations') return 'Looking through our past conversations…';
  if (name === 'read_file') return 'Reading further into the file…';
  if (name === 'find_photos' && args.look === true) return 'Looking through your photos…';
  return null;
}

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

/**
 * The tools of a conversation whose web searches are handed to another
 * model: the same, except that the search which runs inside the request is
 * replaced by one that is carried out here (see websearch.ts).
 */
export const HANDED_TOOLS: Anthropic.Beta.Messages.BetaToolUnion[] = [
  {
    name: 'search_web',
    description:
      'Search the web. The search is carried out by another model, which reads the pages it finds and reports back what they say, naming its sources and listing the pages. Call it whenever you would look something up: news, prices, opening hours, anything that changes over time, or a fact you are not sure of. One call per question; ask for one thing at a time, in the words a person would type into a search engine. Base what you tell the user on the report, and say so if it found nothing.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What to search for.' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  ...TOOLS.slice(1),
];

/** Run one tool call. The input comes from the model, so every field is checked before use. */
export async function runTool(name: string, input: unknown, turn: Turn): Promise<Outcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  try {
    return await run(name, args, turn);
  } catch (error) {
    /* A LedgerError is written for the model to act on; anything else is a fault to report plainly. */
    if (!(error instanceof LedgerError)) console.error(`[tools] ${name}`, error);
    return problem(error instanceof Error ? error.message : String(error));
  }
}

/** The most text kept for one posting, résumé or note. */
const MAX_TEXT = 40_000;
/** The longest a memory may be. An idea worth building is a small design, so it gets more room than a fact. */
const MAX_MEMORY = 600;
const MAX_IDEA = 1500;

const NO_SCREEN = 'The user is not at the screen: this message came from Telegram, which has no screen to change. Nothing was done.';
const SCREEN_NAMES: Record<Screen, string> = {
  home: 'Every screen is closed',
  today: "The day's cards are open",
  discuss: 'Discussion mode is on and the saved topics are listed',
  history: 'The History screen is open',
  activity: 'The Activity screen is open',
  bin: 'The recycle bin is open',
  visitors: 'The Visitors screen is open',
  memory: 'The Memory screen is open',
  jobs: 'The Jobs screen is open',
  documents: 'The Documents screen is open',
  consider: 'The To consider board is open',
  ideas: `The screen of your own ideas, which the user sees as ${ASSISTANT_NAME}'s ideas, is open`,
  health: 'The Health screen is open',
  habits: 'The Habits screen is open',
  guitar: 'The Guitar screen is open',
  gallery: 'The Gallery is open',
  balances: 'The Balances screen is open, showing each account and the month\'s income and spending from the expense tracker',
  usage: 'The Usage screen is open',
  settings: 'The Settings screen is open: the look, the voice, the model for each kind of work, the daily spending limit, quiet hours and the switches for background work',
  voice: 'The Settings screen is open at its Voice part',
  news: 'The release notes are open',
};

/** A habit can be named by its own id, as the current state lists it, as well as by the id of its place on the screen. */
const onScreen = <Id extends string | undefined>(screen: Screen, id: Id) => (screen === 'habits' && id && !id.startsWith('habit-') ? habitPartId(id) : id);

/** Which of the two models is thinking, and what each is charged at. */
function modelsInWords(discussing = false) {
  const use = modelChoice();
  const dollars = (amount: number) => (Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`);
  const rate = (model: string) => {
    const price = priceOf(model);
    return price ? `${dollars(price.input)} in and ${dollars(price.output)} out per million tokens` : 'at a price that is not listed here';
  };
  const [mine, other] = use === 'main' ? [mainModel(), cheaperModel()] : [cheaperModel(), mainModel()];
  /* Past the day's spending limit, when the user chose so, everything is on the cheaper model whatever else is picked. */
  if (cheaperForNow()) {
    const limit = settings().spendLimit!;
    return `You are thinking with ${cheaperModel()} (${rate(cheaperModel())}), the cheaper model, because today's spending ($${spentToday().toFixed(2)}) has passed the daily limit of $${limit.toFixed(2)} set on the Settings screen. Until tomorrow everything runs on it. The main model is ${mainModel()} (${rate(mainModel())}).`;
  }
  /* On top of the switch, a kind of work can have a model of its own. */
  const own = chosenModels();
  const kind = discussing ? 'discussion' : 'chat';
  const named = FEATURES.filter((feature) => own[feature.id]).map((feature) => `${feature.name}: ${own[feature.id]} (${rate(own[feature.id]!)})`);
  const picked = named.length
    ? ` On the Settings screen these kinds of work have been given a model of their own: ${named.join('; ')}. The rest follow the switch, except speaking first and the key points in History, which use the cheaper model.`
    : ' On the Settings screen any kind of work (everyday chat, discussion mode, web searches, the morning job search, job applications, the nightly review, speaking first, the key points in History) can be given a model of its own; none has one now.';
  const thinking = own[kind]
    ? `You are thinking with ${own[kind]} (${rate(own[kind]!)}), the model picked for ${discussing ? 'discussion mode' : 'everyday chat'} on the Settings screen. The switch on the Usage screen is on the ${use} one of the two models, ${mine} (${rate(mine)}); the other, the ${use === 'main' ? 'cheaper' : 'main'} one, is ${other} (${rate(other)}).`
    : `You are thinking with ${mine} (${rate(mine)}), the ${use} one of the two models. The other, the ${use === 'main' ? 'cheaper' : 'main'} one, is ${other} (${rate(other)}). The user picks between them on the Usage screen, and a change starts a new conversation.`;
  const limit = settings().spendLimit;
  const limited = limit === null ? '' : ` The daily spending limit set on the Settings screen is $${limit.toFixed(2)}; $${spentToday().toFixed(2)} has been spent today${overLimit() ? ', which is past it' : ''}.`;
  return thinking + picked + limited;
}

/** Open a screen on the page, checking first that what is to be highlighted is really there. */
/** The screens made of several named parts: pointing at one, or at something in one, shows that part by itself. */
const IN_PARTS = ['today', 'health', 'guitar', 'habits'] as const satisfies readonly Screen[];

async function showScreen(args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  if (!turn.control) return problem(NO_SCREEN);
  if (!(SCREENS as readonly unknown[]).includes(args.screen)) return problem(`screen must be one of: ${SCREENS.join(', ')}.`);
  let screen = args.screen as Screen;
  const id = onScreen(screen, text(args.id));
  if (args.tour !== undefined && args.tour !== null) return id ? problem('Give either id, to point at one thing, or tour, to go through several; not both.') : startTour(screen, args, turn);
  let shown = '';
  if (id) {
    if (screen === 'discuss') {
      const topic = topics.list().find((entry) => entry.id === id);
      await thoughts.ready;
      const thought = topic ? null : thoughts.get(id);
      if (!topic && !thought) {
        return problem(`No saved topic and no idea has the id ${JSON.stringify(id)}. The saved topics: ${topics.list().map((entry) => entry.id).join(', ') || 'none'}. The ideas to consider: ${thoughts.list().map((entry) => entry.id).join(', ') || 'none'}.`);
      }
      if (thought) {
        turn.control({ open: 'discuss', id: thought.id, asked: args.asked === true });
        /* Already in discussion mode, the talk so far carries on, now about this one. From everyday talk the mode changes, and with it the conversation. */
        const carried = turn.discussion?.mode ? nowDiscussing(turn, thought.id, 'changed') : '';
        if (carried) return { content: `The idea ${JSON.stringify(clip(thought.title, 80))} is loaded.${carried}` };
        return { content: `Discussion mode is on with the idea ${JSON.stringify(clip(thought.title, 80))} loaded: its page is beside you on the screen, and you are shown it with their next message, which starts the discussion.${args.asked === true ? '' : ' If the user was in the middle of something on another screen, they were shown a notice with a Show button instead.'}` };
      }
      shown = `the saved topic ${JSON.stringify(clip(topic!.title, 80))}`;
    } else if (screen === 'memory' || screen === 'ideas') {
      const entry = memory.list().find((other) => other.id === id);
      if (!entry) return problem(`No memory has the id ${JSON.stringify(id)}. The ids in use are: ${memory.list().map((other) => other.id).join(', ') || 'none'}.`);
      /* Ideas are memories of one kind, with a screen of their own. */
      screen = entry.kind === 'feature' ? 'ideas' : 'memory';
      shown = `${entry.kind === 'feature' ? 'your idea' : 'the memory'} ${JSON.stringify(clip(entry.text, 80))}`;
    } else if (screen === 'documents') {
      await documents.ready;
      const paper = documents.all().find((entry) => entry.id === id);
      if (!paper) return problem(`No document has the id ${JSON.stringify(id)}. ${documentIds()}`);
      shown = `${paper.kept ? 'their résumé on file' : `the document ${JSON.stringify(clip(paper.title, 80))}`} open for reading`;
    } else if (screen === 'jobs') {
      const application = applications.list().find((entry) => entry.id === id);
      if (!application) return problem(`No application has the id ${JSON.stringify(id)}. The ids in use are: ${applications.list().map((entry) => entry.id).join(', ') || 'none'}.`);
      shown = `${application.role} at ${application.company}`;
    } else if ((TOURED as readonly Screen[]).includes(screen)) {
      /* The rest are found among what the screen is made of: its named parts, and the things on it. */
      const there = await rows(screen as Toured);
      const row = there.find((entry) => entry.id === id);
      if (!row && screen === 'today') return unknownId(id);
      if (!row) return problem(`Nothing on ${screen} has the id ${JSON.stringify(id)}. What can be pointed at there: ${there.slice(0, 30).map((entry) => `${entry.id} (${entry.name})`).join(', ') || 'nothing yet'}.`);
      shown = row.name;
    } else {
      return problem(`Nothing can be highlighted on ${screen}.`);
    }
  }
  const asked = args.asked === true;
  turn.control({ open: screen, ...(id && { id }), asked });
  return {
    content:
      `${SCREEN_NAMES[screen]}${shown ? `, with ${shown}${screen === 'documents' ? '' : ' highlighted'}` : ''}.` +
      (shown && (IN_PARTS as readonly Screen[]).includes(screen) ? ' That part is shown by itself, with the rest of the screen put away; a Show everything button brings it back, and so does showing the screen again without an id.' : '') +
      (asked ? '' : ' If the user was in the middle of something on another screen, they were shown a notice with a Show button instead of being taken there.') +
      (screen === 'discuss' ? ' Their next message starts the discussion.' : ''),
  };
}

const documentIds = () => {
  const all = documents.list();
  return all.length === 0 ? 'There are no documents yet.' : `The documents: ${all.map((paper) => `${paper.id} (${JSON.stringify(clip(paper.title, 60))})`).join(', ')}.`;
};

/** Write a document out, or put a new version in the place of one, and put it in front of the user. */
async function writeDocument(args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  await documents.ready;
  const id = text(args.id);
  const title = text(args.title);
  const words = typeof args.text === 'string' ? args.text.trim() : '';
  if (words.length > MAX_DOCUMENT) return problem(`That is ${words.length.toLocaleString('en-US')} characters. A document holds ${MAX_DOCUMENT.toLocaleString('en-US')} at most: write it in parts, as documents of their own. Nothing was saved.`);
  let paper: Paper | null;
  if (id) {
    if (!documents.get(id)) return problem(`No document has the id ${JSON.stringify(id)}. ${documentIds()} Leave id out to write a new one.`);
    if (!title && !words) return problem('Give the new text, a new title, or both. Nothing was changed.');
    paper = documents.change(id, { ...(title && { title }), ...(words && { text: words }) });
  } else {
    if (!title) return problem('A new document needs a title that says what it is and for whom. Nothing was saved.');
    if (!words) return problem('A new document needs its text. Nothing was saved.');
    paper = documents.write(title, words);
  }
  if (!paper) return problem('That document is no longer there. Nothing was saved.');
  /* It is there to be read, so it is put in front of them: on the page it opens, and elsewhere the channel hands it over. */
  turn.control?.({ open: 'documents', id: paper.id, asked: false });
  turn.handed?.(paper);
  const reach = turn.control
    ? 'It has opened on their screen, on the Documents screen; had they been busy on another screen, they were given a notice with a Show button instead.'
    : 'It is being sent to them on Telegram after your reply, and it is on the Documents screen of the app.';
  return { content: `${id ? (words ? 'Replaced with the new version' : 'Renamed') : 'Written'}: [${paper.id}] ${JSON.stringify(paper.title)}, ${sizeInWords(paper.text)}. ${reach} Do not repeat its text in your reply.` };
}

/** Log what the user said about their body, all of it in one go. */
function logHealth(args: Record<string, unknown>): Outcome {
  const workout = args.workout as Record<string, unknown> | undefined | null;
  const cardio = args.cardio as Record<string, unknown> | undefined | null;
  if (!workout && !cardio && args.weight_kg == null) return problem('Give at least one of workout, cardio or weight_kg.');
  const day = text(args.date);
  const logged = [
    workout && health.log({ kind: 'workout', day, muscles: workout.muscles, note: workout.note }),
    cardio && health.log({ kind: 'cardio', day, minutes: cardio.minutes, speed: cardio.speed_kmh, note: cardio.note }),
    args.weight_kg != null && health.log({ kind: 'weight', day, kg: args.weight_kg }),
  ].filter((entry) => typeof entry === 'object' && entry !== null);
  const now = health.get();
  const week = gymWeek(now);
  const score = vitality(now, store.list().filter((item) => item.kind === 'medication')).score;
  return {
    content: `Logged ${logged.map((entry) => `[${entry.id}] ${entry.day}: ${entryWords(entry)}`).join('; ')}. This week: ${week.done} of ${week.target} training days.${score === null ? '' : ` Vitality ${score} of 100.`} It is on the Health screen.`,
  };
}

/** The most things one tour takes in. */
const MOST_TOURED = 20;
/** Where each thing takes a while to say, a tour of "all" is of the latest few. */
const FEWER: Partial<Record<Toured, number>> = { news: 6, history: 6, usage: 8 };
type Toured = (typeof TOURED)[number];

interface Row {
  id: string;
  /** What it is called when the model is told it was highlighted, or offered it as something to point at. */
  name: string;
  /** A few words for the model to speak from. */
  about: string;
  /** On the screen and able to be pointed at, but not part of a tour of everything. */
  aside?: true;
}

const money = (cost: number) => (cost > 0 && cost < 0.005 ? 'under $0.01' : `$${cost.toFixed(2)}`);
const minute = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
const REMOVERS: Record<Actor, string> = { assistant: 'you', screen: 'the user on the screen', telegram: 'the user from Telegram', search: 'the job search', review: 'the nightly review' };
/** One thing in the recycle bin, for the model. */
const binLine = (entry: Binned) => `${entry.kind} ${JSON.stringify(clip(entry.text, 120))}, removed ${minute(entry.at)} by ${REMOVERS[entry.by]}, cleared for good ${minute(entry.until)}`;

/** What can be toured or pointed at on a screen, in the order the screen lists it. */
async function rows(screen: Toured): Promise<Row[]> {
  if (screen === 'consider') {
    await thoughts.ready;
    return thoughts.rows();
  }
  if (screen === 'ideas') return memory.list().filter((entry) => entry.kind === 'feature').reverse().map((entry) => ({ id: entry.id, name: `your idea ${JSON.stringify(clip(entry.text, 80))}`, about: clip(entry.text, 200) }));
  if (screen === 'memory') {
    return MEMORY_KINDS.filter((kind) => kind !== 'feature').flatMap((kind) =>
      memory.list().filter((entry) => entry.kind === kind).map((entry) => ({ id: entry.id, name: `the memory ${JSON.stringify(clip(entry.text, 80))}`, about: `${kind}: ${clip(entry.text, 200)}` })),
    );
  }
  if (screen === 'documents') {
    await documents.ready;
    return documents.all().map((paper) => ({
      id: paper.id,
      name: paper.kept ? 'their résumé on file' : `the document ${JSON.stringify(clip(paper.title, 80))}`,
      about: `${paper.kept ? 'Their résumé on file' : clip(paper.title, 120)}: ${sizeInWords(paper.text)}, last changed ${paper.updatedAt.slice(0, 10)}. It begins: ${clip(paper.text.replace(/\s+/g, ' '), 160)}`,
    }));
  }
  if (screen === 'jobs') {
    const all = applications.list();
    return [...all.filter(isFind), ...all.filter((entry) => !isFind(entry))].map((entry) => ({ id: entry.id, name: `${entry.role} at ${entry.company}`, about: `${entry.role} at ${entry.company}, ${isFind(entry) ? 'found by the job search, not applied to' : entry.status}` }));
  }
  if (screen === 'activity') {
    return activity.list(undefined, MOST_TOURED).map((entry) => ({ id: entry.id, name: `the entry ${JSON.stringify(clip(entry.text, 80))}`, about: `${minute(entry.at)}, by ${entry.by}: ${clip(entry.text, 160)}${entry.undoneAt ? ' (taken back since)' : ''}` }));
  }
  if (screen === 'discuss') {
    return [...topics.list()]
      .sort((a, b) => Number(Boolean(a.doneOn)) - Number(Boolean(b.doneOn)) || b.savedAt.localeCompare(a.savedAt))
      .map((topic) => ({ id: topic.id, name: `the saved topic ${JSON.stringify(clip(topic.title, 80))}`, about: `${clip(topic.title, 120)}${topic.doneOn ? ' (done)' : ''}` }));
  }
  if (screen === 'today') {
    const items = store.list();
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
  if (screen === 'health') {
    await health.ready;
    const words = health.parts();
    return PARTS.health.map((part) => ({ id: part.id, name: `the part called ${part.name}`, about: clip(words[part.id], 500) }));
  }
  if (screen === 'habits') {
    await habits.ready;
    return habits.rows().map((row) => ({ ...row, about: clip(row.about, 500) }));
  }
  if (screen === 'guitar') {
    await guitar.ready;
    const words = guitar.parts();
    return PARTS.guitar.map((part) => ({ id: part.id, name: `the part called ${part.name}`, about: clip(words[part.id], 500) }));
  }
  if (screen === 'balances') {
    /* The two parts are always there to point at; what is said of each needs the expense tracker. */
    const sheet = await balanceSheet().catch(() => null);
    const none = 'The expense tracker could not be read just now, so there are no figures to give.';
    return [
      {
        id: PARTS.balances[0].id,
        name: 'the accounts',
        about: sheet ? clip(`Accounts. ${amount(sheet.netWorth, 'USD')} all together. ${sheet.accounts.map((account) => `${account.name}: ${amount(account.balance, account.currency)}`).join('; ')}.`, 500) : none,
      },
      {
        id: PARTS.balances[1].id,
        name: 'this month',
        about: sheet
          ? clip(`${monthName(sheet.month.key)}. ${amount(sheet.month.income, 'USD')} came in and ${amount(sheet.month.spent, 'USD')} was spent${sheet.month.byCategory.length ? `, most of it on ${sheet.month.byCategory.slice(0, 3).map((row) => `${row.category} (${amount(row.spent, 'USD')})`).join(', ')}` : ''}. The month before: ${amount(sheet.previous.income, 'USD')} in, ${amount(sheet.previous.spent, 'USD')} spent.`, 500)
          : none,
      },
    ];
  }
  if (screen === 'settings') {
    const own = chosenModels();
    const uses = (feature: (typeof FEATURES)[number]) =>
      feature.id === 'search' && !searchModel(modelFor('chat')) ? 'made by the model of the conversation' : `${modelFor(feature.id)}${own[feature.id] ? ', picked for it' : ', by its rule'}`;
    const { theme, personality, spendLimit, overLimit: then, quiet, background } = settings();
    return [
      { id: 'settings-look', name: 'the look', about: `Look: the theme. ${THEMES.find((entry) => entry.id === theme)!.name} is worn now. The three to pick from: ${THEMES.map((entry) => `${entry.name} (${entry.hint.replace(/\.$/, '')})`).join('; ')}.` },
      { id: 'settings-personality', name: 'the personality', about: `Personality: how you talk. ${PERSONALITIES.find((entry) => entry.id === personality)!.name} is picked now. The three to pick from: ${PERSONALITIES.map((entry) => `${entry.name} (${entry.hint.replace(/\.$/, '')})`).join('; ')}. It changes your manner of speaking only, not what you write down or do, and the user changes it here; you cannot.` },
      { id: 'settings-voice', name: 'the voice settings', about: 'Voice: how the user talks to you and hears you on this device. Hands free or hold to talk, how long a pause ends a message, whether they can speak over you, the wake word, whether you speak first, the standby acts and the sounds while an answer is on its way, and the timing of the subtitles. What is picked there is kept by the device, so you cannot read it from here.' },
      { id: 'settings-models', name: 'the models', about: clip(`Models, one for each kind of work. ${FEATURES.map((feature) => `${feature.name}: ${uses(feature)}`).join('. ')}.`, 700) },
      {
        id: 'settings-spending',
        name: 'the spending limit',
        about:
          spendLimit === null
            ? `Spending: no daily limit is set. $${spentToday().toFixed(2)} has been spent on the model today. With a limit, the user is told on Telegram when a day's spending passes it, and can have everything run on the cheaper model until the next day.`
            : `Spending: the daily limit is $${spendLimit.toFixed(2)}, and $${spentToday().toFixed(2)} has been spent today${overLimit() ? ', which is past it' : ''}. Past the limit: ${OVER_LIMIT.find((entry) => entry.id === then)!.name.toLowerCase()}.`,
      },
      { id: 'settings-quiet', name: 'the quiet hours', about: quiet ? `Quiet hours: from ${quiet.from} to ${quiet.to}. Between them no reminder is sent on Telegram and you do not speak first; what came due is sent when they end.` : 'Quiet hours: none are set. With them, no reminder is sent on Telegram and you do not speak first between two times of the day.' },
      { id: 'settings-data', name: 'the export', about: 'Your data: a button that downloads everything you keep for the user as one zip file (the items, the memory, the conversations, documents, photos, logs and settings), with the sign-in key and the Google connection left out. Only the user can press it; you cannot make or send the export yourself.' },
      { id: 'settings-background', name: 'the background work', about: `Background work, each with a switch. ${BACKGROUND.map((work) => `${work.name}: ${background[work.id] ? 'on' : 'off'}`).join('. ')}.` },
    ];
  }
  if (screen === 'usage') {
    const spent = usageSummary(30);
    if (spent.length === 0) return [];
    const days = [...new Set(spent.map((row) => row.day))];
    const sum = (count: number) => spent.filter((row) => days.slice(0, count).includes(row.day)).reduce((total, row) => total + row.cost, 0);
    return [
      { id: PARTS.usage[0].id, name: 'the totals', about: `Totals. ${money(sum(1))} on ${days[0]}, the latest day with any; ${money(spent.reduce((total, row) => total + row.cost, 0))} over the last 30 days, on ${days.length} of them.` },
      ...days.map((day) => {
        const mine = spent.filter((row) => row.day === day);
        return { id: usageDayId(day), name: `the costs of ${day}`, about: `${day}: ${money(mine.reduce((total, row) => total + row.cost, 0))} in all. ${mine.map((row) => `${row.purpose}: ${row.requests} ${row.requests === 1 ? 'request' : 'requests'}, ${money(row.cost)}, ${Math.round(row.cached * 100)}% of what was sent read from the cache`).join('; ')}.` };
      }),
    ];
  }
  if (screen === 'news') {
    return RELEASES.map((release) => ({ id: releaseId(release), name: `the release note ${JSON.stringify(release.title)}`, about: `${release.date}, ${release.title}: ${clip(release.changes.map((change) => change.text).join(' '), 320)}` }));
  }
  /* The key points pinned above a conversation on the screen, so that he can say what is in it. */
  const pinned = (firstAt: string) => {
    const points = keyPointsOf(firstAt);
    return points.length ? `. Pinned above it as key points: ${points.map((point) => `${point.kind}: ${clip(point.text, 140)}`).join('; ')}` : '';
  };
  /* History: the conversations the screen lists, which are the latest exchanges grouped by the pauses between them. */
  return intoTalks(await history()).map((talk) => {
    const first = talk.exchanges[0];
    const last = talk.exchanges.at(-1)!;
    return {
      id: talkId(talk.id),
      name: `the conversation that began at ${minute(first.at)}`,
      about: `Began ${minute(first.at)}, ${talk.exchanges.length} ${talk.exchanges.length === 1 ? 'exchange' : 'exchanges'}${talk.exchanges.some((exchange) => exchange.channel === 'telegram') ? ', on Telegram' : ''}. It opened with them saying: ${JSON.stringify(clip(first.heard, 140))}${last.said ? `; your last answer in it: ${JSON.stringify(clip(last.said, 140))}` : ''}${pinned(talk.id)}`,
    };
  });
}

/** Open a screen and begin taking the user through some of what is on it. The model then speaks of each in turn. */
async function startTour(screen: Screen, args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  if (!turn.control) return problem(NO_SCREEN);
  if (!(TOURED as readonly Screen[]).includes(screen)) return problem(`A tour works on: ${TOURED.join(', ')}. ${screen} has nothing to go through.`);
  const there = await rows(screen as Toured);
  let chosen = there.filter((row) => !row.aside);
  if (chosen.length === 0) return problem(`There is nothing on ${screen} to go through yet. Say so.`);
  let most = MOST_TOURED;
  if (args.tour === 'all') most = FEWER[screen as Toured] ?? MOST_TOURED;
  else {
    const wanted = Array.isArray(args.tour) ? args.tour.map((id) => onScreen(screen, text(id))).filter(Boolean) : [];
    if (wanted.length === 0) return problem('tour must be "all" or a list of ids.');
    const unknown = wanted.filter((id) => !there.some((row) => row.id === id));
    if (unknown.length > 0) return problem(`Not on ${screen}: ${unknown.join(', ')}. The ids there are: ${there.slice(0, 40).map((row) => row.id).join(', ')}.`);
    chosen = wanted.map((id) => there.find((row) => row.id === id)!);
  }
  const left = Math.max(0, chosen.length - most);
  chosen = chosen.slice(0, most);
  const pace = (TOUR_PACES as readonly unknown[]).includes(args.pace) ? (args.pace as TourPace) : undefined;
  turn.control({ open: screen, tour: chosen.map((row) => row.id), ...(pace && { pace }), asked: args.asked === true });
  return {
    content:
      `${SCREEN_NAMES[screen]} and a tour of ${chosen.length === 1 ? 'one thing' : `${chosen.length} things`} has begun, with the first lit.` +
      (left > 0 ? ` ${left} more were left out to keep it short; offer to carry on with them afterwards.` : '') +
      ' Now take the user through them in the order below. For each, write its marker exactly as given, in double square brackets, and then one sentence about it in your own words, two at most; do not read it out. The marker is never spoken or shown: it moves the screen to that item just before you speak of it, so every item needs its own, at the start of what you say about it. Say nothing between items that is not about one of them, and close with one short line.' +
      ' While you speak the user can say slower, faster, pause, go back, next or stop, and the screen does that itself without asking you.\n' +
      chosen.map((row) => `[[${row.id}]] ${row.about}`).join('\n'),
  };
}

/** Move the open screen by a page. */
function scrollScreen(args: Record<string, unknown>, turn: Turn): Outcome {
  if (!turn.control) return problem(NO_SCREEN);
  if (!(SCROLL_DIRECTIONS as readonly unknown[]).includes(args.direction)) return problem(`direction must be one of: ${SCROLL_DIRECTIONS.join(', ')}.`);
  const direction = args.direction as ScrollDirection;
  turn.control({ scroll: direction });
  return { content: direction === 'top' || direction === 'bottom' ? `Scrolled the screen in front to the ${direction}.` : `Scrolled the screen in front ${direction} by a page, if it has more that way.` };
}

/** Work one control on the page, and say what the page said came of it. */
async function pressControl(args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  if (!turn.ask) return problem(NO_SCREEN);
  const id = typeof args.id === 'string' ? args.id.trim() : '';
  if (!id) return problem('id must be the id of a control. see_controls lists those on the screen.');
  if (args.screen !== undefined && !(SCREENS as readonly unknown[]).includes(args.screen)) return problem(`screen must be one of: ${SCREENS.join(', ')}.`);
  const value = args.value === undefined || args.value === null ? undefined : typeof args.value === 'boolean' ? (args.value ? 'on' : 'off') : String(args.value).trim();
  const answer = await turn.ask({
    ...(args.screen !== undefined && { open: args.screen as Screen, asked: true }),
    press: { id, ...(value !== undefined && value !== '' && { value }), ...(args.confirmed === true && { confirmed: true }) },
  });
  return answer.ok ? { content: answer.text } : problem(answer.text);
}

/** The controls on the page in front of the user, as the page tells them. */
async function seeControls(args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  if (!turn.ask) return problem(NO_SCREEN);
  if (args.screen !== undefined && !(SCREENS as readonly unknown[]).includes(args.screen)) return problem(`screen must be one of: ${SCREENS.join(', ')}.`);
  const within = typeof args.within === 'string' && args.within.trim() ? args.within.trim() : undefined;
  const answer = await turn.ask({ ...(args.screen !== undefined && { open: args.screen as Screen, asked: true }), see: { ...(within && { within }) } });
  return answer.ok ? { content: answer.text } : problem(answer.text);
}

/** Switch the voice, the listening or the wake word on the page. */
function setSound(args: Record<string, unknown>, turn: Turn): Outcome {
  if (!turn.control) return problem(NO_SCREEN);
  const { page } = turn;
  const change: ScreenControl = {};
  const said: string[] = [];
  const phrase = wakePhrase();
  const wakeOn = typeof args.wake_word === 'boolean' ? args.wake_word && page?.wake !== 'none' : page?.wake === 'on';

  if (typeof args.wake_word === 'boolean') {
    if (args.wake_word && page?.wake === 'none') {
      said.push('The wake word cannot be used in this browser: it needs a page opened over HTTPS or on the machine itself.');
    } else {
      change.wake = args.wake_word;
      said.push(
        args.wake_word
          ? `The wake word is on: while this page is open, saying "${phrase}" starts a conversation. The browser may ask them to allow the microphone.` +
              (page?.phone ? ' On a phone this is an experiment: it works only while the page is open and in front, and may not always catch the phrase. Tell them so in a few words.' : '')
          : 'The wake word is off.',
      );
    }
  }
  if (typeof args.voice === 'boolean') {
    change.voice = args.voice;
    said.push(args.voice ? 'Your voice is on, from this reply onwards.' : 'You are muted: this reply and those after it are shown as text, not spoken. They can ask you to unmute, or press the speaker button.');
  }
  if (typeof args.microphone === 'boolean') {
    if (args.microphone && page && !page.hears) {
      said.push('This browser cannot listen: it has no speech recognition, or the page was not opened over HTTPS.');
    } else {
      change.microphone = args.microphone;
      said.push(
        args.microphone
          ? 'You will start listening as soon as this reply has been spoken.'
          : `You stop listening after this reply. To talk to you again they press the microphone button${wakeOn ? `, or say "${phrase}"` : ''}; typing still reaches you.` +
              (wakeOn ? ` The wake word itself is still on, which means the browser keeps listening for that phrase and nothing else; set wake_word to false as well if they want the microphone closed altogether.` : ''),
      );
    }
  }
  if (typeof args.text_chat === 'boolean') {
    if (args.text_chat === (page?.chat === true)) {
      said.push(args.text_chat ? 'The text chat is already on.' : 'The text chat is not on.');
    } else {
      change.chat = args.text_chat;
      /* The chat decides the voice and the listening, so nothing else asked for them in the same call stands. */
      delete change.voice;
      delete change.microphone;
      said.push(
        args.text_chat
          ? 'The text chat is on: this reply and those after it are written out as messages, nothing is spoken and the microphone is closed. They leave it with the Back to voice button above the messages, the chat button in the message box, or by asking you.'
          : 'The text chat is off: the screen is back to you speaking, with your voice as it was before the chat.',
      );
    }
  }
  if (said.length === 0) return problem('Say what to change: voice, microphone, wake_word or text_chat.');
  if (Object.keys(change).length > 0) turn.control(change);
  return { content: said.join(' ') };
}

/**
 * The talk turns out to be about one of the user's ideas: the model has just
 * noted it, or read or changed it. That idea becomes the one in discussion,
 * on the page too, and the model is told so. With none beside the character
 * any of the three does it. With one there already, only work on a different
 * idea moves the talk to it: reading another for comparison, or noting a new
 * one in passing, leaves the talk where it is. Returns what to add to the
 * tool's result, which is nothing when nothing changed or there is no page.
 */
function nowDiscussing(turn: Turn, id: string, by: 'read' | 'noted' | 'changed'): string {
  const talk = turn.discussion;
  const thought = thoughts.get(id);
  if (!talk?.adopt || !thought || thought.stage === 'dropped' || talk.about === thought.id) return '';
  if (talk.about && by !== 'changed') return '';
  const moved = Boolean(talk.about);
  talk.about = thought.id;
  talk.adopt(thought.id);
  return (
    `\n\n${moved ? 'The talk has moved to this idea: its page has taken the place of the other one' : 'The talk is now about this idea: its page has appeared'} beside you on the user's screen, and from their next message it comes with the state under "In discussion". ` +
    'From here on keep that page yourself as the two of you talk, in the same turn as your reply and without being asked: what it is and why it matters as soon as they are clear, each open question as it comes up, each decision as it is made. ' +
    'What you look up for it on the web and save to dig into is tied to it by itself, so save that without asking.'
  );
}

/** Read from the To consider board, or note or change one idea on it. */
function setIdea(name: string, args: Record<string, unknown>, turn: Turn): Outcome {
  const { origin } = turn;
  const id = text(args.id);
  if (name === 'get_idea') return { content: id ? thoughts.page(id) + nowDiscussing(turn, id, 'read') : thoughts.detail() };
  if (args.remove === true) {
    const removed = id ? thoughts.remove(id) : null;
    if (!removed) return problem(`No idea has the id ${JSON.stringify(args.id)}. The current state lists them with their ids.`);
    const open = removed.paused ? 0 : removed.tasks.filter((task) => !task.doneOn).length;
    return { content: `Removed ${JSON.stringify(removed.title)} from the To consider board.${open > 0 ? ` Its ${open === 1 ? 'open task stays' : `${open} open tasks stay`} among the user's tasks.` : ''}` };
  }
  const given = {
    title: args.title,
    note: args.note,
    what: args.what,
    why: args.why,
    questions: args.questions,
    decided: args.decided,
    phases: args.phases,
    related: args.related,
    unrelated: args.unrelated,
    reading: args.reading,
    not_reading: args.not_reading,
    stage: args.stage,
    dropped: args.dropped_because,
    paused: args.paused,
    paused_because: args.paused_because,
  };
  const tasks = Array.isArray(args.tasks) && args.tasks.length > 0 ? args.tasks : null;
  let thought = id ? thoughts.change(id, given, origin) : thoughts.add(given);
  /* A new idea can come with more than a title and a line. */
  if (!id && Object.entries(given).some(([key, value]) => key !== 'title' && key !== 'note' && value != null)) thought = thoughts.change(thought.id, { ...given, title: undefined, note: undefined }, origin);
  let planned = '';
  if (tasks) {
    const made = thoughts.plan(thought.id, tasks, origin);
    thought = made.thought;
    planned = ` ${made.added.length === 1 ? 'One task was' : `${made.added.length} tasks were`} added to the user's tasks: ${made.added.map((task) => `[${task.id}] ${task.text}${task.phase ? ` (${task.phase})` : ''}`).join('; ')}.`;
  }
  const done = thought.tasks.filter((task) => task.doneOn).length;
  const tied = readingOf(thought, topics.list()).length;
  return {
    content:
      `${id ? 'Now' : 'Noted on the To consider board as'} [${thought.id}] ${thought.title}: ${thought.stage}` +
      `${thought.stage === 'dropped' && thought.dropped ? ` (${thought.dropped})` : ''}` +
      `${thought.paused && thought.stage !== 'dropped' ? `, paused since ${thought.paused.on}${thought.paused.why ? ` (${thought.paused.why})` : ''}${thought.paused.held?.length ? `, with ${thought.paused.held.length === 1 ? 'its open task' : `its ${thought.paused.held.length} open tasks`} off the user's tasks until it is picked up again` : ''}` : ''}; ` +
      `${thought.what ? 'what it is is written' : 'what it is is not written yet'}, ${thought.why ? 'why it matters is written' : 'why it matters is not'}, ` +
      `${thought.questions.length} open ${thought.questions.length === 1 ? 'question' : 'questions'}, ${thought.decisions.length} ${thought.decisions.length === 1 ? 'decision' : 'decisions'}, ${thought.notes.length} loose ${thought.notes.length === 1 ? 'thought' : 'thoughts'}` +
      `${thought.tasks.length ? `, ${done} of ${thought.tasks.length} tasks done` : ''}${tied ? `, ${tied} saved ${tied === 1 ? 'topic' : 'topics'} tied to it` : ''}.${planned}` +
      nowDiscussing(turn, thought.id, id ? 'changed' : 'noted'),
  };
}

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  const { origin, pages } = turn;

  /* A web search made by the model chosen for searches: it reads the pages and reports, and the page is told as for any search. */
  if (name === 'search_web') {
    const query = text(args.query);
    if (!query) return problem('Say what to search for.');
    if (!turn.searcher) return problem('Web searches are not handed over in this conversation.');
    turn.searching?.();
    const { report, results } = await handedSearch(turn.searcher, query, turn.heard, turn.signal);
    for (const result of results) if (!pages.some((page) => page.url === result.url)) pages.push(result);
    turn.found?.(query, results);
    return { content: report };
  }

  if (name === 'show_screen') return showScreen(args, turn);
  if (name === 'scroll_screen') return scrollScreen(args, turn);
  if (name === 'press_control') return pressControl(args, turn);
  if (name === 'see_controls') return seeControls(args, turn);
  if (name === 'get_guitar') {
    await guitar.ready;
    return { content: guitar.detail() };
  }
  if (name === 'set_briefing') {
    try {
      const now = briefing.set({ on: args.on, time: args.time });
      const stands = now.on ? `The morning briefing is on, sent at ${now.time} each day.` : 'The morning briefing is off.';
      if (args.send_now !== true) return { content: stands };
      const sent = await briefing.send();
      return { content: `${sent ? "Today's briefing has been sent to Telegram." : "Today's briefing could not be sent: Telegram is not connected, or the user has not written to the bot yet."} ${stands}` };
    } catch (error) {
      if (error instanceof BriefingError) return problem(error.message);
      throw error;
    }
  }

  if (name === 'get_usage') return { content: `${modelsInWords(turn.discussion?.mode === true)}\n\n${usageReport(typeof args.days === 'number' ? args.days : 30)}` };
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
      const given = { name: args.name, icon: args.icon, target: args.days_a_week, source: args.counts, item: args.item_id, practice: args.guitar_practice ?? undefined };
      const habit = id ? habits.change(id, given) : habits.add(given);
      return { content: `${id ? 'Changed' : 'Now tracking'} [${habit.id}] ${habit.name}: ${habitWords(habits.now(habit.id))}. ${id ? '' : 'Its ring is on the screen beside the heart, and its calendar is on the Habits screen.'}`.trim() };
    } catch (error) {
      if (error instanceof HabitError) return problem(error.message);
      throw error;
    }
  }
  if (name === 'log_health' || name === 'set_health_profile' || name === 'get_health' || name === 'remove_health_entry') {
    await health.ready;
    try {
      if (name === 'log_health') return logHealth(args);
      if (name === 'get_health') return { content: health.detail() };
      if (name === 'remove_health_entry') {
        const removed = health.remove(text(args.id) ?? '');
        return removed ? { content: `Removed: ${removed.day}, ${entryWords(removed)}.` } : problem(`No health entry has the id ${JSON.stringify(args.id)}. get_health lists the latest with their ids.`);
      }
      const profile = health.setProfile({ heightCm: args.height_cm, goalKg: args.goal_weight_kg, gymTarget: args.training_days_a_week, cardioTarget: args.cardio_days_a_week, conditions: args.conditions });
      return { content: `The profile is now: ${JSON.stringify(profile)}.` };
    } catch (error) {
      if (error instanceof HealthError) return problem(error.message);
      throw error;
    }
  }
  if (name === 'set_sound') return setSound(args, turn);
  if (name === 'set_idea' || name === 'get_idea') {
    await thoughts.ready;
    try {
      return setIdea(name, args, turn);
    } catch (error) {
      if (error instanceof ThoughtError) return problem(error.message);
      throw error;
    }
  }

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
      },
      origin,
    );
    return { content: JSON.stringify(item) };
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
    const item = store.update(String(args.id), patch, origin);
    return item ? { content: JSON.stringify(item) } : unknownId(args.id);
  }

  if (name === 'remove_item') {
    const item = store.remove(String(args.id), origin);
    return item ? { content: `Removed ${JSON.stringify(item.text)}. It is in the recycle bin for ${BIN_DAYS} days, from where it can be put back.` } : unknownId(args.id);
  }

  if (name === 'get_bin' || name === 'restore_removed') {
    await Promise.all([store.ready, memory.ready, topics.ready, documents.ready, health.ready, habits.ready, thoughts.ready]);
    const held = activity.bin();
    const listed = held.length > 0 ? `In the recycle bin, newest first:\n${held.map((entry) => `- ${entry.id}: ${binLine(entry)}`).join('\n')}` : `The recycle bin is empty: nothing removed in the last ${BIN_DAYS} days is waiting to be put back.`;
    if (name === 'get_bin') return { content: listed };
    const ids = Array.isArray(args.ids) ? args.ids.filter((id): id is string => typeof id === 'string') : [];
    const wanted = held.filter((entry) => ids.includes(entry.id));
    const unknown = ids.filter((id) => !held.some((entry) => entry.id === id));
    if (wanted.length === 0) return { content: `${ids.length === 0 ? 'Say which things to put back, by their bin ids.' : `Nothing in the recycle bin has the id ${unknown.map((id) => JSON.stringify(id)).join(' or ')}.`} Nothing was put back. ${listed}`, is_error: true };
    const { undone, failed } = await activity.undo(wanted.map((entry) => entry.id));
    const back = wanted.filter((entry) => undone.includes(entry.id));
    const said = [
      back.length > 0 ? `Put back ${back.map((entry) => `the ${entry.kind} ${JSON.stringify(clip(entry.text, 100))}`).join(', ')}.` : '',
      ...failed.map((miss) => `${JSON.stringify(wanted.find((entry) => entry.id === miss.id)?.text ?? miss.id)} could not be put back: ${miss.why}`),
      unknown.length > 0 ? `Nothing in the recycle bin has the id ${unknown.map((id) => JSON.stringify(id)).join(' or ')}.` : '',
    ].filter(Boolean);
    return { content: said.join(' '), ...(back.length === 0 && { is_error: true }) };
  }

  if (name === 'remember' || name === 'update_memory' || name === 'forget') {
    const known = () => `The ids in use are: ${memory.list().map((entry) => entry.id).join(', ') || 'none'}.`;
    const kind = (MEMORY_KINDS as readonly unknown[]).includes(args.kind) ? (args.kind as MemoryKind) : undefined;
    const words = typeof args.text === 'string' ? args.text.trim() : '';
    if (name === 'forget') {
      const gone = memory.remove(String(args.id));
      return gone ? { content: `Forgotten: ${JSON.stringify(gone.text)}.` } : problem(`No memory has the id ${JSON.stringify(args.id)}. ${known()}`);
    }
    if (!words) return problem('Give the text to remember.');
    /* Said, not cut: a memory that stops in the middle of a sentence has lost what came after without anyone knowing. */
    const kept = name === 'update_memory' ? (kind ?? memory.list().find((entry) => entry.id === String(args.id))?.kind) : (kind ?? 'about');
    const most = kept === 'feature' ? MAX_IDEA : MAX_MEMORY;
    if (words.length > most) return problem(`That is ${words.length} characters and ${kept === 'feature' ? 'an idea' : 'a memory'} can hold ${most}. Nothing was saved. Say it more briefly, keeping every decision in it, and save it again.`);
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
        activity.note({ where: { screen: 'today', id: 'today-date' }, area: 'setting', text: `Set the weather to follow ${place.name}` });
        return { content: `The weather now follows ${place.name}. ${JSON.stringify(await weatherFor())}` };
      }
      return { content: JSON.stringify(await weatherFor(typeof args.place === 'string' && args.place.trim() ? args.place : undefined)) };
    } catch (error) {
      if (error instanceof WeatherError) return problem(error.message);
      throw error;
    }
  }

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

  if (name === 'save_to_dig_into') {
    const title = text(args.title);
    if (!title) return problem('title must not be empty.');
    if (pages.length === 0) return problem('There are no pages to save yet. Search the web first, then call this again in the same turn.');
    const saved = topics.add({ title, note: text(args.note) ?? '', results: pages.slice(0, 12) });
    /* What was looked up for an idea belongs to it: the one named, or the one this discussion is about. */
    await thoughts.ready;
    const idea = text(args.idea) ?? turn.discussion?.about ?? null;
    let tied = '';
    if (idea) {
      try {
        tied = ` It is tied to the idea ${JSON.stringify(clip(thoughts.change(idea, { reading: [saved.id] }).title, 80))} and listed on that idea's page under Reading.`;
      } catch (error) {
        if (!(error instanceof ThoughtError)) throw error;
        tied = ` It was not tied to an idea: ${error.message}`;
      }
    }
    return { content: `Saved as [${saved.id}] with ${saved.results.length} pages. It now shows as a panel in the Discuss view.${tied}` };
  }

  if (name === 'finish_saved_topic') {
    const id = String(args.id);
    const topic = args.remove === true ? topics.remove(id) : topics.setDone(id, true);
    if (!topic) return problem(`No saved topic has the id ${JSON.stringify(args.id)}. The ids in use are: ${topics.list().map((t) => t.id).join(', ') || 'none'}.`);
    return { content: `${args.remove === true ? 'Removed' : 'Marked as read'}: ${JSON.stringify(topic.title)}.` };
  }

  if (name === 'save_resume') {
    const given = text(args.text);
    const file = given ? null : lastFile.get();
    if (!given && !file) return problem('There is no file to keep: none has arrived since I was last restarted. Ask the user to send the résumé again, or give its text.');
    const words = (given ?? file!.text).slice(0, MAX_TEXT);
    if (words.length < 200) return problem('That is too short to be a résumé. Nothing was saved.');
    const kept = resume.set(words, file?.name);
    return { content: `Kept on file: ${kept.text.split(/\s+/).length} words${file ? `, from ${file.name}` : ''}.` };
  }

  if (name === 'get_resume') {
    const kept = resume.get();
    if (!kept) return problem('No résumé is on file. Ask the user to send it as a PDF or Word file, attached on the screen or on Telegram, or to paste it, then save it with save_resume.');
    return { content: `Last changed ${kept.updatedAt.slice(0, 10)}.\n\n${kept.text}` };
  }

  if (name === 'write_document') return writeDocument(args, turn);

  if (name === 'get_document' || name === 'remove_document') {
    await documents.ready;
    const id = text(args.id) ?? '';
    const paper = documents.get(id);
    if (!paper) {
      if (id === RESUME_ID) return problem(name === 'get_document' ? 'The résumé is read with get_resume.' : 'The résumé on file is not removed here: it is replaced with save_resume.');
      return problem(`No document has the id ${JSON.stringify(id)}. ${documentIds()}`);
    }
    if (name === 'remove_document') {
      documents.remove(id);
      return { content: `Removed the document ${JSON.stringify(paper.title)}. It can be brought back with Undo, on the notice or on the Activity screen.` };
    }
    return { content: `${JSON.stringify(paper.title)}, ${sizeInWords(paper.text)}, last changed ${paper.updatedAt.slice(0, 16).replace('T', ' ')} UTC.\n\n${paper.text}` };
  }

  if (name === 'find_photos') {
    await photos.ready;
    const days = { on: text(args.on), from: text(args.from), to: text(args.to) };
    for (const [which, day] of Object.entries(days)) if (day && !isDay(day)) return problem(`${JSON.stringify(day)} is not a day. Give ${which} as YYYY-MM-DD.`);
    const from = days.on ?? days.from;
    const to = days.on ?? days.to;
    if (from && to && from > to) return problem('The stretch of days ends before it begins. Give from as the earlier day.');
    const words = text(args.text);
    const found = photos.find({ text: words, from, to });
    const all = photos.list().length;
    const asked = [words && `the words ${JSON.stringify(words)}`, from && to ? (from === to ? `posted on ${from}` : `posted from ${from} to ${to}`) : from ? `posted on or after ${from}` : to ? `posted on or before ${to}` : ''].filter(Boolean).join(', ');
    if (found.length === 0) {
      return { content: all === 0 ? 'The gallery has no photos yet.' : `No photo matches${asked ? ` (${asked})` : ''}. The gallery has ${all}. Words are looked for only in what is written about a photo, so one with nothing written is found by its day; try fewer words or a wider stretch of days.` };
    }
    const listed = found.slice(0, PHOTOS_LISTED);
    const lines = `${found.length === 1 ? '1 photo' : `${found.length} photos`}${asked ? ` (${asked})` : ''}, newest first${found.length > listed.length ? `; the first ${listed.length} are listed, so narrow it to reach the others` : ''}:\n${listed.map((photo) => `- ${photoLine(photo)}`).join('\n')}`;
    if (args.look !== true) return { content: lines };
    const pictures: NonNullable<Outcome['pictures']> = [];
    const seen: string[] = [];
    for (const photo of listed.slice(0, PHOTOS_SHOWN)) {
      const file = await photos.file(photo.id, 'thumb');
      if (!file) continue;
      pictures.push({ type: file.type, data: file.bytes.toString('base64') });
      seen.push(photo.id);
    }
    if (pictures.length === 0) return { content: `${lines}\n\nTheir pictures could not be fetched just now, so they cannot be told apart by eye.` };
    return { content: `${lines}\n\nThe small pictures that follow are of ${seen.join(', ')}, in that order.`, pictures };
  }

  if (name === 'caption_photo') {
    await photos.ready;
    const id = text(args.id) ?? '';
    const before = photos.get(id);
    if (!before) return problem(`No photo has the id ${JSON.stringify(id)}. Find the one that is meant with find_photos. Nothing was changed.`);
    if (typeof args.caption !== 'string') return problem('Give the words to write about it. Nothing was changed.');
    if (args.caption.length > MAX_CAPTION) return problem(`That is ${args.caption.length.toLocaleString('en-US')} characters, and a photo holds ${MAX_CAPTION.toLocaleString('en-US')} at most. Nothing was changed.`);
    const after = photos.change(id, args.caption);
    if (!after) return problem('That photo is no longer in the gallery. Nothing was changed.');
    const was = before.caption ? `It said ${JSON.stringify(clip(before.caption, 200))} before.` : 'Nothing was written about it before.';
    return { content: after.caption === before.caption ? `Nothing to change: that is what it already says. ${photoLine(after)}` : `${after.caption ? 'Written' : 'Cleared'}. ${photoLine(after, 400)}. ${was}` };
  }

  if (name === 'show_photos') {
    await photos.ready;
    const ids = Array.isArray(args.ids) ? [...new Set(args.ids.filter((id): id is string => typeof id === 'string'))].slice(0, PHOTOS_SHOWN) : [];
    const there = ids.map((id) => photos.get(id)).filter((photo) => photo !== null);
    const missing = ids.filter((id) => !there.some((photo) => photo.id === id));
    if (there.length === 0) return problem(ids.length === 0 ? 'Say which photos, by their ids.' : `No photo has the id ${missing.map((id) => JSON.stringify(id)).join(' or ')}. Find the one that is meant with find_photos.`);
    const gone = missing.length > 0 ? ` No photo has the id ${missing.map((id) => JSON.stringify(id)).join(' or ')}.` : '';
    if (turn.control) {
      turn.control({ open: 'gallery', id: there[0].id, asked: true });
      return { content: `The Gallery is open on their screen at ${photoLine(there[0])}.${there.length > 1 ? ` The screen shows one photo at a time: the others (${there.slice(1).map((photo) => photo.id).join(', ')}) are a press on the arrows away, or in the grid behind "All photos".` : ''}${gone} Do not describe the picture as if you had seen it unless you have.` };
    }
    if (turn.sent) {
      turn.sent(there.map((photo) => photo.id));
      return { content: `${there.length === 1 ? 'It is' : `The ${there.length} of them are`} being sent to them on Telegram after your reply, each with its day and its words: ${there.map((photo) => photoLine(photo, 60)).join('; ')}.${gone} Do not repeat the words in your reply.` };
    }
    return problem('There is nowhere to show a photo from here. They are on the Gallery screen of the app.');
  }

  if (name === 'read_file') {
    const file = lastFile.get();
    if (!file) return problem('There is no file to read: none has arrived since I was last restarted. Ask the user to send it again.');
    const wanted = text(args.find);
    if (wanted) {
      const found = passages(file, wanted);
      if (found.total === 0) return { content: `Nothing in ${file.name} contains ${JSON.stringify(wanted)}. Try another wording before concluding it is not there.` };
      const more = found.total > found.shown.length ? ` The first ${found.shown.length} are shown.` : '';
      return { content: `${JSON.stringify(wanted)} appears ${found.total === 1 ? 'once' : `${found.total} times`} in ${file.name}.${more}\n\n${found.shown.map((passage) => `[At character ${passage.at}]\n${passage.text}`).join('\n\n')}` };
    }
    const from = Number.isInteger(args.from) ? (args.from as number) : -1;
    if (from < 0 || from >= file.text.length) return problem(`Give find, or from as a whole number from 0 to ${file.text.length - 1}.`);
    return { content: `<file name=${JSON.stringify(file.name)}>\n${stretch(file, from)}\n</file>` };
  }

  /* Where the words of a posting come from, when the model points at them rather than retyping them. */
  const postingGiven = (): string | Outcome => {
    if (args.posting_from === 'this_message') return turn.heard;
    if (args.posting_from === 'last_file') {
      const file = lastFile.get();
      return file ? file.text : problem("There is no file to take the posting from. Give its words in `posting` with posting_from 'text'.");
    }
    return text(args.posting) ?? '';
  };
  const noSuchApplication = (id: unknown) =>
    problem(`No application has the id ${JSON.stringify(id)}. The ids in use are: ${applications.list().map((application) => application.id).join(', ') || 'none'}.`);

  if (name === 'prepare_application') {
    const kept = resume.get();
    if (!kept) return problem('No résumé is on file, so there is nothing to tailor. Ask the user to send it as a PDF or Word file, attached on the screen or on Telegram, or to paste it, and save it with save_resume first.');
    const before = args.id != null ? applications.get(String(args.id)) : null;
    if (args.id != null && !before) return noSuchApplication(args.id);
    const company = before?.company ?? text(args.company);
    const role = before?.role ?? text(args.role);
    if (!company || !role) return problem('Give the id of a logged job, or the company and the role of a new one.');
    const given = postingGiven();
    if (typeof given !== 'string') return given;
    /* A posting given now replaces the one kept, for a job that was logged without one. */
    const posting = (given || before?.posting || '').slice(0, MAX_TEXT);
    if (!before && !posting) return problem('A new job needs its posting: say where it is with posting_from.');
    const earlier = before && (before.resume || before.note) ? { resume: before.resume, note: before.note } : undefined;
    let written;
    try {
      written = await writeApplication({ resume: kept.text, company, role, posting, earlier, request: text(args.request) });
    } catch (error) {
      if (!(error instanceof WriterError)) console.error('[tools] writing an application', error);
      return problem(`The application could not be written just now (${error instanceof Error ? error.message : 'unknown problem'}). Nothing was changed. Tell the user, and offer to try again.`);
    }
    const parts = { ...(written.resume && { resume: written.resume }), ...(written.note && { note: written.note }) };
    const url = /^https?:\/\//.test(String(args.url)) ? String(args.url) : undefined;
    const saved = before
      ? applications.update(before.id, { ...parts, ...(given && { posting }), ...(url && { url }) }, origin)!
      : applications.add({ company, role, url, posting, resume: written.resume, note: written.note, status: 'drafted' }, origin);
    if (parts.resume || parts.note) turn.wrote?.(saved, { resume: Boolean(parts.resume), note: Boolean(parts.note) });
    const what = [parts.resume && 'the résumé', parts.note && 'the note'].filter(Boolean).join(' and ') || 'nothing';
    return {
      content: `${earlier ? `Rewrote ${what}` : `Wrote ${what}`} for [${saved.id}], ${saved.role} at ${saved.company}; it is ${saved.status === 'drafted' ? 'prepared and not sent yet' : saved.status}. What the posting asks for that the résumé does not show: ${written.gaps}${delivery(saved, parts, origin)}`,
    };
  }

  if (name === 'save_application') {
    const company = text(args.company);
    const role = text(args.role);
    if (!company || !role) return problem('An application needs a company and a role.');
    if (args.status != null && !(APPLICATION_STATUSES as readonly unknown[]).includes(args.status)) return problem(`status must be one of: ${APPLICATION_STATUSES.join(', ')}.`);
    if (args.applied_on != null && !isDay(args.applied_on)) return problem('applied_on must be YYYY-MM-DD.');
    const given = postingGiven();
    if (typeof given !== 'string') return given;
    const saved = applications.add(
      {
        company,
        role,
        url: /^https?:\/\//.test(String(args.url)) ? String(args.url) : undefined,
        posting: given.slice(0, MAX_TEXT),
        resume: '',
        note: '',
        status: (args.status as ApplicationStatus | undefined) ?? 'drafted',
        ...(isDay(args.applied_on) && { appliedOn: args.applied_on }),
      },
      origin,
    );
    return { content: `Logged as [${saved.id}], ${saved.status}. Nothing was written for it.${chase(saved)}` };
  }

  if (name === 'update_application') {
    const id = String(args.id);
    if (args.remove === true) {
      const gone = applications.remove(id, origin);
      return gone ? { content: `Deleted the application for ${gone.role} at ${gone.company}.` } : noSuchApplication(args.id);
    }
    if (args.status != null && !(APPLICATION_STATUSES as readonly unknown[]).includes(args.status)) return problem(`status must be one of: ${APPLICATION_STATUSES.join(', ')}.`);
    if (args.applied_on != null && !isDay(args.applied_on)) return problem('applied_on must be YYYY-MM-DD.');
    if (args.follow_up_on != null && args.follow_up_on !== '' && !isDay(args.follow_up_on)) return problem('follow_up_on must be YYYY-MM-DD, or an empty string.');
    const patch: ApplicationPatch = {};
    if (args.status != null) patch.status = args.status as ApplicationStatus;
    if (isDay(args.applied_on)) patch.appliedOn = args.applied_on;
    if (args.follow_up_on === '') patch.followUpOn = undefined;
    else if (isDay(args.follow_up_on)) patch.followUpOn = args.follow_up_on;
    if (text(args.company)) patch.company = text(args.company);
    if (text(args.role)) patch.role = text(args.role);
    if (/^https?:\/\//.test(String(args.url))) patch.url = String(args.url);
    const saved = applications.update(id, patch, origin);
    if (!saved) return noSuchApplication(args.id);
    return { content: `Updated [${saved.id}]: ${saved.role} at ${saved.company}, ${saved.status}.${chase(saved)}` };
  }

  if (name === 'set_job_search') {
    if (args.hour != null && !(Number.isInteger(args.hour) && (args.hour as number) >= 0 && (args.hour as number) <= 21)) return problem('hour must be a whole number from 0 to 21.');
    const brief = text(args.brief);
    const changes = brief !== undefined || args.on != null || args.hour != null || args.weekdays_only != null;
    /* Giving a brief for the first time is asking for the search, unless told otherwise. */
    const firstBrief = brief !== undefined && !jobSearch.get().brief;
    const now = changes
      ? jobSearch.set({ ...(brief !== undefined && { brief }), ...(args.hour != null && { hour: args.hour as number }), ...(typeof args.weekdays_only === 'boolean' && { weekdays: args.weekdays_only }), ...(typeof args.on === 'boolean' ? { on: args.on } : firstBrief && { on: true }) })
      : jobSearch.get();
    if (!now.brief) return problem('There is no brief yet. Give `brief`: what kinds of job to look for and the conditions that matter.');
    let started = '';
    if (args.run_now === true) {
      searchJobs().catch((error) => console.error('[jobsearch]', error instanceof Error ? error.message : error));
      started = ` A search has been started now. It takes a few minutes; what it finds is logged under Jobs${origin === 'telegram' ? ' and sent here on Telegram by itself' : ' on the screen, and sent on Telegram if that is connected'}.`;
    }
    const kept = resume.get() ? '' : ' No résumé is on file, so jobs cannot be weighed against it yet: ask the user for it.';
    return { content: `${jobSearch.describe()}${started}${kept}` };
  }

  if (name === 'get_applications') {
    if (args.id != null) {
      const found = applications.get(String(args.id));
      if (!found) return noSuchApplication(args.id);
      const { reminderId: _reminder, ...rest } = found;
      return { content: JSON.stringify(rest) };
    }
    const all = applications.list();
    if (all.length === 0) return { content: 'No applications have been logged.' };
    return {
      content: all
        .map((a) => `[${a.id}] ${a.role} at ${a.company}: ${a.status}${a.appliedOn ? `, sent ${a.appliedOn}` : a.status === 'found' ? ` by the search on ${a.savedAt.slice(0, 10)}, ${postedWords(postedOn(a))}` : `, prepared ${a.savedAt.slice(0, 10)}`}${a.followUpOn ? `, follow-up ${a.followUpOn}` : ''}`)
        .join('\n'),
    };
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
    activity.note({
      area: 'money',
      text: `Recorded ${args.direction === 'expense' ? 'an expense' : 'income'} of ${Math.abs(recorded.amount)} ${recorded.currency} in ${recorded.account}: "${clip(description, 80)}"`,
      undo: { how: 'money-recorded', id: recorded.id },
    });
    return { content: JSON.stringify(recorded) };
  }

  if (name === 'categorize_transactions') {
    if (args.month != null && !MONTH.test(String(args.month))) return problem('month must be YYYY-MM.');
    const sorted = await categorizeOpen(text(args.month));
    if (sorted.categorized > 0) activity.note({ area: 'money', text: `Gave ${sorted.categorized} transaction${sorted.categorized === 1 ? '' : 's'} a category` });
    return { content: JSON.stringify(sorted) };
  }

  if (name === 'create_money_account') {
    const label = text(args.name);
    if (!label) return problem('name must not be empty.');
    if (args.type !== 'cash' && args.type !== 'vodafone' && args.type !== 'other') return problem("type must be 'cash', 'vodafone' or 'other'.");
    if (!/^[A-Za-z]{3}$/.test(String(args.currency))) return problem('currency must be a three-letter code.');
    if (args.balance != null && (typeof args.balance !== 'number' || !Number.isFinite(args.balance))) return problem('balance must be a number.');
    const created = await createAccount({ name: label, type: args.type, currency: String(args.currency), balance: args.balance ?? undefined });
    activity.note({ area: 'money', text: `Created the money account ${created.account} (${created.currency})` });
    return { content: JSON.stringify(created) };
  }

  if (name === 'remove_money_record') {
    const removed = await removeEntry(String(args.id));
    activity.note({ area: 'money', text: `Deleted the money record "${clip(removed.description, 80)}" (${removed.amount} ${removed.currency})` });
    return { content: `Deleted ${JSON.stringify(removed)}.` };
  }

  return problem(`There is no tool named ${name}.`);
}
