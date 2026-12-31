import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode, type Ref } from 'react';
import { ASSISTANT_NAME } from '../config';
import { ALL_CARDS, SIDES, board, type CardId, type Side } from '../core/board';
import { calendar, clockOf, eventsOn } from '../core/calendar';
import { focus } from '../core/focus';
import { weather } from '../core/weather';
import { features } from '../core/features';
import type { Switchable } from '../core/abilities';
import { TASK_GROUPS, isDone, isLater, knowledge, listOf, repeatLabel, taskGroup, tasksByName, type Item, type Kind } from '../core/knowledge';
import { BIN_DAYS, MOST_TIMES, WEEKDAYS, dayKey, dosesOf, endLabel, isOver, moments } from '../core/items';
import { ideas } from '../core/ideas';
import { jobs } from '../core/jobs';
import { activityLog } from '../core/activity';
import { health } from '../core/health';
import { HabitRings } from './Habits';
import { vitality } from '../core/vitality';
import { session } from '../core/session';
import { topics } from '../core/topics';
import { visitors } from '../core/visitors';
import { brief } from '../modules/today';
import { fold, glide, grab, nudged, standing } from './arrange';
import { Fold, useFold, useLingering, usePresence } from './motion';
import { shown, shownAt, useHours } from '../core/clockface';

const LISTS: Record<Kind, { title: string; empty: string; add: string; timed: boolean }> = {
  medication: { title: 'Medication', empty: 'No medications yet.', add: 'Add a medication', timed: true },
  task: { title: 'Tasks', empty: 'No tasks yet.', add: 'Add a task', timed: false },
  reminder: { title: 'Reminders', empty: 'No reminders yet.', add: 'Add a reminder', timed: true },
};

const CARD_NAMES: Record<CardId, string> = { date: 'Date', calendar: 'Calendar', medication: 'Medication', task: 'Tasks', reminder: 'Reminders' };

