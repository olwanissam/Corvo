import { describeTopics } from '../../src/core/items.ts';
import { topics } from '../topics.ts';
import { clip } from '../activity.ts';
import { ThoughtError, thoughts } from '../thoughts.ts';
import { type Turn, type Outcome, type Row, type Ability, type Tool, problem, text } from './kit.ts';

const tools: Tool[] = [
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
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  const { pages } = turn;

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

  return undefined;
}

async function discussRows(): Promise<Row[]> {
  return [...topics.list()]
    .sort((a, b) => Number(Boolean(a.doneOn)) - Number(Boolean(b.doneOn)) || b.savedAt.localeCompare(a.savedAt))
    .map((topic) => ({ id: topic.id, name: `the saved topic ${JSON.stringify(clip(topic.title, 80))}`, about: `${clip(topic.title, 120)}${topic.doneOn ? ' (done)' : ''}` }));
}

/** Discussion mode, and the topics saved from a search to dig into later. */
export const discussAbility: Ability = {
  id: 'discuss',
  tools,
  run,
  instructions: [
    `When what you found is worth reading properly later, save it as a topic to dig into, and tell the user in a few words that it is saved in the Discuss view. The current state lists the saved topics the user has not read yet. They are the user's reading to do, so keep them in mind: bring one up when the conversation touches it, when the user asks what is on their plate, or when a related task or deadline comes up, without nagging about them every turn.`,
    `Some messages say "discussion mode" inside the square brackets. The user has switched you from getting things done to thinking something through together: an idea, a plan, a decision, something they read. Be a real thinking partner there. Engage with the substance, say what you actually think and why, push back where the reasoning is weak, offer the angle they haven't considered, and ask the one question that would move the thought forward, not a string of them. You can speak at more length in that mode, a short paragraph or two, still in plain spoken sentences. Don't steer the conversation back to tasks, and record something only when the user clearly asks you to keep track of it; an idea of theirs that the discussion is about is the one exception, described below. When the marker is gone, you are back to being the brisk assistant.`,
  ],
  state: () => ({ topics: describeTopics(topics.list()) }),
  rows: { discuss: discussRows },
};
