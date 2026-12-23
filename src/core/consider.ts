/**
 * The user's own ideas, kept on the To consider board: what one is made of,
 * and how it is put into words. Shared by the page and the server, so it
 * must stay free of anything specific to either.
 *
 * An idea starts as a seed, a title and perhaps a line said in passing.
 * Talking it through builds up its page: what it is, why it matters, what
 * is still open, what has been decided. When it is ready it is given tasks,
 * grouped into the phases of its plan, and those are ordinary tasks on the
 * board. Or it is dropped on purpose, and the reason is kept.
 *
 * At any stage it can be paused: set aside for now without being dropped.
 * It keeps its stage, is listed apart, and the open tasks of its plan leave
 * the board until it is picked up again.
 *
 * These are not the abilities the assistant would like built for it, which
 * are memories of kind `feature` with a screen of their own.
 */

import { dayKey, type Item } from './items.ts';

export const THOUGHT_STAGES = ['seed', 'exploring', 'shaped', 'project', 'dropped'] as const;
export type ThoughtStage = (typeof THOUGHT_STAGES)[number];

export const STAGE_NAMES: Record<ThoughtStage, string> = {
  seed: 'Seed',
  exploring: 'Exploring',
  shaped: 'Shaped',
  project: 'Project',
  dropped: 'Dropped',
};

/** What each stage means, for the board's headings. */
export const STAGE_HINTS: Record<ThoughtStage, string> = {
  seed: 'Noted, not looked into yet',
  exploring: 'Being thought through',
  shaped: 'Clear enough to act on',
  project: 'Under way, with tasks',
  dropped: 'Let go on purpose',
};

/** A line added to an idea on a day: a decision, or a loose thought. */
export interface Dated {
  /** YYYY-MM-DD. */
  on: string;
  text: string;
}

/** One task of an idea's plan. The task itself is an item on the board; this is what the idea keeps of it. */
export interface ThoughtTask {
  /** The id of the item on the board. */
  id: string;
  text: string;
  /** The phase of the plan it belongs to, when the plan has phases. */
  phase?: string;
  /** The day it was ticked off. Kept here because the board lets go of a finished task the next day. */
  doneOn?: string;
}

/** Another idea this one bears on. Kept on one of the two, and read from both. */
export interface ThoughtLink {
  to: string;
  /** How they are related, in a few words. */
  how: string;
}

/** An idea set aside for now. */
export interface Paused {
  /** The day it was set aside, YYYY-MM-DD. */
  on: string;
  /** Why, or what it is waiting for. */
  why?: string;
  /** The open tasks of its plan, as they were on the board, kept here until it is picked up again. */
  held?: Item[];
}

/** The heading the paused ideas are listed under, and what it means. */
export const PAUSED_NAME = 'Paused';
export const PAUSED_HINT = 'Set aside for now, to pick up later';

export interface Thought {
  id: string;
  title: string;
  stage: ThoughtStage;
  /** What it is. */
  what: string;
  /** Why it matters. */
  why: string;
  /** What is still open. */
  questions: string[];
  decisions: Dated[];
  /** Thoughts added in passing, not yet worked into the page. */
  notes: Dated[];
  /** The phases of its plan, in order. */
  phases: string[];
  tasks: ThoughtTask[];
  links: ThoughtLink[];
  /** The saved topics that belong to it, by their ids: what was looked up for it on the web and kept to dig into. */
  reading?: string[];
  /** Why it was dropped. */
  dropped?: string;
  /** Set when it has been set aside for now. A dropped idea is listed as dropped whether or not it was paused first. */
  paused?: Paused;
  /** ISO timestamps: when it was noted, and when it was last added to, changed or talked about. */
  savedAt: string;
  touchedAt: string;
  /** The day the assistant last brought it up for having been left alone. */
  raisedOn?: string;
}

/** The most of each thing an idea, and the board, can hold. */
export const LIMITS = {
  thoughts: 200,
  title: 120,
  text: 1500,
  line: 400,
  questions: 12,
  decisions: 40,
  notes: 40,
  phases: 8,
  phase: 40,
  tasks: 40,
  links: 12,
  how: 120,
  reading: 12,
} as const;

