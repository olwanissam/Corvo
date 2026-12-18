import { ASSISTANT_NAME } from '../config';
import { STAGE_NAMES, phasesOf, readingOf, relatedTo, standing, tasksDone, type Dated, type Thought } from '../core/consider';
import type { Topic } from '../core/topics';
import { session } from '../core/session';
import { spotlight } from '../modules/control';

const shortDay = (day: string) => new Date(`${day.slice(0, 10)}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function DatedLines({ entries }: { entries: Dated[] }) {
  return (
    <ul>
      {entries.map((entry, index) => (
        <li key={`${index} ${entry.text}`}>
          <small>{shortDay(entry.on)}</small>
          {entry.text}
        </li>
      ))}
    </ul>
  );
}

/**
 * The idea loaded for discussion, beside the character: its page as it
 * stands, filling in as the assistant writes to it during the talk. To
 * change it by hand, the board has the page with its fields.
 */
export function Discussing({ thought, all, saved, leaving }: { thought: Thought; all: Thought[]; saved: Topic[]; leaving: boolean }) {
  const related = relatedTo(thought, all);
  const reading = readingOf(thought, saved);
  const openBoard = () => {
    session.showConsider(true);
    void spotlight(thought.id);
  };
  return (
    <section className="findings discussing" data-panel="discussing" data-about={thought.id} aria-label="Idea in discussion" data-leaving={leaving || undefined}>
      <h2>
        <span>In discussion</span>
        <button aria-label="Put the idea away" title="Put the idea away and carry on talking without it" onClick={() => session.discuss(null)}>
          ×
        </button>
      </h2>
      <h3>{thought.title}</h3>
      <p className="standing">
        {STAGE_NAMES[thought.stage]} · {standing(thought)}
      </p>

      <h4>What it is</h4>
      {thought.what ? <p key={thought.what}>{thought.what}</p> : <p className="none">Not written yet. {ASSISTANT_NAME} writes it as you settle it between you.</p>}
      <h4>Why it matters</h4>
      {thought.why ? <p key={thought.why}>{thought.why}</p> : <p className="none">Not written yet.</p>}

      {thought.questions.length > 0 && (
        <>
          <h4>Open questions</h4>
          <ol>
            {thought.questions.map((question, index) => (
              <li key={`${index} ${question}`}>{question}</li>
            ))}
          </ol>
        </>
      )}
      {thought.decisions.length > 0 && (
        <>
          <h4>Decisions</h4>
          <DatedLines entries={thought.decisions} />
        </>
      )}
      {thought.notes.length > 0 && (
        <>
          <h4>Loose thoughts</h4>
          <DatedLines entries={thought.notes} />
        </>
      )}
      {thought.tasks.length > 0 && (
        <>
          <h4>
            Plan
            <small>
              {tasksDone(thought)} of {thought.tasks.length} done
            </small>
          </h4>
          <ul className="steps">
            {phasesOf(thought).map((phase) => (
              <li key={phase.name || ' '}>
                {phase.name && (
                  <strong>
                    {phase.name}
                    <small>{phase.tasks.length === 0 ? 'nothing yet' : `${phase.done} of ${phase.tasks.length}`}</small>
                  </strong>
                )}
                <ul>
                  {phase.tasks.map((task) => (
                    <li key={task.id} data-done={Boolean(task.doneOn)}>
                      {task.text}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      {related.length > 0 && (
        <>
          <h4>Related</h4>
          <ul>
            {related.map((entry) => (
              <li key={entry.thought.id}>
                {entry.thought.title}
                {entry.how && <small> · {entry.how}</small>}
              </li>
            ))}
          </ul>
        </>
      )}
      {reading.length > 0 && (
        <>
          <h4>Reading</h4>
          <ul className="reading">
            {reading.map((topic) => (
              <li key={topic.id}>
                <button type="button" title="Show it under To dig into" onClick={() => void spotlight(topic.id)}>
                  {topic.title}
                </button>
                <small>
                  {' '}
                  · {topic.results.length} pages · {topic.doneOn ? 'read' : 'not read yet'}
                </small>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="actions">
        <button onClick={openBoard}>Open its page</button>
      </div>
    </section>
  );
}
