import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { ask } from '../core/brain';
import { CHORDS, COUNTS_FROM_MINUTES, ON_THE_BEAT_MS, STRINGS, chordOf, guitarNow, leanOf, pairOf, secondsByDay, sessionWords, type Chord } from '../core/guitar';
import { guitarLog } from '../core/guitarLog';
import { dayKey, type Guitar as GuitarData } from '../core/items';
import { PARTS } from '../core/sections';
import { session } from '../core/session';
import { desk, type DeskState, type Mode } from '../guitar/desk';
import type { CheckView, StringVerdict } from '../guitar/drills';
import { usePresence } from './motion';

const [TODAY, TUNER, CHECK, CHANGES, FREESTYLE, PLAY, PROGRESS] = PARTS.guitar;
const STRING_WORDS = ['6th string (low E)', '5th string (A)', '4th string (D)', '3rd string (G)', '2nd string (B)', '1st string (high E)'];
const DAYS_SHOWN = 14;
const TEMPOS = [40, 50, 60, 70, 80, 90, 100, 110, 120];

/** A choice on this screen that is remembered in this browser from one visit to the next. */
function useKept<T>(name: string, first: T): [T, (value: T) => void] {
  const key = `guitar-${name}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const kept = localStorage.getItem(key);
      return kept === null ? first : (JSON.parse(kept) as T);
    } catch {
      return first;
    }
  });
  return [
    value,
    (next: T) => {
      setValue(next);
      localStorage.setItem(key, JSON.stringify(next));
    },
  ];
}

const NAMES: Record<Mode, string> = { tuner: 'Tuner', check: 'Chord check', changes: 'One-minute changes', play: 'Play along', freestyle: 'Freestyle' };

/** The button that starts a part listening, and stops it. */
function Go({ mode, start, state, label = 'Start' }: { mode: Mode; start: () => void; state: DeskState; label?: string }) {
  const mine = state.mode === mode;
  return (
    <button className="go" aria-pressed={mine} aria-label={`${NAMES[mode]}: ${mine ? 'stop listening' : 'start listening'}`} data-control={`guitar-${mode}-go`} data-listens="" disabled={mine && state.opening} onClick={() => (mine ? desk.stop() : start())}>
      {mine ? (state.opening ? 'Opening the microphone…' : 'Stop') : label}
    </button>
  );
}

/** How loud the microphone is, so that it can be seen to be hearing. */
function Level({ state }: { state: DeskState }) {
  return (
    <span className="level" role="img" aria-label="Microphone level">
      <i style={{ width: `${Math.round(Math.min(1, state.level * 8) * 100)}%` }} />
    </span>
  );
}

const CHORD_PICK = CHORDS.map((chord) => ({ id: chord.id, name: chord.name }));

/** A chord's shape on the first four frets, each string coloured by how it sounded when it has been heard. */
function Diagram({ chord, check }: { chord: Chord; check: CheckView | null }) {
  const x = (string: number) => 14 + string * 18;
  const y = (fret: number) => 24 + fret * 24;
  const state = (string: number) => {
    const verdict = check?.chord.id === chord.id ? check.strings[string] : null;
    return verdict && verdict !== 'skip' ? verdict.state : check?.chord.id === chord.id && check.next === string ? 'next' : undefined;
  };
  return (
    <svg className="diagram" viewBox="0 0 118 128" role="img" aria-label={`${chord.name}: ${chord.frets.map((fret, string) => `${STRING_WORDS[string]} ${fret < 0 ? 'not played' : fret === 0 ? 'open' : `fret ${fret}`}`).join(', ')}`}>
      <line className="nut" x1={x(0)} y1={y(0)} x2={x(5)} y2={y(0)} />
      {[1, 2, 3, 4].map((fret) => (
        <line key={fret} className="fret" x1={x(0)} y1={y(fret)} x2={x(5)} y2={y(fret)} />
      ))}
      {chord.frets.map((fret, string) => (
        <g key={string} data-string={string} data-state={state(string)}>
          <line className="string" x1={x(string)} y1={y(0)} x2={x(string)} y2={y(4)} />
          {fret < 0 ? (
            <path className="mark" d={`M${x(string) - 4} 8l8 8m0 -8l-8 8`} />
          ) : fret === 0 ? (
            <circle className="mark" cx={x(string)} cy={12} r={4.5} />
          ) : (
            <>
              <circle className="finger" cx={x(string)} cy={y(fret) - 12} r={7.5} />
              <text x={x(string)} y={y(fret) - 8.2} textAnchor="middle">
                {chord.fingers[string]}
              </text>
            </>
          )}
        </g>
      ))}
    </svg>
  );
}

const verdictWords = (verdict: StringVerdict, wanted: string) =>
  verdict.state === 'rings' ? (Math.abs(verdict.cents) >= 15 ? `rings, ${Math.abs(verdict.cents)} cents ${verdict.cents < 0 ? 'flat' : 'sharp'}` : 'rings') : verdict.state === 'muffled' ? 'muffled: a finger is touching it, or it is not pressed hard enough' : `wrong note: heard ${verdict.heard}, wanted ${wanted}`;

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

function Today({ log, today, state }: { log: GuitarData; today: string; state: DeskState }) {
  const now = guitarNow(log, today);
  const minutes = Math.floor(now.today / 60);
  /* The summing up is the assistant's: it is asked in words, as if the user had asked, and answers on the main page. */
  const sumUp = () => {
    session.showGuitar(false);
    void ask('How did my guitar practice go today? Sum it up in a few sentences and say what to work on next.');
  };
  return (
    <section className="today" aria-label={TODAY.name} data-id={TODAY.id} data-region="">
      <div className="row">
        <strong>
          {minutes} of {now.aim} minutes today
        </strong>
        <span className="meter" role="img" aria-label={`${minutes} of ${now.aim} minutes`}>
          <i style={{ width: `${Math.round(Math.min(1, now.today / 60 / now.aim) * 100)}%` }} />
        </span>
        <label>
          Aim for
          <select value={now.aim} data-control="guitar-aim" onChange={(event) => void guitarLog.setAim(Number(event.target.value))}>
            {[...new Set([5, 10, 15, 20, 30, 45, 60, now.aim])]
              .sort((a, b) => a - b)
              .map((aim) => (
                <option key={aim} value={aim}>
                  {aim} min a day
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="row">
        <label className="tick">
          <input type="checkbox" checked={state.coaching} data-control="guitar-coach" onChange={(event) => desk.setCoaching(event.target.checked)} />
          The coach speaks up while you play
        </label>
        <span className="spacer" />
        {log.sessions.some((session) => session.day === today) && (
          <button data-control="guitar-sum-up" disabled={state.mode !== null} onClick={sumUp}>
            Ask {ASSISTANT_NAME} how it went
          </button>
        )}
      </div>
      <p className="quiet">
        {now.week} of the last 7 days practised. A day counts from {COUNTS_FROM_MINUTES} minutes of the drills below; the tuner does not count. While a part is listening, {ASSISTANT_NAME}'s own microphone is closed, and it opens again when you stop.
      </p>
    </section>
  );
}

function TunerPart({ state }: { state: DeskState }) {
  const reading = state.mode === 'tuner' ? state.tuner : null;
  const inTune = reading && Math.abs(reading.cents) <= 5;
  return (
    <section className="tuner" aria-label={TUNER.name} data-id={TUNER.id} data-region="">
      <div className="head">
        <h3>Tuner</h3>
        {state.mode === 'tuner' && <Level state={state} />}
        <Go mode="tuner" state={state} start={() => void desk.start('tuner')} />
      </div>
      <div className="reading" data-fresh={reading?.fresh || undefined} data-tuned={(reading?.fresh && inTune) || undefined} aria-live="polite">
        <b className="note">{reading?.note ?? '–'}</b>
        <span className="cents">{reading ? (inTune ? 'in tune' : `${Math.abs(reading.cents)} cents ${reading.cents < 0 ? 'flat: tighten' : 'sharp: loosen'}`) : state.mode === 'tuner' ? 'Pick one string and let it ring.' : 'Press Start, then pick one string.'}</span>
      </div>
      <div className="needle" aria-hidden="true">
        <i className="middle" />
        {reading && <i className="hand" style={{ left: `${50 + Math.max(-50, Math.min(50, reading.cents))}%` }} />}
        <span>flat</span>
        <span>sharp</span>
      </div>
      <ol className="strings" aria-label="The six strings">
        {STRINGS.map((string, index) => (
          <li key={string.number} data-on={reading?.string === index || undefined}>
            <b>{string.name}</b>
            <small>{string.number}</small>
          </li>
        ))}
      </ol>
    </section>
  );
}

function CheckPart({ state }: { state: DeskState }) {
  const [id, setId] = useKept('check', 'Em');
  const chord = chordOf(id) ?? CHORDS[0];
  const check = state.check?.chord.id === chord.id ? state.check : null;
  const listening = state.mode === 'check';
  const played = chord.frets.flatMap((fret, string) => (fret < 0 ? [] : [string]));
  const rang = check ? played.filter((string) => (check.strings[string] as StringVerdict | null)?.state === 'rings').length : 0;
  return (
    <section className="check" aria-label={CHECK.name} data-id={CHECK.id} data-region="">
      <div className="head">
        <h3>Chord check</h3>
        {listening && <Level state={state} />}
        <Go mode="check" state={state} start={() => void desk.start('check', { chord: chord.id })} label={check && check.next === null ? 'Check it again' : 'Start'} />
      </div>
      <div className="chords" role="radiogroup" aria-label="The chord to check" data-control="guitar-check-chord">
        {CHORD_PICK.map((pick) => (
          <button key={pick.id} role="radio" aria-checked={pick.id === chord.id} disabled={listening} onClick={() => (setId(pick.id), desk.clear('check'))}>
            {pick.id}
          </button>
        ))}
      </div>
      <div className="shape">
        <Diagram chord={chord} check={check} />
        <ol aria-live="polite">
          {played.map((string) => {
            const verdict = check?.strings[string] as StringVerdict | null | undefined;
            const wanted = NOTE_NAMES[(STRINGS[string].note + chord.frets[string]) % 12];
            /* The string being asked for, and how it came out if it has been picked already and did not ring. */
            const asked = check?.next === string && listening ? check : null;
            const trying = asked?.trying ?? null;
            return (
              <li key={string} data-state={verdict?.state ?? (asked ? 'next' : undefined)} data-trying={trying?.verdict.state}>
                <button disabled={!check} title="Hear this string again" data-listens="" onClick={() => desk.again(string)}>
                  {STRING_WORDS[string]}
                </button>
                <span>
                  {verdict
                    ? verdictWords(verdict, wanted)
                    : !asked
                      ? ''
                      : asked.hearing
                        ? 'listening…'
                        : trying
                          ? `${verdictWords(trying.verdict, wanted)}. ${asked.ready ? `Pick it again${trying.left === 1 ? ', one last time' : ''}` : 'Put it right…'}`
                          : asked.ready
                            ? 'pick it now'
                            : 'next'}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="quiet">
        {check && check.next === null
          ? `${rang} of ${played.length} strings ring. Press a string's name to hear it again.`
          : `Hold ${chord.name} and pick its strings one at a time, from the thickest, letting each ring. Each is marked as ringing, muffled or the wrong note. One that does not ring is asked for again, up to three times, so you can put it right.`}
      </p>
    </section>
  );
}

