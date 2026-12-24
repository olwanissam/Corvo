import { randomBytes } from 'node:crypto';
import { dayKey, isDay, type Origin } from '../src/core/items.ts';
import {
  LIMITS,
  STAGE_NAMES,
  THOUGHT_STAGES,
  currentPhase,
  describeThought,
  describeThoughts,
  dueToRaise,
  isPaused,
  relatedTo,
  tasksDone,
  type Dated,
  type Paused,
  type Thought,
  type ThoughtLink,
  type ThoughtStage,
  type ThoughtTask,
} from '../src/core/consider.ts';
import { activity, clip } from './activity.ts';
import { store } from './store.ts';
import { synced } from './synced.ts';
import { topics } from './topics.ts';

/**
 * The To consider board: the ideas of their own that the user keeps, from a
 * line said in passing to a project with a plan. See consider.ts for what an
 * idea is made of.
 *
 * The tasks of an idea's plan are ordinary tasks on the board, so that they
 * are ticked off where every other task is. The idea keeps a note of each:
 * which phase it belongs to and the day it was done, since the board lets go
 * of a finished task the next day and the plan must still show it.
 *
 * Pausing an idea takes the open tasks of its plan off the board and keeps
 * them with the idea, and picking it up again puts them back as they were.
 */

interface Row {
  id: string;
  title: string;
  stage: string;
  page: Pick<Thought, 'what' | 'why' | 'questions' | 'decisions' | 'notes' | 'phases' | 'tasks' | 'links' | 'reading'> & { dropped?: string; paused?: Paused };
  created_at: string;
  touched_at: string;
  raised_on: string | null;
}

const list = synced<Thought, Row>({
  name: 'thoughts',
  table: 'companion_thoughts',
  toRow: (thought) => ({
    id: thought.id,
    title: thought.title,
    stage: thought.stage,
    page: {
      what: thought.what,
      why: thought.why,
      questions: thought.questions,
      decisions: thought.decisions,
      notes: thought.notes,
      phases: thought.phases,
      tasks: thought.tasks,
      links: thought.links,
      ...(thought.reading?.length && { reading: thought.reading }),
      ...(thought.dropped && { dropped: thought.dropped }),
      ...(thought.paused && { paused: thought.paused }),
    },
    created_at: thought.savedAt,
    touched_at: thought.touchedAt,
    raised_on: thought.raisedOn ?? null,
  }),
  fromRow: (row) => ({
    id: row.id,
    title: row.title,
    stage: (THOUGHT_STAGES as readonly string[]).includes(row.stage) ? (row.stage as ThoughtStage) : 'seed',
    what: row.page?.what ?? '',
    why: row.page?.why ?? '',
    questions: row.page?.questions ?? [],
    decisions: row.page?.decisions ?? [],
    notes: row.page?.notes ?? [],
    phases: row.page?.phases ?? [],
    tasks: row.page?.tasks ?? [],
    links: row.page?.links ?? [],
    ...(row.page?.reading?.length && { reading: row.page.reading }),
    ...(row.page?.dropped && { dropped: row.page.dropped }),
    ...(typeof row.page?.paused?.on === 'string' && { paused: row.page.paused }),
    savedAt: row.created_at,
    touchedAt: row.touched_at,
    ...(row.raised_on && { raisedOn: row.raised_on }),
  }),
});

/** A request the board cannot carry out, worded for whoever made it. */
export class ThoughtError extends Error {}

const listeners = new Set<() => void>();
function save(next: Thought[]) {
  list.set(next);
  listeners.forEach((listener) => listener());
}

const newId = () => randomBytes(4).toString('hex');
const all = () => list.get();
const named = (thought: Pick<Thought, 'title'>) => `the idea "${clip(thought.title, 80)}"`;
const known = () => all().map((thought) => `${thought.id} (${clip(thought.title, 40)})`).join(', ') || 'none';

function need(id: unknown): Thought {
  const thought = all().find((entry) => entry.id === id);
  if (!thought) throw new ThoughtError(`No idea on the To consider board has the id ${JSON.stringify(id)}. The ideas there: ${known()}.`);
  return thought;
}

