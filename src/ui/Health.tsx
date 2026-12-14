import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { ASSISTANT_NAME } from '../config';
import { health } from '../core/health';
import { dayKey, type Health as HealthData, type HealthProfile } from '../core/items';
import { knowledge, listOf } from '../core/knowledge';
import { session } from '../core/session';
import { ADHERENCE_DAYS, adherence, bmiWord, cardioDays, cardioDayWords, dayAfter, entriesOf, entryWords, gymWeek, muscleGlow, vitality, vitalityWord, weightNow, type CardioDay } from '../core/vitality';
import { BodyMap } from './BodyMap';
import { usePresence } from './motion';

const shortDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const longDay = (day: string, today: string) =>
  day === today ? 'Today' : day === dayAfter(today, -1) ? 'Yesterday' : new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEK_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** The most days of cardio the charts show: the first, which everything is measured against, and the latest ones. */
const DAYS_SHOWN = 12;

/** A bar filled to a share of its length, with the figure beside it in words. */
function Meter({ share, label }: { share: number; label: string }) {
  return (
    <span className="meter" role="img" aria-label={label}>
      <i style={{ width: `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%` }} />
    </span>
  );
}

/** A number in the profile that is saved when the box is left or Enter is pressed. An empty box clears it where that is allowed. */
function Figure({ label, unit, value, least, most, step, clears, save }: { label: string; unit: string; value?: number; least: number; most: number; step: number; clears?: boolean; save: (value: number | null) => void }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => setText(value === undefined ? '' : String(value)), [value]);
  const commit = () => {
    const typed = text.trim();
    if (typed === '') return clears && value !== undefined ? save(null) : setText(value === undefined ? '' : String(value));
    const number = Number(typed);
    if (!Number.isFinite(number) || number < least || number > most) return setText(value === undefined ? '' : String(value));
    if (number !== value) save(number);
  };
  return (
    <label>
      <span>{label}</span>
      <input type="number" inputMode="decimal" min={least} max={most} step={step} value={text} placeholder="–" onChange={(event) => setText(event.target.value)} onBlur={commit} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
      <small>{unit}</small>
    </label>
  );
}

/** A column standing on `foot` and reaching up to `head`, its top corners rounded when it is the top of its stack. */
const column = (x: number, width: number, foot: number, head: number, rounded: boolean) => {
  const r = rounded ? Math.min(4, (foot - head) / 2, width / 2) : 0;
  return `M${x - width / 2} ${foot} V${head + r} Q${x - width / 2} ${head} ${x - width / 2 + r} ${head} H${x + width / 2 - r} Q${x + width / 2} ${head} ${x + width / 2} ${head + r} V${foot} Z`;
};

/**
 * One measure of the days of cardio, drawn as columns or as a line. Both
 * charts share the day that is pointed at. A column can be in two parts: the
 * running at the foot, solid, where it can be read against the first run, and
 * the walking above it, lighter.
 */
