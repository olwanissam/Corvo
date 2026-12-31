import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { ASSISTANT_NAME } from '../config';
import { habits, type HabitPatch } from '../core/habits';
import { health } from '../core/health';
import { HABIT_ICONS, MOST_HABITS, MOST_TIMES, dayKey, endLabel, type HabitIcon, type HabitSource } from '../core/items';
import { knowledge } from '../core/knowledge';
import { habitPartId } from '../core/sections';
import { session } from '../core/session';
import { CALENDAR_WEEKS, habitCalendar, habitNow, type HabitNow } from '../core/strength';
import { WEEK_DAYS } from '../core/vitality';
import { spotlight } from '../modules/control';
import { usePresence } from './motion';

/* Each drawn in a box of 24, as lines. */
const GLYPHS: Record<HabitIcon, ReactNode> = {
  dumbbell: <path d="M2.5 9.5v5M6 6.5v11M18 6.5v11M21.5 9.5v5M6 12h12" />,
  pulse: <path d="M2.5 12h4l2.5-6.5 4.5 13 2.5-6.5h5.5" />,
  guitar: (
    <>
      <path d="M9.67 10.41A5.1 5.1 0 1 0 13.59 14.33A3.3 3.3 0 1 0 9.67 10.41Z" />
      <path d="M15.2 8.8 20 4M18.4 2.6l3 3" />
      <circle cx="9.2" cy="14.8" r="1.2" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V5.5l10-2V16" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.8 2.5 4 5.5 4 9s-1.2 6.5-4 9c-2.8-2.5-4-5.5-4-9s1.2-6.5 4-9z" />
    </>
  ),
  book: <path d="M12 6.8C10 5.4 7.3 5 4 5v13c3.3 0 6 .4 8 1.8 2-1.4 4.7-1.8 8-1.8V5c-3.3 0-6 .4-8 1.8zM12 6.8v13" />,
  drop: <path d="M12 3.5c3.5 3.8 6 7 6 10.2a6 6 0 0 1-12 0c0-3.2 2.5-6.4 6-10.2z" />,
  moon: <path d="M20 14.2A8.2 8.2 0 1 1 9.8 4a6.6 6.6 0 0 0 10.2 10.2z" />,
  leaf: <path d="M5 19C5 10.5 10.5 5.5 19.5 4.5 19.5 13.5 14 19 5 19zM5 19l8-8" />,
  pen: <path d="M4 20l1.2-4.3L16.5 4.4a2 2 0 0 1 2.8 0l.3.3a2 2 0 0 1 0 2.8L8.3 18.8 4 20zM14.5 6.5l3 3" />,
  code: <path d="M8.5 7.5 4 12l4.5 4.5M15.5 7.5 20 12l-4.5 4.5M13.5 5l-3 14" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
    </>
  ),
  star: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.9l-5.3 2.8 1.1-5.9-4.3-4.1 5.9-.8L12 3.5z" />,
};

const ICON_NAMES: Record<HabitIcon, string> = { dumbbell: 'Dumbbell', pulse: 'Pulse', guitar: 'Guitar', music: 'Music', globe: 'Globe', book: 'Book', drop: 'Water', moon: 'Moon', leaf: 'Leaf', pen: 'Pen', code: 'Code', sun: 'Sun', star: 'Star' };

const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;
const capital = (word: string) => word.replace(/^./, (letter) => letter.toUpperCase());
const longDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
/** A habit in a sentence, as its ring is read out and as its tooltip says. */
const spoken = (now: HabitNow) =>
  `${now.habit.name}: ${now.level}, ${now.score} of 100${now.trend && now.trend !== 'holding' ? `, ${now.trend}` : ''}. ${now.doneToday ? 'Done today' : 'Not done today'}. ${now.week.done} of ${days(now.target)} this week.`;

/**
 * A habit at a glance: a ring filled to its strength around its picture.
 * The picture lights up once the habit is done today.
 */
