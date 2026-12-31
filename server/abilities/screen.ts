import { SWITCHABLE, featureName, featureOfScreen } from '../../src/core/abilities.ts';
import { switchedOn } from '../settings.ts';
import { SCREENS, type Screen, type ScreenControl, SCROLL_DIRECTIONS, TOURED, TOUR_PACES, type ScrollDirection, type TourPace } from '../../src/core/items.ts';
import { applications } from '../applications.ts';
import { documents } from '../documents.ts';
import { memory } from '../memory.ts';
import { history } from '../transcript.ts';
import { keyPointsOf } from '../keypoints.ts';
import { topics } from '../topics.ts';
import { activity, clip } from '../activity.ts';
import { wakePhrase } from '../wake.ts';
import { PARTS, habitPartId, intoTalks, releaseId, talkId } from '../../src/core/sections.ts';
import { RELEASES } from '../../src/core/releases.ts';
import { thoughts } from '../thoughts.ts';
import { ASSISTANT_NAME } from '../../src/config.ts';
import { chosenModels, modelFor, searchModel } from '../models.ts';
import { FEATURES } from '../../src/core/models.ts';
import { THEMES } from '../../src/core/look.ts';
import { settings } from '../settings.ts';
import { overLimit } from '../limit.ts';
import { BACKGROUND, OVER_LIMIT, PERSONALITIES } from '../../src/core/settings.ts';
import { spentToday } from '../usage.ts';
import { type Turn, type Outcome, type Row, type Ability, type Tool, type Toured, problem, text, unknownId, minute, NO_SCREEN, joined } from './kit.ts';
import { documentIds } from './documents.ts';
import { nowDiscussing } from './consider.ts';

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
  language: 'The Language screen is open',
  gallery: 'The Gallery is open',
  balances: 'The Balances screen is open, showing each account and the month\'s income and spending from the expense tracker',
  usage: 'The Usage screen is open',
  settings: 'The Settings screen is open: the look, the voice, the model for each kind of work, the daily spending limit, quiet hours and the switches for background work',
  voice: 'The Settings screen is open at its Voice part',
  news: 'The release notes are open',
};

/** A habit can be named by its own id, as the current state lists it, as well as by the id of its place on the screen. */
const onScreen = <Id extends string | undefined>(screen: Screen, id: Id) => (screen === 'habits' && id && !id.startsWith('habit-') ? habitPartId(id) : id);

/** Open a screen on the page, checking first that what is to be highlighted is really there. */
/** The screens made of several named parts: pointing at one, or at something in one, shows that part by itself. */
const IN_PARTS = ['today', 'health', 'guitar', 'language', 'habits'] as const satisfies readonly Screen[];

/** A screen whose feature is switched off is not there to open. */
const switchedOff = (screen: Screen) => {
  const its = featureOfScreen(screen);
  return its && !switchedOn(its) ? problem(`The ${screen} screen belongs to ${featureName(its)}, which the user has switched off on the Settings screen, so it cannot be opened. Say that it is switched off, and offer to switch it on again.`) : null;
};