function ChangesPart({ state, log }: { state: DeskState; log: GuitarData }) {
  const [pair, setPair] = useKept<[string, string]>('pair', ['Em', 'Am']);
  const view = state.changes;
  const going = state.mode === 'changes';
  const before = guitarNow(log).pairs.find((other) => other.pair === pairOf(pair));
  /* The best there was when this minute began: by the time it is over, the log already holds the new count. */
  const [toBeat, setToBeat] = useState<number | null>(null);
  const choose = (at: 0 | 1, id: string) => {
    const next: [string, string] = at === 0 ? [id, pair[1]] : [pair[0], id];
    /* The two must differ: choosing the other one's chord swaps them. */
    setPair(next[0] === next[1] ? [pair[1], pair[0]] : next);
    desk.clear('changes');
  };
  return (
    <section className="changes" aria-label={CHANGES.name} data-id={CHANGES.id} data-region="">
      <div className="head">
        <h3>One-minute changes</h3>
        {going && <Level state={state} />}
        <Go mode="changes" state={state} start={() => (setToBeat(before?.best ?? null), void desk.start('changes', { pair }))} />
      </div>
      <div className="row">
        {([0, 1] as const).map((at) => (
          <select key={at} value={pair[at]} disabled={going} aria-label={at === 0 ? 'The first chord' : 'The second chord'} data-control={at === 0 ? 'guitar-changes-first' : 'guitar-changes-second'} onChange={(event) => choose(at, event.target.value)}>
            {CHORD_PICK.map((pick) => (
              <option key={pick.id} value={pick.id}>
                {pick.name}
              </option>
            ))}
          </select>
        ))}
        <span className="best">{before ? `Best ${before.best}, last time ${before.latest}` : 'Not tried yet'}</span>
      </div>
      <div className="count" data-phase={view?.phase} aria-live="polite">
        <b>{view ? (view.phase === 'ready' ? Math.min(3, view.left) : view.changes) : '–'}</b>
        <span>
          {!view
            ? 'Strum one chord, change, strum the other, as many times as you can in a minute.'
            : view.phase === 'ready'
              ? 'Get ready…'
              : view.phase === 'going'
                ? `changes · ${view.left} s left${view.heard ? ` · heard ${view.heard}` : ''}`
                : `changes in the minute${toBeat !== null && view.changes > toBeat ? ', your best yet' : ''}`}
        </span>
      </div>
    </section>
  );
}