function Ring({ now }: { now: HabitNow }) {
  const R = 19;
  const around = 2 * Math.PI * R;
  return (
    <svg className="ring" viewBox="0 0 44 44" aria-hidden="true" data-level={now.level} data-done={now.doneToday || undefined}>
      {now.doneToday && <circle className="lit" cx="22" cy="22" r="15.5" />}
      <circle className="track" cx="22" cy="22" r={R} />
      {now.score > 0 && <circle className="fill" cx="22" cy="22" r={R} strokeDasharray={`${(around * now.score) / 100} ${around}`} transform="rotate(-90 22 22)" />}
      <g className="glyph" transform="translate(10 10)">
        {GLYPHS[now.habit.icon]}
      </g>
    </svg>
  );
}

/** Today, kept up to date: a new day begins at midnight whether or not anything on the page changes. */
function useToday() {
  const [today, setToday] = useState(dayKey);
  useEffect(() => {
    const timer = setInterval(() => setToday(dayKey()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}

/** How every habit stands, once both the habits and the health log they may read from are known. */
function useHabits(): HabitNow[] | null {
  const kept = useSyncExternalStore(habits.subscribe, habits.get);
  const log = useSyncExternalStore(health.subscribe, health.get);
  const today = useToday();
  if (!kept) return null;
  return kept.habits.map((habit) => habitNow(habit, kept, log, today));
}

/** The rings in the toolbar: every habit, always in view. Pressing one opens it on the Habits screen. */
export function HabitRings() {
  const all = useHabits();
  if (!all || all.length === 0) return null;
  return (
    <div className="habit-rings" role="group" aria-label="Habits">
      {all.map((now) => (
        <button
          key={now.habit.id}
          className="habit-ring"
          data-habit={now.habit.id}
          aria-label={spoken(now)}
          title={spoken(now)}
          onClick={() => {
            session.showHabits(true);
            void spotlight(habitPartId(now.habit.id));
          }}
        >
          <Ring now={now} />
        </button>
      ))}
    </div>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The last weeks, a column each from the week's first day down to its last. A habit with
 * days of its own can have any day up to today switched by pressing it,
 * which is how days from before it was tracked are filled in.
 */
function Calendar({ now, today, mark }: { now: HabitNow; today: string; mark?: (day: string, done: boolean) => void }) {
  const weeks = habitCalendar(now, today);
  const count = weeks.flat().filter((cell) => cell.state === 'done').length;
  return (
    <div className="calendar" role="group" aria-label={`The last ${CALENDAR_WEEKS} weeks: done on ${days(count)}`}>
      <span />
      {WEEK_DAYS.map((name, index) => (index % 2 === 0 ? name[0] : '')).map((letter, index) => (
        <span key={index} className="weekday" aria-hidden="true">
          {letter}
        </span>
      ))}
      {weeks.map((week, index) => {
        /* A month is named over the week its first day falls in, and over the first week shown. */
        const starts = week.find((cell) => cell.day.endsWith('-01'));
        const month = starts ?? (index === 0 ? week[0] : undefined);
        return [
          <span key={`m${index}`} className="month" aria-hidden="true">
            {month && !(index === 0 && weeks[1]?.some((cell) => cell.day.endsWith('-01'))) ? MONTHS[Number(month.day.slice(5, 7)) - 1] : ''}
          </span>,
          ...week.map((cell) => {
            const done = cell.state === 'done';
            const label = `${longDay(cell.day)}: ${done ? 'done' : cell.day > today ? 'still to come' : 'not done'}`;
            const shared = { 'data-state': cell.state, 'data-today': cell.day === today || undefined, title: label };
            return mark && cell.day <= today ? (
              <button key={cell.day} {...shared} tabIndex={-1} aria-label={label} aria-pressed={done} onClick={() => mark(cell.day, !done)} />
            ) : (
              <i key={cell.day} {...shared} />
            );
          }),
        ];
      })}
    </div>
  );
}

/** What can be changed about a habit, folded away under it. */
function Edit({ now, send }: { now: HabitNow; send: (work: Promise<string | null>) => Promise<string | null> }) {
  const { habit } = now;
  const items = useSyncExternalStore(knowledge.subscribe, knowledge.getItems).filter((item) => item.kind !== 'medication');
  const [name, setName] = useState(habit.name);
  useEffect(() => setName(habit.name), [habit.name]);
  const change = (patch: HabitPatch) => send(habits.change(habit.id, patch));
  const rename = () => {
    const typed = name.trim();
    if (!typed) return setName(habit.name);
    /* A name that is refused goes back to what it was. */
    if (typed !== habit.name) void change({ name: typed }).then((problem) => problem && setName(habit.name));
  };
  return (
    <details className="edit">
      <summary>Change</summary>
      <div className="fields">
        <label>
          <span>Name</span>
          <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} onBlur={rename} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
        </label>
        {habit.source === 'own' && (
          <label>
            <span>Aim for</span>
            <select value={habit.target} onChange={(event) => void change({ target: Number(event.target.value) })}>
              {[1, 2, 3, 4, 5, 6, 7].map((target) => (
                <option key={target} value={target}>
                  {target === 7 ? 'Every day' : `${days(target)} a week`}
                </option>
              ))}
            </select>
          </label>
        )}
        {habit.source === 'own' && (
          <label>
            <span>Counts when ticked</span>
            <select value={habit.item ?? ''} onChange={(event) => void change({ item: event.target.value || null })}>
              <option value="">Nothing: marked here or by telling {ASSISTANT_NAME}</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {capital(item.kind)}: {item.text}
                </option>
              ))}
            </select>
          </label>
        )}
        {habit.source === 'own' && (
          <label className="tick">
            <input type="checkbox" checked={habit.practice === 'guitar'} onChange={(event) => void change({ practice: event.target.checked })} />
            <span>Counts practice on the Guitar screen</span>
          </label>
        )}
        {/* Either may be left empty: with both empty it is tracked until it is removed. */}
        <label>
          <span>Stop after</span>
          <input
            key={`after-${habit.ends?.after ?? ''}`}
            type="number"
            inputMode="numeric"
            min={1}
            max={MOST_TIMES}
            defaultValue={habit.ends?.after ?? ''}
            placeholder="days done"
            aria-label={`How many days ${habit.name} is to be done before it stops`}
            onBlur={(event) => {
              const typed = event.target.value.trim() === '' ? null : Number(event.target.value);
              if (typed !== (habit.ends?.after ?? null)) void change({ times: typed });
            }}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          />
        </label>
        <label>
          <span>Last day</span>
          <input type="date" min={dayKey()} value={habit.ends?.on ?? ''} aria-label={`Last day of ${habit.name}`} onChange={(event) => void change({ until: event.target.value || null })} />
        </label>
      </div>
      <div className="icons" role="radiogroup" aria-label="Picture">
        {HABIT_ICONS.map((icon) => (
          <button key={icon} role="radio" aria-checked={habit.icon === icon} aria-label={ICON_NAMES[icon]} title={ICON_NAMES[icon]} onClick={() => habit.icon !== icon && void change({ icon })}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {GLYPHS[icon]}
            </svg>
          </button>
        ))}
      </div>
      <button className="quiet" onClick={() => void send(habits.remove(habit.id))}>
        Stop tracking {habit.name}
      </button>
    </details>
  );
}

function HabitPanel({ now, today }: { now: HabitNow; today: string }) {
  const { habit } = now;
  const [trouble, setTrouble] = useState<string | null>(null);
  const send = async (work: Promise<string | null>) => {
    const problem = await work;
    setTrouble(problem);
    return problem;
  };
  const own = habit.source === 'own';
  const name = `${habitPartId(habit.id)}-name`;
  const tied = useSyncExternalStore(knowledge.subscribe, knowledge.getItems).find((item) => item.id === habit.item);
  return (
    <section className="habit" aria-labelledby={name} data-id={habitPartId(habit.id)} data-region="">
      <div className="head">
        <Ring now={now} />
        <div>
          <h3 id={name}>{habit.name}</h3>
          <p className="standing">
            <span>
              <b>{capital(now.level)}</b> · <span className="score">{now.score} of 100</span>
            </span>
            {now.trend && now.trend !== 'holding' && (
              <span data-trend={now.trend}>
                {now.trend === 'rising' ? '▲' : '▼'} {now.trend}
              </span>
            )}
          </p>
        </div>
        {own && (
          <button className="today" aria-pressed={now.doneToday} title={now.doneToday ? 'Done today. Press to take it back.' : 'Mark it as done today'} onClick={() => void send(habits.mark(habit.id, today, !now.doneToday))}>
            {now.doneToday ? 'Done today' : 'Mark done'}
          </button>
        )}
      </div>
      <div className="progress">
        <span className="meter" role="img" aria-label={`${now.week.done} of ${days(now.target)} this week`}>
          <i style={{ width: `${Math.round(Math.min(1, now.week.done / now.target) * 100)}%` }} />
        </span>
        <b>
          {now.week.done} of {days(now.target)} this week
        </b>
      </div>
      <Calendar now={now} today={today} mark={own ? (day, done) => void send(habits.mark(habit.id, day, done)) : undefined} />
      {now.ends && (
        <p className="quiet ends-note" data-ends="">
          Stops by itself: {endLabel(now.ends).replace(/^(\d+ of \d+)/, '$1 days')}.
        </p>
      )}
      <p className="quiet">
        {own
          ? tied
            ? `Ticking the ${tied.kind} "${tied.text}" counts as doing it. Press a day to change it.`
            : `Tell ${ASSISTANT_NAME} when you have done it, or press a day to change it.`
          : `Counted from the ${habit.source === 'workouts' ? 'workouts' : 'cardio'} in your health log, against the target on the Health screen.`}
      </p>
      {trouble && (
        <p className="trouble" role="alert">
          {trouble}
        </p>
      )}
      <Edit now={now} send={send} />
    </section>
  );
}

/** Start tracking one more. */
function Add({ taken }: { taken: HabitSource[] }) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState(7);
  const [source, setSource] = useState<HabitSource>('own');
  const [trouble, setTrouble] = useState<string | null>(null);
  const add = (event: FormEvent) => {
    event.preventDefault();
    const typed = name.trim();
    if (!typed) return;
    void habits.add({ name: typed, target, source }).then((problem) => {
      setTrouble(problem);
      if (!problem) {
        setName('');
        setSource('own');
      }
    });
  };
  return (
    <form className="add" onSubmit={add} aria-label="A habit to track">
      <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder="A habit to track" aria-label="Its name" />
      <select value={source} onChange={(event) => setSource(event.target.value as HabitSource)} aria-label="What counts">
        <option value="own">Marked day by day</option>
        {!taken.includes('workouts') && <option value="workouts">Workouts in the health log</option>}
        {!taken.includes('cardio') && <option value="cardio">Cardio in the health log</option>}
      </select>
      {source === 'own' && (
        <select value={target} onChange={(event) => setTarget(Number(event.target.value))} aria-label="How often">
          {[1, 2, 3, 4, 5, 6, 7].map((count) => (
            <option key={count} value={count}>
              {count === 7 ? 'Every day' : `${days(count)} a week`}
            </option>
          ))}
        </select>
      )}
      <button type="submit" disabled={!name.trim()}>
        Track it
      </button>
      {trouble && (
        <p className="trouble" role="alert">
          {trouble}
        </p>
      )}
    </form>
  );
}

/** Every habit with its strength, this week and a calendar of the days it was done. */
export function Habits() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().habits);
  const { shown, leaving } = usePresence(open);
  const all = useHabits();
  const today = useToday();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showHabits(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  return (
    /* It is laid out as the Health screen is, so it wears that screen's class as well as its own. */
    <div className="history health habits" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Habits" onClick={() => session.showHabits(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Habits</h2>
          <span className="spacer" />
          <button aria-label="Close habits" title="Close" onClick={() => session.showHabits(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {!all ? (
            <p className="hint">Looking them up…</p>
          ) : (
            <>
              {all.length === 0 && (
                <p className="quiet">
                  No habits are tracked yet. Add one below, or tell {ASSISTANT_NAME}: "track reading, three times a week".
                </p>
              )}
              <div className="habit-list">
                {all.map((now) => (
                  <HabitPanel key={now.habit.id} now={now} today={today} />
                ))}
              </div>
              {all.length < MOST_HABITS && <Add taken={all.map((now) => now.habit.source)} />}
              <p className="quiet">
                A ring fills with the habit's strength, which leans on the recent weeks: a missed day dips it a little and never resets it. Under 20 is new, from 20 forming, from 50 steady, from 80 strong.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
