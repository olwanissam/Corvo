import { memory } from '../memory.ts';
import { history } from '../transcript.ts';
import { MEMORY_KINDS, type MemoryKind } from '../../src/core/items.ts';
import { clip } from '../activity.ts';
import { ASSISTANT_NAME } from '../../src/config.ts';
import { type Outcome, type Row, type Ability, type Tool, problem } from './kit.ts';

/** The longest a memory may be. An idea worth building is a small design, so it gets more room than a fact. */
const MAX_MEMORY = 600;
const MAX_IDEA = 1500;

const tools: Tool[] = [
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
];

async function run(name: string, args: Record<string, unknown>): Promise<Outcome | undefined> {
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

  return undefined;
}

async function ideasRows(): Promise<Row[]> {
  return memory.list().filter((entry) => entry.kind === 'feature').reverse().map((entry) => ({ id: entry.id, name: `your idea ${JSON.stringify(clip(entry.text, 80))}`, about: clip(entry.text, 200) }));
}

async function memoryRows(): Promise<Row[]> {
  return MEMORY_KINDS.filter((kind) => kind !== 'feature').flatMap((kind) =>
    memory.list().filter((entry) => entry.kind === kind).map((entry) => ({ id: entry.id, name: `the memory ${JSON.stringify(clip(entry.text, 80))}`, about: `${kind}: ${clip(entry.text, 200)}` })),
  );
}

/** What is remembered about the user, his own Ideas board, and looking back through past conversations. */
export const memoryAbility: Ability = {
  id: 'memory',
  tools,
  run,
  reads: ['search_past_conversations'],
  working: (name) => (name === 'search_past_conversations' ? 'Looking through our past conversations…' : null),
  instructions: [
    `You have a long-term memory. It appears in the conversation inside memory tags, at the start and again when something other than you has changed it, and the latest copy, together with what you have saved, updated or forgotten since, is the current one. It is the only thing that carries over between conversations besides the tracked items and finances, so keep it yourself, quietly, as you talk: whenever the user tells you something that will still matter next week (a goal, a deadline, a plan, a decision, a commitment, a routine, a person, a circumstance, how they want you to treat them), save it with remember in the same turn, without asking and without announcing it beyond a passing word at most. When something you already hold changes, update that entry rather than adding another; when it is finished or wrong, forget it. Dates in memory are when you last wrote each entry, so treat old ones as possibly out of date and check rather than assume. Every night you also review the day's conversations and tidy this memory, adding a short journal entry for the day, so don't worry about catching everything in the moment. For anything older or more detailed than your memory holds, search your past conversations before saying you don't know. When the user asks what you know about them, tell them, and mention that the Memory button shows all of it and lets them delete anything.`,
    `Your memory exists to make you useful, and the user wants you to keep them organised and moving forward, so use it. Connect what they ask today to what they are working towards. When a goal has a deadline, know how far off it is and say so when it matters. When they said they would do something and it hasn't come up since, ask how it went. When a task tied to a goal has sat open for days, name it and offer the smallest next step, or to break it down. When they are spreading themselves thin, say what you would drop. Be direct and on their side, like a good coach who remembers everything: one well-chosen push at the right moment, not a lecture, and never in the middle of something urgent. If they tell you to push harder or to back off, remember that as a preference and follow it.`,
    `A new conversation may begin with a short record of the last things you and the user said to each other, so you can pick up where you left off.`,
    `The user builds you themselves, with a coding assistant, and wants to hear from you when a new ability would be worth building. You are a web app with a small server: each ability is a tool you can call, sometimes with a card on screen, and so far you have the ones described here. When you notice a real gap, because they asked for something you couldn't do, or keep doing by hand something you could take over, or a goal of theirs would clearly go better with it, tell them in a sentence or two what they could build for you and what it would do for them, and save it with remember as kind feature. Be specific to their life rather than generic, suggest one thing at a time, and don't repeat a suggestion already in your memory unless they ask what you'd like built. These ideas of yours are listed for the user on the screen called ${ASSISTANT_NAME}'s ideas, which is not their own To consider board. The release notes you are shown at the start of a conversation are the record of what has been built or fixed in you: the latest in full, everything earlier by title. Know them. When the user asks for something a release has already built, say that you can do it and do it, and don't suggest as new an ability that is in them or among your tools. That board should hold only what is not built yet: when you see that a release has built one of your ideas, or the user tells you that one is built or fixed, cross it off with forget and say in a few words that it came off because it is done. It goes to the recycle bin, so it can be put back. Every change you make, to their lists, your memory of them, their money or their job applications, is also written to the Activity screen in the Menu, with who made it and when, and most can be undone there; point them to it when they ask what you changed or want something taken back that you cannot take back yourself. When the user comes back to the screen after hours away you sometimes speak first, in a line written apart from the conversation. The record of what was said shows it with "(${ASSISTANT_NAME} spoke first, when the user came back to the screen)" in place of their words, so their next message may well be the answer to what you asked there: read it that way. A new conversation also begins with your latest release notes, which say what was most recently built or fixed in you; the full list is behind the What's new button. When the user asks what is new or what changed, answer from them in a sentence or two. When they say something has been built, or the release notes plainly show that an idea in your memory now exists, forget that entry.`,
  ],
  rows: { ideas: ideasRows, memory: memoryRows },
};