async function showScreen(args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  if (!turn.control) return problem(NO_SCREEN);
  if (!(SCREENS as readonly unknown[]).includes(args.screen)) return problem(`screen must be one of: ${SCREENS.join(', ')}.`);
  let screen = args.screen as Screen;
  const off = switchedOff(screen);
  if (off) return off;
  const id = onScreen(screen, text(args.id));
  const several = args.parts !== undefined && args.parts !== null;
  if (args.tour !== undefined && args.tour !== null) {
    if (several) return problem('Give either parts, to show several parts together, or tour, to go through several; not both.');
    return id ? problem('Give either id, to point at one thing, or tour, to go through several; not both.') : startTour(screen, args, turn);
  }
  if (several) return id ? problem('Give either id, to show one thing, or parts, to show several parts together; not both.') : showParts(screen, args, turn);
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

/** The most parts shown together at once. */
const MOST_PARTS = 12;

/** Open a screen with a chosen few of its named parts on it and the rest put away. */
async function showParts(screen: Screen, args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  if (!turn.control) return problem(NO_SCREEN);
  if (!(IN_PARTS as readonly Screen[]).includes(screen)) return problem(`Several parts can be shown together on: ${IN_PARTS.join(', ')}. On ${screen}, open the screen, or point at one thing with id.`);
  const wanted = [...new Set((Array.isArray(args.parts) ? args.parts : []).map((id) => onScreen(screen, text(id))).filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return problem('parts must list the ids of the parts to show.');
  if (wanted.length > MOST_PARTS) return problem(`parts takes at most ${MOST_PARTS} ids.`);
  /* The named parts of the screen: the cards of the day, the panels of Health, each habit. Not the single things on them. */
  const named = (await rows(screen as Toured)).filter((row) => !row.aside);
  const missing = wanted.filter((id) => !named.some((row) => row.id === id));
  if (missing.length) return problem(`${screen} has no part with the id ${missing.map((id) => JSON.stringify(id)).join(' or ')}. Its parts: ${named.slice(0, 30).map((row) => `${row.id} (${row.name})`).join(', ') || 'none yet'}.`);
  /* One part is the same as pointing at it. */
  if (wanted.length === 1) return showScreen({ ...args, parts: undefined, id: wanted[0] }, turn);
  const asked = args.asked === true;
  const late = asked ? '' : ' If the user was in the middle of something on another screen, they were shown a notice with a Show button instead of being taken there.';
  /* Every part there is: nothing would be put away, so the screen is simply opened whole. */
  if (named.every((row) => wanted.includes(row.id))) {
    turn.control({ open: screen, asked });
    return { content: `${SCREEN_NAMES[screen]}, with all of it shown: those are every part it has, so nothing is put away.${late}` };
  }
  const chosen = named.filter((row) => wanted.includes(row.id));
  turn.control({ open: screen, parts: chosen.map((row) => row.id), asked });
  const names = chosen.map((row) => row.name);
  return {
    content:
      `${SCREEN_NAMES[screen]}, with ${names.slice(0, -1).join(', ')} and ${names.at(-1)} shown by themselves and the rest of the screen put away. ` +
      'A Show everything button brings the rest back, and so does showing the screen again with neither id nor parts. To add a part or take one away, call again with the whole new set.' +
      late,
  };
}

/** The most things one tour takes in. */
const MOST_TOURED = 20;
/** Where each thing takes a while to say, a tour of "all" is of the latest few. */
const FEWER: Partial<Record<Toured, number>> = { news: 6, history: 6, usage: 8 };

/** What can be toured or pointed at on a screen, in the order the screen lists it: asked of the ability whose screen it is. */
async function rows(screen: Toured): Promise<Row[]> {
  for (const entry of joined) {
    const mine = entry.rows?.[screen];
    if (mine) return mine();
  }
  return [];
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
  const off = args.screen !== undefined && switchedOff(args.screen as Screen);
  if (off) return off;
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
  const off = args.screen !== undefined && switchedOff(args.screen as Screen);
  if (off) return off;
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

const tools: Tool[] = [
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
            "home: close every screen, leaving just you. today: the day's cards (calendar, medication, tasks, reminders), which the user may call tabs or panels. discuss: switch to discussion mode, where the saved topics are listed; the conversation starts afresh in that mode from their next message, and with the id of one of their ideas that idea is loaded for it. The rest are the screens in the Menu: history (past conversations), activity (the log of changes), bin (the recycle bin: what was removed in the last 7 days and can be put back), visitors (what people left at the user's public link, and the links themselves; you cannot read it, only open it), memory, jobs, documents (what you have written for them with write_document, and their résumé on file), consider (the To consider board, the user's own ideas), ideas (your own ideas for abilities worth building for you), health (vitality, training, cardio, weight and medications), habits (each habit's ring, week and calendar), guitar (the tuner, the chord check, the practice drills and their progress), language (the language coach: words to review, passages to listen to, talking with you, and progress), gallery (their photos, each with what they wrote about it and the date it was posted; they add photos there themselves, or by sending one to you on Telegram, which puts it in without you; you cannot add one, but find_photos, caption_photo, show_photos and remove_photo let you find one, write its words, open it large and remove one they ask to be rid of), balances (what each of their accounts in the expense tracker holds, all together in dollars, and this month's income and spending by category; the same figures get_finances gives you), usage (what the model has cost), settings (the theme, one of Night, Gen Z and Millennial; a daily spending limit; quiet hours; switches for the work you do by yourself; and which model does each kind of work: everyday chat, discussion mode, web searches, the job search, applications, the nightly review, speaking first and the key points; the user changes them there, you cannot), voice (the Voice part of the Settings screen: hands free or hold to talk, pauses, speaking over you, the wake word), news (release notes).",
        },
        id: {
          type: 'string',
          description:
            'What to bring into view and highlight there: the id of a task, reminder or medication (today), a saved topic, or an idea of theirs to load for discussion (discuss), a memory (memory), an idea of theirs (consider), one of your own (ideas), a job application (jobs), a document, which opens it for reading, or resume for the résumé on file (documents), an entry of the log (activity) or a habit (habits). Or a named part of a screen, when they ask to see or go to it ("show me the cardio charts", "go to my medications", "highlight the calendar"). A part is then shown by itself, and so is the part a thing sits in: the rest of that screen is put away until they press Show everything, or until you show the screen again without an id when they ask for all of it. So "show me my medications" while the day\'s cards are up is today with the id today-medication, which leaves that one card and puts the others away. For more than one part at once, use parts instead. ' +
            `On health: ${PARTS.health.map((part) => part.id).join(', ')}. On guitar: ${PARTS.guitar.map((part) => part.id).join(', ')}. On language: ${PARTS.language.map((part) => part.id).join(', ')}. On today, a card: ${PARTS.today.map((part) => part.id).join(', ')}. On balances: ${PARTS.balances.map((part) => part.id).join(', ')}. On settings: ${PARTS.settings.map((part) => part.id).join(', ')}. On usage: usage-totals, or one day as usage-YYYY-MM-DD. ` +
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
        parts: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: MOST_PARTS,
          description:
            'Several named parts of the screen shown together, with the rest of it put away, when they ask for more than one ("show me just my tasks and the calendar", "only the medications and the reminders"), or ask to have some hidden ("hide the tasks and the calendar", "put the reminders away"): then give every other part. The ids are the part ids listed under id for today, health, guitar and language, and on habits the ids of the habits. Use it instead of id. It replaces whatever was shown by itself before, so to add a part to those on show or take one away, give the whole new set; the time stamp of their message says which parts are shown by themselves at that moment. To bring everything back, show the screen with neither id nor parts.',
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

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  if (name === 'show_screen') return showScreen(args, turn);
  if (name === 'scroll_screen') return scrollScreen(args, turn);
  if (name === 'press_control') return pressControl(args, turn);
  if (name === 'see_controls') return seeControls(args, turn);

  if (name === 'set_sound') return setSound(args, turn);

  return undefined;
}

async function activityRows(): Promise<Row[]> {
  return activity.list(undefined, MOST_TOURED).map((entry) => ({ id: entry.id, name: `the entry ${JSON.stringify(clip(entry.text, 80))}`, about: `${minute(entry.at)}, by ${entry.by}: ${clip(entry.text, 160)}${entry.undoneAt ? ' (taken back since)' : ''}` }));
}

async function settingsRows(): Promise<Row[]> {
  const own = chosenModels();
  const uses = (feature: (typeof FEATURES)[number]) =>
    feature.id === 'search' && !searchModel(modelFor('chat')) ? 'made by the model of the conversation' : `${modelFor(feature.id)}${own[feature.id] ? ', picked for it' : ', by its rule'}`;
  const { theme, personality, hours, spendLimit, overLimit: then, quiet, background, features } = settings();
  return [
    { id: 'settings-look', name: 'the look', about: `Look: the theme. ${THEMES.find((entry) => entry.id === theme)!.name} is worn now. The three to pick from: ${THEMES.map((entry) => `${entry.name} (${entry.hint.replace(/\.$/, '')})`).join('; ')}. Also here, the clock times are written on: ${hours === '12' ? '12-hour (4:30 pm)' : '24-hour (16:30)'} now. It applies to every screen, to reminders and the briefing on Telegram, and to how you word a time. To change it when asked, press the control clock-24 or clock-12 on this screen.` },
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
    {
      id: 'settings-quiet',
      name: 'the reminders and quiet hours',
      about:
        (quiet ? `Quiet hours: from ${quiet.from} to ${quiet.to}. Between them no reminder is sent on Telegram and you do not speak first; what came due is sent when they end.` : 'Quiet hours: none are set. With them, no reminder is sent on Telegram and you do not speak first between two times of the day.') +
        ` Things for the day: a task or reminder set for a day with no time of its own is sent on Telegram at ${settings().dayAt} that day.`,
    },
    { id: 'settings-data', name: 'the export', about: 'Your data: a button that downloads everything you keep for the user as one zip file (the items, the memory, the conversations, documents, photos, logs and settings), with the sign-in key and the Google connection left out. Only the user can press it; you cannot make or send the export yourself.' },
    { id: 'settings-features', name: 'the features', about: `Features, each with a switch. One switched off is no part of you until it is switched on again: its tools, its screen and its card go, and the reminders, tasks and habits that belong to it are put away with it, with nothing deleted. ${SWITCHABLE.map((entry) => `${entry.name}: ${features[entry.id] ? 'on' : 'off'}`).join('. ')}.` },
    { id: 'settings-background', name: 'the background work', about: `Background work, each with a switch. ${BACKGROUND.map((work) => `${work.name}: ${background[work.id] ? 'on' : 'off'}`).join('. ')}.` },
  ];
}

async function newsRows(): Promise<Row[]> {
  return RELEASES.map((release) => ({ id: releaseId(release), name: `the release note ${JSON.stringify(release.title)}`, about: `${release.date}, ${release.title}: ${clip(release.changes.map((change) => change.text).join(' '), 320)}` }));
}

async function historyRows(): Promise<Row[]> {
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

/** Working the page for the user: opening a screen, pointing at a thing, touring a list, pressing a control, the sound. */
export const screenAbility: Ability = {
  id: 'screen',
  tools,
  run,
  instructions: [
    `You can work the screen yourself. show_screen opens any of the app's screens and can highlight one thing on it; set_sound switches your voice, your listening and the wake word; press_control works any other button, toggle, picker or field as the user's hand would, and see_controls tells you which are in front of them. When the user asks to see, open, close, start, stop, choose or set something, do it instead of telling them where to find it or to press it themselves. Never say that you opened, started, pressed or changed anything on the screen unless a tool call in this same turn did it: words alone change nothing, so if the call has not been made, make it. The page shows every change you make by itself, so the user always gets something to see: what is in front of them lights up where it stands, a task or reminder brings up its card, an idea you note or work on appears beside you, and anything out of sight raises a notice with a Show button that takes them to it. So you never open a screen only to prove a change, and you may say that it is lit on the screen in front of them or that the notice will take them to it. When you have just prepared something that is better read than heard, such as a job application, you may show it in the same reply, with asked set to false. When the user asks where something you noted, saved or changed is, or says they cannot see it, show them that very thing with show_screen and its id, with asked set to true: a memory on the Memory screen, an idea on the To consider board, a saved topic in the Discuss view, an entry on the Activity screen. If you cannot tell which thing they mean, ask in one short question instead of showing them your best guess a second time. Otherwise leave the screen alone: never move it in the middle of a conversation about something else. When you stop listening or mute yourself, say in a few words how they get you back. None of this works from Telegram.`,
  ],
  rows: { activity: activityRows, settings: settingsRows, news: newsRows, history: historyRows },
};