/** One line of text, tidied; undefined when there is none. Too long is said, not cut, so that nothing is lost unnoticed. */
function line(value: unknown, what: string, most: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const words = value.replace(/\s+/g, ' ').trim();
  if (words.length > most) throw new ThoughtError(`${what} is ${words.length} characters and can hold ${most}. Nothing was changed. Say it more briefly and try again.`);
  return words;
}

/** The same for a paragraph or two, where line breaks are kept. */
function passage(value: unknown, what: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  const words = value.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (words.length > LIMITS.text) throw new ThoughtError(`${what} is ${words.length} characters and can hold ${LIMITS.text}. Nothing was changed. Say it more briefly, keeping what was settled, and try again.`);
  return words;
}

function lines(value: unknown, what: string, most: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const found = value.map((entry) => line(entry, `One of ${what}`, LIMITS.line)).filter((entry): entry is string => Boolean(entry));
  if (found.length > most) throw new ThoughtError(`That is ${found.length} ${what} and an idea can hold ${most}. Nothing was changed. Keep the ones that still matter.`);
  return found;
}

/** A dated list as the screen sends it back, with one taken out or reworded. */
function datedList(value: unknown, what: string, most: number): Dated[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const found: Dated[] = [];
  for (const entry of value as { on?: unknown; text?: unknown }[]) {
    const text = line(entry?.text, `One of ${what}`, LIMITS.line);
    if (text) found.push({ on: isDay(entry?.on) ? entry.on : dayKey(), text });
  }
  if (found.length > most) throw new ThoughtError(`That is ${found.length} ${what} and an idea can hold ${most}.`);
  return found;
}

/** Whether taking a change back is worth keeping the whole idea in the log for. */
const SMALL_ENOUGH = 6000;
const undoOf = (before: Thought) => (JSON.stringify(before).length <= SMALL_ENOUGH ? { undo: { how: 'thought-changed', before } } : {});

activity.undoable('thought-added', ({ id }) => {
  if (!thoughts.remove(String(id))) throw new Error('It has already been removed.');
});
activity.undoable(
  'thought-removed',
  ({ thought }) => {
    const back = thought as Thought;
    if (all().some((entry) => entry.id === back.id)) throw new Error('It is already back.');
    save([...all(), back]);
  },
  ({ thought }) => ({ kind: 'idea', text: (thought as Thought).title }),
);
activity.undoable('thought-changed', ({ before }) => {
  const { paused: _then, ...back } = before as Thought;
  const now = all().find((entry) => entry.id === back.id);
  if (!now) throw new Error('That idea is no longer there to change back.');
  /* Whether it is paused, and the tasks kept for it, stay as they now are: those are taken back by picking it up or pausing it again. */
  save(all().map((entry) => (entry.id === back.id ? { ...back, ...(now.paused && { paused: now.paused }) } : entry)));
});
activity.undoable('thought-paused', ({ id }) => {
  if (!thoughts.get(id)?.paused) throw new Error('It has already been picked up again.');
  thoughts.resume(id, 'screen');
});
activity.undoable('thought-resumed', ({ id, why }) => {
  const current = thoughts.get(id);
  if (!current) throw new Error('That idea is no longer there.');
  if (current.paused) throw new Error('It is already paused again.');
  thoughts.pause(id, why, 'screen');
});

let loaded = false;

/**
 * Bring each plan in line with the board: a task reworded there is reworded
 * here, one ticked off is marked done on that day, and one removed while
 * still open leaves the plan. A finished task the board has let go of stays.
 */
function reconcile() {
  if (!loaded) return;
  const items = store.list();
  const now = new Date().toISOString();
  let changed = false;
  const next = all().map((thought) => {
    /* The open tasks of a paused idea are off the board on purpose, and kept with it. */
    if (thought.tasks.length === 0 || thought.paused) return thought;
    let differs = false;
    let progressed = false;
    const tasks: ThoughtTask[] = [];
    for (const task of thought.tasks) {
      const item = items.find((entry) => entry.id === task.id && entry.kind === 'task');
      if (!item) {
        if (task.doneOn) tasks.push(task);
        else differs = true;
        continue;
      }
      if (item.text === task.text && item.doneOn === task.doneOn) {
        tasks.push(task);
        continue;
      }
      differs = true;
      if (item.doneOn !== task.doneOn) progressed = true;
      const { doneOn: _was, ...rest } = task;
      tasks.push({ ...rest, text: item.text, ...(item.doneOn && { doneOn: item.doneOn }) });
    }
    if (!differs) return thought;
    changed = true;
    return { ...thought, tasks, ...(progressed && { touchedAt: now }) };
  });
  if (changed) save(next);
}

