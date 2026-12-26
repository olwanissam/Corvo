import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PastExchange } from '../src/core/items.ts';
import { POINT_KINDS, type KeyPoint, type PointKind } from '../src/core/keypoints.ts';
import { SESSION_GAP_MS, intoTalks, type Talk } from '../src/core/sections.ts';
import { fallback, modelFor } from './models.ts';
import { history } from './transcript.ts';
import { doing } from './settings.ts';
import { spent } from './usage.ts';

/**
 * The key points of past conversations. Once a conversation is over (no
 * word for longer than the pause that starts a new one), the cheaper model
 * reads it once and picks out what the user would want to find again:
 * deadlines, dates, contacts, decisions and findings. The History screen
 * pins them above the conversation, each one leading to the exchange it
 * comes from.
 *
 * A conversation is read a single time, small talk is not read at all, and
 * only a few are read at each check, so the cost stays a fraction of a cent
 * a day. KEY_POINTS=off in .env stops it; what was already picked stays.
 */

const FILE = fileURLToPath(new URL('../data/keypoints.json', import.meta.url));
const CHECK_MS = 10 * 60_000;
/** How many conversations one check reads, newest first; the older ones wait for the next. */
const PER_CHECK = 3;
/** The latest exchanges looked through for conversations not read yet. */
const LOOK_BACK = 300;
/** A conversation with less said than this has nothing to pin, and is not sent. */
const TOO_SHORT = 200;
const MOST_POINTS = 6;
const MOST_EXCHANGES = 60;
/** A margin over the pause, so that a conversation still going is never taken for a finished one. */
const SETTLED_MS = SESSION_GAP_MS + 2 * 60_000;

interface State {
  /** By the time a conversation's first exchange arrived. An empty list means it was read and nothing was worth pinning. */
  talks: Record<string, { points: KeyPoint[]; readAt: string }>;
}

function load(): State {
  try {
    const kept = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<State>;
    return { talks: kept.talks && typeof kept.talks === 'object' ? kept.talks : {} };
  } catch {
    return { talks: {} };
  }
}

function save(state: State) {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(state));
}

export const keyPointsOn = () => process.env.KEY_POINTS?.trim().toLowerCase() !== 'off';

/** Every point picked so far, for the History screen. */
export function keyPoints(): KeyPoint[] {
  return Object.values(load().talks).flatMap((talk) => talk.points);
}

/** The points of the conversation that began at this moment, if it has been read. */
export function keyPointsOf(firstAt: string): KeyPoint[] {
  return load().talks[firstAt]?.points ?? [];
}

const INSTRUCTIONS = `You pick the key points of one finished conversation between a user and their personal assistant. They are pinned above the conversation in the user's history, so that what matters can be found again without rereading it.

A key point is something the user would look for later:
- deadline: something due by a day or time.
- date: an appointment, a meeting, an event or another day or time that matters.
- contact: a person or organisation to reach, with whatever was given: name, role, email, phone number, address, link.
- decision: something the user decided, or agreed to do.
- finding: a fact, figure or conclusion that was looked up or worked out and is worth keeping.

Rules:
- Only what was actually said in the conversation. Never add, guess or complete anything.
- Each point is one line of at most 140 characters that can be understood by itself, with the specifics in it: the actual date, name, number or amount. Write a date in full (for example 30 September 2026), not as "tomorrow" or "next week"; the time of each exchange is given so that you can work it out.
- Write each point in the language the user used.
- At most ${MOST_POINTS}, and usually fewer. Leave out greetings, small talk, things the assistant merely did (a reminder added, a task ticked), and anything already plain from the conversation's first line.
- Most conversations have nothing worth pinning. Then answer with an empty list.
- For each point give the number of the exchange it comes from.`;

const SCHEMA = {
  type: 'object',
  properties: {
    points: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...POINT_KINDS] },
          text: { type: 'string' },
          exchange: { type: 'integer' },
        },
        required: ['kind', 'text', 'exchange'],
        additionalProperties: false,
      },
    },
  },
  required: ['points'],
  additionalProperties: false,
} as const;

const clip = (words: string, most: number) => (words.length > most ? `${words.slice(0, most)}…` : words);

/** The conversation as the model is shown it: numbered exchanges, each with its local time. */
export function shownTalk(talk: Talk): string {
  const local = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' });
  return talk.exchanges
    .slice(0, MOST_EXCHANGES)
    .map((exchange, index) => `Exchange ${index + 1} [${local(exchange.at)}]\nUser: ${clip(exchange.heard, 2000)}\nAssistant: ${clip(exchange.said, 3000)}`)
    .join('\n\n');
}