/** The cards showing what the assistant knows, and the button that brings them up. */
export function Board() {
  const { open, revealed, active, hidden, layout, folded } = useSyncExternalStore(board.subscribe, board.getState);
  /* A card whose feature is switched off in Settings is not there at all, whatever the board was told. */
  const joined = useSyncExternalStore(features.subscribe, features.getState);
  const cardOn = (id: CardId) => id !== 'calendar' || joined.calendar;
  const shows = (id: CardId) => revealed.includes(id) && !hidden.includes(id) && cardOn(id);
  const { mode, fresh, unseen } = useSyncExternalStore(session.subscribe, session.getState);
  /* A card the assistant pointed at is shown by itself, or a chosen few together, until the others are asked back. */
  const alone = useSyncExternalStore(focus.subscribe, focus.getState);
  const waitingIdeas = useSyncExternalStore(ideas.subscribe, ideas.getAll).length;
  const foundJobs = useSyncExternalStore(jobs.subscribe, jobs.getState).waiting;
  const waiting = useSyncExternalStore(topics.subscribe, topics.getAll).filter((topic) => !topic.doneOn).length;
  const unseenChanges = useSyncExternalStore(activityLog.subscribe, () => activityLog.getState().unseen);
  const healthNow = useSyncExternalStore(health.subscribe, health.get);
  const allItems = useSyncExternalStore(knowledge.subscribe, knowledge.getItems);
  const vitalityNow = healthNow ? vitality(healthNow, listOf('medication', allItems)).score : null;
  /* Each card is a named part of the screen, which the assistant can point at or take the user through. */
  const card = (id: CardId) => ({ 'data-card': id, 'data-active': active === id, 'data-id': `today-${id}`, 'data-region': '', 'data-folded': folded.includes(id) || undefined });
  /* A card that was moved glides from where it stood to where it stands now, and so do those that made room for it. */
  const cards = useRef<HTMLDivElement>(null);
  const gliding = useRef<{ card: CardId; from: Map<CardId, DOMRect>; focus: boolean } | null>(null);
  const arrange = (id: CardId, side: Side, before: CardId | null, focus = false) => {
    gliding.current = { card: id, from: standing(cards.current), focus };
    if (!board.move(id, side, before)) gliding.current = null;
  };
  useLayoutEffect(() => {
    const moved = gliding.current;
    gliding.current = null;
    if (!moved || !cards.current) return;
    glide(cards.current, moved.from);
    /* Moved with the keyboard, it keeps the keyboard. */
    if (moved.focus) cards.current.querySelector<HTMLElement>(`[data-card="${moved.card}"] .grip`)?.focus();
  }, [layout]);
  const handle = (id: CardId): Handle => ({ id, folded: folded.includes(id), arrange });
  const drawn = (id: CardId, motion: CardMotion) =>
    id === 'date' ? <DateCard handle={handle(id)} {...card(id)} {...motion} /> : id === 'calendar' ? <CalendarCard handle={handle(id)} {...card(id)} {...motion} /> : <ListCard kind={id} handle={handle(id)} {...card(id)} {...motion} />;
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLDivElement>(null);
  /* The menu and the cards stay a moment while they go, so they can be seen going. */
  const menuPresence = usePresence(menu);
  const boardPresence = usePresence(open);
  /* Cards that come with the board arrive by its own animation; one switched on afterwards grows into its place. */
  const settled = useRef(false);
  useEffect(() => {
    settled.current = open;
  }, [open]);

  /* The menu closes on a click anywhere else, and on Escape. */
  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: PointerEvent) => !more.current?.contains(event.target as Node) && setMenu(false);
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setMenu(false);
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  /* The screens behind the menu, each with what is waiting on it. */
  const waitingVisitors = useSyncExternalStore(visitors.subscribe, () => visitors.getState().waiting);
  const jobsBadge = fresh ? 'new' : foundJobs > 0 ? String(foundJobs) : '';
  /* In groups by what they are for, so that a screen is found by its heading and not by reading the whole list. */
  const everyGroup: { title: string; screens: { name: string; hint: string; badge: string; open: () => void; feature?: Switchable }[] }[] = [
    {
      title: 'Work and ideas',
      screens: [
        { name: 'Jobs', hint: 'Applications, your résumé and the morning search', badge: jobsBadge, open: () => session.showJobs(true), feature: 'jobs' },
        { name: 'Documents', hint: `Letters and other things ${ASSISTANT_NAME} has written out for you`, badge: '', open: () => session.showDocuments(true), feature: 'documents' },
        { name: 'To consider', hint: 'Your own ideas, from a passing thought to a project', badge: '', open: () => session.showConsider(true), feature: 'consider' },
      ],
    },
    {
      title: 'Life and practice',
      screens: [
        { name: 'Health', hint: 'Vitality, training, cardio, weight and medications', badge: '', open: () => session.showHealth(true), feature: 'health' },
        { name: 'Habits', hint: 'How strong each habit is, and the days it was done', badge: '', open: () => session.showHabits(true), feature: 'habits' },
        { name: 'Guitar', hint: 'A tuner, a chord check and practice drills that listen as you play', badge: '', open: () => session.showGuitar(true), feature: 'guitar' },
        { name: 'Language', hint: 'Spanish: words to review, passages to listen to and talking practice', badge: '', open: () => session.showLanguage(true), feature: 'language' },
        { name: 'Gallery', hint: 'Your photos, each with a caption or a few lines, by the day you posted it', badge: '', open: () => session.showGallery(true), feature: 'gallery' },
        { name: 'Balances', hint: 'What each account holds, and the month\'s income and spending', badge: '', open: () => session.showBalances(true), feature: 'finances' },
      ],
    },
    {
      title: ASSISTANT_NAME,
      screens: [
        { name: 'Memory', hint: 'What is remembered about you', badge: '', open: () => session.showMemory(true) },
        { name: 'History', hint: 'Everything said, to search or reread', badge: '', open: () => session.showHistory(true) },
        { name: 'Activity', hint: 'Every change made, by whom and when', badge: unseenChanges > 0 ? String(unseenChanges) : '', open: () => session.showActivity(true) },
        { name: 'Recycle bin', hint: `What was removed in the last ${BIN_DAYS} days, to put back`, badge: '', open: () => session.showBin(true) },
        { name: 'Visitors', hint: 'What people left at your public link, and the links themselves', badge: waitingVisitors > 0 ? String(waitingVisitors) : '', open: () => session.showVisitors(true) },
        { name: `${ASSISTANT_NAME}'s ideas`, hint: `Abilities ${ASSISTANT_NAME} thinks are worth building for him next`, badge: waitingIdeas > 0 ? String(waitingIdeas) : '', open: () => session.showIdeas(true) },
      ],
    },
    {
      title: 'The app',
      screens: [
        { name: 'Usage', hint: 'What the model has cost', badge: '', open: () => session.showUsage(true) },
        { name: 'Settings', hint: 'Look, personality, voice, models and spending', badge: '', open: () => session.showSettings(true) },
        { name: "What's new", hint: 'Release notes', badge: unseen > 0 ? String(unseen) : '', open: () => session.showNews(true) },
      ],
    },
  ];
  /* A screen whose feature is switched off is not in the Menu, and a heading with nothing left under it goes too. */
  const groups = everyGroup.map((group) => ({ ...group, screens: group.screens.filter((screen) => !screen.feature || joined[screen.feature]) })).filter((group) => group.screens.length > 0);
  /* On the button itself, only what is new since the user last looked. */
  const attention = (joined.jobs ? (fresh ? 1 : foundJobs) : 0) + unseen;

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
          <div className="more" ref={more}>
            <button aria-haspopup="menu" aria-expanded={menu} data-control="menu" title={`Every other screen: your work and ideas, your health, practice and photos, what ${ASSISTANT_NAME} keeps, and the app itself`} onClick={() => setMenu(!menu)}>
              Menu
              {attention > 0 && <span aria-label={`${attention} new`}>{attention}</span>}
            </button>
            {menuPresence.shown && (
              <div className="menu" role="menu" data-leaving={menuPresence.leaving || undefined}>
                {groups.map((group) => (
                  <div role="group" aria-label={group.title} key={group.title}>
                    <div className="menu-head" aria-hidden="true">
                      {group.title}
                    </div>
                    {group.screens.map((screen) => (
                      <button
                        key={screen.name}
                        role="menuitem"
                        title={screen.hint}
                        onClick={() => {
                          setMenu(false);
                          screen.open();
                        }}
                      >
                        {screen.name}
                        {screen.badge && <span>{screen.badge}</span>}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
          <button className="heart" aria-label={vitalityNow === null ? 'Health' : `Health: vitality ${vitalityNow} of 100`} title="Health: your vitality, training, cardio, weight and medications" onClick={() => session.showHealth(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 20.5 4.2 12.9a4.9 4.9 0 0 1 0-7 5 5 0 0 1 7 0l.8.8.8-.8a5 5 0 0 1 7 0 4.9 4.9 0 0 1 0 7Z" />
            </svg>
            {vitalityNow !== null && <b>{vitalityNow}</b>}
          </button>
          <HabitRings />
        </div>
        {open && (
          <div className="switches" role="group" aria-label="Cards to show">
            {ALL_CARDS.filter(cardOn).map((id) => {
              /* While a few cards are shown by themselves, the switch of one that was put away brings it back beside them. */
              const away = alone?.where === 'cards' && !hidden.includes(id) && !alone.ids.includes(`today-${id}`);
              const back = () => {
                const put = cards.current?.querySelector<HTMLElement>(`[data-card="${id}"]`);
                if (put) focus.add(put);
              };
              return (
                <button key={id} aria-pressed={!hidden.includes(id)} data-away={away || undefined} title={away ? 'Put away for now. Bring this card back beside the others.' : hidden.includes(id) ? 'Show this card' : 'Hide this card'} onClick={away ? back : () => board.toggleCard(id)}>
                  {CARD_NAMES[id]}
                </button>
              );
            })}
            {alone?.where === 'cards' && (
              <button className="everything" data-control="show-everything" title={`${alone.name} ${alone.ids.length > 1 ? 'are shown by themselves' : 'is shown by itself'}. Bring the other cards back.`} onClick={() => focus.off()}>
                Show everything
              </button>
            )}
          </div>
        )}
      </div>
      {boardPresence.shown && (
        <div className="board" ref={cards} data-leaving={boardPresence.leaving || undefined}>
          {SIDES.map((side) => (
            <div className="board-col" data-side={side} key={side}>
              {layout[side].map((id) => (
                /* A card carried across to the other column arrives by gliding, not by growing in. */
                <Slot key={id} when={shows(id)} grow={settled.current && gliding.current?.card !== id}>
                  {(motion) => drawn(id, motion)}
                </Slot>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface CardMotion {
  ref: Ref<HTMLElement>;
  'data-leaving'?: true;
}

/**
 * One card's place on the board. A card switched on while the board is up
 * grows into its place, and one switched off, or closed with the board,
 * folds away, so the cards around it move instead of jumping.
 */
function Slot({ when, grow, children }: { when: boolean; grow: boolean; children: (motion: CardMotion) => ReactNode }) {
  const { shown, leaving } = usePresence(when);
  return shown ? (
    <Folding grow={grow} leaving={leaving}>
      {children}
    </Folding>
  ) : null;
}

function Folding({ grow, leaving, children }: { grow: boolean; leaving: boolean; children: (motion: CardMotion) => ReactNode }) {
  /* Decided once, when the card arrives. */
  const [entering] = useState(grow);
  const ref = useFold<HTMLElement>(entering, leaving);
  return children({ ref, ...(leaving && { 'data-leaving': true as const }) });
}

/** What a card needs to be folded and moved. */
interface Handle {
  id: CardId;
  folded: boolean;
  arrange: (id: CardId, side: Side, before: CardId | null, focus?: boolean) => void;
}

/** What a card is picked up by. With the keyboard, the arrow keys move the card instead. */
function Grip({ handle: { id, arrange }, title }: { handle: Handle; title: string }) {
  return (
    <span
      className="grip"
      role="button"
      tabIndex={0}
      aria-label={`Move ${title}`}
      title="Drag to move this card. With the keyboard: the arrow keys."
      onKeyDown={(event) => {
        if (!event.key.startsWith('Arrow')) return;
        event.preventDefault();
        const held = event.currentTarget.closest<HTMLElement>('.card');
        const drop = held && nudged(held, event.key);
        if (drop) arrange(id, drop.side, drop.before, true);
      }}
    >
      <svg viewBox="0 0 10 16" aria-hidden="true">
        <circle cx="2.5" cy="3" r="1.4" />
        <circle cx="7.5" cy="3" r="1.4" />
        <circle cx="2.5" cy="8" r="1.4" />
        <circle cx="7.5" cy="8" r="1.4" />
        <circle cx="2.5" cy="13" r="1.4" />
        <circle cx="7.5" cy="13" r="1.4" />
      </svg>
    </span>
  );
}

/** A card's heading: pressing its name folds the card down to this line or opens it again, and dragging it moves the card. */
function Head({ handle, title, children }: { handle: Handle; title: string; children?: ReactNode }) {
  const { id, folded, arrange } = handle;
  return (
    <h2 onPointerDown={(event) => grab(event, (drop) => arrange(id, drop.side, drop.before))}>
      <button
        className="fold"
        data-control={`fold-${id}`}
        aria-pressed={folded}
        aria-label={`Fold ${title} away`}
        title={folded ? `Open ${title} again` : `Fold ${title} down to its heading`}
        onClick={(event) => fold(event.currentTarget.closest<HTMLElement>('.card'), () => board.fold(id))}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.5 4.25 6 7.75l3.5-3.5" />
        </svg>
        {title}
      </button>
      {children}
      <Grip handle={handle} title={title} />
    </h2>
  );
}

function DateCard({ handle, ...props }: { handle: Handle }) {
  useHours();
  const [now, setNow] = useState(() => new Date());
  const forecast = useSyncExternalStore(weather.subscribe, weather.getState);
  const sky = useSyncExternalStore(features.subscribe, features.getState).weather ? forecast : null;
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <section className="card date-card" aria-label="Today" {...props} onPointerDown={(event) => grab(event, (drop) => handle.arrange(handle.id, drop.side, drop.before))}>
      <Grip handle={handle} title="the date" />
      <div>
        <strong>{now.toLocaleDateString('en-GB', { weekday: 'long' })}</strong>
        <span>{now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </div>
      <time>{shownAt(now)}</time>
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
function CalendarCard({ handle, ...props }: { handle: Handle }) {
  const hours = useHours();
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
      <Head handle={handle} title="Calendar">
        <span>{today.length ? `${today.length} today` : 'clear today'}</span>
      </Head>
      {today.length === 0 ? (
        <p className="empty">Nothing on your calendar today.</p>
      ) : (
        <ul>
          {today.map((event) => (
            <li key={event.id} data-done={over(event.end, event.allDay)}>
              <label>
                <span title={event.location}>{event.title}</span>
              </label>
              <time>{clockOf(event, hours)}</time>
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
                <time>{clockOf(event, hours)}</time>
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

/** How the task list is ordered, remembered in this browser. */
const ORDER_KEY = 'companion.taskOrder';
/** How long a row the user has just ticked stays where it is, so that the tick is seen before the row goes. */
const TICK_MS = 650;

function ListCard({ kind, handle, ...props }: { kind: Kind; handle: Handle }) {
  useHours();
  const all = useSyncExternalStore(knowledge.subscribe, knowledge.getItems);
  const showsDone = useSyncExternalStore(board.subscribe, board.getState).finished.includes(kind);
  const [byName, setByName] = useState(() => localStorage.getItem(ORDER_KEY) === 'name');
  const dated = kind === 'task' && !byName;
  const mine = listOf(kind, all);
  const now = new Map(mine.map((item) => [item.id, item]));
  /* A task or a reminder leaves its card when it is done. What has been taken stays on the medication card, which is the day's checklist. */
  const hides = kind !== 'medication' && !showsDone;
  const [held, setHeld] = useState<readonly string[]>([]);
  /* A row just ticked is placed as though it were still open, so that it goes from where it stood. */
  const listed = hides ? listOf(kind, mine.filter((item) => !isDone(item) || held.includes(item.id)).map((item) => (isDone(item) ? { ...item, doneOn: undefined } : item))) : mine;
  const items = kind === 'task' && byName ? tasksByName(listed) : listed;
  const { title, empty, add, timed } = LISTS[kind];
  const [text, setText] = useState('');
  const [time, setTime] = useState('');
  const [daily, setDaily] = useState(false);
  /* What is left is counted in doses: a medication taken twice a day with one dose taken has one left. */
  const left = mine.filter((item) => !isOver(item)).flatMap(moments).filter((item) => !isDone(item) && !isLater(item)).length;
  /* The medication a dose is being added to, and the time being picked for it. */
  const [adding, setAdding] = useState<{ id: string; time: string } | null>(null);
  const addDose = (item: Item) => {
    if (adding?.id !== item.id || !adding.time) return;
    knowledge.setDoseTimes(item.id, [...(dosesOf(item).length > 0 ? dosesOf(item).map((dose) => dose.time) : item.time ? [item.time] : []), adding.time]);
    setAdding(null);
  };
  /* The item whose end is being set: how many times in all, and its last day, either of which may be left empty. */
  const [ending, setEnding] = useState<{ id: string; after: string; on: string } | null>(null);
  const setEnd = () => {
    if (!ending) return;
    const after = Number(ending.after);
    const ends = { ...(ending.on && { on: ending.on }), ...(Number.isInteger(after) && after >= 1 && { after: Math.min(after, MOST_TIMES) }) };
    knowledge.setEnds(ending.id, Object.keys(ends).length > 0 ? ends : null);
    setEnding(null);
  };
  const finished = kind === 'medication' ? 0 : mine.filter(isDone).length;
  /* With nothing done there is nothing to show, and the next thing ticked should leave like any other. */
  useEffect(() => {
    if (showsDone && finished === 0) board.showFinished(kind, false);
  }, [showsDone, finished, kind]);
  const tick = (item: Item) => {
    if (hides && !isDone(item)) {
      setHeld((ids) => [...ids, item.id]);
      setTimeout(() => setHeld((ids) => ids.filter((id) => id !== item.id)), TICK_MS);
    }
    knowledge.toggleDone(item.id);
  };

  const removed = useSyncExternalStore(knowledge.subscribe, knowledge.getRemoved);
  /* On a full card the offer to undo comes up below what is in sight, so it is brought into it. */
  const undoBar = useRef<HTMLParagraphElement>(null);
  const offered = removed?.kind === kind ? removed.id : null;
  useEffect(() => {
    if (offered) undoBar.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [offered]);
  /* A row just removed stays a moment to fold away, and a new one grows in. */
  const rows = useLingering(items, (item) => item.id);
  /* Tasks are read under headings by day; the other lists, and tasks by name, are one run. */
  const sections = dated ? TASK_GROUPS.map((group) => ({ ...group, rows: rows.filter((row) => taskGroup(row.item) === group.id) })).filter((group) => group.rows.length > 0) : [{ id: 'all' as const, title: '', rows }];
  /* The day beside a row, where its heading does not already say it. */
  const dayOf = (item: Item, heading: string) => {
    if (isLater(item)) return heading === 'tomorrow' ? null : item.date ? dayLabel(item.date) : WEEKDAYS[item.weekday ?? 0].slice(0, 3);
    return kind === 'task' && taskGroup(item) === 'overdue' && item.date ? `was due ${dayLabel(item.date)}` : null;
  };
  const reorder = () => {
    localStorage.setItem(ORDER_KEY, byName ? 'date' : 'name');
    setByName(!byName);
  };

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
      <Head handle={handle} title={title}>
        {kind === 'task' && items.length > 1 && (
          <button className="order" aria-pressed={byName} data-control="tasks-order" aria-label="Sort tasks by name" title={byName ? 'Sorted by name. Press for by date.' : 'Sorted by date. Press for by name.'} onClick={reorder}>
            A–Z
          </button>
        )}
        {mine.length > 0 && <span>{left ? `${left} left` : 'all done'}</span>}
      </Head>

      {rows.length === 0 ? (
        <p className="empty">{mine.length === 0 ? empty : 'All done for today.'}</p>
      ) : (
        /* One box that scrolls when the card runs out of room, whether it holds one list or several under headings. */
        <div className="rows">
          {sections.map((section) => (
            <Fragment key={section.id}>
              {section.title && <h3 data-group={section.id}>{section.title}</h3>}
              <ul data-group={section.title ? section.id : undefined}>
                {section.rows.map(({ item: placed, entering, leaving }) => {
                  /* As it is now: a row on its way out is drawn ticked, where it stood while it was open. */
                  const item = now.get(placed.id) ?? placed;
                  return (
                    <Fold key={item.id} entering={entering} leaving={leaving} data-id={item.id} data-done={isDone(item)} data-doses={dosesOf(item).length || undefined}>
                      {dosesOf(item).length > 0 ? (
                        /* Taken more than once a day: its name once, and a tick for each dose at its time. */
                        <div className="dosed" role="group" aria-label={`${item.text}, ${dosesOf(item).length} doses a day`}>
                          <span>
                            {item.text}
                            {item.ends && <small className="ends-note">{endLabel(item.ends)}</small>}
                          </span>
                          <ul className="doses">
                            {moments(item).map((dose) => (
                              <li key={dose.time} data-done={isDone(dose)}>
                                <label>
                                  <input type="checkbox" checked={isDone(dose)} onChange={() => knowledge.toggleDose(item.id, dose.dose!)} aria-label={`${item.text}, the ${shown(dose.time!)} dose`} />
                                  <time>{shown(dose.time!)}</time>
                                </label>
                                <button className="drop" aria-label={`Remove the ${shown(dose.time!)} dose of ${item.text}`} title="Remove this dose" onClick={() => knowledge.setDoseTimes(item.id, dosesOf(item).map((entry) => entry.time).filter((time) => time !== dose.time))}>
                                  ×
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <label>
                          <input type="checkbox" checked={isDone(item)} onChange={() => tick(item)} />
                          <span>
                            {item.text}
                            {/* On a line of its own, so a date never squeezes the text into a column of single words. */}
                            {(item.time || dayOf(placed, section.id)) && <time>{[dayOf(placed, section.id), item.time && shown(item.time)].filter(Boolean).join(' ')}</time>}
                            {item.ends && <small className="ends-note">{endLabel(item.ends)}</small>}
                          </span>
                        </label>
                      )}
                      {kind === 'medication' &&
                        (adding?.id === item.id ? (
                          <form
                            className="dose-add"
                            onSubmit={(event) => {
                              event.preventDefault();
                              addDose(item);
                            }}
                          >
                            <input type="time" value={adding.time} onChange={(event) => setAdding({ id: item.id, time: event.target.value })} aria-label={`Time of another dose of ${item.text}`} autoFocus onKeyDown={(event) => event.key === 'Escape' && setAdding(null)} />
                            <button type="submit" disabled={!adding.time} aria-label="Add this dose" title="Add this dose">
                              ✓
                            </button>
                          </form>
                        ) : (
                          <button className="dose-more" aria-label={`Add another dose of ${item.text}`} title="Taken more than once a day? Add another dose at its own time." onClick={() => setAdding({ id: item.id, time: '' })}>
                            +
                          </button>
                        ))}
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
                      {/* Something that comes back can be given an end: a number of times, a last day, or both. */}
                      {(kind === 'medication' || item.repeat || item.ends) &&
                        (ending?.id === item.id ? (
                          <form
                            className="ends-set"
                            onSubmit={(event) => {
                              event.preventDefault();
                              setEnd();
                            }}
                            onKeyDown={(event) => event.key === 'Escape' && setEnding(null)}
                          >
                            {(kind === 'medication' || item.repeat) && (
                              <input type="number" inputMode="numeric" min={1} max={MOST_TIMES} value={ending.after} onChange={(event) => setEnding({ ...ending, after: event.target.value })} placeholder="times" aria-label={`How many times in all for ${item.text}`} autoFocus />
                            )}
                            <input type="date" min={dayKey()} value={ending.on} onChange={(event) => setEnding({ ...ending, on: event.target.value })} aria-label={`Last day of ${item.text}`} />
                            <button type="submit" aria-label="Set when it ends" title={ending.after || ending.on ? 'Set when it ends' : 'With both left empty it goes on until you remove it'}>
                              ✓
                            </button>
                          </form>
                        ) : (
                          <button
                            className="ends"
                            aria-pressed={Boolean(item.ends)}
                            aria-label={item.ends ? `Change when ${item.text} ends` : `Make ${item.text} end by itself`}
                            title={item.ends ? `Ends by itself: ${endLabel(item.ends)}` : 'End by itself after a number of times, or after a last day'}
                            onClick={() => setEnding({ id: item.id, after: item.ends?.after ? String(item.ends.after) : '', on: item.ends?.on ?? '' })}
                          >
                            ⇥
                          </button>
                        ))}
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
                    </Fold>
                  );
                })}
              </ul>
            </Fragment>
          ))}
        </div>
      )}

      {finished > 0 && (
        <button
          className="finished"
          aria-pressed={showsDone}
          data-control={`${kind}-finished`}
          aria-label={`Show the ${title.toLowerCase()} done today`}
          title={showsDone ? 'Showing what is done today as well. Press to leave only what is left.' : 'Done today and off the list. Press to see it, or to untick something.'}
          onClick={() => board.showFinished(kind)}
        >
          {finished} done
        </button>
      )}

      {removed?.kind === kind && (
        <p className="undo" role="status" ref={undoBar}>
          <span>Removed “{removed.text}”.</span>
          <button onClick={knowledge.undoRemove}>Undo</button>
        </p>
      )}

      {/* Marked once anything has been written or set, so that the rest of the form stays in sight when the field is left. */}
      <form onSubmit={onAdd} data-open={text || time || daily ? '' : undefined}>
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