function CardioChart({ title, unit, days, value, solid, start, as, hover, setHover }: { title: string; unit: string; days: CardioDay[]; value: (day: CardioDay) => number | undefined; solid?: (day: CardioDay) => number; start?: number; as: 'columns' | 'line'; hover: number | null; setHover: (index: number | null) => void }) {
  /* Drawn at about the size it is shown, so that the lettering is neither shrunk nor blown up. */
  const W = 250;
  const H = 150;
  const left = 26;
  const right = 50;
  const top = 16;
  const bottom = 24;
  const values = days.map(value);
  const known = values.filter((entry): entry is number => entry !== undefined);
  if (known.length === 0) return null;
  let min = 0;
  let max: number;
  if (as === 'columns') {
    /* Columns stand on zero, and the scale ends at a round figure at or above the tallest. */
    const rough = Math.max(...known) * 1.15;
    const unitStep = 10 ** Math.floor(Math.log10(rough));
    max = [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].map((times) => times * unitStep).find((mark) => mark >= rough) ?? rough;
  } else {
    /* A line shows change, so its scale closes in on the values: whole numbers either side, an even span so the middle mark is whole too. */
    min = Math.max(0, Math.floor(Math.min(...known) - 0.5));
    max = Math.ceil(Math.max(...known) + 0.5);
    if ((max - min) % 2) max++;
  }
  const slot = (W - left - right) / days.length;
  const cx = (index: number) => left + slot * (index + 0.5);
  const y = (amount: number) => top + (H - top - bottom) * (1 - (amount - min) / (max - min));
  const lastIndex = values.reduce<number>((found, entry, index) => (entry === undefined ? found : index), -1);
  const width = Math.min(24, slot - 2);
  const points = values.map((entry, index) => (entry === undefined ? null : ([cx(index), y(entry)] as const)));
  const shown = hover !== null && values[hover] !== undefined ? hover : null;
  return (
    <figure className="chart">
      <figcaption>
        {title} <small>{unit}</small>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} for each day of cardio: ${days.map((day, index) => `${shortDay(day.day)} ${values[index] ?? 'not given'}`).join(', ')}`} onPointerLeave={() => setHover(null)}>
        {[min, (min + max) / 2, max].map((mark) => (
          <g key={mark}>
            <line className={mark === 0 ? 'base' : 'grid'} x1={left} x2={W - right} y1={y(mark)} y2={y(mark)} />
            <text className="tick" x={left - 6} y={y(mark) + 3.5} textAnchor="end">
              {mark}
            </text>
          </g>
        ))}
        {as === 'columns'
          ? points.map((point, index) => {
              if (!point) return null;
              const whole = values[index]!;
              const firm = Math.min(whole, solid ? solid(days[index]) : whole);
              /* A gap the colour of the surface keeps the two parts apart. */
              const gap = firm > 0 && firm < whole ? 2 : 0;
              return (
                <g key={index} data-on={shown === index || undefined}>
                  {firm > 0 && <path className="mark" d={column(point[0], width, y(0), y(firm), firm === whole)} />}
                  {firm < whole && y(firm) - gap > point[1] && <path className="mark rest" d={column(point[0], width - 1.5, y(firm) - gap - (firm > 0 ? 0 : 0.75), point[1] + 0.75, true)} />}
                </g>
              );
            })
          : [
              <polyline key="line" className="line" points={points.filter(Boolean).map((point) => point!.join(',')).join(' ')} />,
              ...points.map((point, index) => point && <circle key={index} className="dot" data-on={shown === index || undefined} cx={point[0]} cy={point[1]} r={4.5} />),
            ]}
        {/* Over the marks, so that it can be read where a column crosses it. */}
        {start !== undefined && days.length > 1 && (
          <g>
            <line className="reference" x1={left} x2={W - right} y1={y(start)} y2={y(start)} />
            <text className="tick" x={W - right + 5} y={y(start) + 3.5}>
              Start {start}
            </text>
          </g>
        )}
        {/* The latest value is written out; the rest are read off the scale or by pointing. */}
        {lastIndex >= 0 && shown === null && (
          <text className="value" x={points[lastIndex]![0]} y={points[lastIndex]![1] - 8} textAnchor="middle">
            {values[lastIndex]}
          </text>
        )}
        {shown !== null && (
          <text className="value" x={points[shown]![0]} y={points[shown]![1] - 8} textAnchor="middle">
            {values[shown]}
          </text>
        )}
        <text className="tick" x={cx(0)} y={H - 6} textAnchor="middle">
          {shortDay(days[0].day)}
        </text>
        {days.length > 1 && (
          <text className="tick" x={cx(days.length - 1)} y={H - 6} textAnchor="middle">
            {shortDay(days.at(-1)!.day)}
          </text>
        )}
        {days.map((_, index) => (
          <rect key={index} className="hit" x={left + slot * index} y={top} width={slot} height={H - top - bottom} onPointerEnter={() => setHover(index)} onPointerDown={() => setHover(index)} />
        ))}
      </svg>
    </figure>
  );
}

/** The weights as a small line, the latest marked. */
function WeightLine({ weights }: { weights: { day: string; kg: number }[] }) {
  if (weights.length < 2) return null;
  const W = 150;
  const H = 40;
  const low = Math.min(...weights.map((entry) => entry.kg));
  const span = Math.max(...weights.map((entry) => entry.kg)) - low || 1;
  const point = (entry: { kg: number }, index: number) => [6 + ((W - 12) * index) / (weights.length - 1), 6 + (H - 12) * (1 - (entry.kg - low) / span)] as const;
  const last = point(weights.at(-1)!, weights.length - 1);
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weight from ${weights[0].kg} kg on ${shortDay(weights[0].day)} to ${weights.at(-1)!.kg} kg on ${shortDay(weights.at(-1)!.day)}`}>
      <polyline points={weights.map((entry, index) => point(entry, index).join(',')).join(' ')} />
      <circle cx={last[0]} cy={last[1]} r={4} />
    </svg>
  );
}