store.onChange(() => reconcile());

/**
 * A task that is a step of a plan takes its place there with it when it is
 * removed, so that putting it back from the recycle bin puts it back in the
 * plan too, where it stood.
 */
interface Step {
  thought: string;
  at: number;
  phase?: string;
}
store.keeps({
  of(item): Step | undefined {
    if (item.kind !== 'task') return undefined;
    for (const thought of all()) {
      const at = thought.tasks.findIndex((task) => task.id === item.id);
      if (at >= 0) return { thought: thought.id, at, ...(thought.tasks[at].phase && { phase: thought.tasks[at].phase }) };
    }
    return undefined;
  },
  back(item, kept) {
    const step = kept as Step;
    const thought = all().find((entry) => entry.id === step.thought);
    if (!thought || thought.tasks.some((task) => task.id === item.id)) return;
    const tasks = [...thought.tasks];
    tasks.splice(Math.min(Math.max(0, Number(step.at) || 0), tasks.length), 0, { id: item.id, text: item.text, ...(step.phase && thought.phases.includes(step.phase) && { phase: step.phase }), ...(item.doneOn && { doneOn: item.doneOn }) });
    /* The open tasks of a paused idea are kept with it, off the board, and this one joins them. */
    const held = thought.paused && !item.doneOn ? store.hold([item.id], 'screen') : [];
    replace({ ...thought, tasks, ...(thought.paused && held.length > 0 && { paused: { ...thought.paused, held: [...(thought.paused.held ?? []), ...held] } }) });
  },
});
const ready = Promise.all([list.ready, store.ready]).then(() => {
  loaded = true;
  reconcile();
});

const STAGE_ORDER: ThoughtStage[] = ['project', 'shaped', 'exploring', 'seed', 'dropped'];
/** As the board lists them: what is furthest along first, and within a stage the most lately touched. */
const rank = (thought: Thought) => (thought.stage === 'dropped' ? STAGE_ORDER.length : isPaused(thought) ? STAGE_ORDER.length - 1 : STAGE_ORDER.indexOf(thought.stage));
const inOrder = () => [...all()].sort((a, b) => rank(a) - rank(b) || b.touchedAt.localeCompare(a.touchedAt));
/** For the lines the assistant reads: that an idea is paused, since when and why. */
const pausedNote = (thought: Thought) => (isPaused(thought) ? `, paused since ${thought.paused!.on}${thought.paused!.why ? ` (${thought.paused!.why})` : ''}` : '');

function replace(next: Thought) {
  save(all().map((entry) => (entry.id === next.id ? next : entry)));
  return next;
}

