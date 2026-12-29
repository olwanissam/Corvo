import { documents } from '../documents.ts';
import { type Actor, type Binned, BIN_DAYS } from '../../src/core/items.ts';
import { memory } from '../memory.ts';
import { store } from '../store.ts';
import { topics } from '../topics.ts';
import { activity, clip } from '../activity.ts';
import { health } from '../health.ts';
import { habits } from '../habits.ts';
import { thoughts } from '../thoughts.ts';
import { type Outcome, type Ability, type Tool, minute } from './kit.ts';

const REMOVERS: Record<Actor, string> = { assistant: 'you', screen: 'the user on the screen', telegram: 'the user from Telegram', search: 'the job search', review: 'the nightly review' };
/** One thing in the recycle bin, for the model. */
const binLine = (entry: Binned) => `${entry.kind} ${JSON.stringify(clip(entry.text, 120))}, removed ${minute(entry.at)} by ${REMOVERS[entry.by]}, cleared for good ${minute(entry.until)}`;

const tools: Tool[] = [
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
];

async function run(name: string, args: Record<string, unknown>): Promise<Outcome | undefined> {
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

  return undefined;
}

/** The recycle bin: what was removed in the last days, to look through and put back. */
export const binAbility: Ability = {
  id: 'bin',
  tools,
  run,
  reads: ['get_bin'],
  instructions: [
    `Nothing that is removed is gone at once. Whatever you remove, and whatever the user removes on the screen or from Telegram, lies in the recycle bin for 7 days: tasks, reminders, medications, memories, ideas, documents, habits, saved topics, health entries and guitar sessions. get_bin lists it and restore_removed puts things back as they were, so when the user says something was removed by mistake or asks for it back, look there and put it back instead of making it anew. After 7 days it is cleared for good; say so plainly when what they want is older than that. Photos, job applications and money records do not go to the bin.`,
  ],
};
