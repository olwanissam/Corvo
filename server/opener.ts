import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTANT_NAME } from '../src/config.ts';
import { dayKey, describeItems, describeTopics } from '../src/core/items.ts';
import { describeCalendar } from './calendar.ts';
import { habits } from './habits.ts';
import { memory } from './memory.ts';
import { fallback, modelFor } from './models.ts';
import { store } from './store.ts';
import { thoughts } from './thoughts.ts';
import { topics } from './topics.ts';
import { history, record } from './transcript.ts';
import { spoken } from './persona.ts';
import { doing, quietNow, settings, switchedOn } from './settings.ts';
import { featuresInWords } from './abilities/index.ts';
import { spent } from './usage.ts';

/**
 * Speaking first. When the user comes back to the page after hours away,
 * the assistant may open with a line of its own, the way someone who knows
 * them would when they walk in: how the thing they planned went, what is
 * still open today, a thread left hanging.
 *
 * It is one small request of its own, outside the conversation and always on
 * the cheaper of the two models, with no tools: it is shown the memory, the
 * day as it stands and the last things said, and answers with a sentence or
 * two, or with nothing when nothing is worth saying. What it says is put in
 * the record of the conversation, so the next message's conversation, which
 * always starts fresh after a gap this long, begins knowing it was said.
 *
 * It is kept rare on purpose: only in waking hours, only after hours of
 * silence, and a couple of times a day at most.
 */

const FILE = fileURLToPath(new URL('../data/opener.json', import.meta.url));
/** Not before this hour, nor from that one on. */
const FROM_HOUR = 7;
const UNTIL_HOUR = 23;
/** How long both must have been silent, and how far apart two openings are. */
export const QUIET_MS = 3 * 60 * 60_000;
/** After it found nothing worth saying, how long before it is asked again. */
const ASK_AGAIN_MS = 2 * 60 * 60_000;
export const MOST_A_DAY = 2;
/** How much of the last conversation it is shown. */
const RECAP_EXCHANGES = 6;
/** In the record, in place of words from the user. */
export const SPOKE_FIRST = `(${ASSISTANT_NAME} spoke first, when the user came back to the screen)`;

interface State {
  /** The day the count belongs to. */
  day?: string;
  spoke?: number;
  spokeAt?: string;
  askedAt?: string;
  /** What it said the last few times, so it does not say the same again. */
  lines?: string[];
}

function load(): State {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as State;
  } catch {
    return {};
  }
}

function save(state: State) {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, `${JSON.stringify(state)}\n`);
  } catch (error) {
    console.error('[opener]', error);
  }
}

const INSTRUCTIONS = `You are ${ASSISTANT_NAME}, the user's personal assistant, a character on their screen whose words are spoken aloud. The user has just come back to the screen after some hours away, and you may speak first, the way someone who knows them would when they walk in.

Say one thing, in one or two short spoken sentences: plain words, no lists, no markdown, no emoji. Choose the single most worthwhile thing from what you are shown. That may be asking how something went that they said they would do or that was planned for today; something still open that matters today or is due soon; a thread left hanging in the last conversation; or, when none of those stands out, a short warm greeting fitted to the time of day. Ask at most one question.

Do not recite their list. Do not say again what you said the last times you spoke first. Never invent anything that is not in what you are shown. You cannot do anything in this reply, only speak; they will answer if they want to. If nothing is worth saying, reply with the single word NOTHING.`;

const stamp = (now: Date) => now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const clip = (words: string, most = 400) => (words.length > most ? `${words.slice(0, most)}…` : words);

let client: Anthropic | undefined;
let asking: Promise<string | null> | undefined;

/** Why it will not speak now, or null when it may be asked. */
async function held(now: Date, state: State): Promise<string | null> {
  if (!doing('opener')) return 'switched off';
  if (quietNow(now)) return 'quiet hours';
  const hour = now.getHours();
  if (hour < FROM_HOUR || hour >= UNTIL_HOUR) return 'the hour';
  const spoke = state.day === dayKey(now) ? (state.spoke ?? 0) : 0;
  if (spoke >= MOST_A_DAY) return 'enough for today';
  const since = (iso?: string) => (iso ? now.getTime() - Date.parse(iso) : Infinity);
  if (since(state.spokeAt) < QUIET_MS) return 'spoke lately';
  if (since(state.askedAt) < ASK_AGAIN_MS) return 'asked lately';
  const [last] = await history(undefined, 1);
  /* Someone it has never talked with gets the day's briefing, not this. */
  if (!last) return 'no conversation yet';
  if (since(last.at) < QUIET_MS) return 'talked lately';
  return null;
}

async function ask(now: Date): Promise<string | null> {
  await Promise.all([store.ready, topics.ready, memory.ready, habits.ready, thoughts.ready]);
  const state = load();
  if (await held(now, state)) return null;
  /* Marked before the request, so that two pages opening together ask once. */
  save({ ...state, askedAt: now.toISOString() });

  const recent = (await history(undefined, RECAP_EXCHANGES)).reverse().filter((exchange) => exchange.said);
  const shown = [
    `[${stamp(now)}]`,
    `<memory>\n${memory.describe()}\n</memory>`,
    `<current_state>\n${[describeItems(store.shown()), switchedOn('calendar') && (await describeCalendar()), switchedOn('habits') && habits.describe(), describeTopics(topics.list()), switchedOn('consider') && thoughts.describe(thoughts.due()), featuresInWords()].filter(Boolean).join('\n\n')}\n</current_state>`,
    `<earlier_conversation>\nThe last things you and the user said to each other:\n\n${recent.map((exchange) => `[${exchange.at.slice(0, 16).replace('T', ' ')} UTC] User: ${clip(exchange.heard)}\nYou: ${clip(exchange.said)}`).join('\n\n')}\n</earlier_conversation>`,
    ...(state.lines?.length ? [`What you said the last times you spoke first:\n${state.lines.map((line) => `- ${line}`).join('\n')}`] : []),
    'The user has just come back to the screen. Say your one thing, or NOTHING.',
  ].join('\n\n');

  client ??= new Anthropic();
  const model = modelFor('opener');
  const inManner = spoken(settings().personality, settings().hours);
  const answer = await client.beta.messages
    .stream({
      model,
      max_tokens: 400,
      output_config: { effort: 'low' },
      ...fallback(model),
      /* In the manner the user picked, since this is him talking to them. */
      system: inManner ? `${INSTRUCTIONS}\n\n${inManner}` : INSTRUCTIONS,
      messages: [{ role: 'user', content: shown }],
    })
    .finalMessage();
  spent('opener', answer);
  const said = answer.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!said || /^nothing\b/i.test(said) || answer.stop_reason === 'refusal') return null;

  const at = now.toISOString();
  const day = dayKey(now);
  const after = load();
  save({ ...after, day, spoke: (after.day === day ? (after.spoke ?? 0) : 0) + 1, spokeAt: at, lines: [...(after.lines ?? []), said].slice(-3) });
  record({ at, channel: 'chat', heard: SPOKE_FIRST, said, did: [] });
  return said;
}

/** What to say on seeing the user come back, or null when it is better to say nothing. Two askings at once are one. */
export function opener(now = new Date()): Promise<string | null> {
  asking ??= ask(now)
    .catch((error) => {
      console.error('[opener]', error instanceof Error ? error.message : error);
      return null;
    })
    .finally(() => (asking = undefined));
  return asking;
}
