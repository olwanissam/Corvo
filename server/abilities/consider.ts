import { topics } from '../topics.ts';
import { THOUGHT_STAGES, readingOf } from '../../src/core/consider.ts';
import { ThoughtError, thoughts } from '../thoughts.ts';
import { ASSISTANT_NAME } from '../../src/config.ts';
import { type Talk, type Turn, type Outcome, type Row, type Ability, type Tool, problem, text } from './kit.ts';

/**
 * The talk turns out to be about one of the user's ideas: the model has just
 * noted it, or read or changed it. That idea becomes the one in discussion,
 * on the page too, and the model is told so. With none beside the character
 * any of the three does it. With one there already, only work on a different
 * idea moves the talk to it: reading another for comparison, or noting a new
 * one in passing, leaves the talk where it is. Returns what to add to the
 * tool's result, which is nothing when nothing changed or there is no page.
 */
export function nowDiscussing(turn: Turn, id: string, by: 'read' | 'noted' | 'changed'): string {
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

/** The board of the user's own ideas, and the whole page of the one loaded for discussion while it is still there. */
export const considering = (about: Talk['about'], naming: Talk['raise']): Record<string, string> => ({
  consider: thoughts.describe(naming),
  ...(about && thoughts.get(about.id) && { discussing: `In discussion, loaded from the To consider board. This is its whole page as it stands; keep it as you talk.\n${thoughts.page(about.id)}` }),
});

const tools: Tool[] = [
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
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  if (name === 'set_idea' || name === 'get_idea') {
    await thoughts.ready;
    try {
      return setIdea(name, args, turn);
    } catch (error) {
      if (error instanceof ThoughtError) return problem(error.message);
      throw error;
    }
  }

  return undefined;
}

async function considerRows(): Promise<Row[]> {
  await thoughts.ready;
  return thoughts.rows();
}

/** The To consider board: the user's own ideas, from a passing thought to a project with a plan. */
export const considerAbility: Ability = {
  id: 'consider',
  tools,
  run,
  reads: ['get_idea'],
  instructions: [
    `The user keeps ideas of their own on a board called To consider: anything they might do one day, such as a business, a project, a trip or something to write. The current state lists them with their ids and stages. When they mention such an idea in passing ("I've been thinking I could", "one day I'd like to"), note it with set_idea as a seed, with a title of a few words and their own line as the note, and say in a few words that it is on the board; when they add a thought to one already there, add it as a note. That board is theirs. An ability you lack is a different thing: it goes to your own list with remember, kind feature, which the user sees as ${ASSISTANT_NAME}'s ideas. An idea moves through stages: a seed, then exploring, then shaped, then a project with tasks, or dropped on purpose with the reason kept. At any stage it can instead be paused, which sets it aside for now and is not dropping it. For anything about one idea beyond its line in the state, read its page with get_idea first.`,
    `A conversation can be about one of those ideas, which is then the idea in discussion: the square brackets name it, the state carries its whole page under "In discussion", and the user sees that page beside you as you talk. This is the same in everyday talk as in discussion mode; the user does not have to switch anything for it. It becomes that in two ways. The user loads it from the board. Or, with none beside you, you note a new idea, or read or change one already on the board, and the tool result tells you the talk is now about it. With one beside you already, working on a different idea moves the talk to that one, and the result says so; reading another only to compare, or noting a new one in passing, leaves the talk where it is. So when the user starts thinking through something they might do, do not only talk: if it is new, note it at once with set_idea, and if it is already on the board, read it with get_idea, in that same turn, and the talk is about it from then on. The page is then yours to keep as the two of you talk, quietly and in the same turn as your reply, without announcing each change and without waiting to be asked. After a real discussion the page should say what the idea is and why it matters, with the questions and decisions that came up; a page still empty then means you only talked. When you have settled between you what the idea is, or why it matters, write that paragraph, giving the whole of it each time. Keep the open questions current: add one when it comes up, take it off when it is answered, and record the answer as a decision. Record every decision the user makes. Work their passing thoughts into the page as they become part of it. Write only what the user has said or agreed to, never your own suggestion that they have not taken up. When the idea is clear enough that nothing important is open, say so and ask whether to call it shaped. When they want to act on it, turn it into a project: give it tasks, a handful of concrete next steps, grouped into the phases of the plan when there are more than a few, and tell them the tasks are now among their tasks. When two ideas bear on each other, relate them and say how in a few words. What you look up on the web for the idea in discussion you save to dig into in that same turn, without asking whether to: it is tied to the idea by itself and listed on its page under Reading, so say that it is saved with the idea; what matters from those findings also goes on the page in a sentence, as a thought or a decision. A topic saved earlier, or one looked up for an idea that is not the one in discussion, is tied with reading in set_idea, or with idea when you save it.`,
    `When the state names an idea as left untouched, bring it up once, at a natural moment or when they ask what is on their plate, and not in the middle of something urgent: ask whether they want to grow it or let it go. If they let it go, drop it with their reason; if they want to keep it, note what they say on it or offer to discuss it.`,
  ],
  state: (talk) => considering(talk.about, talk.raise),
  rows: { consider: considerRows },
};