/** What the model answered, kept only where it is well formed and points at an exchange that exists. */
export function pointsFrom(written: string, talk: Talk): KeyPoint[] {
  let answer: { points?: unknown };
  try {
    answer = JSON.parse(written) as { points?: unknown };
  } catch {
    return [];
  }
  if (!Array.isArray(answer.points)) return [];
  const points: KeyPoint[] = [];
  for (const entry of answer.points as Record<string, unknown>[]) {
    const text = typeof entry?.text === 'string' ? entry.text.replace(/\s+/g, ' ').trim() : '';
    const from = talk.exchanges[Number(entry?.exchange) - 1];
    if (!text || !from || !(POINT_KINDS as readonly string[]).includes(String(entry.kind))) continue;
    if (points.some((point) => point.text === text)) continue;
    points.push({ kind: entry.kind as PointKind, text: clip(text, 200), at: from.at });
    if (points.length === MOST_POINTS) break;
  }
  return points;
}

let client: Anthropic | undefined;

/** Have one conversation read. Throws when the model could not be asked or stopped early. */
async function read(talk: Talk): Promise<KeyPoint[]> {
  client ??= new Anthropic();
  const model = modelFor('key points');
  const answer = await client.beta.messages
    .stream({
      model,
      max_tokens: 4000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      ...fallback(model),
      system: INSTRUCTIONS,
      messages: [{ role: 'user', content: `<conversation>\n${shownTalk(talk)}\n</conversation>` }],
    })
    .finalMessage();
  spent('key points', answer);
  /* Declined by a safety check: nothing to pin, and no use asking again. */
  if (answer.stop_reason === 'refusal') return [];
  if (answer.stop_reason !== 'end_turn') throw new Error(`Reading for key points stopped early (${answer.stop_reason}).`);
  return pointsFrom(answer.content.find((block) => block.type === 'text')?.text ?? '', talk);
}

/** Conversations that failed to be read since the server started, and how often; after two tries they wait for a restart. */
const failures = new Map<string, number>();

/** The finished conversations among the latest exchanges that have not been read, newest first. */
export function unread(exchanges: PastExchange[], state: State, now = Date.now(), whole = exchanges.length < LOOK_BACK): Talk[] {
  const talks = intoTalks(exchanges);
  /* The oldest one may continue beyond what was fetched, so it is left until it is whole. */
  if (!whole) talks.pop();
  return talks.filter((talk) => !state.talks[talk.id] && now - Date.parse(talk.exchanges.at(-1)!.at) > SETTLED_MS && (failures.get(talk.id) ?? 0) < 2);
}

/** Read a few finished conversations that have not been read yet. Returns how many were read. */
export async function pickKeyPoints(now = Date.now()): Promise<number> {
  if (!keyPointsOn()) return 0;
  const waiting = unread(await history(undefined, LOOK_BACK), load(), now);
  let done = 0;
  for (const talk of waiting) {
    const said = talk.exchanges.reduce((sum, exchange) => sum + exchange.heard.length + exchange.said.length, 0);
    let points: KeyPoint[] = [];
    if (said >= TOO_SHORT) {
      if (done === PER_CHECK) break;
      try {
        points = await read(talk);
        done++;
      } catch (error) {
        failures.set(talk.id, (failures.get(talk.id) ?? 0) + 1);
        console.error('[key points]', error instanceof Error ? error.message : error);
        /* Most likely the API itself: the rest would fail the same way. */
        break;
      }
    }
    /* Read afresh before writing, so that nothing saved meanwhile is lost. */
    const state = load();
    state.talks[talk.id] = { points, readAt: new Date().toISOString() };
    save(state);
  }
  return done;
}

/** Look now and then for conversations that have ended since the last look. */
export function startKeyPoints() {
  const shared = globalThis as { companionKeyPoints?: ReturnType<typeof setInterval> };
  clearInterval(shared.companionKeyPoints);
  if (!keyPointsOn()) return;
  let busy = false;
  const check = async () => {
    /* Switched off on the Settings screen: the points already picked stay, and no new ones are. */
    if (busy || !doing('keyPoints')) return;
    busy = true;
    try {
      await pickKeyPoints();
    } catch (error) {
      console.error('[key points]', error instanceof Error ? error.message : error);
    } finally {
      busy = false;
    }
  };
  shared.companionKeyPoints = setInterval(() => void check(), CHECK_MS);
  shared.companionKeyPoints.unref();
  /* Shortly after starting, for the conversations that ended while the server was off. */
  setTimeout(() => void check(), 90_000).unref();
}
