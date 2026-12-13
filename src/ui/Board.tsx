import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { ALL_CARDS, board, type CardId } from '../core/board';
import { calendar, clockOf, eventsOn } from '../core/calendar';
import { weather } from '../core/weather';
import { isDone, isLater, knowledge, listOf, repeatLabel, type Kind } from '../core/knowledge';
import { WEEKDAYS } from '../core/items';
import { ideas } from '../core/ideas';
import { jobs } from '../core/jobs';
import { session } from '../core/session';
import { topics } from '../core/topics';
import { brief } from '../modules/today';

const LISTS: Record<Kind, { title: string; empty: string; add: string; timed: boolean }> = {
  medication: { title: 'Medication', empty: 'No medications yet.', add: 'Add a medication', timed: true },
  task: { title: 'Tasks', empty: 'No tasks yet.', add: 'Add a task', timed: false },
  reminder: { title: 'Reminders', empty: 'No reminders yet.', add: 'Add a reminder', timed: true },
};

const CARD_NAMES: Record<CardId, string> = { date: 'Date', calendar: 'Calendar', medication: 'Medication', task: 'Tasks', reminder: 'Reminders' };

/** The cards showing what the assistant knows, and the button that brings them up. */
export function Board() {
  const { open, revealed, active, hidden } = useSyncExternalStore(board.subscribe, board.getState);
  const shows = (id: CardId) => revealed.includes(id) && !hidden.includes(id);
  const { mode, fresh, unseen } = useSyncExternalStore(session.subscribe, session.getState);
  const waitingIdeas = useSyncExternalStore(ideas.subscribe, ideas.getAll).length;
  const foundJobs = useSyncExternalStore(jobs.subscribe, jobs.getState).waiting;
  const waiting = useSyncExternalStore(topics.subscribe, topics.getAll).filter((topic) => !topic.doneOn).length;
  const card = (id: CardId) => ({ 'data-card': id, 'data-active': active === id });

  /* Discussing is about the conversation, so the day's cards step aside. */
  const toggleDiscuss = () => {
    if (mode === 'assist') board.close();
    session.setMode(mode === 'discuss' ? 'assist' : 'discuss');
  };

  return (
    <div className="deck">
      <div className="toggles">
        <div className="tabs">
          <button aria-pressed={open} onClick={() => (open ? board.close() : board.open())}
            onDoubleClick={() => void brief()}
            title="Show or hide the cards. Double-click to hear the day's briefing.">
            Today
          </button>
          <button
            aria-pressed={mode === 'discuss'}
            title={mode === 'discuss' ? 'Discussion mode is on: thinking things through together' : 'Switch to discussing thoughts and ideas'}
            onClick={toggleDiscuss}
          >
            Discuss
            {waiting > 0 && <span aria-label={`${waiting} saved to dig into`}>{waiting}</span>}
          </button>
          <button onClick={() => session.showHistory(true)}>History</button>
          <button onClick={() => session.showMemory(true)}>Memory</button>
          <button onClick={() => session.showJobs(true)} title="Job applications, and the résumé and note written for each">
            Jobs
            {fresh ? <span aria-label="Something new was written">new</span> : foundJobs > 0 && <span aria-label={`${foundJobs} found for you`}>{foundJobs}</span>}
          </button>
          <button onClick={() => session.showIdeas(true)} title="Abilities worth building next">
            Ideas
            {waitingIdeas > 0 && <span aria-label={`${waitingIdeas} worth building`}>{waitingIdeas}</span>}
          </button>
          <button onClick={() => session.showNews(true)} title="Release notes: what changed with each feature added or bug fixed">
            What's new
            {unseen > 0 && <span aria-label={`${unseen} you have not seen`}>{unseen}</span>}
          </button>
        </div>
        {open && (
          <div className="switches" role="group" aria-label="Cards to show">
            {ALL_CARDS.map((id) => (
              <button key={id} aria-pressed={!hidden.includes(id)} title={hidden.includes(id) ? 'Show this card' : 'Hide this card'} onClick={() => board.toggleCard(id)}>
                {CARD_NAMES[id]}
              </button>
            ))}
          </div>
        )}
      </div>
      {open && (
        <div className="board">
          <div className="board-col">
            {shows('date') && <DateCard {...card('date')} />}
            {shows('calendar') && <CalendarCard {...card('calendar')} />}
            {shows('medication') && <ListCard kind="medication" {...card('medication')} />}
          </div>
          <div className="board-col">
            {shows('task') && <ListCard kind="task" {...card('task')} />}
            {shows('reminder') && <ListCard kind="reminder" {...card('reminder')} />}
          </div>
        </div>
      )}
    </div>
  );
}