/** Where the last strum fell against the click: left of the middle is ahead of it, right is behind. */
function Timing({ last, strums }: { last: number | null; strums: number }) {
  const words = last === null ? 'Strum once on each click.' : Math.abs(last) <= 12 ? 'on the click' : `${Math.abs(last)} ms ${last < 0 ? 'ahead' : 'behind'}`;
  return (
    <div className="timing">
      <div className="strip" aria-hidden="true">
        <i className="zone" style={{ left: `${50 - ON_THE_BEAT_MS / 3}%`, width: `${(2 * ON_THE_BEAT_MS) / 3}%` }} />
        <i className="middle" />
        {last !== null && <i key={strums} className="hand" data-off={Math.abs(last) > ON_THE_BEAT_MS || undefined} style={{ left: `${50 + Math.max(-150, Math.min(150, last)) / 3}%` }} />}
        <span>ahead</span>
        <span>behind</span>
      </div>
      <p aria-live="off">{words}</p>
    </div>
  );
}

function PlayPart({ state }: { state: DeskState }) {
  const [chords, setChords] = useKept<string[]>('play-chords', ['Em', 'Am', 'C', 'G', 'D']);
  const [bpm, setBpm] = useKept('bpm', 60);
  const [calls, setCalls] = useKept('calls', true);
  const view = state.mode === 'play' ? state.play : null;
  const going = state.mode === 'play';
  const toggle = (id: string) => {
    const next = chords.includes(id) ? chords.filter((other) => other !== id) : [...chords, id];
    if (next.length > 0) setChords(CHORDS.map((chord) => chord.id).filter((other) => next.includes(other)));
  };
  const lean = view?.timing && leanOf(view.timing.mean);
  return (
    <section className="play" aria-label={PLAY.name} data-id={PLAY.id} data-region="">
      <div className="head">
        <h3>Play along</h3>
        {going && <Level state={state} />}
        <Go mode="play" state={state} start={() => void desk.start('play', { play: { chords, bpm, calls } })} />
      </div>
      <div className="row">
        <div className="chords" role="group" aria-label="The chords to be called">
          {CHORD_PICK.map((pick) => (
            <button key={pick.id} aria-pressed={chords.includes(pick.id)} aria-label={`Use ${pick.name}`} data-control={`guitar-play-chord-${pick.id}`} disabled={going} onClick={() => toggle(pick.id)}>
              {pick.id}
            </button>
          ))}
        </div>
        <label>
          Tempo
          <select value={bpm} disabled={going} data-control="guitar-play-tempo" onChange={(event) => setBpm(Number(event.target.value))}>
            {TEMPOS.map((tempo) => (
              <option key={tempo} value={tempo}>
                {tempo} a minute
              </option>
            ))}
          </select>
        </label>
        <label className="tick">
          <input type="checkbox" checked={calls} disabled={going} data-control="guitar-play-calls" onChange={(event) => setCalls(event.target.checked)} />
          Say the next chord
        </label>
      </div>
      {view ? (
        <>
          <div className="bar" aria-live="polite">
            <b className="now">{view.countingIn ? '…' : view.chord?.id}</b>
            <span className="beats" aria-hidden="true">
              {[0, 1, 2, 3].map((beat) => (
                <i key={beat} data-on={view.beat === beat || undefined} />
              ))}
            </span>
            <span className="next">
              {view.countingIn ? 'First' : 'Next'}: <b>{view.next?.id}</b>
            </span>
          </div>
          <Timing last={view.last} strums={view.strums} />
          <p className="tally">
            {view.of > 0 ? `${view.clean} of ${view.of} chords right` : 'Four strums on each chord, one on every click.'}
            {view.timing && view.timing.of >= 4 ? ` · ${view.timing.on} of ${view.timing.of} strums on the beat${lean && lean !== 'steady' ? ` · ${lean} by ${Math.abs(view.timing.mean)} ms` : ''}` : ''}
          </p>
          <ol className="bars" aria-label="The last chords">
            {view.bars.map((bar, index) => (
              <li key={`${view.of - view.bars.length + index}`} data-ok={bar.ok} title={bar.ok ? `${bar.chord}: right` : bar.heard ? `${bar.chord} was called, ${bar.heard} was heard` : `${bar.chord} was called, nothing was heard`}>
                {bar.chord}
                <span>{bar.ok ? '✓' : (bar.heard ?? '–')}</span>
              </li>
            ))}
          </ol>
          <p className="quiet">
            {view.delayMeasured
              ? 'The timing is measured against the click as the microphone hears it.'
              : 'The click cannot be heard in the microphone yet (headphones, or the sound is low), so the timing is approximate.'}
            {calls && !view.calls ? ' The chords are not being said: the voice is off or could not be reached.' : ''}
          </p>
        </>
      ) : (
        <p className="quiet">A click at the tempo you choose, a bar to count you in, and a new chord every four clicks, shown a bar ahead and said before the change. Strum once on each click: it shows whether you are ahead of the click or behind it, and whether each chord was the one called.</p>
      )}
    </section>
  );
}

