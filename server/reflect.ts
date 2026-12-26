import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEMORY_KINDS, dayKey, type MemoryKind } from '../src/core/items.ts';
import { memory } from './memory.ts';
import { activity } from './activity.ts';
import { fallback, modelFor } from './models.ts';
import { doing } from './settings.ts';
import { spent } from './usage.ts';
import { history } from './transcript.ts';

/**
 * The nightly review. Once a day, in the small hours, the assistant reads
 * back the conversations since its last review and tends its long-term
 * memory: it writes down lasting facts it missed in the moment, brings
 * goals and commitments up to date, merges repeats, retires what is stale,
 * and keeps a short journal entry for each day. This is what lets the
 * memory get better over time rather than just longer.
 *
 * Nobody is waiting for the nightly run, so it is sent as a batch, which
 * the API answers within the hour at half the price; the result is picked
 * up at a later check. A review asked for from the Memory screen is made
 * directly, because someone is waiting for that one.
 */

const FILE = fileURLToPath(new URL('../data/reflect.json', import.meta.url));
/** The review runs at the first check after this hour, local time. */
const REVIEW_HOUR = 3;
const CHECK_MS = 20 * 60_000;
const JOURNAL_DAYS = 14;

interface State {
  /** Conversations up to this moment have been reviewed. */
  through?: string;
  /** The local day the review last ran on. */
  ranOn?: string;
  /** A nightly review that has been sent as a batch and not come back yet. */
  batch?: { id: string; through: string; reviewed: number; sentAt: string };
}

function load(): State {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as State;
  } catch {
    return {};
  }
}

function save(state: State) {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(state));
}

const SCHEMA = {
  type: 'object',
  properties: {
    operations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['add', 'update', 'remove'] },
          id: { type: 'string', description: 'The id of the entry to update or remove; an empty string when adding.' },
          kind: { type: 'string', enum: [...MEMORY_KINDS] },
          text: { type: 'string', description: 'The complete sentence to store; an empty string when removing.' },
        },
        required: ['action', 'id', 'kind', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['operations'],
  additionalProperties: false,
} as const;

const INSTRUCTIONS = `You are the memory keeper for a personal assistant. You are given the assistant's long-term memory about its user and the conversations they have had since the memory was last reviewed. Decide what to change in the memory so that tomorrow the assistant knows the user better and can keep them organised and moving forward.

The assistant already saves things as it talks, so most of what matters may be there. Your job is what it missed and what has gone out of date:

- Add lasting facts that came up and are not in memory: goals and deadlines, projects, things the user said they would do, routines, people, circumstances, and how they like to be helped or pushed. One self-contained sentence each, in the third person, with concrete details and absolute dates.
- Update entries the conversations have changed: progress on a goal, a moved deadline, a decision made, a commitment kept or dropped. Give the complete new sentence.
- Merge entries that say the same thing: update one and remove the others.
- Remove what is finished, wrong, or no longer worth knowing.
- If the conversations show a clear gap in what the assistant can do for this user (something they asked for that it couldn't do, or keep doing by hand), and no feature entry covers it, add one feature entry saying what could be built and what it would do for them. At most one per review.
- Write one journal entry for each day that had a conversation of substance: a sentence or two starting with the date, on what the user worked on, decided or struggled with, and what was left hanging. Remove journal entries dated more than ${JOURNAL_DAYS} days ago, first moving anything still important in them into a lasting entry.

Be selective. Leave out small talk, one-off questions, anything that is already a task or reminder, and guesses the conversations do not support. If nothing needs changing, return no operations. Never invent an id: update and remove only ids that appear in the memory you were given.`;

export interface Review {
  reviewed: number;
  added: number;
  updated: number;
  removed: number;
}

const NOTHING: Review = { reviewed: 0, added: 0, updated: 0, removed: 0 };
/** A batch that has not come back after this long is given up on; batches expire after a day. */
const BATCH_PATIENCE_MS = 26 * 60 * 60_000;

/** The conversations not reviewed yet, and the request that reviews them. Null when there are none. */
async function prepare(state: State) {
  await memory.ready;
  const recent = (await history(undefined, 300)).filter((exchange) => !state.through || exchange.at > state.through).reverse();
  if (recent.length === 0) return null;

  const clip = (words: string) => (words.length > 1500 ? `${words.slice(0, 1500)}…` : words);
  const local = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' });
  const transcript = recent
    .map((exchange) => {
      const did = exchange.did.filter((deed) => !deed.failed).map((deed) => `${deed.tool} ${JSON.stringify(deed.input)}`);
      return `[${local(exchange.at)}]\nUser: ${clip(exchange.heard)}${did.length ? `\n(Assistant did: ${clip(did.join('; '))})` : ''}\nAssistant: ${clip(exchange.said)}`;
    })
    .join('\n\n');
  return {
    reviewed: recent.length,
    through: recent.at(-1)!.at,
    params: {
      model: modelFor('review'),
      max_tokens: 16000,
      output_config: { effort: 'medium' as const, format: { type: 'json_schema' as const, schema: SCHEMA } },
      system: INSTRUCTIONS,
      messages: [
        {
          role: 'user' as const,
          content: `Today is ${local(new Date().toISOString())}.\n\n<memory>\n${memory.describe()}\n</memory>\n\n<conversations>\n${transcript}\n</conversations>`,
        },
      ],
    },
  };
}

