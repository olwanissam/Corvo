import { assistant } from '../core/assistant';
import { board, type CardId } from '../core/board';
import { calendar, clockOf, eventsOn } from '../core/calendar';
import { weather } from '../core/weather';
import { dosesOf, moments, timesInWords } from '../core/items';
import { isDone, isLater, knowledge, listOf, type Item } from '../core/knowledge';
import type { AssistantModule } from '../core/modules';
import { topics } from '../core/topics';
import { clockface, shownIn } from '../core/clockface';

const BRIEFED_KEY = 'companion.briefedOn';
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function partOfDay(hour: number) {
  if (hour < 5) return 'You are up late';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function inWords(items: Item[]) {
  const names = items.map((item) => (item.time ? `${item.text} at ${shownIn(item.time)}` : item.text));
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
}

/** What the character says about one card, or null when the card is empty. */
function lineFor(card: CardId): string | null {
  if (card === 'date') {
    const now = new Date();
    const date = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    const sky = weather.getState();
    const outside = sky
      ? ` It's ${sky.now.temperature} degrees and ${sky.now.sky} in ${sky.place.split(',')[0]}, with a high of ${sky.days[0].high}${sky.days[0].rainChance >= 30 ? ` and a ${sky.days[0].rainChance} percent chance of rain` : ''}.`
      : '';
    return `${partOfDay(now.getHours())}. It's ${date}.${outside}`;
  }
  if (card === 'calendar') {
    const { connected, events } = calendar.getState();
    if (!connected) return null;
    const today = eventsOn(events);
    if (today.length === 0) return 'Your calendar is clear today.';
    const names = today.map((event) => (event.allDay ? `${event.title} all day` : `${event.title} at ${clockOf(event, clockface.getState())}`));
    const list = names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
    return `On your calendar today: ${list}.`;
  }
  const all = listOf(card).filter((item) => !isLater(item));
  if (all.length === 0) return null;
  /* A medication taken several times a day is still to take for as long as one of its doses is, and is said with the doses that are left. */
  const open = all.filter((item) => !isDone(item)).map((item) => (dosesOf(item).length > 0 ? { ...item, time: timesInWords(moments(item).filter((dose) => !isDone(dose)).map((dose) => dose.time ?? '')) } : item));

  if (card === 'medication') {
    return open.length
      ? `You have ${plural(open.length, 'medication')} still to take: ${inWords(open)}.`
      : "You've taken all your medication for today.";
  }
  if (card === 'task') {
    if (open.length === 0) return 'Every task on your list is done.';
    /* The list is in date order now, so the important one is looked for, not assumed to be first. */
    const first = open.find((item) => item.important) ?? open[0];
    const lead = first.important ? 'The most important one is' : 'First on the list is';
    return open.length === 1
      ? `You have one task open: ${open[0].text}.`
      : `You have ${open.length} tasks open. ${lead} ${first.text}.`;
  }
  return open.length
    ? `You have ${plural(open.length, 'reminder')}: ${inWords(open)}.`
    : 'All your reminders are dealt with.';
}

let run = 0;

/**
 * Walk through the day: bring up each card, look at it and say what is on
 * it, then turn back to the user. Stops quietly if the user interrupts.
 */
export async function brief(thenClose = false) {
  const id = ++run;
  localStorage.setItem(BRIEFED_KEY, new Date().toDateString());
  await Promise.all([knowledge.ready, calendar.ready, weather.ready]);
  if (id !== run) return;
  board.open([]);

  /* Say a line while looking at a card, then leave time to read it. */
  const present = async (card: CardId | null, line: string) => {
    void board.focus(card);
    const began = performance.now();
    if (!(await assistant.say(line)) || id !== run) return false;
    await sleep(Math.max(500, line.length * 45 - (performance.now() - began)));
    return id === run && assistant.getState().speech === line;
  };

  let known = 0;
  let finished = true;
  for (const card of ['date', 'calendar', 'medication', 'task', 'reminder'] as const) {
    board.reveal(card);
    const line = lineFor(card);
    if (card !== 'date' && line) known++;
    if (line ? !(await present(card, line)) : (await sleep(350), id !== run)) {
      finished = false;
      break;
    }
  }

  if (id !== run) return;
  board.open();
  if (!finished) return void board.focus(null);
  const wrapUp = () => thenClose && id === run && board.close();
  await topics.ready;
  const waiting = topics.getAll().filter((topic) => !topic.doneOn);
  const reading =
    waiting.length === 0
      ? ''
      : waiting.length === 1
        ? ` You also have ${waiting[0].title} saved to dig into, under Discuss.`
        : ` You also have ${waiting.length} things saved to dig into, under Discuss.`;
  await present(
    null,
    known
      ? `That's everything I know about today.${reading}`
      : "That's all I know so far. Add your medications, tasks and reminders to these cards and I'll keep track of them.",
  );
  wrapUp();
}

/** Opens the day: a full briefing the first time each day, and just a smile on later visits. */
export const today: AssistantModule = {
  id: 'today',
  start() {
    const timer = setTimeout(() => {
      assistant.react('happy', 1800);
      /* The morning briefing shows the cards while it talks about them, then puts them away. */
      if (localStorage.getItem(BRIEFED_KEY) !== new Date().toDateString()) void brief(true);
    }, 700);
    return () => {
      clearTimeout(timer);
      run++;
    };
  },
};