function FreestylePart({ state }: { state: DeskState }) {
  const view = state.mode === 'freestyle' ? state.freestyle : null;
  return (
    <section className="freestyle" aria-label={FREESTYLE.name} data-id={FREESTYLE.id} data-region="">
      <div className="head">
        <h3>Freestyle</h3>
        {state.mode === 'freestyle' && <Level state={state} />}
        <Go mode="freestyle" state={state} start={() => void desk.start('freestyle')} />
      </div>
      <div className="reading" data-fresh={view?.label ? true : undefined}>
        <b className="note">{view?.label ?? '–'}</b>
        <span className="cents">
          {view ? [view.kind === 'note' ? 'a note' : view.kind === 'chord' ? 'a chord' : 'listening', view.bpm && `${view.bpm} strums a minute`, `${Math.floor(view.seconds / 60)}:${String(view.seconds % 60).padStart(2, '0')} played`].filter(Boolean).join(' · ') : 'Play anything. It shows the note or chord and your pace, and says nothing about it.'}
        </span>
      </div>
    </section>
  );
}

const shortDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

function Progress({ log, today }: { log: GuitarData; today: string }) {
  const now = guitarNow(log, today);
  const byDay = secondsByDay(log);
  const days = Array.from({ length: DAYS_SHOWN }, (_, index) => {
    const date = new Date(`${today}T12:00`);
    date.setDate(date.getDate() - (DAYS_SHOWN - 1 - index));
    const day = dayKey(date);
    return { day, minutes: Math.floor((byDay.get(day) ?? 0) / 60) };
  });
  const top = Math.max(now.aim, ...days.map((day) => day.minutes));
  const [width, height, step] = [280, 70, 20];
  const tall = (minutes: number) => (minutes / top) * (height - 8);
  return (
    <section className="progress" aria-label={PROGRESS.name} data-id={PROGRESS.id} data-region="">
      <h3>Progress</h3>
      {log.sessions.length === 0 ? (
        <p className="quiet">Nothing practised here yet. What each drill measures is kept and shown here: minutes a day, your best chord changes, and how your strums sit against the click.</p>
      ) : (
        <>
          <span className="label">Minutes a day, last {DAYS_SHOWN} days</span>
          <svg className="days" viewBox={`0 0 ${width} ${height + 14}`} role="img" aria-label={`Minutes practised on each of the last ${DAYS_SHOWN} days: ${days.map((day) => `${shortDay(day.day)} ${day.minutes}`).join(', ')}`}>
            <line className="aim" x1="0" x2={width} y1={height - tall(now.aim)} y2={height - tall(now.aim)} />
            <line className="base" x1="0" x2={width} y1={height} y2={height} />
            {days.map((day, index) => (
              <g key={day.day}>
                <title>{`${shortDay(day.day)}: ${day.minutes} min`}</title>
                <rect className="hit" x={index * step} y="0" width={step} height={height} />
                {day.minutes > 0 && <path className="day" data-today={day.day === today || undefined} d={`M${index * step + 5} ${height}v${-Math.max(2, tall(day.minutes) - 3)}q0 -3 3 -3h4q3 0 3 3v${Math.max(2, tall(day.minutes) - 3)}z`} />}
                {(day.day === today || index === 0) && (
                  <text x={index * step + 10} y={height + 11} textAnchor="middle">
                    {day.day === today ? 'today' : shortDay(day.day).split(' ').slice(1).join(' ')}
                  </text>
                )}
              </g>
            ))}
            <text className="aim-label" x={width} y={height - tall(now.aim) - 3} textAnchor="end">
              aim {now.aim} min
            </text>
          </svg>
          {now.pairs.length > 0 && (
            <>
              <span className="label">One-minute changes</span>
              <table>
                <thead>
                  <tr>
                    <th>Chords</th>
                    <th>First</th>
                    <th>Best</th>
                    <th>Latest</th>
                    <th>Tries</th>
                  </tr>
                </thead>
                <tbody>
                  {now.pairs.map((pair) => (
                    <tr key={pair.pair}>
                      <th>{pair.pair}</th>
                      <td>{pair.first}</td>
                      <td>{pair.best}</td>
                      <td>{pair.latest}</td>
                      <td>{pair.tries}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <span className="label">Latest</span>
          <ul className="sessions">
            {log.sessions
              .slice(-8)
              .reverse()
              .map((entry) => (
                <li key={entry.id} data-id={entry.id}>
                  <small>{entry.day === today ? 'Today' : shortDay(entry.day)}</small>
                  <span>
                    {sessionWords(entry)}
                    {entry.timing && !entry.timing.measured ? ' (timing approximate)' : ''}
                  </span>
                  <button aria-label={`Remove: ${sessionWords(entry)}`} title="Remove" data-risky="" onClick={() => void guitarLog.remove(entry.id)}>
                    ×
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The guitar coach: a tuner, a chord check, two drills, freestyle, and what they have measured. */
export function Guitar() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().guitar);
  const { shown, leaving } = usePresence(open);
  const state = useSyncExternalStore(desk.subscribe, desk.getState);
  const log = useSyncExternalStore(guitarLog.subscribe, guitarLog.get);
  const today = dayKey();

  useEffect(() => {
    if (!open) return desk.stop(true);
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showGuitar(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  return (
    <div className="history health guitar" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Guitar" onClick={() => session.showGuitar(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Guitar</h2>
          <span className="spacer" />
          <button aria-label="Close guitar" title="Close" onClick={() => session.showGuitar(false)}>
            ×
          </button>
        </header>
        <div className="history-body">
          {!log ? (
            <p className="hint">Looking it up…</p>
          ) : (
            <>
              <Today log={log} today={today} state={state} />
              {state.problem && (
                <p className="trouble" role="alert">
                  {state.problem}
                </p>
              )}
              {state.kept && !state.mode && (
                <p className="kept" role="status">
                  {state.kept}
                </p>
              )}
              {state.remark && (
                <p className="coach" role="status">
                  <span>Coach</span>
                  {state.remark}
                </p>
              )}
              <div className="pair">
                <TunerPart state={state} />
                <CheckPart state={state} />
              </div>
              <div className="pair">
                <ChangesPart state={state} log={log} />
                <FreestylePart state={state} />
              </div>
              <PlayPart state={state} />
              <Progress log={log} today={today} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
