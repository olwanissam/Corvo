import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEMORY_KINDS, dayKey, type MemoryKind } from '../src/core/items.ts';
import { memory } from './memory.ts';
import { history } from './transcript.ts';

/**
 * The nightly review. Once a day, in the small hours, the assistant reads
 * back the conversations since its last review and tends its long-term
 * memory: it writes down lasting facts it missed in the moment, brings
 * goals and commitments up to date, merges repeats, retires what is stale,
 * and keeps a short journal entry for each day. This is what lets the
 * memory get better over time rather than just longer.
 */

const FILE = fileURLToPath(new URL('../data/reflect.json', import.meta.url));
const MODEL = 'claude-opus-5-5';
/** The review runs at the first check after this hour, local time. */
const REVIEW_HOUR = 3;
const CHECK_MS = 20 * 60_000;
const JOURNAL_DAYS = 14;

interface State {
  /** Conversations up to this moment have been reviewed. */
  through?: string;
  /** The local day the review last ran on. */
  ranOn?: string;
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

let reviewing: Promise<Review> | undefined;

async function run(): Promise<Review> {
  await memory.ready;
  const state = load();
  const recent = (await history(undefined, 300)).filter((exchange) => !state.through || exchange.at > state.through).reverse();
  const done = (through: string | undefined, result: Review) => {
    save({ through: through ?? state.through, ranOn: dayKey() });
    return result;
  };
  if (recent.length === 0) return done(undefined, { reviewed: 0, added: 0, updated: 0, removed: 0 });

  const clip = (words: string) => (words.length > 1500 ? `${words.slice(0, 1500)}…` : words);
  const local = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' });
  const transcript = recent
    .map((exchange) => {
      const did = exchange.did.filter((deed) => !deed.failed).map((deed) => `${deed.tool} ${JSON.stringify(deed.input)}`);
      return `[${local(exchange.at)}]\nUser: ${clip(exchange.heard)}${did.length ? `\n(Assistant did: ${clip(did.join('; '))})` : ''}\nAssistant: ${clip(exchange.said)}`;
    })
    .join('\n\n');

  const answer = await new Anthropic().beta.messages
    .stream({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: INSTRUCTIONS,
      messages: [
        {
          role: 'user',
          content: `Today is ${local(new Date().toISOString())}.\n\n<memory>\n${memory.describe()}\n</memory>\n\n<conversations>\n${transcript}\n</conversations>`,
        },
      ],
    })
    .finalMessage();
  if (answer.stop_reason !== 'end_turn') throw new Error(`The review stopped early (${answer.stop_reason}).`);
  const written = answer.content.find((block) => block.type === 'text');
  const { operations } = JSON.parse(written?.type === 'text' ? written.text : '{"operations":[]}') as {
    operations: { action: 'add' | 'update' | 'remove'; id: string; kind: MemoryKind; text: string }[];
  };

  const result: Review = { reviewed: recent.length, added: 0, updated: 0, removed: 0 };
  for (const { action, id, kind, text } of operations.slice(0, 40)) {
    const words = text.trim().slice(0, 600);
    if (action === 'add' && words) {
      memory.add(kind, words);
      result.added++;
    } else if (action === 'update' && words && memory.update(id, { text: words, kind })) result.updated++;
    else if (action === 'remove' && memory.remove(id)) result.removed++;
  }
  console.log(`[reflect] reviewed ${result.reviewed} exchanges: +${result.added} ~${result.updated} -${result.removed}`);
  return done(recent.at(-1)!.at, result);
}

/** Review now. A review already under way is joined rather than repeated. */
export function reflect(): Promise<Review> {
  reviewing ??= run().finally(() => (reviewing = undefined));
  return reviewing;
}

/** Check now and then whether tonight's review is due, and run it when it is. */
export function startReflection() {
  const shared = globalThis as { companionReflection?: ReturnType<typeof setInterval> };
  clearInterval(shared.companionReflection);
  const check = () => {
    if (new Date().getHours() < REVIEW_HOUR || load().ranOn === dayKey()) return;
    reflect().catch((error) => console.error('[reflect]', error instanceof Error ? error.message : error));
  };
  shared.companionReflection = setInterval(check, CHECK_MS);
  shared.companionReflection.unref();
  /* Shortly after starting, in case the server was off when the review was due. */
  setTimeout(check, 60_000).unref();
}
