import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent, type SyntheticEvent } from 'react';
import { ASSISTANT_NAME } from '../config';
import { board } from '../core/board';
import { LIMITS, PAUSED_HINT, PAUSED_NAME, STAGE_HINTS, THOUGHT_STAGES, STAGE_NAMES, isPaused, phasesOf, readingOf, relatedTo, standing, tasksDone, type Dated, type Thought, type ThoughtStage } from '../core/consider';
import { dayKey } from '../core/items';
import { knowledge } from '../core/knowledge';
import { session } from '../core/session';
import { discussIdea, thoughts } from '../core/thoughts';
import { topics } from '../core/topics';
import { IdeaMap } from './IdeaMap';
import { spotlight } from '../modules/control';
import { Fold, useLingering, usePresence } from './motion';

/** The board lists what is furthest along first. */
const GROUPS: { stage: ThoughtStage; title: string }[] = [
  { stage: 'project', title: 'Projects' },
  { stage: 'shaped', title: 'Shaped' },
  { stage: 'exploring', title: 'Exploring' },
  { stage: 'seed', title: 'Seeds' },
  { stage: 'dropped', title: 'Dropped' },
];

const shortDay = (day: string) => new Date(`${day.slice(0, 10)}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** A paragraph of the page, saved when it is left. */
function Passage({ label, value, hint, onSave }: { label: string; value: string; hint: string; onSave: (text: string) => void }) {
  return (
    <label className="passage">
      <span>{label}</span>
      <textarea key={value} defaultValue={value} placeholder={hint} maxLength={LIMITS.text} rows={2} onBlur={(event) => event.target.value.trim() !== value && onSave(event.target.value)} />
    </label>
  );
}

/** A list on the page that can be added to and taken from: the open questions, the decisions, the loose thoughts. */
function Lines<T extends string | Dated>({ title, entries, make, add, empty, onChange }: { title: string; entries: T[]; make: (text: string) => T; add: string; empty: string; onChange: (next: T[]) => void }) {
  const [text, setText] = useState('');
  const words = (entry: T) => (typeof entry === 'string' ? entry : entry.text);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    onChange([...entries, make(text.trim())]);
    setText('');
  };
  return (
    <section className="lines" aria-label={title}>
      <h4>{title}</h4>
      {entries.length === 0 && <p className="none">{empty}</p>}
      <ul>
        {entries.map((entry, index) => (
          <li key={`${index} ${words(entry)}`}>
            {typeof entry !== 'string' && <small>{shortDay(entry.on)}</small>}
            <span>{words(entry)}</span>
            <button type="button" aria-label={`Remove: ${words(entry)}`} title="Take this off" onClick={() => onChange(entries.filter((_, at) => at !== index))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={submit}>
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder={add} aria-label={add} maxLength={LIMITS.line} />
        <button type="submit" disabled={!text.trim()}>
          Add
        </button>
      </form>
    </section>
  );
}

/** The plan: the idea's tasks by phase, each ticked off here or among the tasks on the board. */
function Plan({ thought, report }: { thought: Thought; report: (problem: string | null) => void }) {
  const items = useSyncExternalStore(knowledge.subscribe, knowledge.getItems);
  const [text, setText] = useState('');
  const [phase, setPhase] = useState('');
  const phases = phasesOf(thought);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    const words = text.trim();
    setText('');
    report(await thoughts.addTask(thought.id, words, phase.trim() || undefined));
  };
  return (
    <section className="plan" aria-label="Plan">
      <h4>
        Plan
        {thought.tasks.length > 0 && (
          <small>
            {tasksDone(thought)} of {thought.tasks.length} done
          </small>
        )}
      </h4>
      {thought.tasks.length === 0 && <p className="none">No tasks yet. Add the first step and this becomes a project; its tasks appear among your tasks.</p>}
      {phases.map((part) => (
        <div className="phase" key={part.name || ' '} data-done={part.tasks.length > 0 && part.done === part.tasks.length}>
          {(part.name || phases.length > 1) && (
            <h5>
              {part.name || 'No phase'}
              <small>{part.tasks.length === 0 ? 'nothing yet' : `${part.done} of ${part.tasks.length}`}</small>
            </h5>
          )}
          {part.tasks.length > 0 && (
            <span className="meter" aria-hidden="true">
              <i style={{ width: `${Math.round((part.done / part.tasks.length) * 100)}%` }} />
            </span>
          )}
          <ul>
            {part.tasks.map((task) => (
              <li key={task.id} data-done={Boolean(task.doneOn)}>
                <label>
                  {/* One finished on an earlier day has left the board, and stays ticked. */}
                  <input type="checkbox" checked={Boolean(task.doneOn)} disabled={!items.some((item) => item.id === task.id)} onChange={() => knowledge.toggleDone(task.id)} />
                  <span>{task.text}</span>
                </label>
                <button type="button" aria-label={`Remove the task: ${task.text}`} title="Take this task out of the plan, and off your tasks" onClick={async () => report(await thoughts.removeTask(thought.id, task.id))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {thought.paused ? (
        <p className="none">Paused: its open tasks are off your Tasks card, and come back when you pick it up again.</p>
      ) : (
        <form onSubmit={submit}>
          <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Add a step" aria-label="A step to add to the plan" maxLength={200} />
          <input className="phase-name" value={phase} onChange={(event) => setPhase(event.target.value)} placeholder="Phase" aria-label="The phase the step belongs to" list={`phases-${thought.id}`} maxLength={LIMITS.phase} />
          <datalist id={`phases-${thought.id}`}>
            {phases.filter((part) => part.name).map((part) => (
              <option key={part.name} value={part.name} />
            ))}
          </datalist>
          <button type="submit" disabled={!text.trim()}>
            Add
          </button>
        </form>
      )}
    </section>
  );
}

/** The ideas this one bears on, and a way to tie it to another. */
/** The saved topics that belong to an idea: what was looked up for it on the web and kept to dig into. */
function Reading({ thought, save }: { thought: Thought; save: (patch: Record<string, unknown>) => void }) {
  const saved = useSyncExternalStore(topics.subscribe, topics.getAll);
  const reading = readingOf(thought, saved);
  if (reading.length === 0) return null;
  /* The panels themselves are in the Discuss view, beside the character. */
  const open = (id: string) => {
    session.closeScreens();
    board.close();
    session.setMode('discuss');
    void spotlight(id);
  };
  return (
    <section className="related reading" aria-label="Reading">
      <h4>Reading</h4>
      <ul>
        {reading.map((topic) => (
          <li key={topic.id}>
            <button type="button" className="chip" title="Open it in the Discuss view" onClick={() => open(topic.id)}>
              {topic.title}
            </button>
            <span>
              {topic.results.length} pages · {topic.doneOn ? 'read' : 'not read yet'}
            </span>
            <button type="button" aria-label={`Untie ${topic.title} from this idea`} title="Untie it from this idea; the topic itself stays saved" onClick={() => save({ not_reading: [topic.id] })}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Related({ thought, all, save }: { thought: Thought; all: Thought[]; save: (patch: Record<string, unknown>) => void }) {
  const related = relatedTo(thought, all);
  const [to, setTo] = useState('');
  const [how, setHow] = useState('');
  const others = all.filter((other) => other.id !== thought.id && !related.some((entry) => entry.thought.id === other.id));
  if (related.length === 0 && others.length === 0) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!to) return;
    save({ related: [{ id: to, how: how.trim() }] });
    setTo('');
    setHow('');
  };
  return (
    <section className="related" aria-label="Related ideas">
      <h4>Related ideas</h4>
      {related.length > 0 && (
        <ul>
          {related.map((entry) => (
            <li key={entry.thought.id}>
              <button type="button" className="chip" title="Go to this idea" onClick={() => void spotlight(entry.thought.id)}>
                {entry.thought.title}
              </button>
              {entry.how && <span>{entry.how}</span>}
              <button type="button" aria-label={`Remove the link to ${entry.thought.title}`} title="Untie these two" onClick={() => save({ unrelated: [entry.thought.id] })}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <form onSubmit={submit}>
          <select value={to} onChange={(event) => setTo(event.target.value)} aria-label="An idea to relate this one to">
            <option value="">Relate to…</option>
            {others.map((other) => (
              <option key={other.id} value={other.id}>
                {other.title}
              </option>
            ))}
          </select>
          <input value={how} onChange={(event) => setHow(event.target.value)} placeholder="How they are related" aria-label="How they are related" maxLength={LIMITS.how} />
          <button type="submit" disabled={!to}>
            Link
          </button>
        </form>
      )}
    </section>
  );
}

/** One idea: a line that opens to its page. */
function Idea({ thought, all, loaded, open, onToggle, entering, leaving }: { thought: Thought; all: Thought[]; loaded: boolean; open: boolean; onToggle: (id: string, open: boolean) => void; entering: boolean; leaving: boolean }) {
  const [problem, setProblem] = useState<string | null>(null);
  const save = async (patch: Record<string, unknown>) => setProblem(await thoughts.change(thought.id, patch));
  const today = dayKey();
  return (
    <Fold as="details" entering={entering} leaving={leaving} data-id={thought.id} data-stage={thought.stage} data-paused={isPaused(thought) || undefined} data-loaded={loaded || undefined} open={open} onToggle={(event: SyntheticEvent<HTMLElement>) => onToggle(thought.id, (event.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <strong>{thought.title}</strong>
        <span>
          {loaded ? 'In discussion · ' : ''}
          {standing(thought)}
        </span>
      </summary>
      <div className="page">
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <div className="bar">
          <label>
            <span>Title</span>
            <input key={thought.title} defaultValue={thought.title} maxLength={LIMITS.title} onBlur={(event) => event.target.value.trim() && event.target.value.trim() !== thought.title && void save({ title: event.target.value })} />
          </label>
          <label>
            <span>Stage</span>
            <select value={thought.stage} onChange={(event) => void save({ stage: event.target.value })}>
              {THOUGHT_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {STAGE_NAMES[stage]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {thought.stage === 'dropped' && (
          <label className="passage">
            <span>Why it was dropped</span>
            <input key={thought.dropped ?? ''} defaultValue={thought.dropped ?? ''} placeholder="The reason, so it is not wondered about later" maxLength={LIMITS.line} onBlur={(event) => event.target.value.trim() !== (thought.dropped ?? '') && void save({ stage: 'dropped', dropped: event.target.value })} />
          </label>
        )}
        {isPaused(thought) && (
          <div className="paused">
            <label className="passage">
              <span>Paused since {shortDay(thought.paused!.on)}</span>
              <input key={thought.paused!.why ?? ''} defaultValue={thought.paused!.why ?? ''} placeholder="Why, or what it is waiting for" maxLength={LIMITS.line} onBlur={(event) => event.target.value.trim() !== (thought.paused!.why ?? '') && void save({ paused_because: event.target.value })} />
            </label>
            <button type="button" title="Put it back among the others at its stage, and its tasks back on your Tasks card" onClick={() => void save({ paused: false })}>
              Pick up again
            </button>
          </div>
        )}
        <Passage label="What it is" value={thought.what} hint={`Not written yet. Say it in a sentence or two, or discuss it with ${ASSISTANT_NAME} and he writes it.`} onSave={(text) => void save({ what: text })} />
        <Passage label="Why it matters" value={thought.why} hint="Not written yet." onSave={(text) => void save({ why: text })} />
        <Lines title="Open questions" entries={thought.questions} make={(text) => text} add="Add a question" empty="None noted." onChange={(questions) => void save({ questions })} />
        <Lines title="Decisions" entries={thought.decisions} make={(text) => ({ on: today, text })} add="Record a decision" empty="None yet." onChange={(decisions) => void save({ decisions })} />
        <Lines title="Loose thoughts" entries={thought.notes} make={(text) => ({ on: today, text })} add="Add a thought" empty="Nothing waiting to be worked in." onChange={(notes) => void save({ notes })} />
        <Plan thought={thought} report={setProblem} />
        <Related thought={thought} all={all} save={(patch) => void save(patch)} />
        <Reading thought={thought} save={(patch) => void save(patch)} />
        <div className="ends">
          <small>Noted {shortDay(thought.savedAt)}</small>
          <span className="spacer" />
          {thought.stage !== 'dropped' && !thought.paused && (
            <button type="button" className="quiet" title="Set it aside for now without dropping it. It keeps its stage, and its open tasks leave your Tasks card until you pick it up again." onClick={() => void save({ paused: true })}>
              Pause
            </button>
          )}
          <button type="button" className="quiet" title="Take it off the board for good. To let it go but keep why, set its stage to Dropped instead." onClick={() => void thoughts.remove(thought.id)}>
            Remove
          </button>
          <button type="button" className="go" title={`Think it through with ${ASSISTANT_NAME}, who keeps this page as you talk`} onClick={() => discussIdea(thought)}>
            {loaded ? 'Carry on discussing' : 'Discuss'}
          </button>
        </div>
      </div>
    </Fold>
  );
}

/** The ideas at one stage. The heading goes with the last of them. */
function Stage({ title, hint, stage, list, all, about, opened, onToggle }: { title: string; hint: string; stage: ThoughtStage | 'paused'; list: Thought[]; all: Thought[]; about: string | null; opened: Set<string>; onToggle: (id: string, open: boolean) => void }) {
  const rows = useLingering(list, (thought) => thought.id);
  if (rows.length === 0) return null;
  return (
    <section data-stage={stage}>
      <h3>
        {title}
        <small>{hint}</small>
      </h3>
      {rows.map(({ item, entering, leaving }) => (
        <Idea key={item.id} thought={item} all={all} loaded={about === item.id} open={opened.has(item.id)} onToggle={onToggle} entering={entering} leaving={leaving} />
      ))}
    </section>
  );
}

/** The To consider board: the user's own ideas, from a line said in passing to a project with a plan. */
export function Consider() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().consider);
  const about = useSyncExternalStore(session.subscribe, () => session.getState().about);
  const view = useSyncExternalStore(session.subscribe, () => session.getState().considerView);
  const { shown, leaving } = usePresence(open);
  const all = useSyncExternalStore(thoughts.subscribe, thoughts.getAll);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  /* Which pages are open is kept here, so that an idea stays open when a change of stage moves it to another group. */
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const onToggle = useCallback((id: string, isOpen: boolean) => {
    setOpened((before) => {
      if (before.has(id) === isOpen) return before;
      const next = new Set(before);
      if (isOpen) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showConsider(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    const words = text.trim();
    setText('');
    const refused = await thoughts.add(words);
    /* The server names the idea by its id, which means nothing on the screen. */
    setProblem(refused && /already on the board/.test(refused) ? 'That idea is already on the board. Open it to add to it.' : refused);
  };
  const live = all.filter((thought) => thought.stage !== 'dropped' && !thought.paused).length;
  /* The paused ones are listed apart, whatever their stage, above the dropped. */
  const sections: { stage: ThoughtStage | 'paused'; title: string; hint: string; list: Thought[] }[] = [
    ...GROUPS.filter((group) => group.stage !== 'dropped').map((group) => ({ ...group, hint: STAGE_HINTS[group.stage], list: all.filter((thought) => thought.stage === group.stage && !thought.paused) })),
    { stage: 'paused', title: PAUSED_NAME, hint: PAUSED_HINT, list: all.filter(isPaused) },
    { stage: 'dropped', title: 'Dropped', hint: STAGE_HINTS.dropped, list: all.filter((thought) => thought.stage === 'dropped') },
  ];

  return (
    <div className="history consider" role="dialog" data-view={view} data-leaving={leaving || undefined} aria-modal="true" aria-label="To consider" onClick={() => session.showConsider(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>To consider</h2>
          <span className="spacer">{live > 0 ? `${live} ${live === 1 ? 'idea' : 'ideas'}` : ''}</span>
          <div className="views" role="group" aria-label="How the ideas are shown">
            <button type="button" aria-pressed={view === 'list'} title="The ideas by stage, each opening to its page" onClick={() => session.setConsiderView('list')}>
              List
            </button>
            <button type="button" aria-pressed={view === 'map'} title="The ideas as a map, with lines between those that bear on each other" onClick={() => session.setConsiderView('map')}>
              Map
            </button>
          </div>
          <button aria-label="Close the To consider board" title="Close" onClick={() => session.showConsider(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          <p className="lead">
            Your own ideas. A line is enough to start one. Open one to see its page, and press Discuss to think it through with {ASSISTANT_NAME}, who keeps the page as you talk.
          </p>
          {all.length === 0 && <p className="hint">Nothing here yet. Add an idea below, or just mention one to {ASSISTANT_NAME}.</p>}
          {view === 'map' && all.length > 0 && (
            <IdeaMap
              all={all}
              about={about}
              onOpen={(id) => {
                session.setConsiderView('list');
                void spotlight(id);
              }}
            />
          )}
          {view === 'list' && sections.map((group) => (
            <Stage
              key={group.stage}
              title={group.title}
              hint={group.hint}
              stage={group.stage}
              list={[...group.list].sort((a, b) => b.touchedAt.localeCompare(a.touchedAt))}
              all={all}
              about={about}
              opened={opened}
              onToggle={onToggle}
            />
          ))}
        </div>

        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <form className="memory-add" onSubmit={add}>
          <input
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
            }}
            placeholder="A new idea, in a few words"
            aria-label="A new idea"
            maxLength={LIMITS.title}
          />
          <button type="submit" disabled={!text.trim()}>
            Add
          </button>
        </form>
      </div>
    </div>
  );
}