/** Left alone this long, an idea is worth bringing up. */
export const STALE_DAYS = 21;
/** At most one idea is brought up in this many days. */
export const RAISE_EVERY_DAYS = 7;

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to.slice(0, 10)}T12:00`) - Date.parse(`${from.slice(0, 10)}T12:00`)) / DAY_MS);

/** How many whole days since an idea was last touched or brought up. */
export const daysQuiet = (thought: Thought, today: string) => daysBetween(thought.raisedOn && thought.raisedOn > thought.touchedAt.slice(0, 10) ? thought.raisedOn : thought.touchedAt, today);

/** Set aside for now, and not dropped. */
export const isPaused = (thought: Thought) => Boolean(thought.paused) && thought.stage !== 'dropped';

export const tasksDone = (thought: Thought) => thought.tasks.filter((task) => task.doneOn).length;

/** A project whose every task is done. */
export const isFinished = (thought: Thought) => thought.stage === 'project' && thought.tasks.length > 0 && tasksDone(thought) === thought.tasks.length;

export interface Phase {
  /** Empty for the tasks that belong to no phase. */
  name: string;
  tasks: ThoughtTask[];
  done: number;
}

/** An idea's tasks by phase, in the order of its plan; tasks outside any phase come last. */
export function phasesOf(thought: Thought): Phase[] {
  const names = [...thought.phases];
  for (const task of thought.tasks) if (task.phase && !names.includes(task.phase)) names.push(task.phase);
  const phases = names.map((name) => ({ name, tasks: thought.tasks.filter((task) => task.phase === name) }));
  const loose = thought.tasks.filter((task) => !task.phase);
  return [...phases, ...(loose.length > 0 ? [{ name: '', tasks: loose }] : [])].map((phase) => ({ ...phase, done: phase.tasks.filter((task) => task.doneOn).length }));
}

/** The phase the work is in: the first with something still to do. Null when there are no phases, or nothing is left. */
export function currentPhase(thought: Thought): string | null {
  return phasesOf(thought).find((phase) => phase.name && phase.done < phase.tasks.length)?.name ?? null;
}

export interface Related {
  thought: Thought;
  how: string;
}

/** The ideas one is linked with, whichever of the two holds the link. */
export function relatedTo(thought: Thought, all: Thought[]): Related[] {
  const found: Related[] = [];
  for (const link of thought.links) {
    const other = all.find((entry) => entry.id === link.to);
    if (other) found.push({ thought: other, how: link.how });
  }
  for (const other of all) {
    if (other.id === thought.id || found.some((entry) => entry.thought.id === other.id)) continue;
    const back = other.links.find((link) => link.to === thought.id);
    if (back) found.push({ thought: other, how: back.how });
  }
  return found;
}

/** Every pair of linked ideas once, for drawing the lines between them. */
export function pairs(all: Thought[]): { from: string; to: string; how: string }[] {
  const seen = new Set<string>();
  const found: { from: string; to: string; how: string }[] = [];
  for (const thought of all) {
    for (const link of thought.links) {
      const key = [thought.id, link.to].sort().join(' ');
      if (seen.has(key) || !all.some((entry) => entry.id === link.to)) continue;
      seen.add(key);
      found.push({ from: thought.id, to: link.to, how: link.how });
    }
  }
  return found;
}

/**
 * The idea to bring up today for having been left alone, if any: the one
 * already brought up today, so that the answer stays the same all day, or
 * else the one left longest, unless another was brought up this week.
 */
export function dueToRaise(all: Thought[], today: string): Thought | null {
  const open = all.filter((thought) => thought.stage !== 'dropped' && !isPaused(thought) && !isFinished(thought));
  /* Still named for the rest of the day, unless it has been touched since. */
  const already = open.find((thought) => thought.raisedOn === today && daysQuiet({ ...thought, raisedOn: undefined }, today) >= STALE_DAYS);
  if (already) return already;
  if (all.some((thought) => thought.raisedOn && daysBetween(thought.raisedOn, today) < RAISE_EVERY_DAYS)) return null;
  const stale = open.filter((thought) => daysQuiet(thought, today) >= STALE_DAYS);
  return stale.sort((a, b) => daysQuiet(b, today) - daysQuiet(a, today))[0] ?? null;
}

const progress = (thought: Thought) => {
  if (thought.tasks.length === 0) return '';
  const phase = currentPhase(thought);
  return `, ${tasksDone(thought)} of ${thought.tasks.length} tasks done${phase ? `, now in the phase ${JSON.stringify(phase)}` : ''}`;
};

/** The board as a few lines, with ids, for the language model. `raise` is the idea to bring up for having been left alone. */
export function describeThoughts(all: Thought[], raise: Thought | null, today: string) {
  const open = all.filter((thought) => thought.stage !== 'dropped' && !isPaused(thought));
  const paused = all.filter(isPaused);
  const dropped = all.length - open.length - paused.length;
  if (all.length === 0) return 'To consider, the ideas of their own that the user keeps: none yet.';
  const lines = [...open]
    .sort((a, b) => b.touchedAt.localeCompare(a.touchedAt))
    .slice(0, 40)
    .map((thought) => `- [${thought.id}] ${thought.title} (${thought.stage}${progress(thought)}; last touched ${thought.touchedAt.slice(0, 10)})`);
  return (
    `To consider, the ideas of their own that the user keeps, most lately touched first:\n${lines.join('\n') || '(none open)'}` +
    (open.length > 40 ? `\n(and ${open.length - 40} more; get_idea lists them all)` : '') +
    (paused.length > 0
      ? `\nPaused, set aside by the user for now and not dropped. Do not bring these up or suggest work on them; the user says when one is picked up again:\n${paused
          .map((thought) => `- [${thought.id}] ${thought.title} (${thought.stage}${progress(thought)}; paused since ${thought.paused!.on}${thought.paused!.why ? `: ${thought.paused!.why}` : ''})`)
          .join('\n')}`
      : '') +
    (dropped > 0 ? `\n${dropped} more ${dropped === 1 ? 'was' : 'were'} dropped on purpose; get_idea lists them.` : '') +
    (raise ? `\nLeft untouched for ${daysQuiet({ ...raise, raisedOn: undefined }, today)} days: [${raise.id}] ${raise.title}. Bring it up once, when there is a natural moment: ask whether to grow it or let it go.` : '')
  );
}

/** The saved topics tied to an idea that are still there, in the order they were tied. */
export function readingOf<Saved extends { id: string }>(thought: Thought, saved: Saved[]): Saved[] {
  return (thought.reading ?? []).map((id) => saved.find((topic) => topic.id === id)).filter((topic): topic is Saved => Boolean(topic));
}

/** One idea's whole page as text, for the language model. `saved` is every topic kept to dig into, so that the ones tied to it can be named. */
export function describeThought(thought: Thought, all: Thought[], saved: { id: string; title: string; doneOn?: string; results: unknown[] }[] = []) {
  const reading = readingOf(thought, saved);
  const dated = (entries: Dated[]) => entries.map((entry) => `- ${entry.on}: ${entry.text}`).join('\n');
  const related = relatedTo(thought, all);
  const plan = phasesOf(thought)
    .map((phase) => `${phase.name ? `${phase.name} (${phase.done} of ${phase.tasks.length} done)` : 'Outside any phase'}:\n${phase.tasks.map((task) => `- [${task.id}] ${task.text}${task.doneOn ? ` (done ${task.doneOn})` : ''}`).join('\n')}`)
    .join('\n');
  return [
    `[${thought.id}] ${thought.title}`,
    `Stage: ${thought.stage}${thought.stage === 'dropped' && thought.dropped ? `, because: ${thought.dropped}` : ''}. Noted ${thought.savedAt.slice(0, 10)}, last touched ${thought.touchedAt.slice(0, 10)}.`,
    ...(isPaused(thought)
      ? [
          `Paused since ${thought.paused!.on}${thought.paused!.why ? `: ${thought.paused!.why}` : ''}. The user has set it aside for now` +
            `${thought.paused!.held?.length ? `, and the ${thought.paused!.held.length === 1 ? 'open task of its plan is' : `${thought.paused!.held.length} open tasks of its plan are`} off their tasks until it is picked up again` : ''}.`,
        ]
      : []),
    `What it is: ${thought.what || '(not written yet)'}`,
    `Why it matters: ${thought.why || '(not written yet)'}`,
    `Open questions:${thought.questions.length ? `\n${thought.questions.map((question, index) => `${index + 1}. ${question}`).join('\n')}` : ' none noted.'}`,
    `Decisions:${thought.decisions.length ? `\n${dated(thought.decisions)}` : ' none yet.'}`,
    ...(thought.notes.length ? [`Thoughts added in passing, not yet worked into the page:\n${dated(thought.notes)}`] : []),
    ...(thought.tasks.length ? [`Plan, ${tasksDone(thought)} of ${thought.tasks.length} tasks done:\n${plan}`] : thought.phases.length ? [`Phases of the plan, no tasks yet: ${thought.phases.join(', ')}.`] : []),
    ...(related.length ? [`Related ideas:\n${related.map((entry) => `- [${entry.thought.id}] ${entry.thought.title}${entry.how ? `: ${entry.how}` : ''}`).join('\n')}`] : []),
    ...(reading.length ? [`Reading tied to it, saved topics the user can open from its page and in the Discuss view:\n${reading.map((topic) => `- [${topic.id}] ${topic.title} (${topic.results.length} pages, ${topic.doneOn ? 'read' : 'not read yet'})`).join('\n')}`] : []),
  ].join('\n');
}

export interface Spot {
  x: number;
  y: number;
}

/** How far apart two linked ideas sit when there is room to spare, and the least any two may be, so that their names can be read. */
const MAP_REACH = 190;
export const MAP_GAP = 104;
/** The room an idea is allowed on the map, for working out how tall it must be. */
export const MAP_ROOM = 21_000;

/**
 * Where each idea sits on the map. Ideas push one another apart and linked
 * ones pull together, so that related ideas end up side by side and the rest
 * spread over the space there is. The same ideas and links always give the
 * same map: nothing here is left to chance.
 */
export function mapLayout(ids: string[], links: { from: string; to: string }[], width: number, height: number, margin = 60): Record<string, Spot> {
  const order = [...ids].sort();
  const count = order.length;
  if (count === 0) return {};
  const centre = { x: width / 2, y: height / 2 };
  if (count === 1) return { [order[0]]: centre };
  const spots = order.map((_, index) => {
    /* Begun on a spiral, evenly, so that the pushing and pulling has somewhere fair to start. */
    const turn = index * 2.399963;
    const reach = Math.sqrt((index + 0.5) / count);
    return { x: centre.x + Math.cos(turn) * reach * (width / 2 - margin), y: centre.y + Math.sin(turn) * reach * (height / 2 - margin) };
  });
  const at = new Map(order.map((id, index) => [id, index]));
  const ties = links.map((link) => [at.get(link.from), at.get(link.to)]).filter((pair): pair is [number, number] => pair[0] !== undefined && pair[1] !== undefined && pair[0] !== pair[1]);
  /* The distance two ideas would keep with the space shared out evenly. */
  const ideal = Math.min(MAP_REACH, Math.sqrt(((width - 2 * margin) * (height - 2 * margin)) / count));
  const ROUNDS = 260;
  for (let round = 0; round < ROUNDS; round++) {
    const heat = (ideal / 3) * (1 - round / ROUNDS);
    const move = spots.map(() => ({ x: 0, y: 0 }));
    for (let a = 0; a < count; a++) {
      for (let b = a + 1; b < count; b++) {
        const dx = spots[a].x - spots[b].x || 0.01 * (a - b);
        const dy = spots[a].y - spots[b].y || 0.01;
        const far = Math.max(1, Math.hypot(dx, dy));
        /* Ideas well apart leave one another alone, or the unrelated ones would all end up against the walls. */
        if (far > ideal * 1.35) continue;
        const push = (ideal * ideal) / far / far;
        move[a].x += dx * push;
        move[a].y += dy * push;
        move[b].x -= dx * push;
        move[b].y -= dy * push;
      }
    }
    for (const [a, b] of ties) {
      const dx = spots[a].x - spots[b].x;
      const dy = spots[a].y - spots[b].y;
      const pull = Math.hypot(dx, dy) / ideal;
      move[a].x -= dx * pull;
      move[a].y -= dy * pull;
      move[b].x += dx * pull;
      move[b].y += dy * pull;
    }
    spots.forEach((spot, index) => {
      /* A light pull to the middle keeps ideas with no links from drifting to the edges. */
      const dx = move[index].x + (centre.x - spot.x) * 0.12;
      const dy = move[index].y + (centre.y - spot.y) * 0.12;
      const far = Math.max(0.01, Math.hypot(dx, dy));
      const step = Math.min(far, heat);
      spot.x = Math.min(width - margin, Math.max(margin, spot.x + (dx / far) * step));
      spot.y = Math.min(height - margin, Math.max(margin, spot.y + (dy / far) * step));
    });
  }
  /* Whatever still sits on top of something else is moved off it. */
  const gap = Math.min(MAP_GAP, ideal);
  for (let round = 0; round < 120; round++) {
    let moved = false;
    for (let a = 0; a < count; a++) {
      for (let b = a + 1; b < count; b++) {
        const dx = spots[a].x - spots[b].x || 0.5;
        const dy = spots[a].y - spots[b].y || 0.5 * (a % 2 ? 1 : -1);
        const far = Math.hypot(dx, dy);
        if (far >= gap) continue;
        moved = true;
        const shift = (gap - far) / 2 / far;
        spots[a].x += dx * shift;
        spots[a].y += dy * shift;
        spots[b].x -= dx * shift;
        spots[b].y -= dy * shift;
      }
    }
    for (const spot of spots) {
      spot.x = Math.min(width - margin, Math.max(margin, spot.x));
      spot.y = Math.min(height - margin, Math.max(margin, spot.y));
    }
    if (!moved) break;
  }
  return Object.fromEntries(order.map((id, index) => [id, { x: Math.round(spots[index].x), y: Math.round(spots[index].y) }]));
}

/** A title broken into at most two short lines, for under a dot on the map. */
export function titleLines(title: string, most = 20): string[] {
  const words = title.split(/\s+/);
  const lines: string[] = [''];
  for (const word of words) {
    const line = lines.at(-1)!;
    if (!line) lines[lines.length - 1] = word;
    else if (`${line} ${word}`.length <= most) lines[lines.length - 1] = `${line} ${word}`;
    else if (lines.length < 2) lines.push(word);
    else {
      lines[1] = `${lines[1].slice(0, most - 1).trimEnd()}…`;
      break;
    }
  }
  return lines.map((line) => (line.length > most + 2 ? `${line.slice(0, most + 1)}…` : line));
}

const shortDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** How long ago something was, the way a person would say it. */
export function ago(iso: string) {
  const days = Math.round((Date.parse(`${dayKey()}T12:00`) - Date.parse(`${dayKey(new Date(iso))}T12:00`)) / DAY_MS);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 70) return `${Math.round(days / 7)} weeks ago`;
  return shortDate(iso);
}

/** An idea in a line: how far its plan is, and when it was last touched. */
export function standing(thought: Thought) {
  const phase = currentPhase(thought);
  const plan = thought.tasks.length ? `${tasksDone(thought)} of ${thought.tasks.length} tasks done${isFinished(thought) ? '' : phase ? ` · ${phase}` : ''}` : '';
  return [plan, isPaused(thought) ? `paused since ${shortDate(thought.paused!.on)}` : `touched ${ago(thought.touchedAt)}`].filter(Boolean).join(' · ');
}