function Profile({ data, today }: { data: HealthData; today: string }) {
  const [kg, setKg] = useState('');
  const [condition, setCondition] = useState('');
  const [trouble, setTrouble] = useState<string | null>(null);
  const { profile } = data;
  const weight = weightNow(data);
  const weights = entriesOf(data, 'weight').slice(-12);
  const send = async (work: Promise<string | null>) => setTrouble(await work);
  const set = (patch: { [Key in keyof HealthProfile]?: HealthProfile[Key] | null }) => void send(health.setProfile(patch));
  const logWeight = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(kg);
    if (!kg.trim() || !Number.isFinite(value)) return;
    setKg('');
    void send(health.logWeight(value));
  };
  const addCondition = (event: FormEvent) => {
    event.preventDefault();
    const name = condition.trim();
    if (!name) return;
    setCondition('');
    set({ conditions: [...profile.conditions, name] });
  };
  const change = weight?.change;
  return (
    <section className="profile" aria-label="Profile" data-id="health-profile" data-region="">
      <h3>Profile</h3>
      <div className="weight">
        <div>
          <span className="label">Weight</span>
          <strong>{weight ? `${weight.kg} kg` : '–'}</strong>
          {weight && (
            <>
              <small>{longDay(weight.day, today)}</small>
              {change && <small>{change.kg === 0 ? `Unchanged in ${change.days} days` : `${change.kg > 0 ? '▲' : '▼'} ${Math.abs(change.kg)} kg in ${change.days} days`}</small>}
            </>
          )}
        </div>
        <WeightLine weights={weights} />
        <div>
          <span className="label">BMI</span>
          <strong>{weight?.bmi ?? '–'}</strong>
          <small>{weight?.bmi ? bmiWord(weight.bmi) : weight ? 'needs your height' : 'needs a weight and your height'}</small>
        </div>
      </div>
      <div className="figures">
        <Figure label="Height" unit="cm" value={profile.heightCm} least={80} most={250} step={0.5} clears save={(heightCm) => set({ heightCm })} />
        <Figure label="Goal weight" unit="kg" value={profile.goalKg} least={20} most={400} step={0.5} clears save={(goalKg) => set({ goalKg })} />
        <Figure label="Training" unit="days a week" value={profile.gymTarget} least={1} most={7} step={1} save={(gymTarget) => gymTarget !== null && set({ gymTarget })} />
        <Figure label="Cardio" unit="days a week" value={profile.cardioTarget} least={0} most={7} step={1} save={(cardioTarget) => cardioTarget !== null && set({ cardioTarget })} />
      </div>
      <div className="conditions">
        <span className="label">Conditions</span>
        {profile.conditions.length === 0 && <small>None given.</small>}
        {profile.conditions.map((name) => (
          <span className="chip" key={name}>
            {name}
            <button aria-label={`Remove ${name}`} title="Remove" onClick={() => set({ conditions: profile.conditions.filter((other) => other !== name) })}>
              ×
            </button>
          </span>
        ))}
        <form onSubmit={addCondition}>
          <input value={condition} onChange={(event) => setCondition(event.target.value)} placeholder="Add one" aria-label="A condition to add" maxLength={80} />
        </form>
      </div>
      <form className="log-weight" onSubmit={logWeight}>
        <input type="number" inputMode="decimal" min={20} max={400} step={0.1} value={kg} onChange={(event) => setKg(event.target.value)} placeholder="Today's weight, kg" aria-label="Today's weight in kilograms" />
        <button type="submit" disabled={!kg.trim()}>
          Log weight
        </button>
      </form>
      {trouble && (
        <p className="trouble" role="alert">
          {trouble}
        </p>
      )}
    </section>
  );
}