/** Carry out what a review decided. `answer` is the model's whole reply. */
function apply(answer: { stop_reason: string | null; content: { type: string; text?: string }[] }, reviewed: number): Review {
  if (answer.stop_reason !== 'end_turn') throw new Error(`The review stopped early (${answer.stop_reason}).`);
  const written = answer.content.find((block) => block.type === 'text');
  const { operations } = JSON.parse(written?.text ?? '{"operations":[]}') as {
    operations: { action: 'add' | 'update' | 'remove'; id: string; kind: MemoryKind; text: string }[];
  };
  const result: Review = { reviewed, added: 0, updated: 0, removed: 0 };
  /* One batch in the activity log, as the review's doing. */
  activity.during('review', () => {
    for (const { action, id, kind, text } of operations.slice(0, 40)) {
      const words = text.trim().slice(0, 600);
      if (action === 'add' && words) {
        memory.add(kind, words);
        result.added++;
      } else if (action === 'update' && words && memory.update(id, { text: words, kind })) result.updated++;
      else if (action === 'remove' && memory.remove(id)) result.removed++;
    }
  });
  console.log(`[reflect] reviewed ${result.reviewed} exchanges: +${result.added} ~${result.updated} -${result.removed}`);
  return result;
}

let reviewing: Promise<Review> | undefined;

/** Review now and wait for the answer. */
async function run(): Promise<Review> {
  const state = load();
  /* A nightly batch still on its way would repeat what this is about to do. */
  if (state.batch) {
    await new Anthropic().messages.batches.cancel(state.batch.id).catch(() => {});
    delete state.batch;
    save(state);
  }
  const job = await prepare(state);
  if (!job) {
    save({ ...state, ranOn: dayKey() });
    return NOTHING;
  }
  const answer = await new Anthropic().beta.messages
    .stream({ ...job.params, ...fallback(job.params.model) })
    .finalMessage();
  spent('review', answer);
  const result = apply(answer, job.reviewed);
  save({ ...load(), through: job.through, ranOn: dayKey() });
  return result;
}

/** Review now. A review already under way is joined rather than repeated. */
export function reflect(): Promise<Review> {
  reviewing ??= run().finally(() => (reviewing = undefined));
  return reviewing;
}

/** Send tonight's review as a batch. Falls back to reviewing directly if the batch cannot be created. */
async function sendNightly() {
  const state = load();
  const job = await prepare(state);
  if (!job) return save({ ...state, ranOn: dayKey() });
  try {
    const batch = await new Anthropic().messages.batches.create({ requests: [{ custom_id: 'review', params: job.params }] });
    save({ ...state, ranOn: dayKey(), batch: { id: batch.id, through: job.through, reviewed: job.reviewed, sentAt: new Date().toISOString() } });
    console.log(`[reflect] sent ${job.reviewed} exchanges for review as a batch`);
  } catch (error) {
    console.error('[reflect] the batch could not be sent, reviewing directly:', error instanceof Error ? error.message : error);
    await reflect();
  }
}

/** See whether the batch has come back, and carry out the review if it has. */
async function collect() {
  const state = load();
  const pending = state.batch;
  if (!pending) return;
  const client = new Anthropic();
  /* Whatever happens below, this batch is dealt with; conversations it did not cover are picked up by the next review. */
  const settle = (through?: string) => {
    const now = load();
    delete now.batch;
    save({ ...now, ...(through && { through }) });
  };
  const batch = await client.messages.batches.retrieve(pending.id);
  if (batch.processing_status !== 'ended') {
    if (Date.now() - Date.parse(pending.sentAt) > BATCH_PATIENCE_MS) {
      await client.messages.batches.cancel(pending.id).catch(() => {});
      settle();
      console.error('[reflect] the batch never came back; giving up on it');
    }
    return;
  }
  /* A batch cannot fall back to another model the way a direct request can, so a review that did not come back whole is made again directly. */
  const again = (why: string) => {
    console.error(`[reflect] the batch ${why}; reviewing directly instead`);
    settle();
    return reflect();
  };
  for await (const entry of await client.messages.batches.results(pending.id)) {
    if (entry.result.type !== 'succeeded') return again(entry.result.type);
    spent('review', entry.result.message, true);
    try {
      apply(entry.result.message, pending.reviewed);
    } catch (error) {
      return again(`could not be used (${error instanceof Error ? error.message : error})`);
    }
    return settle(pending.through);
  }
  return again('came back empty');
}

/** One look at whether tonight's review is due, or has come back. */
export async function reviewCheck() {
  const state = load();
  if (state.batch) await collect();
  /* Switched off on the Settings screen, no new review is started; one already sent off is still brought in. */
  else if (doing('review') && new Date().getHours() >= REVIEW_HOUR && state.ranOn !== dayKey()) await sendNightly();
}

/** Check now and then whether tonight's review is due or has come back. */
export function startReflection() {
  const shared = globalThis as { companionReflection?: ReturnType<typeof setInterval> };
  clearInterval(shared.companionReflection);
  let busy = false;
  const check = async () => {
    if (busy || reviewing) return;
    busy = true;
    try {
      await reviewCheck();
    } catch (error) {
      console.error('[reflect]', error instanceof Error ? error.message : error);
    } finally {
      busy = false;
    }
  };
  shared.companionReflection = setInterval(() => void check(), CHECK_MS);
  shared.companionReflection.unref();
  /* Shortly after starting, in case the server was off when the review was due. */
  setTimeout(() => void check(), 60_000).unref();
}