function DateCard(props: object) {
  const [now, setNow] = useState(() => new Date());
  const sky = useSyncExternalStore(weather.subscribe, weather.getState);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <section className="card date-card" aria-label="Today" {...props}>
      <div>
        <strong>{now.toLocaleDateString('en-GB', { weekday: 'long' })}</strong>
        <span>{now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </div>
      <time>{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time>
      {sky && (
        <p className="weather">
          <strong>{sky.now.temperature}°</strong>
          <span>
            {sky.now.sky} in {sky.place.split(',')[0]}
          </span>
          <span>
            {sky.days[0].low}° to {sky.days[0].high}°{sky.days[0].rainChance >= 30 && ` · ${sky.days[0].rainChance}% rain`}
          </span>
        </p>
      )}
    </section>
  );
}

/** Today's events from the user's calendar, then tomorrow's. Absent until a calendar is connected. */
function CalendarCard(props: object) {
  const { connected, events } = useSyncExternalStore(calendar.subscribe, calendar.getState);
  if (!connected) return null;

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const today = eventsOn(events);
  const next = eventsOn(events, tomorrow).filter((event) => !today.includes(event));
  const now = Date.now();
  const over = (end: string, allDay: boolean) => !allDay && new Date(end).getTime() < now;

  return (
    <section className="card" data-kind="calendar" aria-label="Calendar" {...props}>
      <h2>
        Calendar
        <span>{today.length ? `${today.length} today` : 'clear today'}</span>
      </h2>
      {today.length === 0 ? (
        <p className="empty">Nothing on your calendar today.</p>
      ) : (
        <ul>
          {today.map((event) => (
            <li key={event.id} data-done={over(event.end, event.allDay)}>
              <label>
                <span title={event.location}>{event.title}</span>
              </label>
              <time>{clockOf(event)}</time>
            </li>
          ))}
        </ul>
      )}
      {next.length > 0 && (
        <>
          <h3>Tomorrow</h3>
          <ul>
            {next.map((event) => (
              <li key={event.id}>
                <label>
                  <span title={event.location}>{event.title}</span>
                </label>
                <time>{clockOf(event)}</time>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** "2026-12-13" as "Sun 13 Dec". */
const dayLabel = (day: string) =>
  new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

function ListCard({ kind, ...props }: { kind: Kind }) {
  const all = useSyncExternalStore(knowledge.subscribe, knowledge.getItems);
  const items = listOf(kind, all);
  const { title, empty, add, timed } = LISTS[kind];
  const [text, setText] = useState('');
  const [time, setTime] = useState('');
  const [daily, setDaily] = useState(false);
  const left = items.filter((item) => !isDone(item) && !isLater(item)).length;

  const onAdd = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    knowledge.add(kind, text.trim(), timed ? time : undefined, daily);
    setText('');
    setTime('');
    setDaily(false);
  };

  return (
    <section className="card" data-kind={kind} aria-label={title} {...props}>
      <h2>
        {title}
        {items.length > 0 && <span>{left ? `${left} left` : 'all done'}</span>}
      </h2>

      {items.length === 0 ? (
        <p className="empty">{empty}</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id} data-done={isDone(item)}>
              <label>
                <input type="checkbox" checked={isDone(item)} onChange={() => knowledge.toggleDone(item.id)} />
                <span>{item.text}</span>
              </label>
              {(item.time || isLater(item)) && <time>{[isLater(item) && (item.date ? dayLabel(item.date) : WEEKDAYS[item.weekday ?? 0].slice(0, 3)), item.time].filter(Boolean).join(' ')}</time>}
              {kind !== 'medication' && (
                <button
                  className="repeat"
                  aria-pressed={Boolean(item.repeat)}
                  aria-label={item.repeat ? `Stop repeating ${item.text}` : `Repeat ${item.text} every day`}
                  title={item.repeat ? `Repeats ${repeatLabel(item)}` : 'Repeat every day'}
                  onClick={() => knowledge.toggleRepeat(item.id)}
                >
                  ↻
                </button>
              )}
              {kind === 'task' && (
                <button
                  className="star"
                  aria-pressed={item.important ?? false}
                  aria-label={item.important ? `Unmark ${item.text} as important` : `Mark ${item.text} as important`}
                  title="Important"
                  onClick={() => knowledge.toggleImportant(item.id)}
                >
                  ★
                </button>
              )}
              <button aria-label={`Remove ${item.text}`} title="Remove" onClick={() => knowledge.remove(item.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={onAdd}>
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder={add} aria-label={add} />
        {timed && (
          <input type="time" value={time} onChange={(event) => setTime(event.target.value)} aria-label="Time" />
        )}
        {kind !== 'medication' && (
          <button
            type="button"
            className="repeat"
            aria-pressed={daily}
            aria-label="Repeat every day"
            title={daily ? 'Will repeat every day' : 'Repeat every day'}
            onClick={() => setDaily(!daily)}
          >
            ↻
          </button>
        )}
        <button type="submit" disabled={!text.trim()} aria-label="Add">
          +
        </button>
      </form>
    </section>
  );
}