export const thoughts = {
  ready,
  list: () => all(),
  get: (id: unknown) => all().find((entry) => entry.id === id) ?? null,

  /** Put a new idea on the board, as a seed. */
  add(given: Record<string, unknown>): Thought {
    const title = line(given.title, 'The title', LIMITS.title);
    if (!title) throw new ThoughtError('An idea needs a title: a few words to know it by.');
    if (all().length >= LIMITS.thoughts) throw new ThoughtError(`The board holds ${LIMITS.thoughts} ideas and is full. Remove or drop some first.`);
    const same = all().find((entry) => entry.title.toLowerCase() === title.toLowerCase());
    if (same) throw new ThoughtError(`That idea is already on the board as [${same.id}], ${same.stage}. Add to it instead of noting it twice.`);
    const note = line(given.note, 'The note', LIMITS.line);
    const now = new Date().toISOString();
    const thought: Thought = {
      id: newId(),
      title,
      stage: 'seed',
      what: '',
      why: '',
      questions: [],
      decisions: [],
      notes: note ? [{ on: dayKey(), text: note }] : [],
      phases: [],
      tasks: [],
      links: [],
      savedAt: now,
      touchedAt: now,
    };
    save([...all(), thought]);
    activity.note({ where: { screen: 'consider', id: thought.id }, area: 'thought', text: `Put ${named(thought)} on the To consider board`, undo: { how: 'thought-added', id: thought.id } });
    return thought;
  },

  /**
   * Change an idea. Only what is given changes. `questions`, `decisions`,
   * `notes` and `phases` replace the whole list; `decided` and `note` add to
   * the decisions and the loose thoughts; `related` links it with other
   * ideas and `unrelated` takes links away; `reading` ties saved topics to
   * it and `not_reading` unties them. `paused` true sets it aside for now,
   * with `paused_because` as the reason, and false picks it up again.
   */
  change(id: unknown, given: Record<string, unknown>, origin: Origin = 'screen'): Thought {
    /* A reason alone pauses it, or rewords the reason of one already paused. An empty one given for an idea that is not paused means nothing. */
    if (typeof given.paused === 'boolean' || (typeof given.paused_because === 'string' && (given.paused_because.trim() !== '' || need(id).paused))) {
      const { paused, paused_because: because, ...rest } = given;
      if (Object.values(rest).some((value) => value !== undefined && value !== null)) thoughts.change(id, rest, origin);
      return paused === false ? thoughts.resume(id, origin) : thoughts.pause(id, because, origin);
    }
    const before = need(id);
    const next: Thought = { ...before };
    const said: string[] = [];
    const today = dayKey();

    const title = line(given.title, 'The title', LIMITS.title);
    if (title && title !== before.title) {
      next.title = title;
      said.push(`renamed it "${clip(title, 80)}"`);
    }
    const what = passage(given.what, 'What it is');
    if (what !== undefined && what !== before.what) {
      next.what = what;
      said.push(what ? 'wrote what it is' : 'cleared what it is');
    }
    const why = passage(given.why, 'Why it matters');
    if (why !== undefined && why !== before.why) {
      next.why = why;
      said.push(why ? 'wrote why it matters' : 'cleared why it matters');
    }
    const questions = lines(given.questions, 'open questions', LIMITS.questions);
    if (questions && questions.join('\n') !== before.questions.join('\n')) {
      next.questions = questions;
      said.push(`${questions.length === 1 ? 'one open question' : `${questions.length || 'no'} open questions`} now`);
    }
    const decisions = datedList(given.decisions, 'decisions', LIMITS.decisions);
    if (decisions) next.decisions = decisions;
    const decided = lines(given.decided, 'decisions', LIMITS.decisions);
    if (decided?.length) {
      const fresh = decided.filter((text) => !next.decisions.some((entry) => entry.text === text));
      if (next.decisions.length + fresh.length > LIMITS.decisions) throw new ThoughtError(`An idea can hold ${LIMITS.decisions} decisions and this one has ${next.decisions.length}. Nothing was changed.`);
      next.decisions = [...next.decisions, ...fresh.map((text) => ({ on: today, text }))];
    }
    if (next.decisions.length !== before.decisions.length) {
      const more = next.decisions.length - before.decisions.length;
      said.push(more > 0 ? `recorded ${more === 1 ? 'a decision' : `${more} decisions`}` : `took ${more === -1 ? 'a decision' : `${-more} decisions`} off`);
    }
    const notes = datedList(given.notes, 'thoughts', LIMITS.notes);
    if (notes) next.notes = notes;
    const note = line(given.note, 'The thought', LIMITS.line);
    if (note && !next.notes.some((entry) => entry.text === note)) {
      if (next.notes.length >= LIMITS.notes) throw new ThoughtError(`An idea can hold ${LIMITS.notes} loose thoughts and this one is full. Work some of them into the page, or take some off, first.`);
      next.notes = [...next.notes, { on: today, text: note }];
    }
    if (next.notes.length !== before.notes.length) said.push(next.notes.length > before.notes.length ? 'added a thought to it' : 'took a thought off it');
    const phases = lines(given.phases, 'phases', LIMITS.phases)?.map((phase) => phase.slice(0, LIMITS.phase));
    if (phases && phases.join('\n') !== before.phases.join('\n')) {
      next.phases = [...new Set(phases)];
      said.push(`set the phases of its plan: ${next.phases.join(', ') || 'none'}`);
    }

    /* Moving a task of the plan to another phase, or out of them. */
    const move = given.taskPhase as { id?: unknown; phase?: unknown } | undefined;
    if (move && typeof move === 'object') {
      const task = next.tasks.find((entry) => entry.id === move.id);
      if (!task) throw new ThoughtError(`No task of this idea's plan has the id ${JSON.stringify(move.id)}.`);
      const phase = line(move.phase, 'The phase', LIMITS.phase);
      const { phase: _old, ...rest } = task;
      next.tasks = next.tasks.map((entry) => (entry.id === task.id ? { ...rest, ...(phase && { phase }) } : entry));
      if (phase && !next.phases.includes(phase)) next.phases = [...next.phases, phase];
      said.push(phase ? `moved a task to the phase ${phase}` : 'took a task out of its phase');
    }

    let links: ThoughtLink[] | null = null;
    const others = new Map<string, Thought>();
    const other = (otherId: string) => others.get(otherId) ?? all().find((entry) => entry.id === otherId);
    if (Array.isArray(given.related)) {
      links = [...next.links];
      for (const entry of given.related as { id?: unknown; how?: unknown }[]) {
        const to = need(entry?.id);
        if (to.id === before.id) throw new ThoughtError('An idea cannot be related to itself.');
        const how = line(entry?.how, 'How they are related', LIMITS.how) ?? '';
        const back = other(to.id)!;
        if (back.links.some((link) => link.to === before.id)) {
          /* The link is kept on the other one: say there how they are related. */
          others.set(to.id, { ...back, links: back.links.map((link) => (link.to === before.id ? { ...link, how: how || link.how } : link)) });
        } else if (links.some((link) => link.to === to.id)) {
          links = links.map((link) => (link.to === to.id ? { ...link, how: how || link.how } : link));
        } else {
          if (links.length >= LIMITS.links) throw new ThoughtError(`An idea can be related to ${LIMITS.links} others and this one already is.`);
          links.push({ to: to.id, how });
          said.push(`related it to "${clip(to.title, 60)}"`);
        }
      }
    }
    if (Array.isArray(given.unrelated)) {
      links ??= [...next.links];
      for (const otherId of given.unrelated) {
        const had = links.length;
        links = links.filter((link) => link.to !== otherId);
        const back = typeof otherId === 'string' ? other(otherId) : undefined;
        if (back?.links.some((link) => link.to === before.id)) others.set(back.id, { ...back, links: back.links.filter((link) => link.to !== before.id) });
        else if (links.length === had) continue;
        said.push(`unlinked it from "${clip(back?.title ?? String(otherId), 60)}"`);
      }
    }
    if (links) next.links = links;

    /* The saved topics that belong to it. One that has since been removed is let go of here. */
    if (Array.isArray(given.reading) || Array.isArray(given.not_reading)) {
      const saved = topics.list();
      let reading = (next.reading ?? []).filter((topicId) => saved.some((topic) => topic.id === topicId));
      for (const topicId of Array.isArray(given.reading) ? given.reading : []) {
        const topic = saved.find((entry) => entry.id === topicId);
        if (!topic) throw new ThoughtError(`No saved topic has the id ${JSON.stringify(topicId)}. Nothing was changed. The saved topics: ${saved.map((entry) => `${entry.id} (${clip(entry.title, 40)})`).join(', ') || 'none'}.`);
        if (reading.includes(topic.id)) continue;
        if (reading.length >= LIMITS.reading) throw new ThoughtError(`An idea can have ${LIMITS.reading} saved topics tied to it and this one already has. Nothing was changed.`);
        reading.push(topic.id);
        said.push(`tied the saved topic "${clip(topic.title, 60)}" to it`);
      }
      for (const topicId of Array.isArray(given.not_reading) ? given.not_reading : []) {
        if (!reading.includes(topicId as string)) continue;
        reading = reading.filter((entry) => entry !== topicId);
        said.push(`untied the saved topic "${clip(saved.find((entry) => entry.id === topicId)?.title ?? String(topicId), 60)}" from it`);
      }
      if (reading.length > 0) next.reading = reading;
      else delete next.reading;
    }

    /* The stage last, since what was written above can move a seed on by itself. */
    const dropped = line(given.dropped, 'The reason', LIMITS.line);
    let stage = (THOUGHT_STAGES as readonly unknown[]).includes(given.stage) ? (given.stage as ThoughtStage) : undefined;
    if (given.stage !== undefined && given.stage !== null && !stage) throw new ThoughtError(`stage must be one of: ${THOUGHT_STAGES.join(', ')}.`);
    if (dropped && !stage) stage = 'dropped';
    const wrote = next.what !== before.what || next.why !== before.why || next.questions !== before.questions || next.decisions.length > before.decisions.length;
    if (!stage && before.stage === 'seed' && wrote && (next.what || next.why || next.questions.length || next.decisions.length)) stage = 'exploring';
    if (stage && stage !== before.stage) {
      next.stage = stage;
      said.push(stage === 'dropped' ? `dropped it${dropped ? `: ${clip(dropped, 100)}` : ''}` : `moved it to ${STAGE_NAMES[stage].toLowerCase()}`);
    }
    if (next.stage === 'dropped') {
      if (typeof given.dropped === 'string' && dropped !== (next.dropped ?? '')) {
        if (dropped) next.dropped = dropped;
        else delete next.dropped;
        /* The reason given or changed afterwards, for an idea already dropped. */
        if (before.stage === 'dropped') said.push(dropped ? `wrote why it was dropped: ${clip(dropped, 100)}` : 'took out why it was dropped');
      }
    } else delete next.dropped;

    if (said.length === 0 && others.size === 0 && !decisions && !notes) return before;
    next.touchedAt = new Date().toISOString();
    save(all().map((entry) => (entry.id === next.id ? next : (others.get(entry.id) ?? entry))));
    if (said.length > 0) activity.note({ where: { screen: 'consider', id: before.id }, area: 'thought', text: `${named(before)}: ${said.join('; ')}`.replace(/^t/, 'T'), ...undoOf(before) });
    return next;
  },

  /**
   * Give an idea tasks, which makes it a project. Each becomes a task on the
   * board, and the plan keeps which phase it belongs to.
   */
  plan(id: unknown, given: unknown, origin: Origin): { thought: Thought; added: ThoughtTask[] } {
    const before = need(id);
    if (before.stage === 'dropped') throw new ThoughtError(`${named(before)} was dropped. Move it back to another stage first if it is wanted again.`.replace(/^t/, 'T'));
    if (before.paused) throw new ThoughtError(`${named(before)} is paused, and the open tasks of its plan are off the user's tasks. Nothing was added. Pick it up again first, if the user wants it back, and then add to its plan.`.replace(/^t/, 'T'));
    const wanted = (Array.isArray(given) ? given : [given]) as { text?: unknown; phase?: unknown; date?: unknown }[];
    const fresh = wanted
      .map((entry) => ({ text: line(entry?.text, 'A task', 200), phase: line(entry?.phase, 'The phase', LIMITS.phase), date: isDay(entry?.date) && entry.date !== dayKey() ? entry.date : undefined }))
      .filter((entry): entry is { text: string; phase: string | undefined; date: string | undefined } => Boolean(entry.text));
    if (fresh.length === 0) throw new ThoughtError('Give at least one task, each with its text.');
    if (before.tasks.length + fresh.length > LIMITS.tasks) throw new ThoughtError(`A plan can hold ${LIMITS.tasks} tasks and this one has ${before.tasks.length}. Nothing was added.`);
    const phases = [...before.phases];
    for (const entry of fresh) if (entry.phase && !phases.includes(entry.phase)) phases.push(entry.phase);
    if (phases.length > LIMITS.phases) throw new ThoughtError(`A plan can have ${LIMITS.phases} phases. Nothing was added.`);
    const added: ThoughtTask[] = fresh.map((entry) => {
      const item = store.add({ kind: 'task', text: entry.text, date: entry.date }, origin);
      return { id: item.id, text: item.text, ...(entry.phase && { phase: entry.phase }) };
    });
    /* Read again: adding to the board may have brought the plan in line with it meanwhile. */
    const now = need(id);
    const next: Thought = { ...now, stage: 'project', phases, tasks: [...now.tasks, ...added], touchedAt: new Date().toISOString() };
    replace(next);
    activity.note({ where: { screen: 'consider', id: before.id }, area: 'thought', text: `${before.stage === 'project' ? `Added ${added.length === 1 ? 'a task' : `${added.length} tasks`} to the plan of ${named(before)}` : `Made ${named(before)} a project, with ${added.length === 1 ? 'one task' : `${added.length} tasks`}`}` });
    return { thought: next, added };
  },

  /** Take a task out of a plan, and off the board if it is still there. */
  unplan(id: unknown, taskId: unknown, origin: Origin): Thought {
    const before = need(id);
    const task = before.tasks.find((entry) => entry.id === taskId);
    if (!task) throw new ThoughtError(`No task of this idea's plan has the id ${JSON.stringify(taskId)}.`);
    /* A task kept for a paused idea is not on the board: it is let go of here. */
    const held = before.paused?.held?.filter((item) => item.id !== task.id);
    const { held: _had, ...since } = before.paused ?? { on: '' };
    /* Off the board first, while it is still in the plan: its place there goes to the recycle bin with it. */
    store.remove(task.id, origin);
    const now = need(id);
    return replace({ ...now, tasks: now.tasks.filter((entry) => entry.id !== task.id), ...(before.paused && { paused: { ...since, ...(held?.length && { held }) } }), touchedAt: new Date().toISOString() });
  },

  /**
   * Set an idea aside for now, without dropping it. It keeps its stage, and
   * the open tasks of its plan leave the board and are kept with it. For one
   * already paused, this rewords the reason.
   */
  pause(id: unknown, because: unknown, origin: Origin): Thought {
    const before = need(id);
    if (before.stage === 'dropped') throw new ThoughtError(`${named(before)} was dropped. Move it back to another stage first if it is only to be set aside.`.replace(/^t/, 'T'));
    const why = line(because, 'The reason', LIMITS.line);
    if (before.paused) {
      if (why === undefined || why === (before.paused.why ?? '')) return before;
      const { why: _was, ...rest } = before.paused;
      const next = replace({ ...before, paused: { ...rest, ...(why && { why }) } });
      activity.note({ where: { screen: 'consider', id: before.id }, area: 'thought', text: `${named(before)}: ${why ? `wrote why it is paused: ${clip(why, 100)}` : 'took out why it is paused'}`.replace(/^t/, 'T') });
      return next;
    }
    const on = dayKey();
    /* Marked as paused first, so that the plan is left alone while its tasks leave the board. */
    replace({ ...before, paused: { on, ...(why && { why }) } });
    const held = store.hold(before.tasks.filter((task) => !task.doneOn).map((task) => task.id), origin);
    const next = replace({ ...need(id), paused: { on, ...(why && { why }), ...(held.length > 0 && { held }) }, touchedAt: new Date().toISOString() });
    activity.note({
      where: { screen: 'consider', id: before.id },
      area: 'thought',
      text: `Paused ${named(before)}${why ? `: ${clip(why, 100)}` : ''}${held.length > 0 ? `. ${held.length === 1 ? 'Its open task is' : `Its ${held.length} open tasks are`} off the Tasks card until it is picked up again` : ''}`,
      undo: { how: 'thought-paused', id: before.id },
    });
    return next;
  },

  /** Pick a paused idea up again: it goes back among the others at its stage, and its tasks go back on the board as they were. */
  resume(id: unknown, origin: Origin): Thought {
    const before = need(id);
    if (!before.paused) return before;
    /* Still marked as paused while they go back, for the same reason. */
    const back = store.release(before.paused.held ?? [], origin);
    const { paused: was, ...rest } = need(id);
    const next = replace({ ...rest, touchedAt: new Date().toISOString() });
    activity.note({
      where: { screen: 'consider', id: before.id },
      area: 'thought',
      text: `Picked ${named(before)} up again${back.length > 0 ? `. ${back.length === 1 ? 'Its task is' : `Its ${back.length} tasks are`} back on the Tasks card` : ''}`,
      undo: { how: 'thought-resumed', id: before.id, why: was?.why ?? '' },
    });
    return next;
  },

  remove(id: unknown): Thought | null {
    const current = all().find((entry) => entry.id === id);
    if (!current) return null;
    save(all().filter((entry) => entry.id !== current.id).map((entry) => (entry.links.some((link) => link.to === current.id) ? { ...entry, links: entry.links.filter((link) => link.to !== current.id) } : entry)));
    activity.note({ where: { screen: 'consider' }, area: 'thought', text: `Removed ${named(current)} from the To consider board`, undo: { how: 'thought-removed', thought: current } });
    return current;
  },

  /** It was talked about or looked into today, which counts as not being left alone. */
  touch(id: unknown) {
    const current = all().find((entry) => entry.id === id);
    if (!current || current.touchedAt.slice(0, 10) === new Date().toISOString().slice(0, 10)) return;
    replace({ ...current, touchedAt: new Date().toISOString() });
  },

  /** The idea to bring up today for having been left alone, if any. */
  due: () => dueToRaise(all(), dayKey()),

  /** The assistant has been told to bring this one up, so no other is for a while. */
  raised(id: string) {
    const current = all().find((entry) => entry.id === id);
    if (!current || current.raisedOn === dayKey()) return;
    replace({ ...current, raisedOn: dayKey() });
  },

  /** The board in a few lines, for the state the model is shown. */
  describe: (raise: Thought | null = null) => describeThoughts(all(), raise, dayKey()),

  /** One idea's whole page as text. */
  page: (id: unknown) => describeThought(need(id), all(), topics.list()),

  /** Every idea in a line each, the dropped ones included. */
  detail(): string {
    if (all().length === 0) return 'The To consider board is empty.';
    return inOrder()
      .map((thought) => {
        const phase = currentPhase(thought);
        const plan = thought.tasks.length ? `, ${tasksDone(thought)} of ${thought.tasks.length} tasks done${phase ? `, in the phase ${phase}` : ''}` : '';
        const related = relatedTo(thought, all());
        return `[${thought.id}] ${thought.title}: ${thought.stage}${thought.stage === 'dropped' && thought.dropped ? ` (${thought.dropped})` : ''}${pausedNote(thought)}${plan}; noted ${thought.savedAt.slice(0, 10)}, last touched ${thought.touchedAt.slice(0, 10)}${related.length ? `; related to ${related.map((entry) => entry.thought.title).join(', ')}` : ''}${thought.what ? `. ${clip(thought.what, 160)}` : thought.notes[0] ? `. ${clip(thought.notes[0].text, 160)}` : ''}`;
      })
      .join('\n');
  },

  /** What can be pointed at or toured on the board, in the order it lists them. */
  rows(): { id: string; name: string; about: string; aside?: true }[] {
    return inOrder().map((thought) => {
      const phase = currentPhase(thought);
      const plan = thought.tasks.length ? ` ${tasksDone(thought)} of ${thought.tasks.length} tasks done${phase ? `, now in the phase ${phase}` : ''}.` : '';
      const body = thought.what || thought.notes.map((note) => note.text).join(' ') || 'Nothing written about it yet.';
      return {
        id: thought.id,
        name: named(thought),
        about: `${thought.title}, ${thought.stage === 'project' ? 'a project' : thought.stage === 'seed' ? 'a seed' : thought.stage}${thought.stage === 'dropped' && thought.dropped ? ` because ${thought.dropped}` : ''}${pausedNote(thought)}, last touched ${thought.touchedAt.slice(0, 10)}.${plan} ${clip(body, 220)}${thought.questions.length ? ` Open: ${clip(thought.questions[0], 120)}` : ''}`,
        ...((thought.stage === 'dropped' || isPaused(thought)) && { aside: true as const }),
      };
    });
  },

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