/** The user's health at a glance: a score, their profile, medications, training, cardio and a body map. */
export function Health() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().health);
  const { shown, leaving } = usePresence(open);
  const data = useSyncExternalStore(health.subscribe, health.get);
  const items = useSyncExternalStore(knowledge.subscribe, knowledge.getItems);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showHealth(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  const today = dayKey();
  const medications = listOf('medication', items);
  const score = data && vitality(data, medications, today);
  const week = data && gymWeek(data, today);
  const taken = data ? adherence(data, medications, today) : [];
  const all = data ? cardioDays(data) : [];
  /* The first day is what the others are measured against, so it stays in view however many there are. */
  const active = all.length > DAYS_SHOWN ? [all[0], ...all.slice(1 - DAYS_SHOWN)] : all;
  const pointed = hover !== null ? active[hover] : undefined;
  /* The runs are measured against the first day that had one; with no runs at all, the days are measured by their minutes. */
  const firstRun = all.find((day) => day.runMinutes > 0);
  const walked = active.some((day) => day.minutes > day.runMinutes);
  const recent = data ? [...data.entries].reverse().slice(0, 12) : [];

  return (
    <div className="history health" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Health" onClick={() => session.showHealth(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Health</h2>
          <span className="spacer" />
          <button aria-label="Close health" title="Close" onClick={() => session.showHealth(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {!data || !score || !week ? (
            <p className="hint">Looking it up…</p>
          ) : (
            <>
              <section className="vitality" aria-label="Vitality" data-id="health-vitality" data-region="">
                <div className="score">
                  <span className="label">Vitality</span>
                  <strong>
                    {score.score ?? '–'}
                    {score.score !== null && <small> of 100</small>}
                  </strong>
                  <Meter share={(score.score ?? 0) / 100} label={score.score === null ? 'No score yet' : `${score.score} of 100`} />
                  <em>{score.score === null ? `Nothing to go on yet. Tell ${ASSISTANT_NAME} about a workout, a run or your weight.` : vitalityWord(score.score)}</em>
                </div>
                <ul>
                  {score.parts.map((part) => (
                    <li key={part.key} data-part={part.key}>
                      <span>{part.label}</span>
                      <Meter share={(part.score ?? 0) / 100} label={part.score === null ? `${part.label}: not counted yet` : `${part.label}: ${part.score} of 100`} />
                      <b>{part.score ?? '–'}</b>
                      <small>{part.why}</small>
                    </li>
                  ))}
                </ul>
              </section>

              <div className="pair">
                <Profile data={data} today={today} />

                <section className="medications" aria-label="Medications" data-id="health-medications" data-region="">
                  <h3>Medications, last {ADHERENCE_DAYS} days</h3>
                  {taken.length === 0 && <p className="quiet">None on the board. Add your daily medications to the Medication card and they are counted here.</p>}
                  <ul>
                    {taken.map((entry) => (
                      <li key={entry.id} data-medication={entry.id}>
                        <span>{entry.name}</span>
                        <span className="days" role="img" aria-label={entry.of ? `Taken on ${entry.taken} of ${entry.of} days` : 'Counted from tomorrow'}>
                          {entry.days.map((day, index) => (
                            <i key={index} data-day={day === null ? 'none' : day ? 'taken' : 'missed'} title={`${longDay(dayAfter(today, index - ADHERENCE_DAYS + 1), today)}: ${day === null ? 'not counted' : day ? 'taken' : 'missed'}`} />
                          ))}
                        </span>
                        <b>{entry.of ? `${entry.taken} of ${entry.of}` : '–'}</b>
                      </li>
                    ))}
                  </ul>
                  {taken.length > 0 && <p className="quiet">Counted from the day each was first tracked here. Today counts once it is ticked.</p>}
                </section>
              </div>

              <div className="pair">
                <section className="training" aria-label="Training and cardio">
                  {/* Two parts in one panel, each with a name of its own. */}
                  <div role="group" aria-labelledby="health-training-name" data-id="health-training" data-region="">
                  <h3 id="health-training-name">Training this week</h3>
                  <div className="progress">
                    <Meter share={week.done / week.target} label={`${week.done} of ${week.target} days`} />
                    <b>
                      {week.done} of {week.target} days
                    </b>
                  </div>
                  <ol className="week">
                    {week.days.map((trained, index) => (
                      <li key={index} data-trained={trained || undefined} data-today={index === week.today || undefined} title={`${WEEK_NAMES[index]}: ${trained ? 'trained' : index > week.today ? 'still to come' : 'no training logged'}`}>
                        <i />
                        {WEEK[index]}
                      </li>
                    ))}
                  </ol>
                  </div>
                  <div role="group" aria-labelledby="health-cardio-name" data-id="health-cardio" data-region="">
                  <h3 id="health-cardio-name">Cardio</h3>
                  {active.length === 0 ? (
                    <p className="quiet">No cardio logged yet. The first day of it becomes the baseline the rest are measured against.</p>
                  ) : (
                    <>
                      <div className="charts">
                        <CardioChart title="Minutes" unit="a day" days={active} value={(day) => day.minutes} solid={firstRun ? (day) => day.runMinutes : undefined} start={firstRun ? firstRun.runMinutes : all[0].minutes} as="columns" hover={hover} setHover={setHover} />
                        <CardioChart title="Speed" unit="km/h, running" days={active} value={(day) => day.speed} start={firstRun?.speed} as="line" hover={hover} setHover={setHover} />
                      </div>
                      {firstRun && walked && (
                        <p className="legend">
                          <span>
                            <i /> Running
                          </span>
                          <span>
                            <i className="rest" /> Walking and the rest
                          </span>
                        </p>
                      )}
                      <p className="quiet" aria-live="polite">
                        {pointed
                          ? `${longDay(pointed.day, today)}: ${cardioDayWords(pointed)}.`
                          : all.length === 1
                            ? `One day of cardio so far, ${shortDay(all[0].day)}: ${cardioDayWords(all[0])}. It is the baseline.`
                            : `${all.length} days of cardio since ${shortDay(all[0].day)}. Point at one for its figures.`}
                      </p>
                    </>
                  )}
                  </div>
                </section>

                <section className="muscles" aria-label="Muscles trained lately" data-id="health-muscles" data-region="">
                  <h3>Trained lately</h3>
                  <BodyMap glow={muscleGlow(data, today)} />
                </section>
              </div>

              <section className="log" aria-label="Latest entries" data-id="health-entries" data-region="">
                <h3>Latest entries</h3>
                {recent.length === 0 ? (
                  <p className="quiet">
                    Nothing logged yet. Say it to {ASSISTANT_NAME} as you would to a friend: "chest and triceps today, ran 10 minutes", "I weighed 74 this morning".
                  </p>
                ) : (
                  <ul>
                    {recent.map((entry) => (
                      <li key={entry.id} data-id={entry.id}>
                        <time dateTime={entry.day}>{longDay(entry.day, today)}</time>
                        <span>{entryWords(entry).replace(/^./, (letter) => letter.toUpperCase())}</span>
                        <button className="quiet" title="Take it out of the log" onClick={() => void health.remove(entry.id)}>
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
