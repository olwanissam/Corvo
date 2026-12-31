import { type FormEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { ask } from '../core/brain';
import { hearing } from '../core/hearing';
import { dayKey } from '../core/items';
import {
  COUNTS_FROM_MINUTES,
  FRESH_MOST,
  LEVELS,
  judge,
  languageNow,
  levelName,
  levelsUpTo,
  queueOf,
  sessionWords,
  wordsFor,
  type Course,
  type Language as LanguageData,
  type Level,
  type Passage,
  type Verdict,
  type Word,
} from '../core/language';
import { languageLog } from '../core/languageLog';
import { PARTS } from '../core/sections';
import { session } from '../core/session';
import { courseOf } from '../language';
import { deviceVoice, hasHosted, holdTalk, hush, onVoices, say } from '../language/voice';
import { dayAfter } from '../core/vitality';
import { usePresence } from './motion';

const [TODAY, WORDS, LISTEN, TALK, PROGRESS] = PARTS.language;
const DAYS_SHOWN = 14;
/** The letters and marks a keyboard set for English has no key for. */
const MARKS = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü', '¿', '¡'];
/** How many words "Practise more" brings, past what the day asked for. */
const MORE = 10;
/** A step left untouched for longer than this is not counted as practice past it. */
const STEP_MOST_SECONDS = 60;

const shortDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A choice on this screen that is remembered in this browser from one visit to the next. */
function useKept<T>(name: string, first: T): [T, (value: T) => void] {
  const key = `language-${name}`;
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

/** What reads the language aloud on this device: its own voice, the assistant's hosted one, or nothing made for it. */
function useReader(lang: string): 'device' | 'hosted' | 'none' | null {
  const [reader, setReader] = useState<'device' | 'hosted' | 'none' | null>(null);
  useEffect(() => {
    let live = true;
    const look = () => {
      if (deviceVoice(lang)) return setReader('device');
      void hasHosted().then((can) => live && !deviceVoice(lang) && setReader(can ? 'hosted' : 'none'));
    };
    look();
    const stop = onVoices(look);
    return () => {
      live = false;
      stop();
    };
  }, [lang]);
  return reader;
}

function Today({ log, course, today }: { log: LanguageData; course: Course; today: string }) {
  const now = languageNow(log, course, today);
  const minutes = Math.floor(now.today / 60);
  return (
    <section className="today" aria-label={TODAY.name} data-id={TODAY.id} data-region="">
      <div className="row">
        <strong>{now.due + now.fresh === 0 ? 'Nothing due today' : `${count(now.due, 'word', 'words')} to review, ${now.fresh} new`}</strong>
        <span className="sub">
          {count(minutes, 'minute', 'minutes')} today · {now.week} of the last 7 days{now.streak > 1 && ` · ${now.streak} days in a row`}
        </span>
      </div>
      <div className="row">
        <label>
          Level
          <select value={log.level} data-control="language-level" onChange={(event) => void languageLog.set({ level: event.target.value as Level })}>
            {LEVELS.map((level) => (
              <option key={level.id} value={level.id} title={level.hint}>
                {level.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          New words a day
          <select value={log.fresh} data-control="language-fresh" onChange={(event) => void languageLog.set({ fresh: Number(event.target.value) })}>
            {[...new Set([0, 3, 5, 8, 10, 15, 20, FRESH_MOST, log.fresh])]
              .sort((a, b) => a - b)
              .map((each) => (
                <option key={each} value={each}>
                  {each}
                </option>
              ))}
          </select>
        </label>
        <span className="sub">{LEVELS.find((level) => level.id === log.level)!.hint}</span>
      </div>
    </section>
  );
}

/** One thing to do in a review: meet a new word, or recall one. */
interface Step {
  word: Word;
  kind: 'meet' | 'ask';
  /** Asked again in the same review after a miss: for the practice, and not counted. */
  again?: boolean;
}

interface Run {
  steps: Step[];
  /** When it was begun: which review this is. */
  began: number;
  at: number;
  /** Words asked, and those recalled at the first try. */
  of: number;
  right: number;
  seconds: number;
  since: number;
  /** How the answer just given was judged, until Next is pressed. */
  verdict: { how: Verdict; given: string } | null;
}

function WordsPart({ log, course, today }: { log: LanguageData; course: Course; today: string }) {
  const queue = useMemo(() => queueOf(log, course, today), [log, course, today]);
  const [run, setRun] = useState<Run | null>(null);
  const [answer, setAnswer] = useState('');
  const [kept, setKept] = useState<string | null>(null);
  const [aloud, setAloud] = useKept('aloud', true);
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef<Run | null>(null);
  latest.current = run;

  const speak = (word: Word) => aloud && say(word.there, course.voice);

  /** Put a review in the record, once. */
  const saved = useRef(0);
  const keep = (ended: Run | null) => {
    if (!ended || ended.of === 0 || saved.current === ended.began) return;
    saved.current = ended.began;
    void languageLog.add({ kind: 'review', seconds: Math.max(1, Math.round(ended.seconds + Math.min(STEP_MOST_SECONDS, (Date.now() - ended.since) / 1000))), of: ended.of, right: ended.right });
  };

  /** Keep what the review came to. */
  const finish = (ended: Run | null) => {
    if (!ended) return;
    keep(ended);
    setKept(ended.of > 0 ? `${count(ended.of, 'word', 'words')} reviewed, ${ended.right} recalled at the first try. Kept in your progress.` : null);
    setRun(null);
    setAnswer('');
    hush();
  };

  /* Closing the screen half way keeps what was done, and so does closing the page. */
  useEffect(() => {
    const leave = () => keep(latest.current);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
      hush();
    };
  }, []);

  const begin = (steps: Step[]) => {
    if (steps.length === 0) return;
    setKept(null);
    setAnswer('');
    setRun({ steps, began: Date.now(), at: 0, of: 0, right: 0, seconds: 0, since: Date.now(), verdict: null });
    if (steps[0].kind === 'meet') speak(steps[0].word);
  };

  const start = () => begin([...queue.due.map((word): Step => ({ word, kind: 'ask' })), ...queue.fresh.map((word): Step => ({ word, kind: 'meet' }))]);

  /** Past the day's number: more new words, or, when every word has been met, the ones that come due soonest. */
  const more = () => {
    const all = wordsFor(log, course);
    const unmet = all.filter((word) => !log.cards[word.id]).slice(0, MORE);
    if (unmet.length > 0) return begin(unmet.map((word): Step => ({ word, kind: 'meet' })));
    begin(
      all
        .filter((word) => log.cards[word.id])
        .sort((a, b) => log.cards[a.id].due.localeCompare(log.cards[b.id].due))
        .slice(0, MORE)
        .map((word): Step => ({ word, kind: 'ask' })),
    );
  };

  /** On to the next step, or the end. */
  const advance = (from: Run, steps = from.steps) => {
    const next: Run = { ...from, steps, at: from.at + 1, verdict: null, seconds: from.seconds + Math.min(STEP_MOST_SECONDS, (Date.now() - from.since) / 1000), since: Date.now() };
    setAnswer('');
    if (next.at >= steps.length) return finish(next);
    setRun(next);
    if (steps[next.at].kind === 'meet') speak(steps[next.at].word);
  };

  const step = run?.steps[run.at];

  const check = (given: string) => {
    if (!run || !step || run.verdict) return;
    const how = judge(given, step.word);
    const first = !step.again;
    if (first) void languageLog.recall(step.word.id, how !== 'wrong');
    /* A word missed is asked once more before the review ends. */
    const steps = how === 'wrong' ? [...run.steps, { word: step.word, kind: 'ask' as const, again: true }] : run.steps;
    setRun({ ...run, steps, of: run.of + (first ? 1 : 0), right: run.right + (first && how !== 'wrong' ? 1 : 0), verdict: { how, given } });
    speak(step.word);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!run || !step) return;
    /* A new word, once looked at, is asked for at the end of the review. */
    if (step.kind === 'meet') advance(run, [...run.steps, { word: step.word, kind: 'ask' }]);
    else if (run.verdict) advance(run);
    else check(answer);
  };

  /** Put a letter the keyboard lacks where the cursor is. */
  const insert = (mark: string) => {
    const input = field.current;
    const [from, to] = [input?.selectionStart ?? answer.length, input?.selectionEnd ?? answer.length];
    setAnswer(answer.slice(0, from) + mark + answer.slice(to));
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(from + 1, from + 1);
    });
  };

  const waiting = queue.due.length + queue.fresh.length;
  const metAll = wordsFor(log, course).every((word) => log.cards[word.id]);

  return (
    <section className="words" aria-label={WORDS.name} data-id={WORDS.id} data-region="">
      <div className="head">
        <h3>Words</h3>
        {run ? (
          <button className="go" aria-pressed="true" data-control="language-review-go" onClick={() => finish(run)}>
            Stop
          </button>
        ) : (
          <button className="go" aria-pressed="false" data-control="language-review-go" disabled={waiting === 0} onClick={start}>
            {waiting === 0 ? 'Nothing due' : `Review ${waiting}`}
          </button>
        )}
      </div>

      {!run && (
        <>
          <p className="quiet">
            {waiting === 0
              ? 'Every word due today has been recalled. The next ones come back by themselves on their day.'
              : `The English is shown and you type the ${course.name} from memory. A word you recall comes back further off each time; one you miss comes back tomorrow.`}
          </p>
          {kept && (
            <p className="kept" role="status">
              {kept}
            </p>
          )}
          <div className="row">
            <button className="plain" data-control="language-review-more" onClick={more}>
              {metAll ? `Review ${MORE} early` : `Practise ${MORE} more new words`}
            </button>
            <label className="tick">
              <input type="checkbox" checked={aloud} data-control="language-aloud" onChange={(event) => setAloud(event.target.checked)} />
              Say each word aloud
            </label>
          </div>
        </>
      )}

      {run && step && (
        <form className="card" onSubmit={submit} data-kind={step.kind} data-word={step.word.id}>
          <span className="count" aria-live="polite">
            {Math.min(run.at + 1, run.steps.length)} of {run.steps.length} · {step.word.theme}
          </span>

          {step.kind === 'meet' ? (
            <>
              <span className="label">A new word</span>
              <p className="there" lang={course.id}>
                {step.word.there}
              </p>
              <p className="here">{step.word.here}</p>
              <div className="row">
                <button type="button" className="plain" data-control="language-hear" onClick={() => say(step.word.there, course.voice)}>
                  Hear it
                </button>
                <button type="submit" className="go" data-control="language-next" autoFocus>
                  Got it
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="label">{step.again ? `Once more: the ${course.name} for` : `The ${course.name} for`}</span>
              <p className="here asked">{step.word.here}</p>
              {!run.verdict ? (
                <>
                  <input
                    ref={field}
                    type="text"
                    value={answer}
                    lang={course.id}
                    aria-label={`The ${course.name} for ${step.word.here}`}
                    data-control="language-answer"
                    autoFocus
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setAnswer(event.target.value)}
                  />
                  <div className="marks" role="group" aria-label="Letters and marks">
                    {MARKS.map((mark) => (
                      <button type="button" key={mark} aria-label={`Type ${mark}`} onClick={() => insert(mark)}>
                        {mark}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <button type="submit" className="go" data-control="language-check" disabled={!answer.trim()}>
                      Check
                    </button>
                    <button type="button" className="plain" data-control="language-show" onClick={() => check('')}>
                      Show me
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="verdict" role="status" data-how={run.verdict.how}>
                    {run.verdict.how === 'right' ? 'Right.' : run.verdict.how === 'accent' ? 'Right, but mind the accents:' : run.verdict.given ? 'Not quite. It is:' : 'It is:'}{' '}
                    <strong lang={course.id}>{step.word.there}</strong>
                    {run.verdict.how === 'wrong' && run.verdict.given && (
                      <small>
                        You typed <span lang={course.id}>{run.verdict.given}</span>. It comes up once more before the end.
                      </small>
                    )}
                  </p>
                  <div className="row">
                    <button type="button" className="plain" data-control="language-hear" onClick={() => say(step.word.there, course.voice)}>
                      Hear it
                    </button>
                    <button type="submit" className="go" data-control="language-next" autoFocus>
                      {run.at + 1 >= run.steps.length ? 'Finish' : 'Next'}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </form>
      )}
    </section>
  );
}

function ListenPart({ log, course }: { log: LanguageData; course: Course }) {
  const heard = useMemo(() => new Set(log.sessions.filter((entry) => entry.kind === 'listen').map((entry) => entry.passage)), [log.sessions]);
  const offered = useMemo(() => {
    const levels = levelsUpTo(log.level);
    /* The learner's own level first, then the easier ones. */
    return [...course.passages.filter((passage) => passage.level === log.level), ...course.passages.filter((passage) => passage.level !== log.level && levels.includes(passage.level))];
  }, [course, log.level]);
  /* The first not yet heard is the one offered, and it stays in hand once heard: the next is the user's to choose. */
  const [picked, setPicked] = useState(() => (offered.find((entry) => !heard.has(entry.id)) ?? offered[0]).id);
  const passage: Passage = offered.find((entry) => entry.id === picked) ?? offered[0];
  const [line, setLine] = useState<number | null>(null);
  const [through, setThrough] = useState(false);
  const [text, setText] = useState(false);
  const [meaning, setMeaning] = useState(false);
  const [slow, setSlow] = useKept('slow', false);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [kept, setKept] = useState<string | null>(null);
  const reader = useReader(course.voice);
  /* What is under way: stopped by a new press, a change of passage, or the screen closing. */
  const playing = useRef<{ stop(): void } | null>(null);
  const visit = useRef({ passage: passage.id, since: 0, played: false, logged: false });

  /** Keep a passage that was heard through but whose questions were left. */
  const leave = () => {
    const was = visit.current;
    if (was.played && !was.logged) void languageLog.add({ kind: 'listen', seconds: Math.min(900, Math.max(1, Math.round((Date.now() - was.since) / 1000))), passage: was.passage });
    was.logged = true;
  };

  const stop = () => {
    playing.current?.stop();
    playing.current = null;
    setLine(null);
  };

  /* A different passage starts afresh. */
  useEffect(() => {
    visit.current = { passage: passage.id, since: 0, played: false, logged: false };
    setThrough(false);
    setText(false);
    setMeaning(false);
    setAnswers({});
    return () => {
      playing.current?.stop();
      playing.current = null;
      leave();
    };
  }, [passage.id]);

  /** Read the passage from a sentence on, or one sentence only. */
  const play = (from = 0, only = false) => {
    playing.current?.stop();
    if (!visit.current.since) visit.current.since = Date.now();
    let stopped = false;
    let saying: { stop(): void } | null = null;
    const release = holdTalk();
    const me = {
      stop() {
        stopped = true;
        saying?.stop();
        release();
      },
    };
    playing.current = me;
    void (async () => {
      for (let at = from; at < (only ? from + 1 : passage.lines.length) && !stopped; at++) {
        setLine(at);
        const one = say(passage.lines[at], course.voice, slow);
        saying = one;
        await one.done;
        if (!stopped && !only) await new Promise((resolve) => setTimeout(resolve, slow ? 700 : 350));
      }
      if (stopped) return;
      release();
      if (playing.current === me) playing.current = null;
      setLine(null);
      if (!only) {
        visit.current.played = true;
        setThrough(true);
      }
    })();
  };

  const choose = (question: number, choice: number) => {
    if (answers[question] !== undefined) return;
    const next = { ...answers, [question]: choice };
    setAnswers(next);
    if (Object.keys(next).length < passage.questions.length || visit.current.logged) return;
    const right = passage.questions.filter((asked, index) => next[index] === asked.right).length;
    visit.current.logged = true;
    void languageLog.add({ kind: 'listen', seconds: Math.min(900, Math.max(1, Math.round((Date.now() - (visit.current.since || Date.now())) / 1000))), passage: passage.id, of: passage.questions.length, right });
    setKept(`${right} of ${passage.questions.length} right on "${passage.title}". Kept in your progress.`);
  };

  const asking = through || text || heard.has(passage.id);

  return (
    <section className="listen" aria-label={LISTEN.name} data-id={LISTEN.id} data-region="">
      <div className="head">
        <h3>Listening</h3>
        <button className="go" aria-pressed={line !== null} data-control="language-listen-go" onClick={() => (line !== null ? stop() : play())}>
          {line !== null ? 'Stop' : through ? 'Play again' : 'Play'}
        </button>
      </div>
      <div className="row">
        <label>
          Passage
          <select
            value={passage.id}
            data-control="language-passage"
            onChange={(event) => {
              stop();
              setKept(null);
              setPicked(event.target.value);
            }}
          >
            {offered.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title} · {levelName(entry.level)}
                {heard.has(entry.id) ? ' · heard' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="tick">
          <input type="checkbox" checked={slow} data-control="language-slow" onChange={(event) => setSlow(event.target.checked)} />
          Slower
        </label>
      </div>
      <p className="quiet" aria-live="polite" data-line={line ?? undefined}>
        {line !== null
          ? `Sentence ${line + 1} of ${passage.lines.length}`
          : reader === 'none'
            ? `This device has no ${course.name} voice, so its usual voice reads, which may sound wrong. A phone, or Chrome or Edge on a computer, usually has one.`
            : reader === 'hosted'
              ? `This device has no ${course.name} voice, so ${ASSISTANT_NAME}'s own voice reads the passage.`
              : `Listen first with the text hidden, then again with it. ${count(passage.lines.length, 'sentence', 'sentences')}.`}
      </p>
      <div className="row">
        <button className="plain" aria-pressed={text} data-control="language-text" onClick={() => setText(!text)}>
          {text ? 'Hide the text' : 'Show the text'}
        </button>
        {text && (
          <button className="plain" aria-pressed={meaning} data-control="language-meaning" onClick={() => setMeaning(!meaning)}>
            {meaning ? 'Hide the English' : 'Show the English'}
          </button>
        )}
      </div>
      {text && (
        <ol className="lines">
          {passage.lines.map((said, index) => (
            <li key={index} data-now={line === index || undefined}>
              <button type="button" aria-label={`Hear sentence ${index + 1}`} title="Hear this sentence" onClick={() => play(index, true)}>
                ▶
              </button>
              <span>
                <span lang={course.id}>{said}</span>
                {meaning && <small>{passage.meaning[index]}</small>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {asking && (
        <div className="questions">
          {passage.questions.map((asked, index) => (
            <fieldset key={`${passage.id}-${index}`} data-answered={answers[index] !== undefined || undefined}>
              <legend>{asked.ask}</legend>
              {asked.choices.map((choice, at) => (
                <button
                  type="button"
                  key={choice}
                  aria-pressed={answers[index] === at}
                  disabled={answers[index] !== undefined}
                  data-right={(answers[index] !== undefined && at === asked.right) || undefined}
                  data-wrong={(answers[index] === at && at !== asked.right) || undefined}
                  onClick={() => choose(index, at)}
                >
                  {choice}
                  {answers[index] !== undefined && at === asked.right && <span className="mark"> ✓</span>}
                  {answers[index] === at && at !== asked.right && <span className="mark"> ✗</span>}
                </button>
              ))}
            </fieldset>
          ))}
        </div>
      )}
      {kept && (
        <p className="kept" role="status">
          {kept}
        </p>
      )}
    </section>
  );
}

function TalkPart({ log, course }: { log: LanguageData; course: Course }) {
  const practising = useSyncExternalStore(hearing.subscribe, hearing.get);
  const latest = log.corrections.slice(-5).reverse();
  /* The talking is the assistant's: it is asked in words, as if the user had asked, and answers on the main page. */
  const begin = () => {
    session.showLanguage(false);
    void ask(`Let's practise speaking ${course.name} now.`);
  };
  const end = () => {
    hearing.set(null);
    session.showLanguage(false);
    void ask(`That is enough ${course.name} practice for now. Back to my own language.`);
  };
  return (
    <section className="talk" aria-label={TALK.name} data-id={TALK.id} data-region="">
      <div className="head">
        <h3>Talking</h3>
        {practising ? (
          <button className="go" aria-pressed="true" data-control="language-talk-go" onClick={end}>
            End the practice
          </button>
        ) : (
          <button className="go" aria-pressed="false" data-control="language-talk-go" onClick={begin}>
            Talk with {ASSISTANT_NAME}
          </button>
        )}
      </div>
      <p className="quiet">
        {practising
          ? `A practice is under way: the microphone is listening for ${course.name}, so your own language is not made out until it ends.`
          : `${ASSISTANT_NAME} talks with you in ${course.name} at your level, puts a mistake right as you go, and keeps what is worth remembering. You can also just ask for it. While it lasts, the microphone listens for ${course.name}.`}
      </p>
      {latest.length > 0 && (
        <>
          <span className="label">Put right lately</span>
          <ul className="corrections">
            {latest.map((entry) => (
              <li key={entry.at + entry.said}>
                <span className="said" lang={course.id}>
                  {entry.said}
                </span>
                <span className="better" lang={course.id}>
                  {entry.better}
                </span>
                {entry.why && <small>{entry.why}</small>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Progress({ log, course, today }: { log: LanguageData; course: Course; today: string }) {
  const now = languageNow(log, course, today);
  const all = now.known + now.learning + now.unmet;
  const byDay = new Map<string, number>();
  for (const entry of log.sessions) byDay.set(entry.day, (byDay.get(entry.day) ?? 0) + entry.seconds);
  const days = Array.from({ length: DAYS_SHOWN }, (_, index) => {
    const day = dayAfter(today, -(DAYS_SHOWN - 1 - index));
    return { day, minutes: Math.round((byDay.get(day) ?? 0) / 60) };
  });
  const top = Math.max(5, ...days.map((day) => day.minutes));
  const [width, height, step] = [280, 70, 20];
  const tall = (minutes: number) => (minutes / top) * (height - 8);
  const stages = [
    { name: 'Known', value: now.known, key: 'known' },
    { name: 'Being learned', value: now.learning, key: 'learning' },
    { name: 'Not yet met', value: now.unmet, key: 'unmet' },
  ];
  return (
    <section className="progress" aria-label={PROGRESS.name} data-id={PROGRESS.id} data-region="">
      <h3>Progress</h3>
      <span className="label">
        {count(all, 'word', 'words')} at the {levelName(log.level).toLowerCase()} level
      </span>
      <div className="stages" role="img" aria-label={stages.map((stage) => `${stage.name}: ${stage.value}`).join(', ')}>
        {stages
          .filter((stage) => stage.value > 0)
          .map((stage) => (
            <i key={stage.key} data-stage={stage.key} style={{ flexGrow: stage.value }} title={`${stage.name}: ${stage.value}`} />
          ))}
      </div>
      <ul className="legend">
        {stages.map((stage) => (
          <li key={stage.key} data-stage={stage.key}>
            <i />
            <strong>{stage.value}</strong> {stage.name.toLowerCase()}
          </li>
        ))}
      </ul>
      {log.sessions.length === 0 ? (
        <p className="quiet">Nothing practised yet. Each review, passage and conversation is kept and shown here. A day counts as practised from {COUNTS_FROM_MINUTES} minutes.</p>
      ) : (
        <>
          <span className="label">Minutes a day, last {DAYS_SHOWN} days</span>
          <svg className="days" viewBox={`0 0 ${width} ${height + 14}`} role="img" aria-label={`Minutes practised on each of the last ${DAYS_SHOWN} days: ${days.map((day) => `${shortDay(day.day)} ${day.minutes}`).join(', ')}`}>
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
          </svg>
          <span className="label">Latest</span>
          <ul className="sessions">
            {log.sessions
              .slice(-5)
              .reverse()
              .map((entry) => (
                <li key={entry.id}>
                  <span>{entry.day === today ? 'Today' : shortDay(entry.day)}</span>
                  {sessionWords(entry, course).replace(/^./, (first) => first.toUpperCase())}
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The language coach: words to recall, passages to listen to, talking with the assistant, and how it is going. */
export function Language() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().language);
  const { shown, leaving } = usePresence(open);
  const log = useSyncExternalStore(languageLog.subscribe, languageLog.get);
  const today = dayKey();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showLanguage(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;
  const course = courseOf(log?.course ?? '');

  return (
    <div className="history health language" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Language" onClick={() => session.showLanguage(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Language</h2>
          <span className="course">{course.name}</span>
          <span className="spacer" />
          <button aria-label="Close language" title="Close" onClick={() => session.showLanguage(false)}>
            ×
          </button>
        </header>
        <div className="history-body">
          {!log ? (
            <p className="hint">Looking it up…</p>
          ) : (
            <>
              <Today log={log} course={course} today={today} />
              <div className="pair">
                <WordsPart log={log} course={course} today={today} />
                {/* A change of level starts the listening afresh, at that level's passages. */}
                <ListenPart key={log.level} log={log} course={course} />
              </div>
              <TalkPart log={log} course={course} />
              <Progress log={log} course={course} today={today} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
